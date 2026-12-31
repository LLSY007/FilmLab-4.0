/**
 * three.js 侧独立取景计算：用与 Blender 相同的镜头口径（垂直 FOV、24mm 传感器）
 * 把注视点与探针点投影为 NDC，写入 bridge.json 的 expectedNdc，供 Blender 侧比对。
 * 运行：npx vite-node scripts/compute-expected-ndc.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { blenderToThreeVec } from '../bridge/convert';

const file = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(import.meta.dirname, '../out/bridge.json');
const doc = JSON.parse(readFileSync(file, 'utf8'));
const aspect = doc.resolution.width / doc.resolution.height;

const expected: number[][][] = [];
for (const kf of doc.camera.frames) {
  const cam = new THREE.PerspectiveCamera(kf.fovDeg, aspect, 0.05, 1000);
  const pos = blenderToThreeVec(kf.location);
  const tgt = blenderToThreeVec(kf.target);
  cam.position.set(pos.x, pos.y, pos.z);
  cam.lookAt(tgt.x, tgt.y, tgt.z);
  cam.updateMatrixWorld(true);
  const row: number[][] = [];
  for (const p of [kf.target, ...doc.probePoints]) {
    const w = blenderToThreeVec(p);
    const v = new THREE.Vector3(w.x, w.y, w.z).project(cam);
    row.push([(v.x + 1) / 2, (v.y + 1) / 2]); // NDC -> 0..1（与 world_to_camera_view 同口径）
  }
  expected.push(row);
}
doc.expectedNdc = expected;
writeFileSync(file, JSON.stringify(doc, null, 2));
console.log(`expectedNdc written for ${expected.length} camera frames`);