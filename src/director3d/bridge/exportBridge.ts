/** FilmLab 通过 BridgeSampleInput.sampleAt 接受逐帧状态。 */
import {
  BRIDGE_FPS, SENSOR_HEIGHT_MM, threeToBlenderVec, threeToBlenderScale,
  threeEulerToBlenderQuat, threeQuatToBlender, cameraQuaternionFromLookAt,
  lensFromFov, resolutionFromAspect, type Vec3, type Quat,
} from './convert';
import {
  DEFAULT_ITEM_STATE, isValidBridgeId, validateItems,
  type BridgeCategory, type BridgeItemInput, type BridgeSampleInput,
} from './types';

export interface BridgeCameraFrame {
  frame: number;          // Blender 帧号（1 起）
  t: number;              // 秒
  location: Vec3;         // blender 世界坐标（米）
  rotationQuaternion: Quat;
  lensMm: number;
  fovDeg: number;         // 垂直 FOV，留作核对
  target: Vec3;           // blender 系注视点（调试/约束用）
  trackTargetId?: string | null;
}

export interface BridgeObjectFrame {
  frame: number;
  t: number;
  location: Vec3;
  rotationQuaternion: Quat;
  scale: Vec3;
}

export interface BridgeObject {
  id: string;
  label: string;
  category: BridgeCategory;
  frames: BridgeObjectFrame[];
}

export interface BridgeDocument {
  schema: 'osc-blender-bridge/v1';
  source: { project: string; commit: string };
  fps: number;
  durationSeconds: number;
  frameCount: number;
  sensor: { fit: 'VERTICAL'; heightMm: number };
  resolution: { width: number; height: number };
  aspectRatio: string;
  camera: { id: string; frames: BridgeCameraFrame[] } | null;
  objects: BridgeObject[];
  /** 供取景一致性核对的世界点（blender 系）。 */
  probePoints: Vec3[];
}

export interface ExportInput {
  name: string;
  commit: string;
  items: BridgeItemInput[];
  /** 逐帧采样数据源；缺省导出静态基态。 */
  sampling?: BridgeSampleInput;
  /** 机位实体 ID，须符合 shared v1 且 cam_ 前缀，默认 cam_main。 */
  cameraId?: string;
  aspectRatio?: string;
  probePointsThree?: Vec3[];
}

export function buildBridgeDocument(input: ExportInput): BridgeDocument {
  validateItems(input.items);
  const cameraId = input.cameraId ?? 'cam_main';
  if (!isValidBridgeId(cameraId) || !cameraId.startsWith('cam_')) {
    throw new Error(`机位 ID 应为 cam_ 前缀的 shared v1 合法 ID：${cameraId}`);
  }
  const fps = BRIDGE_FPS;
  const duration = input.sampling?.durationSeconds ?? 0;
  const frameCount = Math.max(1, Math.round(duration * fps) + 1);
  const aspectRatio = input.aspectRatio ?? '16:9';
  const cameraFrames: BridgeCameraFrame[] = [];
  const objectFrames = new Map<string, BridgeObjectFrame[]>(
    input.items.map((item) => [item.id, []]),
  );
  const itemIds = new Set(input.items.map((i) => i.id));

  for (let f = 0; f < frameCount; f += 1) {
    const t = f / fps;
    const sampled = input.sampling ? input.sampling.sampleAt(t) : null;
    if (sampled?.camera) {
      const cam = sampled.camera;
      if (cam.trackTargetId != null && !itemIds.has(cam.trackTargetId)) {
        throw new Error(`trackTargetId 引用了不存在的条目：${cam.trackTargetId}`);
      }
      const qThree = cameraQuaternionFromLookAt(cam.position, cam.target);
      cameraFrames.push({
        frame: f + 1,
        t,
        location: threeToBlenderVec(cam.position),
        rotationQuaternion: threeQuatToBlender(qThree),
        lensMm: lensFromFov(cam.fov),
        fovDeg: cam.fov,
        target: threeToBlenderVec(cam.target),
        trackTargetId: cam.trackTargetId ?? null,
      });
    }
    for (const item of input.items) {
      const base = { ...DEFAULT_ITEM_STATE, ...item.base };
      const state = { ...base, ...(sampled?.objects?.[item.id] ?? {}) };
      objectFrames.get(item.id)!.push({
        frame: f + 1,
        t,
        location: threeToBlenderVec(state.position),
        rotationQuaternion: threeEulerToBlenderQuat(state.rotation),
        scale: threeToBlenderScale(state.scale),
      });
    }
  }

  return {
    schema: 'osc-blender-bridge/v1',
    source: { project: input.name, commit: input.commit },
    fps,
    durationSeconds: duration,
    frameCount,
    sensor: { fit: 'VERTICAL', heightMm: SENSOR_HEIGHT_MM },
    resolution: resolutionFromAspect(aspectRatio),
    aspectRatio,
    camera: cameraFrames.length > 0 ? { id: cameraId, frames: cameraFrames } : null,
    objects: input.items.map((item) => ({
      id: item.id,
      label: item.label,
      category: item.category,
      frames: objectFrames.get(item.id)!,
    })),
    probePoints: (input.probePointsThree ?? [
      { x: 0, y: 1, z: 0 }, { x: 3, y: 1.05, z: 2 }, { x: -2, y: 0.5, z: -3 },
    ]).map(threeToBlenderVec),
  };
}