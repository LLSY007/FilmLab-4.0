// FL4-02 end-to-end check.
// Boots the real FL4-09 host (src/host/server.mjs) on a temp project dir and
// drives the canvas in installed Google Chrome. No network access is needed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createHostServer } from '../../host/server.mjs';
import { validateProject } from '../../shared/validate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTIFACTS = path.join(__dirname, 'artifacts');
fs.mkdirSync(ARTIFACTS, { recursive: true });
const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fl4-canvas-e2e-'));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8BQz0AEYBxVSF+FAP5FDvcfRYWgAAAAAElFTkSuQmCC',
  'base64'
);

function makeWav(seconds = 0.6, rate = 8000, freq = 440) {
  const samples = Math.floor(seconds * rate);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i += 1) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 0.3 * 32767), 44 + i * 2);
  }
  return buf;
}

async function makeWebm(context) {
  const p = await context.newPage();
  await p.goto('data:text/html,<canvas id="c" width="160" height="90"></canvas>');
  const out = await p.evaluate(async () => {
    const c = document.getElementById('c');
    const ctx = c.getContext('2d');
    const stream = c.captureStream(30);
    const mimeType = ['video/webm;codecs=vp8', 'video/webm'].find((t) =>
      MediaRecorder.isTypeSupported(t)
    );
    if (!mimeType) return { error: 'no supported mime' };
    const rec = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    rec.start();
    let i = 0;
    const timer = setInterval(() => {
      ctx.fillStyle = i % 2 ? '#f00' : '#00f';
      ctx.fillRect(0, 0, 160, 90);
      i += 1;
    }, 50);
    await new Promise((r) => setTimeout(r, 700));
    clearInterval(timer);
    rec.stop();
    await done;
    const blob = new Blob(chunks, { type: mimeType });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (const b of buf) bin += String.fromCharCode(b);
    return { mimeType, size: buf.length, b64: btoa(bin) };
  });
  await p.close();
  if (out.error) throw new Error(out.error);
  return Buffer.from(out.b64, 'base64');
}

const server = createHostServer({ projectDir });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

const consoleErrors = [];
page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});

const log = (msg) => console.log(`  ✓ ${msg}`);
const nodeCount = () => page.locator('#node-layer .node').count();
const edgeCount = () => page.locator('#edges path.edge').count();
const groupCount = () => page.locator('#group-layer .group').count();

async function boot() {
  await page.goto(base);
  const result = await page.evaluate(() => window.__filmlabCanvas.ready);
  assert.equal(result.ok, true, `canvas boot: ${result.error || ''}`);
  await page.waitForSelector('#stage');
}

async function state() {
  return page.evaluate(() => {
    const { store } = window.__filmlabCanvas;
    return {
      head: store.head,
      saveState: store.saveState,
      saveError: store.saveError,
      nodes: Object.keys(store.project.canvas.nodes).length,
      edges: Object.keys(store.project.canvas.edges).length,
      groups: Object.keys(store.project.canvas.groups).length,
      assets: Object.keys(store.project.assets).length,
      viewport: { ...store.project.canvas.viewport },
      selection: [...store.selection],
      nodeKinds: Object.values(store.project.canvas.nodes).map((n) => n.kind),
    };
  });
}

async function flush() {
  return page.evaluate(() => window.__filmlabCanvas.store.flushSave());
}

async function run() {
  const videoBuffer = await makeWebm(context);
  const audioBuffer = makeWav();

  console.log('FL4-02 canvas e2e (host + shared v1)');
  await boot();

  // 0. FL4-05 design tokens are loaded once from :root
  const theme = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      accent: root.getPropertyValue('--fl-accent').trim(),
      canvasBg: root.getPropertyValue('--fl-bg-canvas').trim(),
      mediaBg: root.getPropertyValue('--fl-media-bg').trim(),
      stage: getComputedStyle(document.getElementById('stage')).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      font: getComputedStyle(document.body).fontFamily,
    };
  });
  assert.equal(theme.accent, '#4c8dff', 'FL4-05 tokens.css is loaded');
  assert.equal(theme.canvasBg, '#14161a');
  assert.equal(theme.mediaBg, '#0b0d10');
  assert.equal(theme.stage, 'rgb(20, 22, 26)', 'stage uses --fl-bg-canvas');
  assert.equal(theme.body, 'rgb(20, 22, 26)', 'body uses --fl-bg-canvas');
  assert.match(theme.font, /-apple-system/);
  log('FL4-05 tokens.css loaded; canvas and body use --fl-bg-canvas');

  // 1. boot through the host
  assert.equal(await nodeCount(), 0, 'canvas starts empty');
  const project = await page.evaluate(() => ({
    schemaVersion: window.__filmlabCanvas.store.project.schemaVersion,
    name: window.__filmlabCanvas.store.project.name,
  }));
  assert.equal(project.schemaVersion, '4.0.0', 'frozen schema version');
  log('host boots a 4.0.0 project with an empty canvas');

  // 2. text node + live title
  await page.click('button[data-action="add-text"]');
  await page.waitForFunction(() => document.querySelectorAll('#node-layer .node').length === 1);
  const textArea = page.locator('#node-layer textarea.text-input').first();
  await textArea.fill('镜头 01 · 街角');
  await page.waitForTimeout(120);
  assert.match(await page.locator('.node-title').first().innerText(), /镜头 01/);
  await textArea.evaluate((el) => el.blur());
  await flush();
  log('text node added; title follows edited text and saves');

  // 3. second node + real pointer drag
  await page.click('button[data-action="add-text"]');
  await page.waitForFunction(() => document.querySelectorAll('#node-layer .node').length === 2);
  const secondRoot = page.locator('#node-layer .node').nth(1);
  const secondId = await secondRoot.getAttribute('data-id');
  const beforeDrag = await page.evaluate(
    (id) => {
      const n = window.__filmlabCanvas.store.nodeById(id);
      return { x: n.x, y: n.y };
    },
    secondId
  );
  const headBox = await secondRoot.locator('.node-head').boundingBox();
  assert.ok(headBox, 'second node head measurable');
  await page.mouse.move(headBox.x + 40, headBox.y + 15);
  await page.mouse.down();
  await page.mouse.move(headBox.x + 40 + 460, headBox.y + 15 + 120, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const afterDrag = await page.evaluate(
    (id) => {
      const n = window.__filmlabCanvas.store.nodeById(id);
      return { x: n.x, y: n.y };
    },
    secondId
  );
  assert.ok(Math.abs(afterDrag.x - beforeDrag.x) > 300, 'node moved by pointer drag');
  log('node drag moves the node in world coordinates');

  // 4. connect output port -> target node
  const outPort = await page.locator('#node-layer .node').nth(0).locator('.port.out').boundingBox();
  const targetBox = await secondRoot.locator('.node-head').boundingBox();
  assert.ok(outPort && targetBox, 'ports are measurable');
  await page.mouse.move(outPort.x + outPort.width / 2, outPort.y + outPort.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
  await page.waitForTimeout(150);
  assert.equal(await edgeCount(), 1, 'edge created by dragging output port');
  await flush();
  log('connection created by dragging the output port');

  // 5. marquee selection over all nodes
  const boxes = await page.locator('#node-layer .node').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    })
  );
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h));
  await page.mouse.move(minX - 30, minY - 30);
  await page.mouse.down();
  await page.mouse.move(maxX + 30, maxY + 30, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  let s = await state();
  assert.equal(s.selection.length, 2, 'marquee selected both nodes');
  log('marquee selection selects both nodes');

  // 6. group / undo / redo
  await page.keyboard.press('Control+a');
  await page.click('button[data-action="group"]');
  await page.waitForTimeout(120);
  assert.equal(await groupCount(), 1, 'group created');
  s = await state();
  assert.equal(s.groups, 1);
  const grouped = await page.evaluate(() => {
    const { store } = window.__filmlabCanvas;
    const group = Object.values(store.project.canvas.groups)[0];
    const members = store.groupMembers(group.id);
    return { title: group.title, members: members.length, linked: members.every((n) => n.groupId === group.id) };
  });
  assert.equal(grouped.members, 2);
  assert.equal(grouped.linked, true);
  assert.match(grouped.title, /分组/);

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  assert.equal(await groupCount(), 0, 'undo removes group');
  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(150);
  assert.equal(await groupCount(), 1, 'redo restores group');
  await flush();
  log('group, undo and redo work through the shared node.groupId relation');

  // 6b. deleting one member must remove the now-orphan group
  const memberId = await page.evaluate(() => {
    const { store } = window.__filmlabCanvas;
    const group = Object.values(store.project.canvas.groups)[0];
    return store.groupMembers(group.id)[0].id;
  });
  await page.locator(`.node[data-id="${memberId}"] .node-del`).click();
  await page.waitForTimeout(180);
  assert.equal(await nodeCount(), 1, 'one member left');
  assert.equal(await groupCount(), 0, 'single-member group is cleaned up');
  await flush();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(180);
  assert.equal(await nodeCount(), 2, 'undo restores the deleted member');
  assert.equal(await groupCount(), 1, 'undo restores the group');
  log('deleting one group member removes the orphan group; undo restores both');

  // 7. zoom + pan
  const vp0 = (await state()).viewport;
  await page.mouse.move(700, 420);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -260);
  await page.keyboard.up('Control');
  await page.waitForTimeout(140);
  const vp1 = (await state()).viewport;
  assert.ok(vp1.zoom > vp0.zoom, 'ctrl+wheel zooms in');

  await page.keyboard.down('Space');
  await page.mouse.move(220, 720);
  await page.mouse.down();
  await page.mouse.move(340, 780, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await page.waitForTimeout(140);
  const vp2 = (await state()).viewport;
  assert.notEqual(Math.round(vp2.x), Math.round(vp1.x), 'space+drag pans');
  await flush();
  log('ctrl+wheel zoom and space+drag pan are persisted');

  // 8. delete nodes, edges and groups
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(180);
  assert.equal(await nodeCount(), 0);
  assert.equal(await edgeCount(), 0);
  assert.equal(await groupCount(), 0);
  s = await state();
  assert.equal(s.nodes, 0);
  assert.equal(s.groups, 0);
  await flush();
  log('delete removes selected nodes, edges and orphan groups');

  // 9. local media through host importMedia: image, video, audio
  await page.setInputFiles('#file-input', {
    name: 'reference.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await page.waitForFunction(() => document.querySelectorAll('#node-layer .node').length === 1);
  await page.waitForFunction(
    () => {
      const el = document.querySelector('#node-layer img.media-image');
      return el && el.complete && el.naturalWidth > 0;
    },
    null,
    { timeout: 6000 }
  );
  await flush();

  await page.setInputFiles('#file-input', {
    name: 'clip.webm',
    mimeType: 'video/webm',
    buffer: videoBuffer,
  });
  await page.waitForFunction(() => document.querySelectorAll('#node-layer .node').length === 2);
  await page.waitForFunction(
    () => {
      const v = document.querySelector('#node-layer video.media-video');
      return v && v.videoWidth > 0 && !v.error;
    },
    null,
    { timeout: 6000 }
  );
  await flush();

  await page.setInputFiles('#file-input', {
    name: 'tone.wav',
    mimeType: 'audio/wav',
    buffer: audioBuffer,
  });
  await page.waitForFunction(() => document.querySelectorAll('#node-layer .node').length === 3);
  await page.waitForFunction(
    () => {
      const a = document.querySelector('#node-layer audio.media-audio');
      return a && a.readyState >= 1 && a.duration > 0.2;
    },
    null,
    { timeout: 6000 }
  );
  await flush();
  const mediaBg = await page
    .locator('#node-layer img.media-image')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  assert.equal(mediaBg, 'rgb(11, 13, 16)', 'media preview uses --fl-media-bg');
  s = await state();
  assert.deepEqual([...s.nodeKinds].sort(), ['audio', 'image', 'video']);
  assert.equal(s.assets, 3, 'three managed assets saved into project.assets');
  log('host importMedia + real image/video/audio previews (3 assets)');
  log('media preview background uses --fl-media-bg, distinct from canvas');

  // 10. asset paths are project-relative and schema-valid
  const fetched = await page.evaluate(async () => {
    const res = await fetch('/api/project');
    return res.json();
  });
  validateProject(fetched.project);
  for (const asset of Object.values(fetched.project.assets)) {
    assert.match(asset.path, /^media\/[a-f0-9]{64}\./, 'asset path is project-relative media file');
  }
  assert.ok(fetched.head >= 1, 'host persisted at least one revision');
  log('saved project passes the frozen validateProject and uses relative asset paths');

  // 11. reload restores layout + media via host
  const headBeforeReload = fetched.head;
  await page.reload();
  const bootResult = await page.evaluate(() => window.__filmlabCanvas.ready);
  assert.equal(bootResult.ok, true);
  await page.waitForFunction(() => document.querySelectorAll('#node-layer .node').length === 3);
  await page.waitForFunction(
    () => {
      const img = document.querySelector('#node-layer img.media-image');
      const video = document.querySelector('#node-layer video.media-video');
      const audio = document.querySelector('#node-layer audio.media-audio');
      return (
        img && img.complete && img.naturalWidth > 0 &&
        video && video.videoWidth > 0 &&
        audio && audio.duration > 0.2
      );
    },
    null,
    { timeout: 10000 }
  );
  s = await state();
  assert.ok(s.head >= headBeforeReload, 'head does not move backwards after reopen');
  assert.equal(s.nodes, 3);
  log('reload restores nodes and all three media previews from the host');

  // 12. export project JSON
  const downloadPromise = page.waitForEvent('download', { timeout: 6000 });
  await page.click('button[data-action="export"]');
  const download = await downloadPromise;
  const exportedPath = await download.path();
  const exportedRaw = fs.readFileSync(exportedPath, 'utf8');
  const exported = JSON.parse(exportedRaw);
  validateProject(exported);
  assert.equal(Object.keys(exported.canvas.nodes).length, 3);
  assert.equal(Object.keys(exported.assets).length, 3);
  assert.ok(!/blob:|data:/i.test(exportedRaw), 'export contains no blob:/data: URLs');
  log('export writes a schema-valid project JSON without blob:/data: URLs');

  // 13. import the exported project back through the host
  const headBeforeImport = s.head;
  await page.setInputFiles('#import-input', {
    name: 'project.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportedRaw, 'utf8'),
  });
  await page.waitForFunction(
    (head) => {
      const { store } = window.__filmlabCanvas;
      return store.head > head && store.saveState === 'saved';
    },
    headBeforeImport,
    { timeout: 8000 }
  );
  s = await state();
  assert.equal(s.nodes, 3);
  assert.ok(s.head > headBeforeImport);
  log('import saves a new revision through the host (head advanced)');

  await page.screenshot({ path: path.join(ARTIFACTS, 'canvas-final.png') });

  // 14. offline banner when the host API is unreachable
  const offlinePage = await context.newPage();
  const offlineErrors = [];
  offlinePage.on('pageerror', (err) => offlineErrors.push(String(err)));
  await offlinePage.route('**/api/project', (route) => route.abort());
  await offlinePage.goto(base);
  await offlinePage.evaluate(() => window.__filmlabCanvas.ready);
  await offlinePage.waitForSelector('#host-banner:not([hidden])');
  const offline = await offlinePage.evaluate(() => ({
    offlineClass: document.body.classList.contains('offline'),
    text: document.getElementById('host-banner').innerText,
  }));
  assert.equal(offline.offlineClass, true);
  assert.match(offline.text, /宿主服务/);
  assert.equal(offlineErrors.length, 0, 'offline failure is handled, not thrown');
  await offlinePage.close();
  log('missing host shows a clear banner instead of throwing');

  // 15. large canvas: 500 extra nodes, viewport culling, one pan pass
  const perf = await page.evaluate(async () => {
    const { store } = window.__filmlabCanvas;
    const savedVp = { ...store.project.canvas.viewport };
    const ids = [];
    for (let i = 0; i < 500; i += 1) {
      const id = `node_perf${i}`;
      ids.push(id);
      store.project.canvas.nodes[id] = {
        id,
        kind: 'text',
        title: `perf ${i}`,
        x: (i % 25) * 300,
        y: Math.floor(i / 25) * 160,
        w: 240,
        h: 140,
        z: 1,
        text: `perf ${i}`,
      };
    }
    store.emit('perf');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const total = document.querySelectorAll('#node-layer .node').length;
    const visible = [...document.querySelectorAll('#node-layer .node')].filter(
      (el) => el.style.visibility !== 'hidden'
    ).length;
    const t0 = performance.now();
    store.panBy(300, 200);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const renderMs = Math.round((performance.now() - t0) * 10) / 10;
    // Undo the synthetic nodes without scheduling another save.
    for (const id of ids) delete store.project.canvas.nodes[id];
    store.project.canvas.viewport = savedVp;
    if (store.saveTimer) {
      clearTimeout(store.saveTimer);
      store.saveTimer = null;
    }
    store.emit('perf-cleanup');
    return { total, visible, renderMs };
  });
  console.log(
    `  · perf: ${perf.total} nodes, ${perf.visible} visible (culled), pan render ${perf.renderMs} ms`
  );
  assert.ok(perf.total >= 500, 'perf nodes rendered');
  assert.ok(perf.visible < perf.total, 'viewport culling hides offscreen nodes');
  assert.ok(perf.renderMs < 1000, 'pan render under 1s');
  log('503-node canvas culls offscreen nodes and pans under 1s');

  // 16. stale head is rejected by the host instead of silently overwriting
  const conflict = await page.evaluate(async () => {
    const { store } = window.__filmlabCanvas;
    const res = await fetch('/api/project', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: store.project, expectedHead: store.head }),
    });
    const external = await res.json();
    store.addNode('text', 0, 0);
    const saved = await store.saveNow();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return {
      externalStatus: res.status,
      externalHead: external.head,
      saveOk: saved.ok,
      saveStatus: saved.status,
      error: store.saveError,
      ui: document.getElementById('stat-saved').textContent,
    };
  });
  assert.equal(conflict.externalStatus, 200, 'external writer saved a newer revision');
  assert.equal(conflict.saveOk, false);
  assert.equal(conflict.saveStatus, 409, 'stale save is rejected with 409');
  assert.match(conflict.error, /版本冲突/);
  assert.match(conflict.ui, /保存失败/);
  log('stale expectedHead gets 409 and a visible error instead of overwriting');
}

let failed = false;
try {
  await run();
  const unexpected = consoleErrors.filter((line) => !/409 \(Conflict\)/.test(line));
  if (unexpected.length) {
    failed = true;
    console.error('browser errors:', unexpected);
  }
} catch (err) {
  failed = true;
  console.error('\nFAILED:', err && err.stack ? err.stack : err);
  await page.screenshot({ path: path.join(ARTIFACTS, 'canvas-failure.png') }).catch(() => {});
  if (consoleErrors.length) console.error('browser errors:', consoleErrors);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  if (!failed) fs.rmSync(projectDir, { recursive: true, force: true });
  else console.error(`project dir kept for inspection: ${projectDir}`);
}

console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
process.exit(failed ? 1 : 0);
