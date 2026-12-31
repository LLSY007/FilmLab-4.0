// FL4-05 §4 dynamic right inspector. Reads/writes only shared canvas fields.
import { EDGE_KINDS } from '../../shared/enums.mjs';
import { TYPE_LABEL, nodeTitle } from './model.js';

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const MAX_NODES = 100000;
const MIN_W = 40;
const MIN_H = 32;
const MAX_SIZE = 8000;

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function createInspector(store, dom, { onQuickAction } = {}) {
  const panel = dom.inspector;
  const body = dom.inspectorBody;
  const hotzone = dom.inspectorHotzone;
  const collapseBtn = dom.inspectorCollapse;
  const resizer = dom.inspectorResizer;
  const typeLabel = dom.inspectorType;
  const nameLabel = dom.inspectorName;
  const tabs = panel.querySelectorAll('[data-tab]');
  let tab = 'props';
  let pending = null;

  const WIDTH_KEY = 'fl4.inspectorWidth';
  function applyWidth(px) {
    const clamped = Math.max(280, Math.min(420, Math.round(px)));
    panel.style.width = `${clamped}px`;
    panel.style.setProperty('--fl-inspector-w', `${clamped}px`);
    try { localStorage.setItem(WIDTH_KEY, String(clamped)); } catch {}
  }
  try {
    const savedW = Number(localStorage.getItem(WIDTH_KEY));
    if (Number.isFinite(savedW) && savedW >= 280 && savedW <= 420) applyWidth(savedW);
  } catch {}
  if (resizer) {
    let resizing = false;
    resizer.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      resizing = true;
      resizer.setPointerCapture(e.pointerId);
    });
    resizer.addEventListener('pointermove', (e) => {
      if (!resizing) return;
      const newW = window.innerWidth - e.clientX;
      applyWidth(newW);
    });
    resizer.addEventListener('pointerup', () => { resizing = false; });
  }

  if (hotzone) hotzone.hidden = true;

  function setCollapsed(collapsed) {
    panel.dataset.collapsed = collapsed ? 'true' : 'false';
    document.body.classList.toggle('inspector-collapsed', collapsed);
    if (hotzone) hotzone.hidden = !collapsed;
    if (collapseBtn) {
      collapseBtn.textContent = collapsed ? '‹' : '›';
      collapseBtn.title = collapsed ? '展开属性栏' : '折叠属性栏';
    }
  }

  function isCollapsed() {
    return panel.dataset.collapsed === 'true';
  }

  function toggle(force) {
    setCollapsed(typeof force === 'boolean' ? force : !isCollapsed());
  }

  function selectedNodes() {
    return [...store.selection].map((id) => store.nodeById(id)).filter(Boolean);
  }

  function activeEdge() {
    return store.activeEdge ? store.project.canvas.edges[store.activeEdge] || null : null;
  }

  function cancelPending() {
    if (!pending) return;
    if (pending.timer) clearTimeout(pending.timer);
    pending = null;
  }

  function commitPending() {
    if (!pending) return;
    const before = pending.before;
    if (pending.timer) clearTimeout(pending.timer);
    pending = null;
    if (store.commitFrom(before)) store.emit('inspect-commit');
  }

  function apply(mutator, immediate = false) {
    if (!pending) pending = { before: store.snapshot(), timer: null };
    mutator();
    store.emit('inspect-edit');
    if (pending.timer) clearTimeout(pending.timer);
    if (immediate) {
      commitPending();
    } else {
      pending.timer = setTimeout(commitPending, 300);
    }
  }

  function eachSelected(fn) {
    for (const node of selectedNodes()) fn(node);
  }

  function applyField(field, input, immediate) {
    const value = input.type === 'checkbox' ? input.checked : input.value;
    if (field === 'project-name') {
      apply(() => {
        store.project.name = String(value).slice(0, 80) || '未命名项目';
      }, immediate);
      if (dom.projectName) dom.projectName.textContent = store.project.name;
      return;
    }
    if (field === 'edge-kind') {
      const edge = activeEdge();
      if (!edge) return;
      apply(() => {
        edge.kind = String(value);
      }, immediate);
      return;
    }
    if (field === 'title') {
      apply(() => {
        eachSelected((node) => {
          node.title = String(value).slice(0, 80) || TYPE_LABEL[node.kind] || node.kind;
        });
      }, immediate);
      return;
    }
    if (field === 'x' || field === 'y') {
      const n = num(value, null);
      if (n === null || Math.abs(n) > MAX_NODES) {
        input.classList.add('invalid');
        return;
      }
      input.classList.remove('invalid');
      apply(() => {
        eachSelected((node) => {
          node[field] = Math.max(-MAX_NODES, Math.min(MAX_NODES, Math.round(n)));
        });
      }, immediate);
      return;
    }
    if (field === 'w' || field === 'h') {
      const n = num(value, null);
      if (n === null) return;
      const min = field === 'w' ? MIN_W : MIN_H;
      apply(() => {
        eachSelected((node) => {
          node[field] = Math.max(min, Math.min(MAX_SIZE, Math.round(n)));
        });
      }, immediate);
      return;
    }
    if (field === 'z') {
      const n = num(value, null);
      if (n === null) return;
      apply(() => {
        eachSelected((node) => {
          node.z = Math.round(n);
        });
      }, immediate);
      return;
    }
    if (field === 'locked') {
      apply(() => {
        eachSelected((node) => {
          node.locked = Boolean(value);
        });
      }, true);
      return;
    }
    if (field === 'tags') {
      const tags = String(value)
        .split(/[,，、\s]+/)
        .map((t) => t.trim().slice(0, 12))
        .filter(Boolean)
        .filter((t, i, arr) => arr.indexOf(t) === i)
        .slice(0, 8);
      apply(() => {
        eachSelected((node) => {
          node.tags = tags;
        });
      }, immediate);
      return;
    }
    const numeric = {
      'text-size': [12, 96],
      opacity: [0, 100],
      volume: [0, 100],
      'fade-in': [0, 10],
      'fade-out': [0, 10],
    };
    if (numeric[field]) {
      const n = num(value, null);
      if (n === null) return;
      const [min, max] = numeric[field];
      apply(() => {
        eachSelected((node) => {
          if (field === 'text-size') node.fontSize = Math.max(min, Math.min(max, Math.round(n)));
          else if (field === 'fade-in') node.fadeIn = Math.max(min, Math.min(max, n));
          else if (field === 'fade-out') node.fadeOut = Math.max(min, Math.min(max, n));
          else node[field] = Math.max(min, Math.min(max, Math.round(n)));
        });
      }, immediate);
      return;
    }
    if (field === 'text-body' || field === 'align' || field === 'fit' || field === 'loop' || field === 'muted') {
      apply(() => {
        eachSelected((node) => {
          if (field === 'text-body') node.text = String(value);
          else if (field === 'align') node.align = String(value);
          else if (field === 'fit') node.fit = String(value);
          else if (field === 'loop') node.loop = Boolean(value);
          else if (field === 'muted') node.muted = Boolean(value);
        });
      }, immediate);
    }
  }

  function common(nodes, getter) {
    if (!nodes.length) return { value: '', mixed: false };
    const first = getter(nodes[0]);
    const mixed = nodes.some((node) => getter(node) !== first);
    return { value: mixed ? '' : first, mixed };
  }

  function numField(label, field, value, mixed, attrs = '') {
    const placeholder = mixed ? 'placeholder="混合"' : '';
    return `<div class="field"><label>${esc(label)}</label><input type="number" data-field="${field}" value="${mixed ? '' : esc(value)}" ${placeholder} ${attrs} /></div>`;
  }

  function renderProject() {
    const project = store.project;
    const tasks = Object.values(project.tasks || {});
    const running = tasks.filter((t) => t && (t.status === 'running' || t.status === 'queued')).length;
    const blocked = tasks.filter((t) => t && (t.status === 'blocked' || t.status === 'failed')).length;
    const saved = store.savedAt
      ? `${String(store.savedAt.getHours()).padStart(2, '0')}:${String(store.savedAt.getMinutes()).padStart(2, '0')}`
      : '—';
    const assets = Object.keys(project.assets || {}).length;
    const shots = Object.keys(project.story?.shots || {}).length;
    return `
      <div class="group-title">项目概览</div>
      <div class="field"><label>项目名</label><input type="text" data-field="project-name" value="${esc(project.name)}" maxlength="80" /></div>
      <div class="field"><span class="label">当前修订</span><span class="readonly">revision ${store.head}${store.isNew ? '（新项目）' : ''}</span></div>
      <div class="field"><span class="label">画布</span><span class="readonly">${store.nodes.length} 节点 · ${store.edges.length} 连线 · ${store.groups.length} 分组</span></div>
      <div class="field"><span class="label">素材</span><span class="readonly">${assets} 个 · 镜头 ${shots} 个</span></div>
      <div class="field"><span class="label">最近保存</span><span class="readonly">${saved}</span></div>
      <div class="field"><span class="label">AI 任务</span><span class="readonly">${tasks.length} 个 · 进行中 ${running} · 阻塞 ${blocked}</span></div>
      <div class="btn-row">
        <button type="button" data-quick="import-media">导入素材</button>
        <button type="button" data-quick="add-text">新建文字</button>
      </div>
    `;
  }

  function renderEdge(edge) {
    const from = store.nodeById(edge.from);
    const to = store.nodeById(edge.to);
    const kind = edge.kind && EDGE_KINDS.includes(edge.kind) ? edge.kind : '';
    return `
      <div class="group-title">连线</div>
      <div class="edge-card">
        <strong>${esc(nodeTitle(from))}</strong> → <strong>${esc(nodeTitle(to))}</strong><br />
        ${esc(edge.from)} → ${esc(edge.to)}
      </div>
      <div class="field" style="margin-top:12px"><label>类型</label>
        <select data-field="edge-kind">
          <option value=""${kind ? '' : ' selected'}>未指定</option>
          ${EDGE_KINDS.map((k) => `<option value="${esc(k)}"${k === kind ? ' selected' : ''}>${esc(k)}</option>`).join('')}
        </select>
      </div>
      <div class="btn-row"><button type="button" data-act="delete-edge" class="ghost">删除连线</button></div>
    `;
  }

  function renderNodes(nodes) {
    const single = nodes.length === 1 ? nodes[0] : null;
    const types = new Set(nodes.map((n) => n.kind));
    const title = common(nodes, (n) => n.title || '');
    const x = common(nodes, (n) => n.x);
    const y = common(nodes, (n) => n.y);
    const w = common(nodes, (n) => n.w);
    const h = common(nodes, (n) => n.h);
    const z = common(nodes, (n) => n.z || 1);
    const locked = common(nodes, (n) => Boolean(n.locked));
    const tags = common(nodes, (n) => (Array.isArray(n.tags) ? n.tags.join(', ') : ''));
    const group = single && single.groupId ? store.groupById(single.groupId) : null;
    let html = '';
    if (nodes.length > 1) {
      html += `<div class="group-title">已选 ${nodes.length} 项（${types.size} 类）</div>`;
    } else {
      html += `<div class="group-title">${esc(TYPE_LABEL[single.kind] || single.kind)} · ${esc(single.id)}</div>`;
    }
    html += `<div class="field"><label>名称</label><input type="text" data-field="title" value="${title.mixed ? '' : esc(title.value)}" ${title.mixed ? 'placeholder="混合"' : ''} maxlength="80" /></div>`;
    html += `<div class="field-row">${numField('X', 'x', x.value, x.mixed)}${numField('Y', 'y', y.value, y.mixed)}</div>`;
    html += `<div class="field-row">${numField('宽 W', 'w', w.value, w.mixed)}${numField('高 H', 'h', h.value, h.mixed)}</div>`;
    html += `<div class="field-row">${numField('层级 Z', 'z', z.value, z.mixed)}<div class="field"><label>锁定</label><input type="checkbox" data-field="locked" ${locked.mixed ? '' : locked.value ? 'checked' : ''} /></div></div>`;
    html += `<div class="field"><span class="label">分组</span><span class="readonly">${group ? esc(group.title) : single ? '未分组' : '多选'}</span></div>`;
    if (group && single) {
      html += `<div class="btn-row"><button type="button" data-act="ungroup">移出分组</button></div>`;
    }
    html += `<div class="field"><label>标签</label><input type="text" data-field="tags" value="${tags.mixed ? '' : esc(tags.value)}" placeholder="逗号分隔，最多 8 个" /></div>`;

    if (single) {
      if (single.kind === 'text' || single.kind === 'note') {
        html += `<div class="group-title">文字</div>`;
        html += `<div class="field"><label>正文</label><textarea data-field="text-body" maxlength="5000">${esc(single.text || '')}</textarea></div>`;
        html += `<div class="field"><label>字号</label><input type="number" data-field="text-size" min="12" max="96" value="${esc(single.fontSize || 14)}" /><span class="suffix">px</span></div>`;
        html += `<div class="field"><label>对齐</label><select data-field="align">
          ${['left', 'center', 'right'].map((a) => `<option value="${a}"${(single.align || 'left') === a ? ' selected' : ''}>${a === 'left' ? '左' : a === 'center' ? '中' : '右'}</option>`).join('')}
        </select></div>`;
      } else if (single.kind === 'image') {
        const asset = single.assetId ? store.project.assets[single.assetId] : null;
        html += `<div class="group-title">图片</div>`;
        html += `<div class="field"><span class="label">素材</span><span class="readonly">${asset ? esc(asset.name) : '未绑定'}</span></div>`;
        html += `<div class="field"><label>适配</label><select data-field="fit">
          ${['contain', 'cover', 'fill'].map((f) => `<option value="${f}"${(single.fit || 'contain') === f ? ' selected' : ''}>${f === 'contain' ? '等比' : f === 'cover' ? '填充' : '拉伸'}</option>`).join('')}
        </select></div>`;
        html += `<div class="field"><label>透明度</label><input type="range" data-field="opacity" min="0" max="100" value="${esc(single.opacity ?? 100)}" /><span class="suffix">${esc(single.opacity ?? 100)}%</span></div>`;
      } else if (single.kind === 'video') {
        const asset = single.assetId ? store.project.assets[single.assetId] : null;
        html += `<div class="group-title">视频</div>`;
        html += `<div class="field"><span class="label">素材</span><span class="readonly">${asset ? esc(asset.name) : '未绑定'}</span></div>`;
        html += `<div class="field"><label>循环</label><input type="checkbox" data-field="loop" ${single.loop ? 'checked' : ''} /></div>`;
        html += `<div class="field"><label>静音</label><input type="checkbox" data-field="muted" ${single.muted ? 'checked' : ''} /></div>`;
        html += `<div class="field"><label>音量</label><input type="range" data-field="volume" min="0" max="100" value="${esc(single.volume ?? 100)}" /><span class="suffix">${esc(single.volume ?? 100)}%</span></div>`;
      } else if (single.kind === 'audio') {
        const asset = single.assetId ? store.project.assets[single.assetId] : null;
        html += `<div class="group-title">音频</div>`;
        html += `<div class="field"><span class="label">素材</span><span class="readonly">${asset ? esc(asset.name) : '未绑定'}</span></div>`;
        html += `<div class="field"><label>音量</label><input type="range" data-field="volume" min="0" max="100" value="${esc(single.volume ?? 100)}" /><span class="suffix">${esc(single.volume ?? 100)}%</span></div>`;
        html += `<div class="field-row"><div class="field"><label>淡入</label><input type="number" data-field="fade-in" min="0" max="10" step="0.1" value="${esc(single.fadeIn ?? 0)}" /></div><div class="field"><label>淡出</label><input type="number" data-field="fade-out" min="0" max="10" step="0.1" value="${esc(single.fadeOut ?? 0)}" /></div></div>`;
      } else if (single.entityId) {
        html += `<div class="group-title">关联</div><div class="field"><span class="label">对象</span><span class="readonly">${esc(single.entityId)}</span></div>`;
      }
    }
    return html;
  }

  function renderData() {
    const payload = activeEdge()
      ? activeEdge()
      : selectedNodes().length === 1
        ? selectedNodes()[0]
        : { project: store.project.name, revision: store.head, canvas: store.project.canvas };
    return `<pre class="json-view">${esc(JSON.stringify(payload, null, 2))}</pre>`;
  }

  function render(reason = '') {
    if (!store.project) return;
    if (panel.contains(document.activeElement) && !['select', 'select-edge', 'load', 'load-project', 'import', 'undo', 'redo', 'delete'].includes(reason)) {
      return;
    }
    const nodes = selectedNodes();
    const edge = activeEdge();
    if (edge) {
      typeLabel.textContent = '连线';
      nameLabel.textContent = `${nodeTitle(store.nodeById(edge.from))} → ${nodeTitle(store.nodeById(edge.to))}`;
    } else if (nodes.length > 1) {
      typeLabel.textContent = '多选';
      nameLabel.textContent = `${nodes.length} 项`;
    } else if (nodes.length === 1) {
      typeLabel.textContent = TYPE_LABEL[nodes[0].kind] || nodes[0].kind;
      nameLabel.textContent = nodeTitle(nodes[0]);
    } else {
      typeLabel.textContent = '项目';
      nameLabel.textContent = store.project.name || '项目概览';
    }
    if (tab === 'data') body.innerHTML = renderData();
    else if (edge) body.innerHTML = renderEdge(edge);
    else if (nodes.length) body.innerHTML = renderNodes(nodes);
    else body.innerHTML = renderProject();
  }

  tabs.forEach((button) => {
    button.addEventListener('click', () => {
      if (button.disabled) return;
      tab = button.dataset.tab;
      tabs.forEach((b) => b.classList.toggle('active', b === button));
      render('tab');
    });
  });

  if (collapseBtn) collapseBtn.addEventListener('click', () => toggle());
  if (hotzone) hotzone.addEventListener('click', () => toggle(false));

  body.addEventListener('input', (event) => {
    const input = event.target.closest('[data-field]');
    if (!input) return;
    const immediate = input.type === 'range' || input.type === 'checkbox' || input.tagName === 'SELECT';
    applyField(input.dataset.field, input, immediate);
    if (input.type === 'range') {
      const suffix = input.parentElement.querySelector('.suffix');
      if (suffix) suffix.textContent = `${input.value}%`;
    }
    if (dom.projectName && input.dataset.field === 'project-name') {
      dom.projectName.textContent = store.project.name || '未命名项目';
    }
  });

  body.addEventListener('change', (event) => {
    const input = event.target.closest('[data-field]');
    if (!input) return;
    if (input.tagName === 'SELECT' || input.type === 'checkbox' || input.type === 'range') {
      applyField(input.dataset.field, input, true);
    } else {
      commitPending();
    }
  });

  body.addEventListener('blur', commitPending, true);

  body.addEventListener('click', (event) => {
    const act = event.target.closest('[data-act]');
    if (act) {
      if (act.dataset.act === 'ungroup') {
        const groupId = selectedNodes()[0]?.groupId;
        if (groupId) store.ungroupGroupId(groupId);
        render('select');
      } else if (act.dataset.act === 'delete-edge') {
        store.deleteSelected();
        render('delete');
      }
      return;
    }
    const quick = event.target.closest('[data-quick]');
    if (quick && onQuickAction) onQuickAction(quick.dataset.quick);
  });

  const resetBtn = dom.inspectorReset;
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      cancelPending();
      render('reset');
    });
  }

  return { render, toggle, isCollapsed, commitPending, setCollapsed };
}
