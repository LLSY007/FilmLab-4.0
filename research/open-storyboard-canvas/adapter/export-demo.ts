/**
 * 演示导出（ISS-18 整改后）：上游采样仅经 research/ 隔离区适配器接入，
 * 交换桥本体只吃纯数据。条目 ID 已对齐 shared v1（char_/prop_，机位 cam_main）。
 * 运行：在 src/director3d 执行 node_modules/.bin/vite-node -c ../../research/open-storyboard-canvas/adapter/vite.research.mjs ../../research/open-storyboard-canvas/adapter/export-demo.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BlueprintItem, DirectorMotionProjectV1 } from '@/features/canvas/domain/canvasNodes';
import { toBridgeItems, toBridgeSampling } from './oscSampleAdapter';
import { buildBridgeDocument } from '../../../src/director3d/bridge/exportBridge';

const items: BlueprintItem[] = [
  {
    id: 'char_jia', label: '甲', x: 0, y: 0, color: '#f59e0b', category: 'person',
    pos3d: { x: -2, y: 0, z: 0 }, rotation3d: { x: 0, y: 0, z: 0 }, scale3d: { x: 1, y: 1, z: 1 },
  },
  {
    id: 'prop_box', label: '木箱', x: 0, y: 0, color: '#8b5cf6', category: 'object',
    pos3d: { x: 3, y: 0.5, z: 2 }, rotation3d: { x: 0, y: 0.4, z: 0 }, scale3d: { x: 1, y: 1, z: 1 },
  },
];

const motionProject: DirectorMotionProjectV1 = {
  schemaVersion: 1,
  durationSeconds: 4,
  loop: false,
  cameraTrack: [
    { id: 'cam-0', time: 0, easing: 'smooth', position: { x: 0, y: 1.6, z: 6 }, target: { x: -2, y: 1.05, z: 0 }, fov: 42 },
    { id: 'cam-1', time: 2, easing: 'smooth', position: { x: -1, y: 1.4, z: 3 }, target: { x: 0, y: 1.05, z: 0 }, fov: 35, trackTargetId: 'char_jia', trackTargetBodyPart: 'torso' },
    { id: 'cam-2', time: 4, easing: 'linear', position: { x: 2, y: 1.8, z: 2 }, target: { x: 2, y: 1.05, z: 0 }, fov: 28, trackTargetId: 'char_jia', trackTargetBodyPart: 'head' },
  ],
  objectTracks: {
    char_jia: [
      { id: 'obj-0', time: 0, easing: 'smooth', position: { x: -2, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, orientToPath: true },
      { id: 'obj-1', time: 4, easing: 'smooth', position: { x: 2, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, orientToPath: true },
    ],
  },
  actionTracks: {},
  customClips: [],
  cameraRigs: [],
};

const doc = buildBridgeDocument({
  name: 'open-storyboard-canvas',
  commit: '1bb197a99a0fea9fce386bb7de9e7bc0d615ee8c',
  items: toBridgeItems(items),
  sampling: toBridgeSampling(motionProject, items),
  cameraId: 'cam_main',
  aspectRatio: '16:9',
});

const outDir = path.resolve(import.meta.dirname, '../../../src/director3d/out');
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'bridge.json');
writeFileSync(outFile, JSON.stringify(doc, null, 2));
console.log(`written: ${outFile}`);
console.log(`frames=${doc.frameCount} cameraFrames=${doc.camera?.frames.length ?? 0} objects=${doc.objects.length} cameraId=${doc.camera?.id}`);