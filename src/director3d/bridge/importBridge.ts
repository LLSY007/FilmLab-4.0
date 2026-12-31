/**
 * FL4-06 Blender → 导演台反向导入（#101 第 4 条）。
 * 输入：Blender Python 侧逐帧烘焙导出的 JSON（blender_export.py 产物，blender 世界系）。
 * 输出：导演台（three 世界系）关键帧工程 + 故事域 camera.from/to 静态端点投影。
 * 纯独立实现：不导入上游源码；ID 按 src/shared/ids.mjs 规范校验/分配。
 * 往返口径：位置/姿态/缩放为无损换轴；缓动统一烘焙为 linear 关键帧（参数化缓动不保留，如实声明）。
 */
import * as THREE from 'three';
import {
  BRIDGE_FPS, blenderToThreeVec, blenderQuatToThree, fovFromLens,
  type Vec3, type Quat,
} from './convert';
import { isValidBridgeId, CATEGORY_PREFIX, type BridgeCategory } from './types';

// ---------- Blender 导出格式（blender_export.py 契约） ----------

export interface BlenderExportCameraKeyframe {
  frame: number;
  location: Vec3;
  rotationQuaternion: Quat;
  lensMm: number;
}

export interface BlenderExportObjectKeyframe {
  frame: number;
  location: Vec3;
  rotationQuaternion: Quat;
  scale: Vec3;
}

export interface BlenderExportDocument {
  schema: 'blender-director-export/v1';
  fps: number;
  frameStart: number;
  frameEnd: number;
  sensor: { fit: 'VERTICAL'; heightMm: number };
  camera: { name: string; keyframes: BlenderExportCameraKeyframe[] } | null;
  objects: Array<{
    name: string;
    category?: BridgeCategory;
    keyframes: BlenderExportObjectKeyframe[];
  }>;
}

// ---------- 导演台工程格式（three 世界系，V1 单对象单轨道口径） ----------

export interface DirectorCameraKeyframe {
  id: string;
  time: number;
  easing: 'linear';
  position: Vec3;
  target: Vec3;
  fov: number;
}

export interface DirectorObjectKeyframe {
  id: string;
  time: number;
  easing: 'linear';
  position: Vec3;
  /** three 欧拉角（弧度，XYZ 序，上游 rotation3d 口径）。 */
  rotation: Vec3;
  scale: Vec3;
}

export interface DirectorMotionProject {
  schemaVersion: 1;
  durationSeconds: number;
  loop: false;
  cameraTrack: DirectorCameraKeyframe[];
  objectTracks: Record<string, DirectorObjectKeyframe[]>;
  actionTracks: Record<string, never>;
  customClips: never[];
  cameraRigs: never[];
}

export interface DirectorItem {
  id: string;
  label: string;
  category: BridgeCategory;
  pos3d: Vec3;
  rotation3d: Vec3;
  scale3d: Vec3;
}

/** 故事域机位投影（src/story/camera.js 口径）：首尾帧静态端点。 */
export interface StoryCameraProjection {
  camId: string;
  from: Vec3;
  to: Vec3 | null;
  target: Vec3;
  focalLengthMm: number;
  focalLengthToMm: number | null;
}

export interface ReverseImportResult {
  items: DirectorItem[];
  motion: DirectorMotionProject;
  storyCamera: StoryCameraProjection | null;
  warnings: string[];
}

export interface ReverseImportOptions {
  /** 摄影机前方取注视点的距离（米）。Blender 不存 target，由 -Z 前向重建。 */
  targetDistance?: number;
  /** 机位实体 ID（cam_ 前缀）。缺省 cam_main。 */
  cameraId?: string;
}

const TARGET_DISTANCE_DEFAULT = 3;

function slugify(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
  return s.length >= 2 ? s : 'obj';
}

/** 名字 → shared 合法 ID：已合法直接用；否则按类别前缀 + slug 分配。 */
export function toEntityId(name: string, category: BridgeCategory): string {
  if (isValidBridgeId(name) && name.startsWith(`${CATEGORY_PREFIX[category]}_`)) return name;
  return `${CATEGORY_PREFIX[category]}_${slugify(name)}`;
}

/** blender 四元数 → three 欧拉角（弧度，XYZ 序）。 */
export function blenderQuatToThreeEuler(q: Quat): Vec3 {
  const t = blenderQuatToThree(q);
  const e = new THREE.Euler().setFromQuaternion(
    new THREE.Quaternion(t.x, t.y, t.z, t.w), 'XYZ',
  );
  return { x: e.x, y: e.y, z: e.z };
}

/** 由机位与姿态沿 -Z 前向重建注视点（three 系）。 */
export function targetFromQuaternion(position: Vec3, qThree: Quat, distance: number): Vec3 {
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(
    new THREE.Quaternion(qThree.x, qThree.y, qThree.z, qThree.w),
  );
  return {
    x: position.x + fwd.x * distance,
    y: position.y + fwd.y * distance,
    z: position.z + fwd.z * distance,
  };
}

function nearlyEqualVec(a: Vec3, b: Vec3, eps = 1e-9): boolean {
  return Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps && Math.abs(a.z - b.z) < eps;
}

export function importFromBlender(
  doc: BlenderExportDocument,
  options: ReverseImportOptions = {},
): ReverseImportResult {
  const warnings: string[] = [];
  if (doc.schema !== 'blender-director-export/v1') {
    throw new Error(`不支持的导出格式：${doc.schema}`);
  }
  if (!(doc.fps > 0) || doc.frameEnd < doc.frameStart) {
    throw new Error('帧率/帧范围非法');
  }
  if (doc.sensor?.fit !== 'VERTICAL' || !(doc.sensor?.heightMm > 0)) {
    warnings.push('传感器口径非 VERTICAL，焦距→FOV 换算按 24mm 高度口径处理，取景可能不一致');
  }
  const targetDistance = options.targetDistance ?? TARGET_DISTANCE_DEFAULT;
  const name = doc.camera?.name;
  const cameraId = options.cameraId ?? (name && isValidBridgeId(name) && name.startsWith('cam_') ? name : 'cam_main');
  if (!isValidBridgeId(cameraId) || !cameraId.startsWith('cam_')) {
    throw new Error(`机位 ID 应为 cam_ 前缀的 shared v1 合法 ID：${cameraId}`);
  }

  const tOf = (frame: number) => (frame - doc.frameStart) / doc.fps;
  const duration = (doc.frameEnd - doc.frameStart) / doc.fps;

  // ---- 对象 ----
  const items: DirectorItem[] = [];
  const objectTracks: Record<string, DirectorObjectKeyframe[]> = {};
  const usedIds = new Set<string>();
  for (const obj of doc.objects) {
    const category: BridgeCategory = obj.category ?? 'object';
    let id = toEntityId(obj.name, category);
    let n = 2;
    while (usedIds.has(id)) { id = `${toEntityId(obj.name, category)}-${n++}`; }
    usedIds.add(id);
    if (obj.keyframes.length === 0) {
      warnings.push(`对象 ${obj.name} 无关键帧，按原点基态导入`);
    }
    const track: DirectorObjectKeyframe[] = obj.keyframes.map((kf, i) => ({
      id: `kf_${slugify(obj.name)}-${i}`,
      time: tOf(kf.frame),
      easing: 'linear',
      position: blenderToThreeVec(kf.location),
      rotation: blenderQuatToThreeEuler(kf.rotationQuaternion),
      scale: { x: kf.scale.x, y: kf.scale.z, z: kf.scale.y },
    }));
    const first = track[0];
    items.push({
      id, label: obj.name, category,
      pos3d: first?.position ?? { x: 0, y: 0, z: 0 },
      rotation3d: first?.rotation ?? { x: 0, y: 0, z: 0 },
      scale3d: first?.scale ?? { x: 1, y: 1, z: 1 },
    });
    objectTracks[id] = track;
  }

  // ---- 摄影机 ----
  const cameraTrack: DirectorCameraKeyframe[] = [];
  let storyCamera: StoryCameraProjection | null = null;
  if (doc.camera && doc.camera.keyframes.length > 0) {
    const kfs = [...doc.camera.keyframes].sort((a, b) => a.frame - b.frame);
    const sensorH = doc.sensor?.heightMm ?? 24;
    for (let i = 0; i < kfs.length; i += 1) {
      const kf = kfs[i];
      const position = blenderToThreeVec(kf.location);
      const qThree = blenderQuatToThree(kf.rotationQuaternion);
      cameraTrack.push({
        id: `kf_cam-${i}`,
        time: tOf(kf.frame),
        easing: 'linear',
        position,
        target: targetFromQuaternion(position, qThree, targetDistance),
        fov: fovFromLens(kf.lensMm),
      });
    }
    const first = kfs[0];
    const last = kfs[kfs.length - 1];
    const from = blenderToThreeVec(first.location);
    const to = blenderToThreeVec(last.location);
    const firstQ = blenderQuatToThree(first.rotationQuaternion);
    storyCamera = {
      camId: cameraId,
      from,
      to: nearlyEqualVec(from, to) ? null : to,
      target: targetFromQuaternion(from, firstQ, targetDistance),
      focalLengthMm: first.lensMm,
      focalLengthToMm: Math.abs(first.lensMm - last.lensMm) < 1e-9 ? null : last.lensMm,
    };
    if (sensorH !== 24) {
      warnings.push(`传感器高度 ${sensorH}mm ≠ 24mm 口径，故事域 fovDeg 换算存在口径差`);
    }
    if (kfs.length > 2) {
      warnings.push('多关键帧运镜投影到故事域仅保留首尾端点（from/to 线性），中间路径以导演台轨道为准');
    }
    warnings.push('缓动已烘焙为逐帧 linear 关键帧，参数化缓动/rig 约束不保留');
  }

  const motion: DirectorMotionProject = {
    schemaVersion: 1,
    durationSeconds: duration,
    loop: false,
    cameraTrack,
    objectTracks,
    actionTracks: {},
    customClips: [],
    cameraRigs: [],
  };
  return { items, motion, storyCamera, warnings };
}

export { BRIDGE_FPS };