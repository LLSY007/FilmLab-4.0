// FL4-05 §7 AI staff read-only overlay, fed by GET /api/agents/status.
import { AGENT_STATES } from '../../shared/enums.mjs';

const STATE_LABEL = {
  idle: '空闲',
  queued: '排队',
  running: '进行中',
  done: '完成',
  blocked: '阻塞',
  failed: '失败',
};

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function createAgents(store, dom, { host, onFocusNode } = {}) {
  const panel = dom.agentsPanel;
  const body = dom.agentsBody;
  const refreshBtn = dom.agentsRefresh;
  const alertDot = dom.agentsAlert;
  const openBtn = dom.btnAgents;
  let warned = false;
  let data = null;

  function normalize(state) {
    if (AGENT_STATES.includes(state)) return state;
    if (!warned) {
      console.warn(`未知 AI 员工状态「${state}」，按 idle 显示（FL4-05 §7.2）`);
      warned = true;
    }
    return 'idle';
  }

  function render() {
    if (!data) return;
    const agents = Array.isArray(data.agents) ? data.agents : [];
    const tasks = Object.entries(data.tasks || {}).map(([id, t]) => ({ id, ...(t || {}) }));
    const counts = {};
    for (const task of tasks) {
      const status = task && task.status ? task.status : 'unknown';
      counts[status] = (counts[status] || 0) + 1;
    }
    const blocked = tasks.filter((t) => t && (t.status === 'blocked' || t.status === 'failed')).length;
    const running = tasks.filter((t) => t && (t.status === 'running' || t.status === 'queued')).length;
    const rows = agents
      .map((agent) => {
        const state = normalize(agent.state);
        return `<div class="agent-row" data-agent="${esc(agent.id)}" data-state="${state}">
          <span class="agent-state ${state}"></span>
          <span class="agent-main"><span class="agent-name">${esc(agent.name)}</span><span class="agent-role">${esc(agent.role)}</span></span>
          <span class="agent-state-label">${STATE_LABEL[state]}</span>
        </div>`;
      })
      .join('');
    const taskCards = tasks
      .map((t) => {
        const nodeId = t.nodeId || t.targetNodeId || '';
        return `<div class="agent-task-card" data-status="${esc(t.status || 'idle')}">
          <span>${esc(t.title || t.id)}（${esc(t.status || 'idle')}）</span>
          ${nodeId ? `<button type="button" class="ghost agent-focus-btn" data-focus-node="${esc(nodeId)}">定位节点</button>` : ''}
        </div>`;
      })
      .join('');
    const taskLine = tasks.length
      ? `任务 ${tasks.length} 个 · 进行中 ${running} · 阻塞 ${blocked}${Object.keys(counts).length ? ` · ${Object.entries(counts).map(([k, v]) => `${esc(k)} ${v}`).join(' / ')}` : ''}`
      : '暂无 project.tasks 任务记录';
    body.innerHTML = `
      <p class="agents-summary">${data.readOnly ? '只读视图（不在 UI 派单，派单走 Pachat）' : '状态视图'}<br />${taskLine}</p>
      ${taskCards ? `<div class="agent-tasks-list">${taskCards}</div>` : ''}
      ${rows || '<p class="report-empty">宿主未返回 AI 员工列表</p>'}
    `;
    const hasAlert =
      agents.some((agent) => ['blocked', 'failed'].includes(normalize(agent.state))) || blocked > 0;
    if (alertDot) alertDot.hidden = !hasAlert;
    if (openBtn) openBtn.title = hasAlert ? 'AI 员工只读状态（有阻塞/失败）' : 'AI 员工只读状态';
  }

  body.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-focus-node]');
    if (!btn) return;
    if (onFocusNode) onFocusNode(btn.dataset.focusNode);
  });

  async function load() {
    body.innerHTML = '<p class="report-empty">正在读取 AI 员工状态…</p>';
    try {
      data = await host.getAgents();
      render();
    } catch (err) {
      data = null;
      body.innerHTML = `<p class="drawer-note">读取失败：${esc(err && err.message ? err.message : err)}</p>`;
      if (alertDot) alertDot.hidden = true;
    }
  }

  function open() {
    panel.hidden = false;
    void load();
  }

  function close() {
    panel.hidden = true;
  }

  if (refreshBtn) refreshBtn.addEventListener('click', () => void load());
  if (openBtn) {
    openBtn.addEventListener('click', () => {
      if (panel.hidden) open();
      else close();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.hidden) return;
    const otherOverlayOpen =
      (dom.compareOverlay && !dom.compareOverlay.hidden) ||
      (dom.versionDrawer && !dom.versionDrawer.hidden);
    if (otherOverlayOpen) return;
    close();
  });

  // Prime the alert dot without opening the panel.
  host
    .getAgents()
    .then((result) => {
      data = result;
      const agents = Array.isArray(result.agents) ? result.agents : [];
      const tasks = Object.values(result.tasks || {});
      const hasAlert =
        agents.some((agent) => ['blocked', 'failed'].includes(normalize(agent.state))) ||
        tasks.some((t) => t && (t.status === 'blocked' || t.status === 'failed'));
      if (alertDot) alertDot.hidden = !hasAlert;
    })
    .catch(() => {});

  return { open, close, load, get data() { return data; } };
}
