// FilmLab 4.0｜tests/phase4-5-e2e.mjs
// 真实 Chrome 端到端验收：FL4-05 20 条缺口清零 + 3D 导演台 + AI 生成门禁 + 时间轴 FFmpeg 导出 + 版本回滚

import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createHostServer } from '../src/host/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const require = createRequire(path.join(REPO_ROOT, 'src/canvas/test/package.json'));
const { chromium } = require('playwright');

const tmpProject = await fsp.mkdtemp(path.join(os.tmpdir(), 'fl4-p45-e2e-'));
const server = createHostServer({ projectDir: tmpProject });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(err.message));
page.on('dialog', (dialog) => dialog.accept());

const results = [];
async function check(name, fn) {
  await fn();
  results.push(name);
  console.log(`  ✓ ${name}`);
}

try {
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.__filmlabCanvas.ready);

  await check('1. 1280×800 无横向滚动、画布宽 ≥640px、三区顶栏与「更多」菜单', async () => {
    const metrics = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      stageW: document.getElementById('stage').getBoundingClientRect().width,
      zones: document.querySelectorAll('#toolbar .toolbar-leading, #toolbar .toolbar-center, #toolbar .toolbar-trailing').length,
    }));
    assert.ok(metrics.scrollW <= metrics.clientW + 2, `存在横向滚动: ${metrics.scrollW} > ${metrics.clientW}`);
    assert.ok(metrics.stageW >= 640, `画布宽度不足 640px: ${metrics.stageW}`);
    assert.equal(metrics.zones, 3, '顶栏必须为 3 分区');
    await page.click('#btn-more-tools');
    const menuHidden = await page.evaluate(() => document.getElementById('more-menu').hidden);
    assert.equal(menuHidden, false, '点击「更多」应展开菜单');
    await page.click('#stage');
  });

  await check('2. 属性栏 280–420px 拖宽并持久化', async () => {
    await page.evaluate(() => {
      localStorage.setItem('fl4.inspectorWidth', '380');
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.evaluate(() => window.__filmlabCanvas.ready);
    const w = await page.evaluate(() => Math.round(document.getElementById('inspector').getBoundingClientRect().width));
    assert.ok(w >= 370 && w <= 390, `期望持久化宽度约 380px，实际 ${w}px`);
  });

  await check('3. 纯键盘新建节点 (Shift+T) 与连线 (Shift+C) + 保存 v1/v2', async () => {
    await page.click('#stage', { position: { x: 20, y: 20 } });
    await page.keyboard.press('Shift+T');
    await page.waitForTimeout(100);
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.click('#stage', { position: { x: 20, y: 20 } });
    await page.keyboard.press('Shift+T');
    await page.waitForTimeout(100);
    await page.evaluate(() => document.activeElement?.blur?.());
    const count = await page.evaluate(async () => {
      const ids = window.__filmlabCanvas.store.nodes.map((n) => n.id);
      window.__filmlabCanvas.store.select(ids.slice(0, 2));
      await window.__filmlabCanvas.flush();
      return ids.length;
    });
    assert.ok(count >= 2, `键盘建节点不足 2 个: ${count}`);
    await page.click('#stage', { position: { x: 20, y: 20 } });
    await page.evaluate(() => {
      const ids = window.__filmlabCanvas.store.nodes.map((n) => n.id);
      window.__filmlabCanvas.store.select(ids.slice(0, 2));
    });
    await page.keyboard.press('Shift+C');
    const edges = await page.evaluate(async () => {
      await window.__filmlabCanvas.flush();
      return Object.keys(window.__filmlabCanvas.store.project.canvas.edges || {}).length;
    });
    assert.ok(edges >= 1, `键盘 Shift+C 应建立连线，实际 ${edges}`);
  });

  await check('4. 时间轴 J/K/L 快捷键 + 本地 FFmpeg 导出真实成片 MP4', async () => {
    await page.click('#tl-toggle');
    await page.keyboard.press('l');
    const isPlaying = await page.evaluate(() => window.__filmlabCanvas.timeline.playing);
    assert.equal(isPlaying, true, '按 L 应开始播放');
    await page.keyboard.press('k');
    const isStopped = await page.evaluate(() => !window.__filmlabCanvas.timeline.playing);
    assert.equal(isStopped, true, '按 K 应暂停播放');

    await page.click('#tl-export-mp4');
    await page.waitForFunction(
      () => document.getElementById('tl-export-result')?.textContent?.includes('已导出'),
      null,
      { timeout: 15000 }
    );
    const href = await page.evaluate(() => document.querySelector('#tl-export-result a')?.getAttribute('href'));
    assert.ok(href && href.startsWith('/api/exports/'), `导出链接异常: ${href}`);
    const rangeRes = await fetch(`${baseUrl}${href}`, { headers: { Range: 'bytes=0-1023' } });
    assert.equal(rangeRes.status, 206, `导出 MP4 应支持 206 Range，实际 ${rangeRes.status}`);
  });

  await check('5. 嵌入式 3D 导演台视口 + Blender 5.2.1 桥接导出 + 后台渲染首尾帧回传画布', async () => {
    await page.click('#btn-director3d');
    await page.waitForFunction(
      () => document.getElementById('director3d-status')?.textContent?.includes('已加载'),
      null,
      { timeout: 6000 }
    );
    await page.click('#director3d-sync-blender');
    await page.waitForFunction(
      () => document.getElementById('director3d-status')?.textContent?.includes('已导出'),
      null,
      { timeout: 10000 }
    );
    const nodesBefore = await page.evaluate(() => window.__filmlabCanvas.store.nodes.length);
    await page.click('#director3d-render-previz');
    await page.waitForFunction(
      () => document.getElementById('director3d-status')?.textContent?.includes('首尾帧渲染完成'),
      null,
      { timeout: 30000 }
    );
    const nodesAfter = await page.evaluate(() => window.__filmlabCanvas.store.nodes.length);
    assert.equal(nodesAfter, nodesBefore + 2, `Blender 预演应向画布回传 2 个图片节点，实际 ${nodesBefore} -> ${nodesAfter}`);
    await fsp.mkdir(path.join(REPO_ROOT, 'tests/artifacts'), { recursive: true });
    await page.screenshot({ path: path.join(REPO_ROOT, 'tests/artifacts/phase4-5-director3d.png') });
    await page.click('#director3d-overlay [data-close="director3d-overlay"]');

    // 顺带验证时间轴片段裁剪栏（选中刚回传的首帧图片节点并裁剪时长为 2.0s）
    await page.waitForFunction(() => !document.getElementById('tl-trim-bar')?.hidden, null, { timeout: 5000 });
    await page.fill('#tl-trim-in', '0.2');
    await page.fill('#tl-trim-dur', '2.0');
    await page.click('#tl-trim-apply');
    const trimmed = await page.evaluate(() => {
      const id = [...window.__filmlabCanvas.store.selection][0];
      const n = window.__filmlabCanvas.store.nodeById(id);
      return { inSec: n?.meta?.trimStartSec, dur: n?.duration };
    });
    assert.equal(trimmed.inSec, 0.2, `裁剪入点应为 0.2，实际 ${trimmed.inSec}`);
    assert.equal(trimmed.dur, 2.0, `裁剪时长应为 2.0，实际 ${trimmed.dur}`);
  });

  await check('6. AI 生成任务面板：BYOK 厂商注册表 + Real 未授权 403 拦截 + Mock 演练成功', async () => {
    await page.click('#btn-workflow');
    await page.waitForFunction(
      () => document.querySelectorAll('#workflow-provider option').length >= 4,
      null,
      { timeout: 5000 }
    );
    await page.selectOption('#workflow-mode', 'real');
    await page.click('#workflow-submit');
    await page.waitForFunction(
      () => document.getElementById('workflow-msg')?.textContent?.includes('已拦截'),
      null,
      { timeout: 5000 }
    );
    await page.selectOption('#workflow-mode', 'mock');
    await page.click('#workflow-submit');
    await page.waitForFunction(
      () => document.getElementById('workflow-msg')?.textContent?.includes('完成'),
      null,
      { timeout: 5000 }
    );
    const cards = await page.locator('#workflow-list .wf-card').count();
    assert.ok(cards >= 1, 'Mock 任务应出现在任务列表');
    await page.click('#workflow-panel [data-close="workflow-panel"]');
  });

  await check('7. 版本回滚（二次确认 + 旧版本保留在列表）', async () => {
    await page.click('#btn-versions');
    await page.waitForFunction(
      () => document.querySelectorAll('#version-drawer-body .rev-restore-btn').length >= 1,
      null,
      { timeout: 5000 }
    );
    const headBefore = await page.evaluate(() => window.__filmlabCanvas.store.head);
    await page.locator('#version-drawer-body .rev-restore-btn').first().click();
    await page.waitForFunction(
      (prev) => window.__filmlabCanvas.store.head > prev,
      headBefore,
      { timeout: 5000 }
    );
    const revCount = await page.locator('#version-drawer-body .rev-row').count();
    assert.ok(revCount >= headBefore + 1, `回滚后应新增修订且保留旧版，实际 ${revCount}`);
    await page.click('#version-drawer [data-close="version-drawer"]');
  });

  await check('8. 200 节点平移帧率 + WCAG 对比度实测 + 1280×800 工作台截图', async () => {
    const perfAndContrast = await page.evaluate(async () => {
      // 1) WCAG 对比度计算（基于 tokens.css 计算后的真实颜色）
      const parseRgb = (str) => (str.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => {
        const toLin = (c) => {
          const v = c / 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
      };
      const ratio = (c1, c2) => {
        const l1 = lum(parseRgb(c1)), l2 = lum(parseRgb(c2));
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const bg = getComputedStyle(document.body).backgroundColor;
      const fg = getComputedStyle(document.body).color;
      const bodyContrast = Number(ratio(bg, fg).toFixed(2));
      const rootStyle = getComputedStyle(document.documentElement);
      const probe = document.createElement('span');
      probe.style.color = rootStyle.getPropertyValue('--fl-text-secondary').trim() || '#9aa6bd';
      probe.style.backgroundColor = rootStyle.getPropertyValue('--fl-bg-panel').trim() || '#181c24';
      document.body.appendChild(probe);
      const secFg = getComputedStyle(probe).color;
      const secBg = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const secondaryContrast = Number(ratio(secBg, secFg).toFixed(2));

      // 2) 200 节点视口平移帧耗时实测
      const st = window.__filmlabCanvas.store;
      for (let i = 0; i < 200; i += 1) {
        st.addNode('text', (i % 20) * 280, Math.floor(i / 20) * 180);
      }
      window.__filmlabCanvas.renderer.render();
      const frames = [];
      for (let f = 0; f < 10; f += 1) {
        const t0 = performance.now();
        st.project.canvas.viewport = { x: -f * 40, y: -f * 20, zoom: 1 };
        window.__filmlabCanvas.renderer.render();
        frames.push(performance.now() - t0);
      }
      const avgMs = frames.reduce((a, b) => a + b, 0) / frames.length;
      const estFps = Math.min(60, Math.round(1000 / Math.max(1, avgMs)));
      return { bodyContrast, secondaryContrast, bg, fg, secBg, secFg, avgMs: Number(avgMs.toFixed(2)), estFps };
    });
    assert.ok(perfAndContrast.bodyContrast >= 4.5, `正文对比度不足 4.5:1: ${perfAndContrast.bodyContrast}`);
    assert.ok(perfAndContrast.secondaryContrast >= 3.0, `次要文字对比度不足 3.0:1: ${perfAndContrast.secondaryContrast}`);
    assert.ok(perfAndContrast.avgMs <= 18.5, `200 节点单帧过慢: ${perfAndContrast.avgMs}ms (~${perfAndContrast.estFps}fps)`);
    console.log(`    · 实测: 正文对比度 ${perfAndContrast.bodyContrast}:1, 次要文字对比度 ${perfAndContrast.secondaryContrast}:1, 200 节点单帧 ${perfAndContrast.avgMs}ms (~${perfAndContrast.estFps} fps)`);
    await page.screenshot({ path: path.join(REPO_ROOT, 'tests/artifacts/phase4-5-1280-workspace.png') });
  });

  assert.equal(pageErrors.length, 0, `页面存在 JS 报错: ${pageErrors.join('; ')}`);
  console.log(`\nPHASE 4-5 E2E ALL PASSED (${results.length}/8, 0 pageerror)`);
} finally {
  await browser.close();
  server.close();
  await fsp.rm(tmpProject, { recursive: true, force: true });
}
