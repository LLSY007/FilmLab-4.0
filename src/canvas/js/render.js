import { nodeTitle, nodeRect, TYPE_LABEL } from './model.js';

const NS = 'http://www.w3.org/2000/svg';
const GROUP_PAD = 28;
const GROUP_HEAD = 30;
const CULL_MARGIN = 240;

function el(tag, className, parent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
}

function svgEl(tag, className, parent) {
  const node = document.createElementNS(NS, tag);
  if (className) node.setAttribute('class', className);
  if (parent) parent.appendChild(node);
  return node;
}

// Edges live in screen space so hit-testing and stroke width stay stable at any zoom.
function edgePath(a, b, vp) {
  const zoom = vp.zoom;
  const ra = nodeRect(a);
  const rb = nodeRect(b);
  const x1 = (ra.x + ra.w) * zoom + vp.x;
  const y1 = (ra.y + ra.h / 2) * zoom + vp.y;
  const x2 = rb.x * zoom + vp.x;
  const y2 = (rb.y + rb.h / 2) * zoom + vp.y;
  const dx = Math.max(48, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function createRenderer(store, dom) {
  const {
    world,
    nodeLayer,
    groupLayer,
    edgesG,
    tempEdge,
    marquee,
    stage,
    emptyHint,
    zoomLabel,
    statCount,
    statZoom,
    statSaved,
  } = dom;

  const nodeEls = new Map();
  const edgeEls = new Map();
  const groupEls = new Map();
  let frame = null;

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      render();
    });
  }

  function render() {
    if (!store.project) return;
    const vp = store.viewport;
    world.style.transform = `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})`;
    renderNodes();
    renderEdges();
    renderGroups();
    applyCulling();
    updateStatus();
  }

  function makePort(parent, kind) {
    const port = el('div', `port ${kind}`, parent);
    port.dataset.port = kind;
    port.title = kind === 'out' ? '从输出端拖出连线' : '输入端';
    return port;
  }

  function makeNodeEl(node) {
    const root = el('div', 'node', nodeLayer);
    root.dataset.id = node.id;
    root.dataset.kind = node.kind;

    const head = el('div', 'node-head', root);
    const dot = el('span', `type-dot type-${node.kind}`, head);
    dot.dataset.role = 'dot';
    const title = el('span', 'node-title', head);
    title.dataset.role = 'title';
    const del = el('button', 'node-del', head);
    del.type = 'button';
    del.textContent = '×';
    del.title = '删除节点';

    const body = el('div', 'node-body', root);
    body.dataset.role = 'body';

    makePort(root, 'in');
    makePort(root, 'out');
    return root;
  }

  function ensureTextArea(root, body) {
    if (root._ta) return root._ta;
    const ta = document.createElement('textarea');
    ta.className = 'text-input';
    ta.spellcheck = false;
    ta.placeholder = '输入文字…';
    body.appendChild(ta);
    root._ta = ta;

    const live = () => store.nodeById(root.dataset.id);

    ta.addEventListener('focus', () => {
      root._textBefore = store.snapshot();
    });
    ta.addEventListener('input', () => {
      const node = live();
      if (!node) return;
      node.text = ta.value;
      const title = root.querySelector('[data-role="title"]');
      if (title) title.textContent = nodeTitle(node);
      store.scheduleSave();
    });
    ta.addEventListener('blur', () => {
      if (root._textBefore) {
        store.commitFrom(root._textBefore);
        root._textBefore = null;
      }
      store.emit('text-commit');
    });
    ta.addEventListener('keydown', (event) => event.stopPropagation());
    return ta;
  }

  function ensureMediaEl(node, root, body) {
    if (root._mediaEl && root._mediaKind === node.kind) return root._mediaEl;
    if (root._mediaEl) {
      root._mediaEl.remove();
      root._mediaEl = null;
    }
    let mediaEl;
    if (node.kind === 'image') {
      mediaEl = document.createElement('img');
      mediaEl.className = 'media media-image';
      mediaEl.draggable = false;
      mediaEl.alt = node.title || '图片';
      mediaEl.addEventListener('load', () => {
        const live = store.nodeById(root.dataset.id);
        if (live) store.fitMediaNode(live, mediaEl.naturalWidth, mediaEl.naturalHeight);
      });
    } else if (node.kind === 'video') {
      mediaEl = document.createElement('video');
      mediaEl.className = 'media media-video';
      mediaEl.addEventListener('play', () => {
        const playing = [...dom.nodeLayer.querySelectorAll('video')].filter((v) => !v.paused && !v.ended && v !== mediaEl);
        while (playing.length >= 2) {
          const oldest = playing.shift();
          oldest.pause();
        }
      });
      mediaEl.controls = true;
      mediaEl.playsInline = true;
      mediaEl.preload = 'metadata';
      mediaEl.addEventListener('loadedmetadata', () => {
        const live = store.nodeById(root.dataset.id);
        if (live) store.fitMediaNode(live, mediaEl.videoWidth, mediaEl.videoHeight);
      });
    } else {
      mediaEl = document.createElement('audio');
      mediaEl.className = 'media media-audio';
      mediaEl.controls = true;
      mediaEl.preload = 'metadata';
    }
    body.appendChild(mediaEl);
    root._mediaEl = mediaEl;
    root._mediaKind = node.kind;
    root._mediaUrl = null;
    return mediaEl;
  }

  function ensurePlaceholder(root, body) {
    if (root._placeholder) return root._placeholder;
    const ph = el('div', 'media-placeholder', body);
    ph.textContent = '素材文件不存在';
    root._placeholder = ph;
    return ph;
  }

  function updateNodeEl(root, node) {
    const rect = nodeRect(node);
    root.dataset.kind = node.kind;
    root.style.left = `${rect.x}px`;
    root.style.top = `${rect.y}px`;
    root.style.width = `${rect.w}px`;
    root.style.height = `${rect.h}px`;
    root.style.zIndex = String(node.z || 1);
    root.classList.toggle('selected', store.selection.has(node.id));
    root.classList.toggle('locked', Boolean(node.locked));

    const title = root.querySelector('[data-role="title"]');
    if (title && document.activeElement !== root._ta) title.textContent = nodeTitle(node);
    const dot = root.querySelector('[data-role="dot"]');
    if (dot) dot.className = `type-dot type-${node.kind}`;
    const del = root.querySelector('.node-del');
    if (del) del.hidden = Boolean(node.locked);

    const body = root.querySelector('[data-role="body"]');
    const isMedia = node.kind === 'image' || node.kind === 'video' || node.kind === 'audio';
    if (!isMedia) {
      if (root._mediaEl) {
        root._mediaEl.remove();
        root._mediaEl = null;
        root._mediaKind = null;
      }
      if (root._placeholder) {
        root._placeholder.remove();
        root._placeholder = null;
      }
      const ta = ensureTextArea(root, body);
      if (document.activeElement !== ta && ta.value !== (node.text || '')) {
        ta.value = node.text || '';
      }
      ta.readOnly = Boolean(node.locked);
      ta.style.fontSize = `${node.fontSize || 14}px`;
      ta.style.textAlign = node.align || 'left';
      return;
    }

    if (root._ta) {
      root._ta.remove();
      root._ta = null;
    }
    const mediaEl = ensureMediaEl(node, root, body);
    const url = store.mediaUrl(node.assetId);
    const placeholder = ensurePlaceholder(root, body);
    if (node.kind === 'image') {
      mediaEl.style.objectFit = node.fit || 'contain';
      mediaEl.style.opacity = String((node.opacity ?? 100) / 100);
    } else if (node.kind === 'video') {
      mediaEl.loop = Boolean(node.loop);
      mediaEl.muted = Boolean(node.muted);
      mediaEl.volume = Math.max(0, Math.min(1, (node.volume ?? 100) / 100));
    } else if (node.kind === 'audio') {
      mediaEl.volume = Math.max(0, Math.min(1, (node.volume ?? 100) / 100));
    }
    if (url) {
      if (root._mediaUrl !== url) {
        mediaEl.src = url;
        root._mediaUrl = url;
      }
      mediaEl.style.display = '';
      placeholder.style.display = 'none';
      mediaEl.title = node.title || TYPE_LABEL[node.kind] || '';
    } else {
      mediaEl.style.display = 'none';
      placeholder.style.display = '';
    }
  }

  function renderNodes() {
    const seen = new Set();
    for (const node of store.nodes) {
      seen.add(node.id);
      let root = nodeEls.get(node.id);
      if (!root) {
        root = makeNodeEl(node);
        nodeEls.set(node.id, root);
      }
      updateNodeEl(root, node);
    }
    for (const [id, root] of nodeEls) {
      if (!seen.has(id)) {
        root.remove();
        nodeEls.delete(id);
      }
    }
  }

  function ensureEdgeEl(edge) {
    let path = edgeEls.get(edge.id);
    if (path) return path;
    path = svgEl('path', 'edge', edgesG);
    path.dataset.id = edge.id;
    path.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      store.activeEdge = edge.id;
      store.selection.clear();
      store.emit('select-edge');
    });
    edgeEls.set(edge.id, path);
    return path;
  }

  function renderEdges() {
    const seen = new Set();
    for (const edge of store.edges) {
      const a = store.nodeById(edge.from);
      const b = store.nodeById(edge.to);
      if (!a || !b) continue;
      seen.add(edge.id);
      const path = ensureEdgeEl(edge);
      path.setAttribute('d', edgePath(a, b, store.viewport));
      path.classList.toggle('selected', store.activeEdge === edge.id);
    }
    for (const [id, path] of edgeEls) {
      if (!seen.has(id)) {
        path.remove();
        edgeEls.delete(id);
      }
    }
  }

  function groupRect(group) {
    const members = store.groupMembers(group.id);
    if (members.length < 2) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of members) {
      const r = nodeRect(n);
      minX = Math.min(minX, r.x);
      minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.w);
      maxY = Math.max(maxY, r.y + r.h);
    }
    return {
      x: minX - GROUP_PAD,
      y: minY - GROUP_PAD - GROUP_HEAD,
      w: maxX - minX + GROUP_PAD * 2,
      h: maxY - minY + GROUP_PAD * 2 + GROUP_HEAD,
      count: members.length,
    };
  }

  function renderGroups() {
    const seen = new Set();
    for (const group of store.groups) {
      const rect = groupRect(group);
      if (!rect) continue;
      seen.add(group.id);
      let root = groupEls.get(group.id);
      if (!root) {
        root = el('div', 'group', groupLayer);
        root.dataset.groupId = group.id;
        const head = el('div', 'group-head', root);
        el('span', 'group-name', head);
        el('span', 'group-count', head);
        const btn = el('button', 'group-ungroup', head);
        btn.type = 'button';
        btn.dataset.ungroup = '1';
        btn.textContent = '解组';
        groupEls.set(group.id, root);
      }
      root.style.left = `${rect.x}px`;
      root.style.top = `${rect.y}px`;
      root.style.width = `${rect.w}px`;
      root.style.height = `${rect.h}px`;
      const name = root.querySelector('.group-name');
      if (name) name.textContent = group.title || '分组';
      const count = root.querySelector('.group-count');
      if (count) count.textContent = `${rect.count} 个节点`;
      const selected = store.groupMembers(group.id).every((n) => store.selection.has(n.id));
      root.classList.toggle('selected', selected);
    }
    for (const [id, root] of groupEls) {
      if (!seen.has(id)) {
        root.remove();
        groupEls.delete(id);
      }
    }
  }

  function viewportWorldRect() {
    const vp = store.viewport;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    return {
      x: -vp.x / vp.zoom - CULL_MARGIN / vp.zoom,
      y: -vp.y / vp.zoom - CULL_MARGIN / vp.zoom,
      w: w / vp.zoom + (CULL_MARGIN * 2) / vp.zoom,
      h: h / vp.zoom + (CULL_MARGIN * 2) / vp.zoom,
    };
  }

  function applyCulling() {
    const view = viewportWorldRect();
    for (const node of store.nodes) {
      const root = nodeEls.get(node.id);
      if (!root) continue;
      const r = nodeRect(node);
      const visible =
        r.x < view.x + view.w &&
        r.x + r.w > view.x &&
        r.y < view.y + view.h &&
        r.y + r.h > view.y;
      root.style.visibility = visible ? '' : 'hidden';
    }
  }

  function updateStatus() {
    if (statCount) {
      statCount.textContent = `${store.nodes.length} 节点 · ${store.edges.length} 连线 · ${store.groups.length} 分组`;
    }
    const zoom = `${Math.round(store.viewport.zoom * 100)}%`;
    if (zoomLabel) zoomLabel.textContent = zoom;
    if (statZoom) statZoom.textContent = `缩放 ${zoom}`;
    if (statSaved) {
      if (store.saveError) statSaved.textContent = `保存失败：${store.saveError}`;
      else if (store.saveState === 'saving') statSaved.textContent = '保存中…';
      else if (store.savedAt) {
        const t = store.savedAt;
        const hh = String(t.getHours()).padStart(2, '0');
        const mm = String(t.getMinutes()).padStart(2, '0');
        const ss = String(t.getSeconds()).padStart(2, '0');
        statSaved.textContent = `已保存 revision ${store.head} · ${hh}:${mm}:${ss}`;
      } else {
        statSaved.textContent = `已加载 revision ${store.head}`;
      }
    }
    if (emptyHint) emptyHint.style.display = store.nodes.length ? 'none' : '';
    if (marquee && marquee.hidden) marquee.style.display = 'none';
  }

  function showTempEdge(fromNode, worldX, worldY) {
    if (!tempEdge || !fromNode) return;
    const vp = store.viewport;
    const r = nodeRect(fromNode);
    const x1 = (r.x + r.w) * vp.zoom + vp.x;
    const y1 = (r.y + r.h / 2) * vp.zoom + vp.y;
    const x2 = worldX * vp.zoom + vp.x;
    const y2 = worldY * vp.zoom + vp.y;
    const dx = Math.max(48, Math.abs(x2 - x1) * 0.5);
    tempEdge.setAttribute(
      'd',
      `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
    );
    tempEdge.style.display = '';
  }

  function hideTempEdge() {
    if (tempEdge) tempEdge.style.display = 'none';
  }

  groupLayer.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-ungroup]');
    if (!btn) return;
    const groupEl = btn.closest('.group');
    if (groupEl) store.ungroupGroupId(groupEl.dataset.groupId);
  });

  nodeLayer.addEventListener('click', (event) => {
    const btn = event.target.closest('.node-del');
    if (!btn) return;
    const nodeEl = btn.closest('.node');
    if (!nodeEl) return;
    store.select([nodeEl.dataset.id]);
    store.deleteSelected();
  });

  return { render, schedule, showTempEdge, hideTempEdge };
}
