// FL4-05 §5 collapsible timeline. Tracks are derived from canvas media nodes;
// only project.timeline.{collapsed,fps} is written back, clips are read-only.

const MEDIA = new Set(['image', 'video', 'audio']);
const GAP = 0.5;
const BASE_PX_PER_SEC = 40;
const MIN_TOTAL = 5;
const SNAP_PX = 6;

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function createTimeline(store, dom) {
  const root = dom.timeline;
  const collapsedBar = dom.tlCollapsed;
  const expanded = dom.tlExpanded;
  const playButtons = [dom.tlPlay, dom.tlPlayExpanded].filter(Boolean);
  const timeLabels = [dom.tlTime, dom.tlTimeExpanded].filter(Boolean);
  const durationLabels = [dom.tlDuration, dom.tlTotalExpanded].filter(Boolean);
  const progress = dom.tlProgress;
  const progressFill = dom.tlProgressFill;
  const fpsLabel = dom.tlFps;
  const toggleBtn = dom.tlToggle;
  const collapseBtn = dom.tlCollapse;
  const headers = dom.tlHeaders;
  const scroll = dom.tlScroll;
  const ruler = dom.tlRuler;
  const tracksEl = dom.tlTracks;
  const emptyEl = dom.tlEmpty;
  const playheadEl = dom.tlPlayhead;
  const playheadLabel = dom.tlPlayheadLabel;
  const zoomInput = dom.tlZoom;
  const snapInput = dom.tlSnap;
  const prevFrame = dom.tlPrevFrame;
  const nextFrame = dom.tlNextFrame;

  let playhead = 0;
  let playing = false;
  let zoom = 1;
  let snap = true;
  let rafId = null;
  let lastTick = 0;
  let scheduled = null;
  let tracks = { video: [], audio: [], total: MIN_TOTAL };
  let scrubbing = false;
  let scrubMode = '';

  const fps = () => store.project?.timeline?.fps || 24;
  const pxPerSec = () => BASE_PX_PER_SEC * zoom;

  function timecode(seconds) {
    const total = Math.max(0, seconds || 0);
    const f = fps();
    const frames = Math.round(total * f);
    const ff = frames % f;
    const secs = Math.floor(frames / f);
    const ss = secs % 60;
    const mm = Math.floor(secs / 60) % 60;
    const hh = Math.floor(secs / 3600);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}:${String(ff).padStart(2, '0')}`;
  }

  function mediaNodes() {
    return store.nodes.filter((node) => MEDIA.has(node.kind));
  }

  function nodeDuration(node) {
    const rootEl = document.querySelector(`#node-layer .node[data-id="${CSS.escape(node.id)}"]`);
    const el = rootEl && rootEl.querySelector('video, audio');
    if (el && Number.isFinite(el.duration) && el.duration > 0) return el.duration;
    if (Number.isFinite(node.duration) && node.duration > 0) return node.duration;
    return node.kind === 'image' ? 3 : 4;
  }

  function buildTracks() {
    const nodes = mediaNodes().sort((a, b) => a.x - b.x || a.y - b.y);
    const video = [];
    const audio = [];
    let cursor = 0;
    for (const node of nodes) {
      if (node.kind === 'audio') continue;
      const duration = nodeDuration(node);
      video.push({ node, start: cursor, duration });
      cursor += duration + GAP;
    }
    cursor = 0;
    for (const node of nodes) {
      if (node.kind !== 'audio') continue;
      const duration = nodeDuration(node);
      audio.push({ node, start: cursor, duration });
      cursor += duration + GAP;
    }
    const end = Math.max(
      0,
      ...video.map((c) => c.start + c.duration),
      ...audio.map((c) => c.start + c.duration)
    );
    tracks = { video, audio, total: Math.max(MIN_TOTAL, Math.ceil(end + 1)) };
    if (playhead > tracks.total) playhead = tracks.total;
  }

  function clipHtml(clip) {
    const node = clip.node;
    const selected = store.selection.has(node.id);
    const thumb =
      node.kind === 'image' && node.assetId
        ? `<img src="${esc(store.mediaUrl(node.assetId))}" alt="" draggable="false" />`
        : '';
    return `<div class="tl-clip${node.kind === 'audio' ? ' audio' : ''}${selected ? ' selected' : ''}" data-id="${esc(node.id)}" title="${esc(node.title || node.kind)} · ${timecode(clip.duration)}" style="left:${clip.start * pxPerSec()}px;width:${Math.max(24, clip.duration * pxPerSec())}px">${thumb}<span class="clip-name">${esc(node.title || node.kind)}</span></div>`;
  }

  function renderRuler(width) {
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * pxPerSec() >= 44) || 120;
    const count = Math.ceil(tracks.total / step) + 1;
    let html = '';
    for (let i = 0; i < count; i += 1) {
      const t = i * step;
      html += `<div class="tl-tick" style="left:${t * pxPerSec()}px"><span>${timecode(t)}</span></div>`;
    }
    ruler.innerHTML = html;
    ruler.style.width = `${width}px`;
  }

  function renderTracks(width) {
    let headerHtml = '';
    let trackHtml = '';
    if (tracks.video.length) {
      headerHtml += `<div class="tl-track-head video"><span class="kind-bar"></span><strong>V1</strong><span>视频/图片</span><span class="track-count">${tracks.video.length}</span></div>`;
      trackHtml += `<div class="tl-track-row video">${tracks.video.map(clipHtml).join('')}</div>`;
    }
    if (tracks.audio.length) {
      headerHtml += `<div class="tl-track-head audio"><span class="kind-bar"></span><strong>A1</strong><span>音频</span><span class="track-count">${tracks.audio.length}</span></div>`;
      trackHtml += `<div class="tl-track-row audio">${tracks.audio.map(clipHtml).join('')}</div>`;
    }
    headers.innerHTML = headerHtml;
    tracksEl.innerHTML = trackHtml;
    tracksEl.style.width = `${width}px`;
    if (emptyEl) emptyEl.hidden = Boolean(tracks.video.length || tracks.audio.length);
  }

  function renderPlayhead() {
    const x = playhead * pxPerSec();
    if (playheadEl) playheadEl.style.left = `${x}px`;
    if (playheadLabel) playheadLabel.textContent = timecode(playhead);
    const text = timecode(playhead);
    for (const el of timeLabels) el.textContent = text;
    const ratio = tracks.total ? Math.min(1, playhead / tracks.total) : 0;
    if (progressFill) progressFill.style.width = `${ratio * 100}%`;
    if (progress) progress.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    for (const btn of playButtons) {
      btn.textContent = playing ? '❚❚' : '▶';
      btn.title = playing ? '暂停' : '播放';
    }
  }

  function refresh(reason = '') {
    if (!store.project) return;
    buildTracks();
    const width = Math.max(scroll.clientWidth || 0, tracks.total * pxPerSec());
    renderRuler(width);
    renderTracks(width);
    const duration = timecode(tracks.total);
    for (const el of durationLabels) el.textContent = duration;
    if (fpsLabel) fpsLabel.textContent = `${fps()} fps`;
    renderPlayhead();
    if (typeof syncTrimBar === 'function') syncTrimBar();
    void reason;
  }

  function scheduleRefresh(reason) {
    if (scheduled) return;
    scheduled = requestAnimationFrame(() => {
      scheduled = null;
      refresh(reason);
    });
  }

  function seekMedia(seconds) {
    for (const clip of [...tracks.video, ...tracks.audio]) {
      if (seconds < clip.start || seconds > clip.start + clip.duration) continue;
      const rootEl = document.querySelector(`#node-layer .node[data-id="${CSS.escape(clip.node.id)}"]`);
      const el = rootEl && rootEl.querySelector('video, audio');
      if (!el || !Number.isFinite(el.duration) || el.duration <= 0) continue;
      const local = Math.min(el.duration, Math.max(0, seconds - clip.start));
      try {
        el.currentTime = local;
      } catch {
        /* metadata may still be loading */
      }
    }
  }

  function setPlayhead(seconds, seek = true) {
    playhead = Math.max(0, Math.min(tracks.total, seconds));
    renderPlayhead();
    if (seek) seekMedia(playhead);
  }

  function stopPlayback() {
    playing = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    renderPlayhead();
  }

  function tick(now) {
    if (!playing) return;
    const delta = lastTick ? (now - lastTick) / 1000 : 0;
    lastTick = now;
    let next = playhead + delta;
    if (next >= tracks.total) {
      next = tracks.total;
      setPlayhead(next, true);
      stopPlayback();
      return;
    }
    setPlayhead(next, false);
    rafId = requestAnimationFrame(tick);
  }

  function togglePlay() {
    if (playing) {
      stopPlayback();
      return;
    }
    if (playhead >= tracks.total) playhead = 0;
    playing = true;
    lastTick = 0;
    rafId = requestAnimationFrame(tick);
    renderPlayhead();
  }

  function stepFrame(dir) {
    stopPlayback();
    setPlayhead(playhead + dir / fps(), true);
  }

  function applyCollapsed() {
    const collapsed = store.project?.timeline?.collapsed !== false;
    root.dataset.collapsed = collapsed ? 'true' : 'false';
    if (toggleBtn) toggleBtn.textContent = collapsed ? '展开' : '';
    if (collapseBtn) collapseBtn.textContent = '收起';
    scheduleRefresh('collapsed');
  }

  function setCollapsed(collapsed) {
    if (!store.project) return;
    store.setTimelineCollapsed(collapsed);
    applyCollapsed();
  }

  function scrubTo(clientX, rect, altKey = false) {
    let x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    if (snap && !altKey) {
      const candidates = [0];
      for (const c of [...tracks.video, ...tracks.audio]) {
        candidates.push(c.start * pxPerSec(), (c.start + c.duration) * pxPerSec());
      }
      for (const target of candidates) {
        if (Math.abs(x - target) <= SNAP_PX) {
          x = target;
          break;
        }
      }
    }
    setPlayhead(x / pxPerSec(), true);
  }

  function startScrub(event, rect, mode) {
    if (!store.project) return;
    event.preventDefault();
    scrubbing = true;
    scrubMode = mode;
    stopPlayback();
    scrubTo(event.clientX, rect, event.altKey);
  }

  if (progress) {
    progress.addEventListener('pointerdown', (event) => startScrub(event, progress.getBoundingClientRect(), 'progress'));
    progress.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        setPlayhead(playhead + (event.key === 'ArrowLeft' ? -1 : 1) / fps(), true);
      }
    });
  }

  if (ruler) {
    ruler.addEventListener('pointerdown', (event) => startScrub(event, ruler.getBoundingClientRect(), 'ruler'));
  }

  window.addEventListener('pointermove', (event) => {
    if (!scrubbing) return;
    if (scrubMode === 'ruler' && ruler) scrubTo(event.clientX, ruler.getBoundingClientRect(), event.altKey);
    else if (progress) scrubTo(event.clientX, progress.getBoundingClientRect(), event.altKey);
  });

  window.addEventListener('pointerup', () => {
    scrubbing = false;
  });

  // FL4-05 §8 全局 J / K / L 播放控制（输入框内不误触）
  let playbackRate = 1;
  document.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = (event.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || event.target?.isContentEditable) return;
    const key = event.key.toLowerCase();
    if (key === 'k') {
      event.preventDefault();
      stopPlayback();
    } else if (key === 'l') {
      event.preventDefault();
      playbackRate = 1;
      if (!playing) togglePlay();
    } else if (key === 'j') {
      event.preventDefault();
      stopPlayback();
      setPlayhead(Math.max(0, playhead - 1), true);
    }
  });

  // 片段入出点裁剪栏（编辑 node.meta.trimStartSec 与 node.duration 并联动 MP4 导出）
  const trimBar = dom.tlTrimBar;
  const trimName = dom.tlTrimName;
  const trimInInput = dom.tlTrimIn;
  const trimDurInput = dom.tlTrimDur;
  const trimApplyBtn = dom.tlTrimApply;
  let activeTrimNodeId = null;

  function syncTrimBar() {
    if (!trimBar) return;
    const selIds = [...store.selection];
    const node = selIds.length === 1 ? store.nodeById(selIds[0]) : null;
    if (!node || !MEDIA.has(node.kind)) {
      trimBar.hidden = true;
      activeTrimNodeId = null;
      return;
    }
    activeTrimNodeId = node.id;
    trimBar.hidden = false;
    if (trimName) trimName.textContent = `裁剪：${node.title || node.id}`;
    if (trimInInput) trimInInput.value = String(Number(node.meta?.trimStartSec || 0));
    if (trimDurInput) trimDurInput.value = String(Number(nodeDuration(node).toFixed(1)));
  }

  if (trimApplyBtn) {
    trimApplyBtn.addEventListener('click', () => {
      if (!activeTrimNodeId) return;
      const node = store.nodeById(activeTrimNodeId);
      if (!node) return;
      const inSec = Math.max(0, Number(trimInInput?.value || 0));
      const durSec = Math.max(0.5, Math.min(60, Number(trimDurInput?.value || 3)));
      const before = store.snapshot();
      node.meta = { ...(node.meta || {}), trimStartSec: inSec };
      node.duration = durSec;
      store.commitFrom(before);
      store.emit('timeline');
      scheduleRefresh('trim');
      void store.saveNow();
    });
  }

  // 音轨静音与音量控制 + 时间轴成片导出 MP4
  const audioMuteInput = dom.tlAudioMute;
  const audioVolInput = dom.tlAudioVol;
  const exportBtn = dom.tlExportMp4;
  const exportResultEl = dom.tlExportResult;

  function applyAudioMixer() {
    const muted = Boolean(audioMuteInput?.checked);
    const vol = Math.max(0, Math.min(1, Number(audioVolInput?.value ?? 80) / 100));
    for (const el of document.querySelectorAll('#node-layer audio, #node-layer video')) {
      el.muted = muted;
      el.volume = vol;
    }
  }
  if (audioMuteInput) audioMuteInput.addEventListener('change', applyAudioMixer);
  if (audioVolInput) audioVolInput.addEventListener('input', applyAudioMixer);

  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      if (!store.project) return;
      exportBtn.disabled = true;
      if (exportResultEl) {
        exportResultEl.hidden = false;
        exportResultEl.textContent = '⏳ 正在调用本地 FFmpeg 渲染多轨成片 MP4…';
      }
      try {
        const clips = tracks.video.map((c) => ({
          id: c.node.id,
          title: c.node.title || c.node.id,
          path: c.node.assetId ? store.project.assets?.[c.node.assetId]?.path : null,
          durationSec: c.duration,
          trimStartSec: Number(c.node.meta?.trimStartSec || 0),
        }));
        const vol = Math.max(0, Math.min(1.5, Number(audioVolInput?.value ?? 80) / 100));
        const muted = Boolean(audioMuteInput?.checked);
        const audioTracks = tracks.audio.map((c) => ({
          id: c.node.id,
          name: c.node.title || '音轨',
          path: c.node.assetId ? store.project.assets?.[c.node.assetId]?.path : null,
          volume: vol,
          muted,
          startSec: c.start,
        }));
        const res = await store.host.exportTimeline({
          project: store.project,
          clips,
          audioTracks,
          width: 1280,
          height: 720,
          fps: fps(),
        });
        if (exportResultEl) {
          exportResultEl.hidden = false;
          exportResultEl.innerHTML = `✅ 已导出 <strong>${esc(res.outputPath)}</strong>（${res.durationSec}s · ${(res.bytes / 1024).toFixed(1)} KB · ${res.clipCount} 片段 / ${res.audioTrackCount} 音轨） <a href="${esc(res.downloadUrl)}" target="_blank">下载 MP4</a> <video class="tl-export-preview" src="${esc(res.downloadUrl)}" controls muted></video>`;
        }
      } catch (err) {
        if (exportResultEl) {
          exportResultEl.hidden = false;
          exportResultEl.textContent = `❌ 导出失败：${err?.message || err}`;
        }
      } finally {
        exportBtn.disabled = false;
      }
    });
  }

  for (const btn of playButtons) btn.addEventListener('click', togglePlay);
  if (toggleBtn) toggleBtn.addEventListener('click', () => setCollapsed(false));
  if (collapseBtn) collapseBtn.addEventListener('click', () => setCollapsed(true));
  if (prevFrame) prevFrame.addEventListener('click', () => stepFrame(-1));
  if (nextFrame) nextFrame.addEventListener('click', () => stepFrame(1));

  if (zoomInput) {
    zoomInput.addEventListener('input', () => {
      zoom = Math.max(0.1, Math.min(4, Number(zoomInput.value) / 100 || 1));
      scheduleRefresh('zoom');
    });
  }

  if (snapInput) {
    snapInput.addEventListener('change', () => {
      snap = snapInput.checked;
    });
  }

  tracksEl.addEventListener('click', (event) => {
    const clip = event.target.closest('.tl-clip');
    if (!clip) return;
    store.select([clip.dataset.id]);
  });

  const stage = dom.stage;
  stage.addEventListener('loadedmetadata', () => scheduleRefresh('metadata'), true);
  stage.addEventListener('durationchange', () => scheduleRefresh('metadata'), true);

  const resize = new ResizeObserver(() => scheduleRefresh('resize'));
  resize.observe(scroll);

  store.on((reason) => {
    if (['load', 'load-project', 'import', 'add-node', 'delete', 'attach', 'attach-done', 'undo', 'redo', 'timeline', 'inspect-edit', 'inspect-commit', 'dragend', 'fit-media', 'select'].includes(reason)) {
      if (reason === 'load' || reason === 'load-project') {
        playhead = 0;
        stopPlayback();
        applyCollapsed();
      }
      scheduleRefresh(reason);
    }
  });

  applyCollapsed();
  scheduleRefresh('init');

  return {
    refresh,
    applyCollapsed,
    setCollapsed,
    togglePlay,
    setPlayhead,
    get playhead() {
      return playhead;
    },
    get total() {
      return tracks.total;
    },
    get playing() {
      return playing;
    },
    get zoom() {
      return zoom;
    },
    get snap() {
      return snap;
    },
  };
}
