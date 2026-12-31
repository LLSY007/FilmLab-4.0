// FilmLab 4.0｜src/shared/verify-shared.mjs
// 联合测试 src/shared/ 与 src/core/store.mjs 的真实接入、保存、重启恢复与非法数据拦截。

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { newId } from './ids.mjs';
import { createEmptyProject } from './schema.mjs';
import { validateProject } from './validate.mjs';
import { openStore } from '../core/store.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fl4-shared-test-'));

try {
  const db = openStore(tmpDir, validateProject);
  assert.equal(db.load(), null, '新目录初始 load 应为 null');

  const proj = createEmptyProject('联调测试片');
  const assetId = newId('asset');
  const groupId = newId('group');
  const n1 = newId('node');
  const n2 = newId('node');
  const edgeId = newId('edge');

  proj.assets[assetId] = {
    id: assetId,
    kind: 'image',
    name: 'frame01.png',
    path: 'media/demo.png',
    sha256: 'a'.repeat(64),
    bytes: 1234,
  };
  proj.canvas.groups[groupId] = { id: groupId, title: '第一场', x: 0, y: 0, width: 600, height: 400 };
  proj.canvas.nodes[n1] = { id: n1, kind: 'image', title: '参考图', x: 40, y: 60, assetId, groupId };
  proj.canvas.nodes[n2] = { id: n2, kind: 'storyboard', title: '镜1', x: 320, y: 60, text: '远景推近', groupId };
  proj.canvas.edges[edgeId] = { id: edgeId, from: n1, to: n2, kind: '绑定' };

  const head1 = db.save(proj, 0);
  assert.equal(head1, 1);

  // 模拟重启重新打开 store
  const db2 = openStore(tmpDir, validateProject);
  const loaded = db2.load();
  assert.equal(loaded.head, 1);
  assert.equal(loaded.project.id, proj.id);
  assert.equal(loaded.project.canvas.edges[edgeId].to, n2);

  // 拦截 blob: URL
  const badBlob = structuredClone(proj);
  badBlob.canvas.nodes[n1].previewUrl = 'blob:http://localhost/fake';
  assert.throws(() => db2.save(badBlob, head1), /禁止持久化 blob:/);

  // 拦截悬空 assetId 引用
  const badRef = structuredClone(proj);
  badRef.canvas.nodes[n1].assetId = newId('asset');
  assert.throws(() => db2.save(badRef, head1), /assetId 引用不存在/);

  console.log('ALL PASSED: src/shared v1 + src/core/store.mjs integration verified.');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
