import { rectsIntersect, clamp, nodeRect } from './model.js';

export function bindInteractions(store, renderer, dom) {
  const { stage, marquee } = dom;
  let spaceDown = false;
  let drag = null;

  function stagePoint(event) {
    const rect = stage.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function screenToWorld(clientX, clientY) {
    const rect = stage.getBoundingClientRect();
    const vp = store.viewport;
    return {
      x: (clientX - rect.left - vp.x) / vp.zoom,
      y: (clientY - rect.top - vp.y) / vp.zoom,
    };
  }

  function startPan(event) {
    drag = {
      mode: 'pan',
      startX: event.clientX,
      startY: event.clientY,
      vp: { ...store.viewport },
    };
    stage.classList.add('panning');
  }

  function startDrag(event, ids) {
    const positions = new Map();
    for (const id of ids) {
      const node = store.nodeById(id);
      if (node && !node.locked) positions.set(id, { x: node.x, y: node.y });
    }
    if (!positions.size) return;
    drag = {
      mode: 'drag',
      before: store.snapshot(),
      startX: event.clientX,
      startY: event.clientY,
      positions,
      moved: false,
    };
  }

  function onPointerDown(event) {
    if (!store.project) return;
    stage.focus({ preventScroll: true });
    const target = event.target;
    if (event.button === 2) return;

    if (event.button === 1 || (event.button === 0 && spaceDown)) {
      event.preventDefault();
      startPan(event);
      return;
    }

    const outPort = target.closest && target.closest('.port.out');
    if (outPort && event.button === 0) {
      const nodeEl = outPort.closest('.node');
      if (nodeEl) {
        const fromNode = store.nodeById(nodeEl.dataset.id);
        drag = { mode: 'connect', fromId: nodeEl.dataset.id, fromNode };
        const world = screenToWorld(event.clientX, event.clientY);
        renderer.showTempEdge(fromNode, world.x, world.y);
        return;
      }
    }

    const groupHead = target.closest && target.closest('.group-head');
    if (groupHead && event.button === 0) {
      const groupEl = groupHead.closest('.group');
      if (groupEl) {
        const ids = store.groupMembers(groupEl.dataset.groupId).map((n) => n.id);
        if (ids.length) {
          store.select(ids);
          startDrag(event, ids);
          return;
        }
      }
    }

    const nodeEl = target.closest && target.closest('.node');
    const interactive = target.closest && target.closest('button, textarea, input, video, audio');
    if (nodeEl && !interactive && event.button === 0) {
      const id = nodeEl.dataset.id;
      if (event.shiftKey) {
        store.select([id], true);
      } else if (!store.selection.has(id)) {
        store.select([id]);
      }
      if (store.selection.has(id)) startDrag(event, [...store.selection]);
      return;
    }

    if (interactive) return;

    if (event.button === 0) {
      if (!event.shiftKey) store.clearSelection();
      drag = {
        mode: 'marquee',
        startX: event.clientX,
        startY: event.clientY,
        additive: event.shiftKey,
        base: new Set(store.selection),
      };
      const p = stagePoint(event);
      marquee.hidden = false;
      marquee.style.display = 'block';
      marquee.style.left = `${p.x}px`;
      marquee.style.top = `${p.y}px`;
      marquee.style.width = '0px';
      marquee.style.height = '0px';
    }
  }

  function onPointerMove(event) {
    if (!drag) return;
    if (drag.mode === 'pan') {
      store.project.canvas.viewport = {
        x: drag.vp.x + (event.clientX - drag.startX),
        y: drag.vp.y + (event.clientY - drag.startY),
        zoom: drag.vp.zoom,
      };
      store.emit('pan');
      return;
    }
    if (drag.mode === 'drag') {
      const zoom = store.viewport.zoom;
      const dx = (event.clientX - drag.startX) / zoom;
      const dy = (event.clientY - drag.startY) / zoom;
      if (Math.abs(event.clientX - drag.startX) > 2 || Math.abs(event.clientY - drag.startY) > 2) {
        drag.moved = true;
      }
      for (const [id, origin] of drag.positions) {
        const node = store.nodeById(id);
        if (!node) continue;
        node.x = Math.round(origin.x + dx);
        node.y = Math.round(origin.y + dy);
      }
      store.emit('drag');
      return;
    }
    if (drag.mode === 'marquee') {
      const p = stagePoint(event);
      const origin = stagePoint({ clientX: drag.startX, clientY: drag.startY });
      const x = Math.min(p.x, origin.x);
      const y = Math.min(p.y, origin.y);
      const w = Math.abs(p.x - origin.x);
      const h = Math.abs(p.y - origin.y);
      marquee.style.left = `${x}px`;
      marquee.style.top = `${y}px`;
      marquee.style.width = `${w}px`;
      marquee.style.height = `${h}px`;
      return;
    }
    if (drag.mode === 'connect') {
      const world = screenToWorld(event.clientX, event.clientY);
      const fromNode = store.nodeById(drag.fromId);
      if (fromNode) renderer.showTempEdge(fromNode, world.x, world.y);
    }
  }

  function onPointerUp(event) {
    if (!drag) return;
    if (drag.mode === 'pan') {
      stage.classList.remove('panning');
      store.scheduleSave();
    } else if (drag.mode === 'drag') {
      if (drag.moved) store.commitFrom(drag.before);
      store.scheduleSave();
      store.emit('dragend');
    } else if (drag.mode === 'marquee') {
      const rect = stage.getBoundingClientRect();
      const x0 = drag.startX - rect.left;
      const y0 = drag.startY - rect.top;
      const x1 = event.clientX - rect.left;
      const y1 = event.clientY - rect.top;
      const screenRect = {
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        w: Math.abs(x1 - x0),
        h: Math.abs(y1 - y0),
      };
      const vp = store.viewport;
      const worldRect = {
        x: (screenRect.x - vp.x) / vp.zoom,
        y: (screenRect.y - vp.y) / vp.zoom,
        w: screenRect.w / vp.zoom,
        h: screenRect.h / vp.zoom,
      };
      const hits = store.nodes.filter((n) => rectsIntersect(nodeRect(n), worldRect)).map((n) => n.id);
      const next = new Set(drag.additive ? drag.base : []);
      for (const id of hits) next.add(id);
      store.selection = next;
      store.activeEdge = null;
      store.emit('marquee');
      marquee.hidden = true;
      marquee.style.display = 'none';
    } else if (drag.mode === 'connect') {
      renderer.hideTempEdge();
      const targetEl = document.elementFromPoint(event.clientX, event.clientY);
      const nodeEl = targetEl && targetEl.closest ? targetEl.closest('.node') : null;
      if (nodeEl) {
        const toId = nodeEl.dataset.id;
        if (toId !== drag.fromId) store.addEdge(drag.fromId, toId);
      }
    }
    drag = null;
  }

  function onWheel(event) {
    event.preventDefault();
    const p = stagePoint(event);
    if (event.ctrlKey || event.metaKey) {
      const factor = Math.exp(-event.deltaY * 0.0022);
      store.zoomAt(p.x, p.y, factor);
    } else {
      const dx = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
      const dy = event.shiftKey && !event.deltaX ? 0 : event.deltaY;
      store.panBy(-dx, -dy);
    }
  }

  function isEditing(event) {
    const t = event.target;
    return t && t.closest && t.closest('textarea, input, [contenteditable="true"]');
  }

  function onKeyDown(event) {
    if (!store.project) return;
    if (event.code === 'Space' && !isEditing(event)) {
      spaceDown = true;
      stage.classList.add('space-pan');
      event.preventDefault();
      return;
    }
    if (isEditing(event)) {
      if (event.key === 'Escape') event.target.blur();
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      store.redo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      store.selectAll();
      return;
    }
    if (mod && event.key.toLowerCase() === 'g') {
      event.preventDefault();
      if (event.shiftKey) store.ungroupSelected();
      else store.groupSelected();
      return;
    }
    if (mod && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void store.saveNow();
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      store.deleteSelected();
      return;
    }
    if (event.key === 'Escape') {
      store.clearSelection();
      renderer.hideTempEdge();
      return;
    }
    if (event.key === '=' || event.key === '+') {
      event.preventDefault();
      store.zoomBy(1.15);
      return;
    }
    if (event.key === '-') {
      event.preventDefault();
      store.zoomBy(1 / 1.15);
      return;
    }
    if (event.key === '0') {
      event.preventDefault();
      store.resetZoom();
      return;
    }
    if (event.key.toLowerCase() === 'f') {
      store.fitView(stage.clientWidth, stage.clientHeight);
    }
  }

  function onKeyUp(event) {
    if (event.code === 'Space') {
      spaceDown = false;
      stage.classList.remove('space-pan');
    }
  }

  async function onDrop(event) {
    event.preventDefault();
    stage.classList.remove('drop-target');
    const files = event.dataTransfer && event.dataTransfer.files;
    if (!files || !files.length) return;
    const world = screenToWorld(event.clientX, event.clientY);
    await store.attachFiles([...files], world.x - 100, world.y - 60);
    await store.flushSave();
  }

  stage.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  stage.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  stage.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    stage.classList.add('drop-target');
  });
  stage.addEventListener('dragleave', (event) => {
    if (event.target === stage) stage.classList.remove('drop-target');
  });
  stage.addEventListener('drop', onDrop);

  const observer = new ResizeObserver(() => {
    store.setStageSize(stage.clientWidth, stage.clientHeight);
  });
  observer.observe(stage);
  store.setStageSize(stage.clientWidth, stage.clientHeight);

  return {
    get mode() {
      return drag ? drag.mode : 'idle';
    },
    zoomToFit() {
      store.fitView(stage.clientWidth, stage.clientHeight);
    },
    clamp,
  };
}
