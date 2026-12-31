// FL4-05 §6 read-only version comparison.
// The host only lists revision numbers, so previews use in-session history
// snapshots plus media assets. Nothing here writes the project.
import { boundsOf, nodeRect, nodeTitle } from './model.js';

const KIND_STROKE = {
  text: 'var(--canvas-kind-text)',
  note: 'var(--canvas-kind-text)',
  image: 'var(--canvas-kind-image)',
  video: 'var(--canvas-kind-video)',
  audio: 'var(--canvas-kind-audio)',
};

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function stamp(at) {
  if (!at) return '—';
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function miniCanvas(snapshot) {
  const nodes = Object.values(snapshot?.canvas?.nodes || {});
  const edgeCount = Object.keys(snapshot?.canvas?.edges || {}).length;
  if (!nodes.length) {
    return { html: '<div class="report-empty" style="padding:16px">空画布</div>', nodes: 0, edges: edgeCount };
  }
  const b = boundsOf(nodes);
  const fontSize = Math.max(7, Math.min(14, b.w / 38));
  const pad = Math.max(12, b.w * 0.02);
  const parts = nodes
    .slice(0, 400)
    .map((node) => {
      const r = nodeRect(node);
      const stroke = KIND_STROKE[node.kind] || 'var(--fl-border-strong)';
      return `<g><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${Math.min(8, r.w / 10)}" fill="var(--fl-bg-elevated)" stroke="${stroke}" stroke-width="${Math.max(1, b.w / 900)}" /><text x="${r.x + 6}" y="${r.y + fontSize + 4}" fill="var(--fl-text-secondary)" font-size="${fontSize}">${esc(nodeTitle(node).slice(0, 18))}</text></g>`;
    })
    .join('');
  return {
    html: `<svg class="cmp-mini" viewBox="${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}" preserveAspectRatio="xMidYMid meet">${parts}</svg>`,
    nodes: nodes.length,
    edges: edgeCount,
  };
}

function mediaPreview(entry, store) {
  const node = entry.node;
  const url = entry.url;
  if (!url) {
    return { html: `<div class="cmp-media"><span class="report-empty">素材文件不存在</span></div>`, meta: nodeTitle(node) };
  }
  let media = '';
  if (node.kind === 'image') media = `<img src="${esc(url)}" alt="${esc(nodeTitle(node))}" />`;
  else if (node.kind === 'video') media = `<video src="${esc(url)}" controls preload="metadata"></video>`;
  else media = `<audio src="${esc(url)}" controls preload="metadata"></audio>`;
  return {
    html: `<div class="cmp-media">${media}</div>`,
    meta: entry.asset ? `${entry.asset.name || nodeTitle(node)} · ${entry.asset.kind}` : nodeTitle(node),
  };
}

export function createVersions(store, dom, { host } = {}) {
  const drawer = dom.versionDrawer;
  const body = dom.versionDrawerBody;
  const compareBtn = dom.versionCompare;
  const hint = dom.versionSelectionHint;
  const overlay = dom.compareOverlay;
  const compareBody = dom.compareBody;
  const compareTitle = dom.compareTitle;
  const versionCount = dom.versionCount;

  let revisions = [];
  let revDetails = [];
  let entries = [];
  let selected = new Set();

  function setVersionCount() {
    if (versionCount) versionCount.textContent = String(store.head || 0);
  }

  function buildEntries() {
    const all = [...store.historyEntries(), ...store.mediaEntries()];
    entries = all;
    selected = new Set([...selected].filter((key) => all.some((entry) => entry.key === key)));
  }

  function rowHtml(entry, index) {
    const checked = selected.has(entry.key);
    const meta =
      entry.kind === 'media'
        ? `${entry.node.kind} · ${entry.asset ? entry.asset.name : '未绑定素材'}`
        : `${Object.keys(entry.snapshot?.canvas?.nodes || {}).length} 节点 · ${stamp(entry.at)}`;
    return `<label class="pick-row${checked ? ' checked' : ''}" data-row="${esc(entry.key)}">
      <input type="checkbox" data-key="${esc(entry.key)}" ${checked ? 'checked' : ''} ${!checked && selected.size >= 4 ? 'disabled' : ''} />
      <span class="pick-main"><span class="pick-name">${esc(entry.label)}</span><span class="pick-meta">${esc(meta)}</span></span>
      <span class="pick-index">${index + 1}</span>
    </label>`;
  }

  function renderDrawer(error = '') {
    buildEntries();
    const historyEntries = entries.filter((entry) => entry.kind !== 'media');
    const mediaEntries = entries.filter((entry) => entry.kind === 'media');
    const historyHtml = historyEntries.map((entry, i) => rowHtml(entry, i)).join('');
    const mediaHtml = mediaEntries.map((entry, i) => rowHtml(entry, historyEntries.length + i)).join('');
    const revHtml = revisions.length
      ? revisions
          .map((n) => {
            const det = revDetails.find((d) => d.revision === n);
            const isCur = n === store.head;
            const info = det && !det.corrupt ? `${det.nodeCount ?? 0} 节点 · ${stamp(det.savedAt)}` : '';
            return `<div class="rev-row${isCur ? ' current' : ''}">
              <span class="rev-chip${isCur ? ' current' : ''}">v${n}${isCur ? ' · 当前' : ''}</span>
              <span class="rev-meta">${esc(info)}</span>
              ${isCur ? '' : `<button type="button" class="ghost rev-restore-btn" data-restore-rev="${n}">回滚</button>`}
            </div>`;
          })
          .join('')
      : '<span class="report-empty">暂无已保存修订</span>';
    body.innerHTML = `
      <div class="drawer-section">
        <h3>已保存修订（支持回滚）</h3>
        <div class="rev-list">${revHtml}</div>
        <p class="drawer-note">回滚会把历史快照另存为新版本号，旧版本仍保留在列表中可再次回滚。</p>
      </div>
      <div class="drawer-section">
        <h3>会话历史 / 当前</h3>
        ${error ? `<p class="drawer-note">修订列表读取失败：${esc(error)}</p>` : ''}
        ${historyHtml || '<p class="report-empty">本次会话尚无历史快照</p>'}
      </div>
      <div class="drawer-section">
        <h3>媒体素材</h3>
        ${mediaHtml || '<p class="report-empty">画布中没有图片／视频／音频节点</p>'}
      </div>
    `;
    updateSelectionUi();
  }

  function updateSelectionUi() {
    const count = selected.size;
    if (compareBtn) compareBtn.disabled = count < 2 || count > 4;
    if (hint) {
      hint.textContent =
        count > 4
          ? `已选 ${count} 项：最多对比 4 项`
          : count === 0
            ? '选择 2–4 项进行并排对比'
            : `已选 ${count} 项（2–4 项可对比）`;
    }
    for (const row of body.querySelectorAll('.pick-row')) {
      const key = row.dataset.row;
      row.classList.toggle('checked', selected.has(key));
      const input = row.querySelector('input[data-key]');
      if (input) input.disabled = !selected.has(key) && selected.size >= 4;
    }
  }

  function openDrawer() {
    drawer.hidden = false;
    setVersionCount();
    body.innerHTML = '<p class="report-empty">正在读取修订列表…</p>';
    host
      .listRevisionDetails()
      .then((res) => {
        revisions = res.revisions;
        revDetails = res.details;
        renderDrawer();
      })
      .catch((err) => {
        revisions = [];
        revDetails = [];
        renderDrawer(err && err.message ? err.message : String(err));
      });
  }

  function closeDrawer() {
    drawer.hidden = true;
  }

  function closeCompare() {
    overlay.hidden = true;
    compareBody.innerHTML = '';
  }

  function openCompare(chosen) {
    const items = [...chosen];
    compareTitle.textContent = `对比 ${items.length} 个${items.some((e) => e.kind === 'media') ? '素材／版本' : '版本'}`;
    compareBody.style.gridTemplateColumns = `repeat(${items.length}, minmax(320px, 1fr))`;
    compareBody.innerHTML = items
      .map((entry, index) => {
        let preview;
        let meta;
        if (entry.kind === 'media') {
          const made = mediaPreview(entry, store);
          preview = made.html;
          meta = made.meta;
        } else {
          const made = miniCanvas(entry.snapshot);
          preview = made.html;
          meta = `${made.nodes} 节点 · ${made.edges} 连线`;
        }
        const tag = index === 0 ? '基准' : entry.kind === 'current' ? '当前' : '候选';
        return `<section class="cmp-col">
          <header class="cmp-head"><strong>${esc(entry.label)}</strong><span>${entry.kind === 'media' ? '媒体素材' : stamp(entry.at)}</span><span class="cmp-tag">${tag}</span></header>
          <div class="cmp-preview">${preview}</div>
          <footer class="cmp-foot">${esc(meta)}</footer>
        </section>`;
      })
      .join('');
    overlay.hidden = false;
    compareBody.scrollLeft = 0;
  }

  body.addEventListener('change', (event) => {
    const input = event.target.closest('input[data-key]');
    if (!input) return;
    const key = input.dataset.key;
    if (input.checked) {
      if (selected.size >= 4) {
        input.checked = false;
      } else {
        selected.add(key);
      }
    } else {
      selected.delete(key);
    }
    updateSelectionUi();
  });

  if (compareBtn) {
    compareBtn.addEventListener('click', () => {
      const chosen = selected
        .size
        ? entries.filter((entry) => selected.has(entry.key))
        : [];
      if (chosen.length < 2 || chosen.length > 4) return;
      openCompare(chosen);
    });
  }

  body.addEventListener('click', async (event) => {
    const restoreBtn = event.target.closest('[data-restore-rev]');
    if (!restoreBtn) return;
    const rev = Number(restoreBtn.dataset.restoreRev);
    if (!Number.isFinite(rev)) return;
    const ok = window.confirm(`确认将项目回滚到修订 v${rev}？\n回滚会生成新的修订号，当前及历史修订仍会保留在列表中。`);
    if (!ok) return;
    restoreBtn.disabled = true;
    try {
      const res = await host.restoreRevision(rev, store.head);
      if (res?.project) {
        if (typeof store.replaceFromHost === 'function') {
          store.replaceFromHost(res.project, res.head);
        } else {
          store.project = res.project;
          store.head = res.head;
          store.emit('load-project');
        }
      }
      openDrawer();
    } catch (err) {
      window.alert(`回滚失败：${err?.message || err}`);
      restoreBtn.disabled = false;
    }
  });

  if (compareBody) {
    let syncingMedia = false;
    compareBody.addEventListener('play', (e) => {
      if (syncingMedia || !dom.compareSyncPlay?.checked) return;
      const src = e.target;
      if (src.tagName !== 'VIDEO' && src.tagName !== 'AUDIO') return;
      syncingMedia = true;
      for (const el of compareBody.querySelectorAll('video, audio')) {
        if (el !== src) {
          try { el.currentTime = src.currentTime; void el.play(); } catch {}
        }
      }
      syncingMedia = false;
    }, true);
    compareBody.addEventListener('pause', (e) => {
      if (syncingMedia || !dom.compareSyncPlay?.checked) return;
      const src = e.target;
      if (src.tagName !== 'VIDEO' && src.tagName !== 'AUDIO') return;
      syncingMedia = true;
      for (const el of compareBody.querySelectorAll('video, audio')) {
        if (el !== src) el.pause();
      }
      syncingMedia = false;
    }, true);
    compareBody.addEventListener('wheel', (e) => {
      if (!dom.compareSyncZoom?.checked) return;
      const preview = e.target.closest('.cmp-preview');
      if (!preview) return;
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const cur = Number(compareBody.dataset.zoom || 1);
      const next = Math.max(0.5, Math.min(3, cur * (e.deltaY < 0 ? 1.1 : 0.9)));
      compareBody.dataset.zoom = String(next);
      for (const item of compareBody.querySelectorAll('.cmp-preview > *')) {
        item.style.transform = `scale(${next})`;
      }
    }, { passive: false });
  }

  for (const btn of document.querySelectorAll('[data-close]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.close;
      if (id === 'version-drawer') closeDrawer();
      else if (id === 'compare-overlay') closeCompare();
      else if (id === 'story-report' && dom.storyReport) dom.storyReport.hidden = true;
      else if (id === 'agents-panel' && dom.agentsPanel) dom.agentsPanel.hidden = true;
      else if (id === 'director3d-overlay' && dom.director3dOverlay) dom.director3dOverlay.hidden = true;
      else if (id === 'workflow-panel' && dom.workflowPanel) dom.workflowPanel.hidden = true;
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!overlay.hidden) {
      closeCompare();
      event.stopPropagation();
    } else if (!drawer.hidden) {
      closeDrawer();
      event.stopPropagation();
    }
  });

  store.on((reason) => {
    if (reason === 'save' || reason === 'load-project') setVersionCount();
  });
  setVersionCount();

  return {
    openDrawer,
    closeDrawer,
    openCompare,
    closeCompare,
    get selected() {
      return selected;
    },
    get entries() {
      return entries;
    },
  };
}
