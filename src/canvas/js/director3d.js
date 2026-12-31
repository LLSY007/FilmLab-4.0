// FilmLab 4.0｜src/canvas/js/director3d.js
// 嵌入式 3D 导演台视口（零外部 CDN，纯本地 Canvas 3D 透视投影 + osc-blender-bridge/v1 同步）

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function createDirector3d(store, dom, { host, toast } = {}) {
  const overlay = dom.director3dOverlay;
  const canvas = dom.director3dCanvas;
  const camListEl = dom.director3dCameras;
  const statusEl = dom.director3dStatus;
  const lensInput = dom.director3dLens;
  const lensValEl = dom.director3dLensVal;
  const frameInput = dom.director3dFrame;
  const frameValEl = dom.director3dFrameVal;
  const syncBtn = dom.director3dSyncBlender;
  const renderPrevizBtn = dom.director3dRenderPreviz;
  const previzPreviewEl = dom.director3dPrevizPreview;
  const openBtn = dom.btnDirector3d;

  let scene = null;
  let activeCamIdx = 0;
  let yaw = 0.65;
  let pitch = 0.42;
  let dist = 10.5;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let frame = 1;

  function project(p, w, h) {
    const cx = Math.cos(yaw), sx = Math.sin(yaw);
    const cy = Math.cos(pitch), sy = Math.sin(pitch);
    const x1 = p[0] * cx - p[2] * sx;
    const z1 = p[0] * sx + p[2] * cx;
    const y2 = p[1] * cy - z1 * sy;
    const z2 = p[1] * sy + z1 * cy + dist;
    const f = Math.min(w, h) * 0.92;
    const denom = Math.max(0.2, z2);
    return [w / 2 + (x1 * f) / denom, h / 2 - (y2 * f) / denom, z2];
  }

  function interpCam(cam) {
    const kfs = cam.keyframes || [];
    if (kfs.length < 2) return { position: cam.position, target: cam.target, lensMm: cam.lensMm || 35 };
    const t = Math.max(0, Math.min(1, (frame - 1) / Math.max(1, (scene?.frameRange?.[1] || 48) - 1)));
    const a = kfs[0], b = kfs[kfs.length - 1];
    return {
      position: [0, 1, 2].map((i) => a.position[i] + (b.position[i] - a.position[i]) * t),
      target: [0, 1, 2].map((i) => a.target[i] + (b.target[i] - a.target[i]) * t),
      lensMm: cam.lensMm || a.lensMm || 35,
    };
  }

  function draw() {
    if (!canvas || !scene) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0f131b';
    ctx.fillRect(0, 0, w, h);

    // 地面网格（±6m）
    ctx.lineWidth = 1;
    for (let i = -6; i <= 6; i += 1) {
      ctx.strokeStyle = i === 0 ? 'rgba(106,169,255,0.45)' : 'rgba(255,255,255,0.08)';
      const a = project([i, 0, -6], w, h);
      const b = project([i, 0, 6], w, h);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();

      const c = project([-6, 0, i], w, h);
      const d = project([6, 0, i], w, h);
      ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke();
    }

    // 绘制角色走位柱体
    for (const actor of scene.actors || []) {
      const base = project([actor.position[0], 0, actor.position[2]], w, h);
      const head = project([actor.position[0], actor.heightM || 1.7, actor.position[2]], w, h);
      ctx.strokeStyle = actor.color || '#6aa9ff';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(head[0], head[1]); ctx.stroke();
      ctx.fillStyle = actor.color || '#6aa9ff';
      ctx.beginPath(); ctx.arc(head[0], head[1] - 4, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e6edf7';
      ctx.font = '12px sans-serif';
      ctx.fillText(actor.name || actor.id, head[0] + 10, head[1]);
    }

    // 绘制机位与视锥体
    (scene.cameras || []).forEach((cam, idx) => {
      const cur = interpCam(cam);
      const pos2d = project(cur.position, w, h);
      const tgt2d = project(cur.target, w, h);
      const isActive = idx === activeCamIdx;

      ctx.strokeStyle = isActive ? '#f5b851' : 'rgba(130,210,255,0.55)';
      ctx.lineWidth = isActive ? 2.2 : 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(pos2d[0], pos2d[1]); ctx.lineTo(tgt2d[0], tgt2d[1]); ctx.stroke();
      ctx.setLineDash([]);

      // 视锥体示意
      const spread = Math.max(0.25, 35 / Math.max(18, cur.lensMm)) * 0.7;
      const mid = [0, 1, 2].map((i) => cur.position[i] + (cur.target[i] - cur.position[i]) * 0.35);
      const corners = [
        project([mid[0] - spread, mid[1] + spread * 0.6, mid[2]], w, h),
        project([mid[0] + spread, mid[1] + spread * 0.6, mid[2]], w, h),
        project([mid[0] + spread, mid[1] - spread * 0.6, mid[2]], w, h),
        project([mid[0] - spread, mid[1] - spread * 0.6, mid[2]], w, h),
      ];
      ctx.strokeStyle = isActive ? 'rgba(245,184,81,0.85)' : 'rgba(130,210,255,0.45)';
      ctx.lineWidth = 1.2;
      for (const c of corners) {
        ctx.beginPath(); ctx.moveTo(pos2d[0], pos2d[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(corners[0][0], corners[0][1]);
      corners.slice(1).forEach((c) => ctx.lineTo(c[0], c[1]));
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = isActive ? '#f5b851' : '#82d2ff';
      ctx.beginPath(); ctx.arc(pos2d[0], pos2d[1], isActive ? 7 : 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(`${cam.camId} (${cur.lensMm}mm)`, pos2d[0] + 10, pos2d[1] - 4);
    });
  }

  function renderCameraList() {
    if (!camListEl || !scene) return;
    camListEl.innerHTML = (scene.cameras || [])
      .map(
        (cam, idx) => `<button type="button" class="d3-cam-item${idx === activeCamIdx ? ' active' : ''}" data-cam-idx="${idx}">
          <strong>${esc(cam.name)}</strong>
          <span>${esc(cam.camId)} · ${cam.lensMm}mm</span>
        </button>`
      )
      .join('');
    const active = scene.cameras?.[activeCamIdx];
    if (active && lensInput) {
      lensInput.value = String(active.lensMm || 35);
      if (lensValEl) lensValEl.textContent = `${active.lensMm || 35}mm`;
    }
  }

  async function open() {
    if (!overlay) return;
    overlay.hidden = false;
    if (statusEl) statusEl.textContent = '正在加载 osc-blender-bridge/v1 场景…';
    try {
      scene = await host.getDirector3dScene();
      activeCamIdx = 0;
      frame = 1;
      if (frameInput) frameInput.value = '1';
      if (frameValEl) frameValEl.textContent = '第 1 / 48 帧';
      renderCameraList();
      draw();
      if (statusEl) statusEl.textContent = `已加载 ${scene.cameras.length} 个机位 · ${scene.actors.length} 个角色（拖拽旋转视角，滚轮缩放）`;
    } catch (err) {
      if (statusEl) statusEl.textContent = `加载失败：${err.message || err}`;
    }
  }

  function close() {
    if (overlay) overlay.hidden = true;
  }

  if (openBtn) openBtn.addEventListener('click', () => void open());

  if (camListEl) {
    camListEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cam-idx]');
      if (!btn || !scene) return;
      activeCamIdx = Number(btn.dataset.camIdx);
      renderCameraList();
      draw();
    });
  }

  if (lensInput) {
    lensInput.addEventListener('input', () => {
      const active = scene?.cameras?.[activeCamIdx];
      if (!active) return;
      active.lensMm = Number(lensInput.value);
      if (lensValEl) lensValEl.textContent = `${active.lensMm}mm`;
      renderCameraList();
      draw();
    });
  }

  if (frameInput) {
    frameInput.addEventListener('input', () => {
      frame = Number(frameInput.value);
      if (frameValEl) frameValEl.textContent = `第 ${frame} / ${scene?.frameRange?.[1] || 48} 帧`;
      draw();
    });
  }

  if (canvas) {
    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      yaw += (e.clientX - lastX) * 0.01;
      pitch = Math.max(-0.2, Math.min(1.35, pitch + (e.clientY - lastY) * 0.01));
      lastX = e.clientX;
      lastY = e.clientY;
      draw();
    });
    canvas.addEventListener('pointerup', () => { dragging = false; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      dist = Math.max(4, Math.min(24, dist + e.deltaY * 0.01));
      draw();
    }, { passive: false });
  }

  if (syncBtn) {
    syncBtn.addEventListener('click', async () => {
      if (!scene) return;
      syncBtn.disabled = true;
      if (statusEl) statusEl.textContent = '正在导出 osc-blender-bridge/v1 并检测本机 Blender…';
      try {
        const res = await host.syncDirector3dBlender(scene);
        const bl = res.blender?.available ? `本机 Blender 已就绪（${res.blender.version || '已检测'}）` : '未检测到 Blender（已导出标准桥接 JSON）';
        if (statusEl) statusEl.innerHTML = `✅ 已导出 <code>${esc(res.exportPath)}</code>（${res.cameraCount} 机位）· ${esc(bl)} · <a href="${esc(res.downloadUrl)}" target="_blank">下载 JSON</a>`;
        if (toast) toast(`3D 导演台桥接已导出：${res.exportPath}`);
      } catch (err) {
        if (statusEl) statusEl.textContent = `同步失败：${err.message || err}`;
      } finally {
        syncBtn.disabled = false;
      }
    });
  }

  if (renderPrevizBtn) {
    renderPrevizBtn.addEventListener('click', async () => {
      if (!scene) return;
      renderPrevizBtn.disabled = true;
      if (statusEl) statusEl.textContent = '⏳ 正在后台调用本机 Blender 5.2.1 渲染首尾帧预演图…';
      try {
        const res = await host.renderDirector3dPreviz(scene, activeCamIdx);
        if (previzPreviewEl) {
          previzPreviewEl.hidden = false;
          previzPreviewEl.innerHTML = `
            <div class="d3-previz-row">
              <figure><img src="${esc(res.firstFrame.previewUrl)}" alt="首帧" /><figcaption>首帧 (${esc(res.camId)})</figcaption></figure>
              <figure><img src="${esc(res.lastFrame.previewUrl)}" alt="尾帧" /><figcaption>尾帧 (${esc(res.camId)})</figcaption></figure>
            </div>
          `;
        }
        // 自动将首尾帧作为真实图片节点回传画布并保存
        if (store.project) {
          const before = store.snapshot();
          store.project.assets = store.project.assets || {};
          store.project.assets[res.firstFrame.asset.id] = res.firstFrame.asset;
          store.project.assets[res.lastFrame.asset.id] = res.lastFrame.asset;
          const pos1 = store.arrangeNewNodePosition();
          const n1 = store.addNode('image', pos1.x, pos1.y, {
            title: `${res.camName} · 首帧预演`,
            assetId: res.firstFrame.asset.id,
            w: 280,
            h: 180,
          });
          store.addNode('image', pos1.x + 310, pos1.y, {
            title: `${res.camName} · 尾帧预演`,
            assetId: res.lastFrame.asset.id,
            w: 280,
            h: 180,
          });
          store.select([n1.id]);
          store.commitFrom(before);
          void store.saveNow();
        }
        if (statusEl) statusEl.textContent = `✅ Blender 首尾帧渲染完成（${res.elapsedMs}ms），已自动回传画布并导入 media/！`;
        if (toast) toast(`Blender 首尾帧已回传画布（${res.elapsedMs}ms）`);
      } catch (err) {
        if (statusEl) statusEl.textContent = `❌ Blender 预演渲染失败：${err.message || err}`;
      } finally {
        renderPrevizBtn.disabled = false;
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlay && !overlay.hidden) close();
  });

  return { open, close };
}
