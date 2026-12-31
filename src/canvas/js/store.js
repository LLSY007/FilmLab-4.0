// FilmLab 4.0 · FL4-02 canvas store.
// Owns project.canvas + project.assets, snapshots history and saves through the
// FL4-09 host (src/host/server.mjs) with optimistic head checking.
import { newId } from '../../shared/ids.mjs';
import { HostClient } from './host.js';
import {
  boundsOf,
  clamp,
  createNode,
  MEDIA_KINDS,
  nodeTitle,
  projectSnapshot,
  applyProjectSnapshot,
  rectsIntersect,
  sameSnapshot,
} from './model.js';

const HISTORY_LIMIT = 120;
const MAX_MEDIA_W = 380;
const MAX_MEDIA_H = 300;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;
const SAVE_DEBOUNCE = 500;

export class Store {
  constructor({ host = new HostClient() } = {}) {
    this.host = host;
    this.project = null;
    this.head = 0;
    this.isNew = true;
    this.skipped = [];
    this.selection = new Set();
    this.activeEdge = null;
    this.history = [];
    this.future = [];
    this.historyTimes = [];
    this.futureTimes = [];
    this.listeners = new Set();
    this.saveTimer = null;
    this.saveInFlight = null;
    this.saveQueued = false;
    this.version = 0;
    this.savedVersion = 0;
    this.savedAt = null;
    this.saveError = null;
    this.saveState = 'idle';
    this.loadError = null;
    this.online = false;
    this.lastReason = '';
    this.lastImportError = null;
    this.stageSize = { w: 1200, h: 700 };
  }

  // ---------- state access ----------
  get canvas() {
    return this.project.canvas;
  }

  get viewport() {
    return this.project.canvas.viewport;
  }

  get nodes() {
    return Object.values(this.project.canvas.nodes);
  }

  get edges() {
    return Object.values(this.project.canvas.edges);
  }

  get groups() {
    return Object.values(this.project.canvas.groups);
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(reason = 'change') {
    this.lastReason = reason;
    for (const fn of this.listeners) fn(reason);
  }

  snapshot() {
    return projectSnapshot(this.project);
  }

  commitFrom(before) {
    const after = this.snapshot();
    if (sameSnapshot(before, after)) return false;
    this.history.push(before);
    this.historyTimes.push(new Date());
    while (this.history.length > HISTORY_LIMIT) {
      this.history.shift();
      this.historyTimes.shift();
    }
    this.future.length = 0;
    this.futureTimes.length = 0;
    this.scheduleSave();
    return true;
  }

  undo() {
    if (!this.history.length) return false;
    this.future.push(this.snapshot());
    this.futureTimes.push(new Date());
    applyProjectSnapshot(this.project, this.history.pop());
    this.historyTimes.pop();
    this.pruneSelection();
    this.emit('undo');
    this.scheduleSave();
    return true;
  }

  redo() {
    if (!this.future.length) return false;
    this.history.push(this.snapshot());
    this.historyTimes.push(new Date());
    applyProjectSnapshot(this.project, this.future.pop());
    this.futureTimes.pop();
    this.pruneSelection();
    this.emit('redo');
    this.scheduleSave();
    return true;
  }

  // ---------- load ----------
  async init() {
    try {
      const data = await this.host.getProject();
      this.project = data.project;
      this.head = Number.isFinite(data.head) ? data.head : 0;
      this.isNew = Boolean(data.isNew);
      this.skipped = Array.isArray(data.skipped) ? data.skipped : [];
      this.online = true;
      this.loadError = null;
      this.ensureShape();
      this.emit('load');
      return { ok: true, head: this.head, isNew: this.isNew, skipped: this.skipped };
    } catch (err) {
      this.online = false;
      this.loadError = err && err.message ? err.message : String(err);
      this.emit('load-error');
      return { ok: false, error: this.loadError };
    }
  }

  ensureShape() {
    const project = this.project || {};
    if (!project.canvas || typeof project.canvas !== 'object') {
      project.canvas = { viewport: { x: 0, y: 0, zoom: 1 }, nodes: {}, edges: {}, groups: {} };
    }
    const canvas = project.canvas;
    for (const key of ['nodes', 'edges', 'groups']) {
      if (!canvas[key] || typeof canvas[key] !== 'object' || Array.isArray(canvas[key])) canvas[key] = {};
    }
    if (!project.assets || typeof project.assets !== 'object' || Array.isArray(project.assets)) {
      project.assets = {};
    }
    if (!project.timeline || typeof project.timeline !== 'object' || Array.isArray(project.timeline)) {
      project.timeline = { collapsed: true, fps: 24, tracks: [] };
    }
    if (!Array.isArray(project.timeline.tracks)) project.timeline.tracks = [];
    if (typeof project.timeline.collapsed !== 'boolean') project.timeline.collapsed = true;
    if (!Number.isFinite(project.timeline.fps) || project.timeline.fps <= 0) project.timeline.fps = 24;
    if (!project.tasks || typeof project.tasks !== 'object' || Array.isArray(project.tasks)) {
      project.tasks = {};
    }
    const vp = canvas.viewport || {};
    canvas.viewport = {
      x: Number.isFinite(vp.x) ? vp.x : 0,
      y: Number.isFinite(vp.y) ? vp.y : 0,
      zoom: clamp(Number.isFinite(vp.zoom) ? vp.zoom : 1, MIN_ZOOM, MAX_ZOOM),
    };
    this.project = project;
    this.pruneSelection();
  }

  // ---------- project replacement (story demo / versions) ----------
  applyRemoteProject(project, head) {
    this.project = project;
    this.head = Number.isFinite(head) ? head : this.head;
    this.isNew = false;
    this.skipped = [];
    this.online = true;
    this.loadError = null;
    this.selection.clear();
    this.activeEdge = null;
    this.history = [];
    this.future = [];
    this.historyTimes = [];
    this.futureTimes = [];
    this.version += 1;
    this.savedVersion = this.version;
    this.savedAt = new Date();
    this.saveError = null;
    this.saveState = 'saved';
    this.ensureShape();
    this.emit('load-project');
    return { nodes: this.nodes.length, edges: this.edges.length };
  }

  // Oldest → newest snapshots for the read-only version drawer.
  historyEntries() {
    const out = [];
    for (let i = 0; i < this.history.length; i += 1) {
      out.push({
        key: `history:${i}`,
        kind: 'history',
        label: `历史 ${this.history.length - i}`,
        at: this.historyTimes[i] || null,
        snapshot: this.history[i],
      });
    }
    out.push({
      key: 'current',
      kind: 'current',
      label: '当前',
      at: new Date(),
      snapshot: this.snapshot(),
    });
    return out.reverse();
  }

  mediaEntries() {
    return this.nodes
      .filter((node) => MEDIA_KINDS.has(node.kind))
      .map((node) => ({
        key: `media:${node.id}`,
        kind: 'media',
        label: nodeTitle(node),
        node,
        asset: node.assetId ? this.project.assets[node.assetId] || null : null,
        url: this.mediaUrl(node.assetId),
      }));
  }

  setTimelineCollapsed(collapsed) {
    if (!this.project) return;
    this.ensureShape();
    if (this.project.timeline.collapsed === Boolean(collapsed)) return;
    this.project.timeline.collapsed = Boolean(collapsed);
    this.emit('timeline');
    this.scheduleSave();
  }

  setTimelineFps(fps) {
    if (!this.project) return;
    const value = clamp(Math.round(fps), 1, 120);
    this.ensureShape();
    if (this.project.timeline.fps === value) return;
    this.project.timeline.fps = value;
    this.emit('timeline');
    this.scheduleSave();
  }

  // ---------- entities ----------
  nodeById(id) {
    return this.project.canvas.nodes[id] || null;
  }

  groupById(id) {
    return this.project.canvas.groups[id] || null;
  }

  groupMembers(groupId) {
    return this.nodes.filter((n) => n.groupId === groupId);
  }

  groupOfNode(nodeId) {
    const node = this.nodeById(nodeId);
    return node && node.groupId ? this.groupById(node.groupId) : null;
  }

  pruneSelection() {
    if (!this.project) return;
    for (const id of [...this.selection]) if (!this.nodeById(id)) this.selection.delete(id);
    if (this.activeEdge && !this.project.canvas.edges[this.activeEdge]) this.activeEdge = null;
  }

  select(ids, toggle = false) {
    if (toggle) {
      for (const id of ids) {
        if (this.selection.has(id)) this.selection.delete(id);
        else if (this.nodeById(id)) this.selection.add(id);
      }
    } else {
      this.selection = new Set(ids.filter((id) => this.nodeById(id)));
    }
    this.activeEdge = null;
    this.emit('select');
  }

  selectAll() {
    this.selection = new Set(this.nodes.map((n) => n.id));
    this.activeEdge = null;
    this.emit('select');
  }

  clearSelection() {
    this.selection.clear();
    this.activeEdge = null;
    this.emit('select');
  }

  addNode(kind, x, y, extra = {}) {
    const before = this.snapshot();
    const node = createNode(kind, x, y, extra);
    this.project.canvas.nodes[node.id] = node;
    this.selection = new Set([node.id]);
    this.activeEdge = null;
    this.commitFrom(before);
    this.emit('add-node');
    return node;
  }

  addEdge(from, to) {
    if (!from || !to || from === to) return null;
    if (!this.nodeById(from) || !this.nodeById(to)) return null;
    if (this.edges.some((e) => e.from === from && e.to === to)) return null;
    const before = this.snapshot();
    const edge = { id: newId('edge'), from, to };
    this.project.canvas.edges[edge.id] = edge;
    this.commitFrom(before);
    this.emit('add-edge');
    return edge;
  }

  deleteSelected() {
    if (!this.selection.size && !this.activeEdge) return false;
    const before = this.snapshot();
    const canvas = this.project.canvas;
    if (this.activeEdge) {
      delete canvas.edges[this.activeEdge];
      this.activeEdge = null;
    }
    if (this.selection.size) {
      const ids = this.selection;
      for (const id of ids) delete canvas.nodes[id];
      for (const edge of this.edges) {
        if (ids.has(edge.from) || ids.has(edge.to)) delete canvas.edges[edge.id];
      }
      this.selection.clear();
      this.cleanupGroups();
    }
    this.commitFrom(before);
    this.emit('delete');
    return true;
  }

  // A group needs at least 2 live members; clear stale groupId before removing it.
  cleanupGroups() {
    const canvas = this.project.canvas;
    for (const group of this.groups) {
      const members = this.groupMembers(group.id);
      if (members.length >= 2) continue;
      for (const node of members) delete node.groupId;
      delete canvas.groups[group.id];
    }
  }

  groupSelected() {
    const ids = [...this.selection].filter((id) => this.nodeById(id));
    if (ids.length < 2) return false;
    const before = this.snapshot();
    for (const id of ids) delete this.nodeById(id).groupId;
    this.cleanupGroups();
    const group = { id: newId('group'), title: `分组 ${this.groups.length + 1}` };
    this.project.canvas.groups[group.id] = group;
    for (const id of ids) this.nodeById(id).groupId = group.id;
    this.commitFrom(before);
    this.emit('group');
    return true;
  }

  ungroupGroupId(id) {
    const group = this.groupById(id);
    if (!group) return false;
    const before = this.snapshot();
    for (const node of this.groupMembers(id)) delete node.groupId;
    delete this.project.canvas.groups[id];
    this.commitFrom(before);
    this.emit('ungroup');
    return true;
  }

  ungroupSelected() {
    const groupIds = new Set(
      [...this.selection].map((id) => this.nodeById(id)?.groupId).filter(Boolean)
    );
    if (!groupIds.size) return false;
    const before = this.snapshot();
    for (const id of groupIds) {
      for (const node of this.groupMembers(id)) delete node.groupId;
      delete this.project.canvas.groups[id];
    }
    this.commitFrom(before);
    this.emit('ungroup');
    return true;
  }

  // ---------- viewport ----------
  setStageSize(w, h) {
    this.stageSize = { w: Math.max(1, w), h: Math.max(1, h) };
  }

  zoomAt(screenX, screenY, factor) {
    const vp = this.viewport;
    const zoom = clamp(vp.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (zoom === vp.zoom) return;
    const wx = (screenX - vp.x) / vp.zoom;
    const wy = (screenY - vp.y) / vp.zoom;
    this.project.canvas.viewport = { x: screenX - wx * zoom, y: screenY - wy * zoom, zoom };
    this.emit('viewport');
    this.scheduleSave();
  }

  zoomBy(factor) {
    this.zoomAt(this.stageSize.w / 2, this.stageSize.h / 2, factor);
  }

  panBy(dx, dy) {
    const vp = this.viewport;
    this.project.canvas.viewport = { x: vp.x + dx, y: vp.y + dy, zoom: vp.zoom };
    this.emit('viewport');
    this.scheduleSave();
  }

  setPan(x, y) {
    this.project.canvas.viewport = { ...this.viewport, x, y };
    this.emit('viewport');
    this.scheduleSave();
  }

  resetZoom() {
    this.project.canvas.viewport = { ...this.viewport, zoom: 1 };
    this.emit('viewport');
    this.scheduleSave();
  }

  fitView(width = this.stageSize.w, height = this.stageSize.h) {
    const bounds = boundsOf(this.nodes);
    if (!bounds) {
      this.project.canvas.viewport = { x: width / 2, y: height / 2, zoom: 1 };
      this.emit('viewport');
      this.scheduleSave();
      return;
    }
    const pad = 90;
    const zoom = clamp(
      Math.min((width - pad * 2) / Math.max(bounds.w, 1), (height - pad * 2) / Math.max(bounds.h, 1)),
      MIN_ZOOM,
      1.2
    );
    this.project.canvas.viewport = {
      x: (width - bounds.w * zoom) / 2 - bounds.x * zoom,
      y: (height - bounds.h * zoom) / 2 - bounds.y * zoom,
      zoom,
    };
    this.emit('viewport');
    this.scheduleSave();
  }

  selectionBounds() {
    return boundsOf(this.nodes.filter((n) => this.selection.has(n.id)));
  }

  arrangeNewNodePosition() {
    const vp = this.viewport;
    const w = this.stageSize.w;
    const h = this.stageSize.h;
    const cx = (w / 2 - vp.x) / vp.zoom;
    const cy = (h / 2 - vp.y) / vp.zoom;
    const count = this.nodes.length;
    return { x: cx - 120 + (count % 6) * 26, y: cy - 70 + (count % 6) * 26 };
  }

  // ---------- media ----------
  mediaUrl(assetId) {
    const asset = assetId ? this.project.assets[assetId] : null;
    if (!asset || !asset.path) return null;
    return `/api/media/${asset.path.split('/').map(encodeURIComponent).join('/')}`;
  }

  fitMediaNode(node, naturalW, naturalH) {
    if (!naturalW || !naturalH) return;
    const scale = Math.min(1, MAX_MEDIA_W / naturalW, MAX_MEDIA_H / naturalH);
    const w = Math.max(140, Math.round(naturalW * scale));
    const h = Math.max(90, Math.round(naturalH * scale)) + 32;
    if (node.w === w && node.h === h) return;
    node.w = w;
    node.h = h;
    this.emit('fit-media');
    this.scheduleSave();
  }

  async attachFiles(files, worldX, worldY) {
    const results = [];
    let index = 0;
    this.lastImportError = null;
    for (const file of files) {
      let res;
      try {
        res = await this.host.importMedia(file);
      } catch (err) {
        res = { ok: false, error: err && err.message ? err.message : String(err) };
      }
      if (!res.ok) {
        this.lastImportError = res.error || `导入失败：${file.name}`;
        results.push({ file, ok: false, error: this.lastImportError });
        continue;
      }
      const kind = res.asset.kind;
      if (!MEDIA_KINDS.has(kind)) {
        this.lastImportError = `不支持的文件类型：${file.name}`;
        results.push({ file, ok: false, error: this.lastImportError });
        continue;
      }
      const before = this.snapshot();
      this.project.assets[res.asset.id] = res.asset;
      const node = createNode(kind, worldX + index * 36, worldY + index * 36, {
        assetId: res.asset.id,
        title: res.asset.name || file.name,
      });
      this.project.canvas.nodes[node.id] = node;
      this.selection = new Set([node.id]);
      this.activeEdge = null;
      this.commitFrom(before);
      index += 1;
      results.push({ file, ok: true, node, asset: res.asset });
      this.emit('attach');
    }
    if (index) {
      this.emit('attach-done');
      this.scheduleSave();
    }
    return results;
  }

  // ---------- save / import ----------
  scheduleSave(delay = SAVE_DEBOUNCE) {
    this.version += 1;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.saveNow();
    }, delay);
  }

  async saveNow(force = false) {
    if (!this.project) return { ok: false, error: '项目未加载' };
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.saveInFlight) {
      this.saveQueued = true;
      return this.saveInFlight;
    }
    if (!force && this.version === this.savedVersion && this.saveState === 'saved') {
      return { ok: true, skipped: true, head: this.head };
    }
    const expectedHead = this.head;
    const version = this.version;
    this.saveState = 'saving';
    this.emit('save-start');
    this.saveInFlight = (async () => {
      try {
        const res = await this.host.saveProject(this.project, expectedHead);
        if (res.ok) {
          this.head = res.head;
          this.savedAt = new Date();
          this.saveError = null;
          this.savedVersion = version;
          this.isNew = false;
          if (version < this.version) {
            this.saveQueued = true;
            this.saveState = 'saving';
          } else {
            this.saveState = 'saved';
          }
          this.emit('save');
          return { ok: true, head: res.head };
        }
        this.saveError =
          res.status === 409
            ? `版本冲突：head ${expectedHead} 已过期（项目可能在其他窗口被修改），请刷新`
            : res.error || '保存失败';
        this.saveState = 'error';
        this.emit('save-error');
        return { ok: false, status: res.status, error: this.saveError };
      } catch (err) {
        this.saveError = err && err.message ? err.message : String(err);
        this.saveState = 'error';
        this.emit('save-error');
        return { ok: false, error: this.saveError };
      } finally {
        this.saveInFlight = null;
        if (this.saveQueued) {
          this.saveQueued = false;
          void this.saveNow();
        }
      }
    })();
    return this.saveInFlight;
  }

  async flushSave() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    let guard = 0;
    while ((this.saveInFlight || this.version > this.savedVersion) && guard < 10) {
      guard += 1;
      while (this.saveInFlight) await this.saveInFlight.catch(() => {});
      if (this.saveError) break;
      if (this.version > this.savedVersion) await this.saveNow();
    }
    return this.saveState;
  }

  exportJSON() {
    return JSON.stringify(this.project, null, 2);
  }

  async importJSON(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || !parsed.canvas || typeof parsed.canvas !== 'object') {
      throw new Error('不是 FilmLab 4.0 项目 JSON（缺少 canvas）');
    }
    const previous = this.project;
    const previousHead = this.head;
    this.project = parsed;
    this.ensureShape();
    this.selection.clear();
    this.activeEdge = null;
    this.history = [];
    this.future = [];
    this.historyTimes = [];
    this.futureTimes = [];
    this.version += 1;
    const res = await this.saveNow(true);
    if (!res.ok) {
      this.project = previous;
      this.head = previousHead;
      this.ensureShape();
      this.emit('import-failed');
      throw new Error(res.error || '导入保存失败');
    }
    this.emit('import');
    return this.nodes.length;
  }

  static rectsIntersect = rectsIntersect;
}
