/**
 * FL4-06 完整往返核对：bridge.json（three→Blender 烘焙）经 blender_export.py
 * 在 Blender 内重建并逐帧导出后，用 importFromBlender 反向还原，逐帧比对：
 * 机位位置/姿态（经 lookAt 重建后换回 blender 系四元数）/FOV，对象位置/姿态/缩放。
 * 运行：npx vite-node scripts/roundtrip-verify.ts（需先跑 blender_export.py）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { importFromBlender, type BlenderExportDocument } from '../bridge/importBridge';
import {
  threeToBlenderVec, threeQuatToBlender, threeEulerToBlenderQuat,
  cameraQuaternionFromLookAt, lensFromFov, type Quat,
} from '../bridge/convert';

const dir = path.resolve(import.meta.dirname, '../out');
const bridgeFile = process.argv[2] ? path.resolve(process.argv[2]) : path.join(dir, 'bridge.json');
const exportFile = process.argv[3] ? path.resolve(process.argv[3]) : path.join(dir, 'blender-export.json');
const bridge = JSON.parse(readFileSync(bridgeFile, 'utf8'));
const exported: BlenderExportDocument = JSON.parse(readFileSync(exportFile, 'utf8'));
const res = importFromBlender(exported, { targetDistance: 3 });

const quatErr = (a: Quat, b: Quat) => {
  const dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const s = dot < 0 ? -1 : 1; // q 与 -q 同姿态
  return Math.max(
    Math.abs(a.x - s * b.x), Math.abs(a.y - s * b.y),
    Math.abs(a.z - s * b.z), Math.abs(a.w - s * b.w),
  );
};
const vecErr = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));

let camPosErr = 0, camQuatErr = 0, camFovErr = 0;
const n = Math.min(bridge.camera?.frames.length ?? 0, res.motion.cameraTrack.length);
for (let i = 0; i < n; i += 1) {
  const orig = bridge.camera.frames[i];
  const back = res.motion.cameraTrack[i];
  camPosErr = Math.max(camPosErr, vecErr(orig.location, threeToBlenderVec(back.position)));
  // 反向重建的 target 与机位共线于原视线 → lookAt 姿态应与原四元数一致
  const q = threeQuatToBlender(cameraQuaternionFromLookAt(back.position, back.target));
  camQuatErr = Math.max(camQuatErr, quatErr(orig.rotationQuaternion, q));
  camFovErr = Math.max(camFovErr, Math.abs(orig.fovDeg - back.fov));
}

let objPosErr = 0, objQuatErr = 0, objScaleErr = 0;
for (const obj of bridge.objects) {
  const track = res.motion.objectTracks[obj.id];
  if (!track) throw new Error(`往返丢失对象：${obj.id}`);
  for (let i = 0; i < obj.frames.length; i += 1) {
    const orig = obj.frames[i];
    const back = track[i];
    objPosErr = Math.max(objPosErr, vecErr(orig.location, threeToBlenderVec(back.position)));
    objQuatErr = Math.max(objQuatErr, quatErr(orig.rotationQuaternion, threeEulerToBlenderQuat(back.rotation)));
    // blender 缩放 (sx,sz,sy) ↔ three (sx,sy,sz)
    objScaleErr = Math.max(objScaleErr, vecErr(orig.scale, { x: back.scale.x, y: back.scale.z, z: back.scale.y }));
  }
}

const report = {
  cameraFramesCompared: n,
  cameraIdPreserved: res.storyCamera?.camId === bridge.camera?.id,
  camPosMaxErr: camPosErr,
  camQuatMaxErr: camQuatErr,
  camFovMaxErr: camFovErr,
  objPosMaxErr: objPosErr,
  objQuatMaxErr: objQuatErr,
  objScaleMaxErr: objScaleErr,
  storyCamera: res.storyCamera,
  warnings: res.warnings,
  lensFormulaCheck: Math.abs(lensFromFov(42) - 12 / Math.tan((42 * Math.PI) / 360)),
};
// Blender 内部为 float32：位置/姿态/缩放 ~1e-7，焦距经 mm→FOV 换算放大到 ~1e-5 度量级，均属浮点往返噪声。
const FLOAT32_TOL = 1e-6;
const FOV_TOL_DEG = 1e-4;
const pass = report.cameraIdPreserved
  && [camPosErr, camQuatErr, objPosErr, objQuatErr, objScaleErr].every((e) => e < FLOAT32_TOL)
  && camFovErr < FOV_TOL_DEG;
writeFileSync(path.join(dir, 'roundtrip.json'), JSON.stringify({ pass, ...report }, null, 2));
console.log(`ROUNDTRIP ${pass ? 'PASS' : 'FAIL'} ` + JSON.stringify({ ...report, storyCamera: undefined, warnings: undefined }));
if (!pass) process.exit(1);