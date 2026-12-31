import { Store } from './store.js';
import { createRenderer } from './render.js';
import { bindInteractions } from './interactions.js';
import { createInspector } from './inspector.js';
import { createTimeline } from './timeline.js';
import { createVersions } from './versions.js';
import { createAgents } from './agents.js';
import { createDirector3d } from './director3d.js';
import { createWorkflowPanel } from './workflow-panel.js';

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const dom = {
  stage: $('stage'),
  world: $('world'),
  nodeLayer: $('node-layer'),
  groupLayer: $('group-layer'),
  edgesG: $('edges'),
  tempEdge: $('temp-edge'),
  marquee: $('marquee'),
  emptyHint: $('empty-hint'),
  zoomLabel: $('zoom-label'),
  statCount: $('stat-count'),
  statZoom: $('stat-zoom'),
  statSaved: $('stat-saved'),
  projectName: $('project-name'),
  hostBanner: $('host-banner'),
  toast: $('toast'),
  fileInput: $('file-input'),
  importInput: $('import-input'),

  inspector: $('inspector'),
  inspectorBody: $('inspector-body'),
  inspectorType: $('inspector-type'),
  inspectorName: $('inspector-name'),
  inspectorCollapse: $('inspector-collapse'),
  inspectorResizer: $('inspector-resizer'),
  inspectorHotzone: $('inspector-hotzone'),
  inspectorReset: $('inspector-reset'),
  btnSaveRetry: $('btn-save-retry'),
  btnMoreTools: $('btn-more-tools'),
  moreMenu: $('more-menu'),

  timeline: $('timeline'),
  tlCollapsed: $('tl-collapsed'),
  tlExpanded: $('tl-expanded'),
  tlPlay: $('tl-play'),
  tlPlayExpanded: $('tl-play-expanded'),
  tlTime: $('tl-time'),
  tlTimeExpanded: $('tl-time-expanded'),
  tlDuration: $('tl-duration'),
  tlTotalExpanded: $('tl-total-expanded'),
  tlProgress: $('tl-progress'),
  tlProgressFill: $('tl-progress-fill'),
  tlFps: $('tl-fps'),
  tlToggle: $('tl-toggle'),
  tlCollapse: $('tl-collapse'),
  tlHeaders: $('tl-headers'),
  tlScroll: $('tl-scroll'),
  tlRuler: $('tl-ruler'),
  tlTracks: $('tl-tracks'),
  tlEmpty: $('tl-empty'),
  tlPlayhead: $('tl-playhead'),
  tlPlayheadLabel: $('tl-playhead-label'),
  tlZoom: $('tl-zoom'),
  tlSnap: $('tl-snap'),
  tlPrevFrame: $('tl-prev-frame'),
  tlNextFrame: $('tl-next-frame'),
  tlAudioMute: $('tl-audio-mute'),
  tlAudioVol: $('tl-audio-vol'),
  tlExportMp4: $('tl-export-mp4'),
  tlExportResult: $('tl-export-result'),
  tlTrimBar: $('tl-trim-bar'),
  tlTrimName: $('tl-trim-name'),
  tlTrimIn: $('tl-trim-in'),
  tlTrimDur: $('tl-trim-dur'),
  tlTrimApply: $('tl-trim-apply'),

  versionDrawer: $('version-drawer'),
  versionDrawerBody: $('version-drawer-body'),
  versionCompare: $('version-compare'),
  versionSelectionHint: $('version-selection-hint'),
  versionCount: $('version-count'),
  compareOverlay: $('compare-overlay'),
  compareBody: $('compare-body'),
  compareTitle: $('compare-title'),
  compareSyncZoom: $('compare-sync-zoom'),
  compareSyncPlay: $('compare-sync-play'),

  agentsPanel: $('agents-panel'),
  agentsBody: $('agents-body'),
  agentsRefresh: $('agents-refresh'),
  agentsAlert: $('agents-alert'),
  btnAgents: $('btn-agents'),

  workflowPanel: $('workflow-panel'),
  btnWorkflow: $('btn-workflow'),
  workflowForm: $('workflow-form'),
  workflowPrompt: $('workflow-prompt'),
  workflowMode: $('workflow-mode'),
  workflowProvider: $('workflow-provider'),
  workflowList: $('workflow-list'),
  workflowMsg: $('workflow-msg'),

  director3dOverlay: $('director3d-overlay'),
  btnDirector3d: $('btn-director3d'),
  director3dCanvas: $('director3d-canvas'),
  director3dCameras: $('director3d-cameras'),
  director3dStatus: $('director3d-status'),
  director3dLens: $('director3d-lens'),
  director3dLensVal: $('director3d-lens-val'),
  director3dFrame: $('director3d-frame'),
  director3dFrameVal: $('director3d-frame-val'),
  director3dSyncBlender: $('director3d-sync-blender'),
  director3dRenderPreviz: $('director3d-render-previz'),
  director3dPrevizPreview: $('director3d-previz-preview'),

  storyReport: $('story-report'),
  storyReportBody: $('story-report-body'),
  btnStoryDemo: $('btn-story-demo'),
  btnStoryValidate: $('btn-story-validate'),
  btnVersions: $('btn-versions'),
};

const store = new Store();
store.setStageSize(dom.stage.clientWidth, dom.stage.clientHeight);

const renderer = createRenderer(store, dom);
const interactions = bindInteractions(store, renderer, dom);
store.on(() => renderer.schedule());

let toastTimer = null;
function toast(message) {
  if (!dom.toast) return;
  dom.toast.textContent = message;
  dom.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.hidden = true;
  }, 4200);
}

function showOffline(error) {
  if (!dom.hostBanner) return;
  dom.hostBanner.hidden = false;
  dom.hostBanner.innerHTML = '';
  const title = document.createElement('strong');
  title.textContent = '未连接 FilmLab 宿主服务';
  const detail = document.createElement('span');
  detail.textContent = `画布需要 src/host/server.mjs 提供项目与媒体接口（${error || '连接失败'}）。`;
  const code = document.createElement('code');
  code.textContent = 'node src/host/server.mjs';
  dom.hostBanner.append(title, detail, code);
  document.body.classList.add('offline');
}

store.on((reason) => {
  if (reason === 'save-error' && store.saveError) {
    toast(store.saveError);
    if (dom.btnSaveRetry) dom.btnSaveRetry.hidden = false;
  }
  if (reason === 'save' && dom.btnSaveRetry) {
    dom.btnSaveRetry.hidden = true;
  }
  if (reason === 'load' || reason === 'load-project' || reason === 'import') {
    if (dom.projectName) dom.projectName.textContent = store.project?.name || '未命名项目';
  }
});

if (dom.btnSaveRetry) {
  dom.btnSaveRetry.addEventListener('click', () => {
    void store.saveNow();
  });
}

if (dom.btnMoreTools && dom.moreMenu) {
  dom.btnMoreTools.addEventListener('click', (e) => {
    e.stopPropagation();
    const nextHidden = !dom.moreMenu.hidden;
    dom.moreMenu.hidden = nextHidden;
    dom.btnMoreTools.setAttribute('aria-expanded', String(!nextHidden));
  });
  document.addEventListener('click', () => {
    if (!dom.moreMenu.hidden) {
      dom.moreMenu.hidden = true;
      dom.btnMoreTools.setAttribute('aria-expanded', 'false');
    }
  });
}

const toolbar = $('toolbar');

function centerWorldPoint() {
  const vp = store.viewport || { x: 0, y: 0, zoom: 1 };
  return {
    x: (dom.stage.clientWidth / 2 - vp.x) / vp.zoom,
    y: (dom.stage.clientHeight / 2 - vp.y) / vp.zoom,
  };
}

function addMediaViaPicker(accept) {
  dom.fileInput.accept = accept;
  dom.fileInput.value = '';
  dom.fileInput.click();
}

function download(filename, text) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function addTextAt(x, y, focus = true) {
  const node = store.addNode('text', x, y);
  requestAnimationFrame(() => {
    if (!focus) return;
    const root = dom.nodeLayer.querySelector(`.node[data-id="${node.id}"]`);
    const ta = root && root.querySelector('textarea.text-input');
    if (ta) ta.focus();
  });
  return node;
}

function focusNode(nodeId) {
  const node = store.nodeById(nodeId);
  if (!node) {
    toast(`未找到节点：${nodeId}`);
    return false;
  }
  store.select([node.id]);
  const zoom = store.viewport?.zoom || 1;
  const cx = (node.x || 0) + (node.w || 220) / 2;
  const cy = (node.y || 0) + (node.h || 120) / 2;
  store.project.canvas.viewport = {
    x: dom.stage.clientWidth / 2 - cx * zoom,
    y: dom.stage.clientHeight / 2 - cy * zoom,
    zoom,
  };
  store.emit('viewport');
  renderer.render();
  toast(`已定位到节点：${node.title || node.id}`);
  return true;
}

const inspector = createInspector(store, dom, {
  onQuickAction(action) {
    if (action === 'import-media') addMediaViaPicker('image/*,video/*,audio/*');
    else if (action === 'add-text') {
      const pos = store.arrangeNewNodePosition();
      addTextAt(pos.x, pos.y);
    }
  },
});
const timeline = createTimeline(store, dom);
const versions = createVersions(store, dom, { host: store.host });
const agents = createAgents(store, dom, { host: store.host, onFocusNode: focusNode });
const director3d = createDirector3d(store, dom, { host: store.host, toast });
const workflowPanel = createWorkflowPanel(store, dom, { host: store.host, toast, onFocusNode: focusNode });

// FL4-05 #16 纯键盘建文字 (Shift+T) 与连线 (Shift+C 连接已选 2 个节点)
document.addEventListener('keydown', (e) => {
  const tag = (e.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
  if (e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 't') {
    e.preventDefault();
    const pos = store.arrangeNewNodePosition();
    addTextAt(pos.x, pos.y);
  } else if (e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'c') {
    const ids = [...store.selection];
    if (ids.length === 2 && typeof store.addEdge === 'function') {
      e.preventDefault();
      store.addEdge(ids[0], ids[1]);
      toast('已通过键盘连接所选 2 个节点');
    }
  }
});

store.on((reason) => {
  if (
    [
      'load',
      'load-project',
      'import',
      'select',
      'select-edge',
      'add-node',
      'add-edge',
      'delete',
      'group',
      'ungroup',
      'undo',
      'redo',
      'inspect-commit',
      'save',
      'timeline',
    ].includes(reason)
  ) {
    inspector.render(reason);
  }
});

function reportList(items, kind) {
  if (!items || !items.length) return `<p class="report-empty">无${kind}</p>`;
  return `<ul class="report-list">${items
    .slice(0, 200)
    .map(
      (item) =>
        `<li><span class="report-code">${esc(item.code || '—')}</span>${esc(item.msg || item.message || '')}${
          item.where ? `<span class="report-empty"> · ${esc(item.where)}</span>` : ''
        }</li>`
    )
    .join('')}</ul>`;
}

function showStoryReport(report) {
  if (!dom.storyReport) return;
  dom.storyReport.hidden = false;
  if (!report) {
    dom.storyReportBody.innerHTML = '<p class="report-empty">宿主没有返回校验报告</p>';
    return;
  }
  const errors = report.errors || [];
  const warnings = report.warnings || [];
  const infos = report.infos || [];
  const stats = report.stats
    ? Object.entries(report.stats)
        .filter(([, v]) => typeof v === 'number')
        .map(([k, v]) => `${esc(k)} ${v}`)
        .join(' · ')
    : '';
  dom.storyReportBody.innerHTML = `
    <div class="report-summary">
      <span class="report-pill ${report.ok ? 'ok' : 'error'}">${report.ok ? '校验通过' : '校验未通过'}</span>
      <span class="report-pill ${errors.length ? 'error' : ''}">错误 ${errors.length}</span>
      <span class="report-pill ${warnings.length ? 'warn' : ''}">警告 ${warnings.length}</span>
      <span class="report-pill">提示 ${infos.length}</span>
      ${stats ? `<span class="report-pill">${stats}</span>` : ''}
    </div>
    <h3 class="group-title">错误</h3>${reportList(errors, '错误')}
    <h3 class="group-title">警告</h3>${reportList(warnings, '警告')}
    <h3 class="group-title">提示</h3>${reportList(infos, '提示')}
  `;
}

async function loadStoryDemo() {
  if (!store.project) return;
  const confirmed = window.confirm('载入《修表铺的最后一夜》会以新修订保存并替换当前画布，继续？');
  if (!confirmed) return;
  dom.btnStoryDemo.disabled = true;
  try {
    const data = await store.host.loadStoryDemo();
    const counts = store.applyRemoteProject(data.project, data.head);
    if (dom.projectName) dom.projectName.textContent = store.project.name || '未命名项目';
    timeline.applyCollapsed();
    inspector.render('load-project');
    renderer.render();
    toast(`已载入示例项目：${counts.nodes} 节点 · ${counts.edges} 连线`);
  } catch (err) {
    toast(`载入示例失败：${err && err.message ? err.message : err}`);
  } finally {
    dom.btnStoryDemo.disabled = false;
  }
}

async function validateStory() {
  if (!store.project) return;
  dom.btnStoryValidate.disabled = true;
  dom.storyReport.hidden = false;
  dom.storyReportBody.innerHTML = '<p class="report-empty">正在调用 story/validate…</p>';
  try {
    const report = await store.host.validateStory(store.project);
    showStoryReport(report);
  } catch (err) {
    dom.storyReportBody.innerHTML = `<p class="drawer-note">故事校验失败：${esc(err && err.message ? err.message : err)}</p>`;
  } finally {
    dom.btnStoryValidate.disabled = false;
  }
}

toolbar.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-action]');
  if (!btn || !store.project) return;
  const action = btn.dataset.action;
  switch (action) {
    case 'add-text': {
      const pos = store.arrangeNewNodePosition();
      addTextAt(pos.x, pos.y);
      break;
    }
    case 'add-image':
      addMediaViaPicker('image/*');
      break;
    case 'add-video':
      addMediaViaPicker('video/*');
      break;
    case 'add-audio':
      addMediaViaPicker('audio/*');
      break;
    case 'group':
      store.groupSelected();
      break;
    case 'ungroup':
      store.ungroupSelected();
      break;
    case 'delete':
      store.deleteSelected();
      break;
    case 'undo':
      store.undo();
      break;
    case 'redo':
      store.redo();
      break;
    case 'fit':
      store.fitView(dom.stage.clientWidth, dom.stage.clientHeight);
      break;
    case 'zoom-in':
      store.zoomBy(1.2);
      break;
    case 'zoom-out':
      store.zoomBy(1 / 1.2);
      break;
    case 'save':
      void store.saveNow();
      break;
    case 'export': {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      download(`filmlab4-${store.project.name || 'project'}-${stamp}.json`, store.exportJSON());
      break;
    }
    case 'import':
      dom.importInput.value = '';
      dom.importInput.click();
      break;
    default:
      break;
  }
});

if (dom.btnStoryDemo) dom.btnStoryDemo.addEventListener('click', () => void loadStoryDemo());
if (dom.btnStoryValidate) dom.btnStoryValidate.addEventListener('click', () => void validateStory());
if (dom.btnVersions) dom.btnVersions.addEventListener('click', () => versions.openDrawer());

document.addEventListener('keydown', (event) => {
  if (event.altKey && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'i') {
    event.preventDefault();
    inspector.toggle();
  }
});

dom.fileInput.addEventListener('change', async () => {
  const files = dom.fileInput.files ? [...dom.fileInput.files] : [];
  dom.fileInput.value = '';
  if (!files.length) return;
  const pos = store.arrangeNewNodePosition();
  const results = await store.attachFiles(files, pos.x, pos.y);
  const failed = results.filter((r) => !r.ok);
  if (failed.length) toast(failed.map((r) => r.error).join('；'));
  await store.flushSave();
});

dom.importInput.addEventListener('change', async () => {
  const file = dom.importInput.files && dom.importInput.files[0];
  dom.importInput.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const count = await store.importJSON(text);
    renderer.render();
    inspector.render('import');
    timeline.applyCollapsed();
    toast(`已导入项目：${count} 个节点`);
  } catch (err) {
    toast(`导入失败：${err && err.message ? err.message : err}`);
  }
});

dom.stage.addEventListener('dblclick', (event) => {
  if (!store.project || event.target.closest('.node')) return;
  const rect = dom.stage.getBoundingClientRect();
  const vp = store.viewport;
  const x = (event.clientX - rect.left - vp.x) / vp.zoom;
  const y = (event.clientY - rect.top - vp.y) / vp.zoom;
  addTextAt(x - 100, y - 40);
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && store.project) void store.saveNow();
});

const ready = (async () => {
  const result = await store.init();
  if (!result.ok) {
    showOffline(result.error);
    return result;
  }
  if (dom.projectName) dom.projectName.textContent = store.project.name || '未命名项目';
  if (result.skipped && result.skipped.length) {
    toast(`已跳过 ${result.skipped.length} 个损坏的 revision，当前加载可读版本`);
  }
  renderer.render();
  inspector.render('load');
  timeline.applyCollapsed();
  timeline.refresh('load');
  return result;
})();

// Debug / automation handle. Not part of the product API.
window.__filmlabCanvas = {
  store,
  renderer,
  interactions,
  inspector,
  timeline,
  versions,
  agents,
  director3d,
  workflowPanel,
  focusNode,
  ready,
  centerWorldPoint,
  addTextAt,
  flush: () => store.flushSave(),
  showStoryReport,
};
