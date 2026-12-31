// FilmLab 4.0｜src/canvas/js/workflow-panel.js
// AI 生成任务抽屉（接入 src/workflow/workflow.mjs：默认严格 Mock 演练零计费，Real 模式须显式授权）

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function createWorkflowPanel(store, dom, { host, toast, onFocusNode } = {}) {
  const panel = dom.workflowPanel;
  const openBtn = dom.btnWorkflow;
  const form = dom.workflowForm;
  const promptInput = dom.workflowPrompt;
  const modeSelect = dom.workflowMode;
  const providerSelect = dom.workflowProvider;
  const listEl = dom.workflowList;
  const msgEl = dom.workflowMsg;

  let tasks = [];

  async function loadProviders() {
    if (!providerSelect || typeof host.listWorkflowProviders !== 'function') return;
    try {
      const providers = await host.listWorkflowProviders();
      providerSelect.innerHTML = providers
        .map((p) => {
          const status = p.configured ? '已就绪' : `需配 ${p.envVar}`;
          return `<option value="${esc(p.id)}">${esc(p.name)}（${esc(status)}）</option>`;
        })
        .join('');
    } catch {
      // keep default mock option
    }
  }

  function render() {
    if (!listEl) return;
    if (!tasks.length) {
      listEl.innerHTML = '<p class="report-empty">暂无生成任务。默认使用 Mock 演练模式（不消耗任何付费额度）。</p>';
      return;
    }
    listEl.innerHTML = tasks
      .slice()
      .reverse()
      .map((t) => {
        const verdict = t.result?.frameCheck?.verdict || '—';
        const hasNode = t.nodeId && store.nodeById(t.nodeId);
        return `<div class="wf-card" data-state="${esc(t.state)}">
          <div class="wf-card-head">
            <strong>${esc(t.id)}</strong>
            <span class="wf-badge ${esc(t.state)}">${esc(t.state)}</span>
          </div>
          <div class="wf-meta">模式：${esc(t.mode)} · 返还：${esc(t.returnLevel)} · 质检：${esc(verdict)}</div>
          <div class="wf-actions">
            ${hasNode ? `<button type="button" class="ghost wf-focus" data-focus-node="${esc(t.nodeId)}">定位节点</button>` : `<span class="wf-muted">镜头：${esc(t.shotId)}</span>`}
          </div>
        </div>`;
      })
      .join('');
  }

  async function load() {
    try {
      tasks = await host.listWorkflowTasks();
      render();
    } catch (err) {
      if (msgEl) msgEl.textContent = `加载失败：${err.message || err}`;
    }
  }

  function open() {
    if (!panel) return;
    panel.hidden = false;
    void loadProviders();
    void load();
  }

  function close() {
    if (panel) panel.hidden = true;
  }

  if (openBtn) {
    openBtn.addEventListener('click', () => {
      if (panel?.hidden) open();
      else close();
    });
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const selectedId = [...store.selection][0] || null;
      const mode = modeSelect?.value || 'mock';
      const prompt = promptInput?.value?.trim() || '雨夜修表铺暖黄台灯，35mm 缓慢推镜';
      if (msgEl) msgEl.textContent = mode === 'mock' ? '正在执行 Mock 演练（零外部费用）…' : '正在校验真实生成授权门禁…';
      const res = await host.submitWorkflowTask({
        mode,
        provider: providerSelect?.value || 'mock',
        prompt,
        nodeId: selectedId || undefined,
        shotId: selectedId || `shot_${Date.now().toString(36)}`,
        version: Date.now(),
        durationSec: 5,
      });
      if (!res.ok) {
        if (msgEl) msgEl.textContent = `⛔ 已拦截（${res.status}）：${res.error || '未获授权禁止真实计费生成'}`;
        if (toast) toast(`生成门禁拦截：${res.error || '缺少授权'}`);
        return;
      }
      if (msgEl) msgEl.textContent = `✅ 任务 ${res.task.id} 完成（状态：${res.task.state}，模式：${res.task.mode}）`;
      await load();
    });
  }

  if (listEl) {
    listEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-focus-node]');
      if (!btn) return;
      const nodeId = btn.dataset.focusNode;
      if (onFocusNode) onFocusNode(nodeId);
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel && !panel.hidden) close();
  });

  return { open, close, load };
}
