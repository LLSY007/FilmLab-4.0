// FilmLab 4.0｜src/host/verify-host.mjs
// 端到端实测 src/host/server.mjs：创建项目→上传媒体→保存→关闭重启服务→重新加载恢复→Range 预览媒体。

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHostServer } from './server.mjs';
import { newId } from '../shared/ids.mjs';

const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), 'fl4-host-test-'));

async function start(dir) {
  const srv = createHostServer({ projectDir: dir });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  return { srv, base: `http://127.0.0.1:${port}` };
}

try {
  // 1. 首次启动
  let { srv, base } = await start(tmpProj);
  let r = await fetch(`${base}/api/project`);
  assert.equal(r.status, 200);
  const initData = await r.json();
  assert.equal(initData.head, 0);
  assert.equal(initData.isNew, true);

  // 2. 模拟拖入本地 PNG 文件
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);
  r = await fetch(`${base}/api/media/import`, {
    method: 'POST',
    headers: { 'X-Filename': encodeURIComponent('镜1参考图.png') },
    body: fakePng,
  });
  assert.equal(r.status, 200);
  const imp = await r.json();
  assert.equal(imp.ok, true);
  assert.equal(imp.asset.kind, 'image');

  // 3. 把素材挂到节点并保存项目
  const project = initData.project;
  project.assets[imp.asset.id] = imp.asset;
  const nodeId = newId('node');
  project.canvas.nodes[nodeId] = {
    id: nodeId,
    kind: 'image',
    title: '镜1参考图',
    x: 120,
    y: 80,
    assetId: imp.asset.id,
  };
  r = await fetch(`${base}/api/project`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project, expectedHead: 0 }),
  });
  assert.equal(r.status, 200);
  const saved = await r.json();
  assert.equal(saved.head, 1);

  // 4. 关闭并重启服务（模拟关闭重开恢复）
  await new Promise((res) => srv.close(res));
  ({ srv, base } = await start(tmpProj));

  r = await fetch(`${base}/api/project`);
  const reopened = await r.json();
  assert.equal(reopened.head, 1);
  assert.equal(reopened.project.canvas.nodes[nodeId].assetId, imp.asset.id);

  // 5. 测试 Range 预览媒体
  r = await fetch(`${base}${imp.previewUrl}`, { headers: { Range: 'bytes=0-3' } });
  assert.equal(r.status, 206);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.deepEqual(buf, fakePng.subarray(0, 4));

  await new Promise((res) => srv.close(res));
  console.log('ALL PASSED: src/host/server.mjs E2E import -> save -> restart -> restore -> Range preview verified.');
} finally {
  fs.rmSync(tmpProj, { recursive: true, force: true });
}
