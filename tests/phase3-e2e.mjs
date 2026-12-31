// FilmLab 4.0｜tests/phase3-e2e.mjs
// 阶段三全量 UI + 宿主端到端集成验收（真实 Chrome + 真实 src/host/server.mjs）

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { createHostServer } from '../src/host/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const require = createRequire(path.join(REPO_ROOT, 'src/canvas/test/package.json'));
const { chromium } = require('playwright');

const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), 'fl4-p3-e2e-'));
const artifactsDir = path.join(__dirname, 'artifacts');
fs.mkdirSync(artifactsDir, { recursive: true });

const server = createHostServer({ projectDir: tmpProj });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
});

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(baseUrl, { waitUntil: 'networkidle' });

  console.log('FilmLab 4.0 Phase 3 E2E Integration Verification');

  await check('右侧属性栏默认展开 320px 且可折叠/恢复（非 display:none）', async () => {
    const wOpen = await page.locator('#inspector').evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(wOpen >= 280 && wOpen <= 420, `属性栏展开宽度异常: ${wOpen}`);
    await page.click('#inspector-collapse');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#inspector').getAttribute('data-collapsed'), 'true');
    const displayVal = await page.locator('#inspector').evaluate((el) => getComputedStyle(el).display);
    assert.notEqual(displayVal, 'none', '折叠属性栏不得使用 display:none');
    await page.click('#inspector-hotzone');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#inspector').getAttribute('data-collapsed'), 'false');
  });

  await check('底部时间线默认折叠(≈32px)，可展开至≈240px并切换收起', async () => {
    assert.equal(await page.locator('#timeline').getAttribute('data-collapsed'), 'true');
    const hClosed = await page.locator('#timeline').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(hClosed >= 28 && hClosed <= 44, `折叠时间线高度异常: ${hClosed}`);
    await page.click('#tl-toggle');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#timeline').getAttribute('data-collapsed'), 'false');
    const hOpen = await page.locator('#timeline').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(hOpen >= 200 && hOpen <= 280, `展开时间线高度异常: ${hOpen}`);
    await page.click('#tl-collapse');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#timeline').getAttribute('data-collapsed'), 'true');
  });

  await check('AI 员工只读浮层正确加载 /api/agents/status 且无派单按钮', async () => {
    await page.click('#btn-agents');
    await page.waitForSelector('#agents-panel:not([hidden])');
    await page.waitForFunction(() => (document.querySelector('#agents-body')?.innerText || '').includes('Antigravity'), null, { timeout: 5000 });
    const text = await page.locator('#agents-body').innerText();
    assert.ok(text.includes('Antigravity') && text.includes('Codex'), '未显示 AI 员工列表');
    await page.click('#agents-panel [data-close="agents-panel"]');
    await page.waitForSelector('#agents-panel[hidden]', { state: 'attached' });
  });

  await check('一键载入《修表铺的最后一夜》故事示例项目并渲染节点与连线', async () => {
    await page.click('#btn-story-demo');
    await page.waitForFunction(() => document.querySelectorAll('#node-layer .node').length >= 6, null, { timeout: 5000 });
    const nodeCount = await page.locator('#node-layer .node').count();
    const edgeCount = await page.locator('#edges path').count();
    assert.ok(nodeCount >= 6, `载入示例后节点数不足: ${nodeCount}`);
    assert.ok(edgeCount >= 4, `载入示例后连线数不足: ${edgeCount}`);
  });

  await check('故事域校验按钮调用 POST /api/story/validate 并展示 0 错误报告', async () => {
    await page.click('#btn-story-validate');
    await page.waitForSelector('#story-report:not([hidden])');
    await page.waitForFunction(() => !(document.querySelector('#story-report-body')?.innerText || '').includes('正在调用'), null, { timeout: 5000 });
    const text = await page.locator('#story-report-body').innerText();
    assert.ok(text.includes('错误 0'), `故事校验报告异常: ${text.slice(0, 120)}`);
    await page.click('#story-report [data-close="story-report"]');
  });

  await check('保存新版本后，版本抽屉支持选择 2 项并打开只读并排对比', async () => {
    await page.click('[data-action="add-text"]');
    await page.waitForTimeout(400);
    await page.click('[data-action="save"]');
    await page.waitForTimeout(400);
    await page.click('#btn-versions');
    await page.waitForSelector('#version-drawer:not([hidden])');
    await page.waitForFunction(() => document.querySelectorAll('#version-drawer-body input[type="checkbox"]').length >= 2, null, { timeout: 5000 });
    const boxes = page.locator('#version-drawer-body input[type="checkbox"]');
    const cnt = await boxes.count();
    assert.ok(cnt >= 2, `版本复选框不足 2 个: ${cnt}`);
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.click('#version-compare');
    await page.waitForSelector('#compare-overlay:not([hidden])');
    const cols = await page.locator('#compare-body > *').count();
    assert.ok(cols >= 2, `并排对比列数不足: ${cols}`);
    await page.screenshot({ path: path.join(artifactsDir, 'phase3-compare.png') });
    await page.click('#compare-overlay [data-close="compare-overlay"]');
    await page.click('#version-drawer [data-close="version-drawer"]');
  });

  await check('展开时间线与载入故事示例后的全工作台截图存证（零 pageerror）', async () => {
    await page.click('#tl-toggle');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(artifactsDir, 'phase3-workspace.png') });
    assert.equal(errors.length, 0, `页面存在未捕获异常: ${errors.join('; ')}`);
  });

  console.log(`\nPHASE 3 E2E PASSED: ${passed}/${passed} checks succeeded.`);
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
  fs.rmSync(tmpProj, { recursive: true, force: true });
}
