/**
 * FL4-06 交换桥：Open Storyboard Canvas（Three.js，Y-up）<-> Blender（Z-up）换算。
 * 独立实现，不修改上游代码。
 *
 * 坐标映射与 Blender 官方 glTF 导入器一致：(x, y, z)_three -> (x, -z, y)_blender，
 * 即绕 X 轴 +90° 的基变换 M（右手系保持，det=+1）。
 * 摄影机局部约定两边相同（朝 -Z 看、+Y 为上），姿态为场景根整体旋转（左乘）：
 *   q_blender = Rx(+90°) * q_three（共轭写法已数值实验证伪，见下方 threeQuatToBlender）
 * 焦距口径沿用上游 cameraLens.ts：垂直 FOV、24mm 传感器高度，f = 12 / tan(fov/2)。
 */
import * as THREE from 'three';

export const BRIDGE_FPS = 24; // 上游时间轴编辑口径（docs/director-previsualization.md）
export const SENSOR_HEIGHT_MM = 24; // 上游 focalLengthFromFov 的传感器高度口径

export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

export function threeToBlenderVec(v: Vec3): Vec3 {
  return { x: v.x, y: -v.z, z: v.y };
}

export function blenderToThreeVec(v: Vec3): Vec3 {
  return { x: v.x, y: v.z, z: -v.y };
}

/** 轴重排下的缩放：three (sx, sy, sz) -> blender (sx, sz, sy)。 */
export function threeToBlenderScale(s: Vec3): Vec3 {
  return { x: s.x, y: s.z, z: s.y };
}

const BASIS = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const BASIS_INV = BASIS.clone().invert();

/**
 * 姿态换算 = 场景根整体绕 X +90°（与 Blender glTF 导入器同约定）：
 *   q_blender = Rx(+90°) * q_three（左乘，局部轴约定两边一致，不做共轭）。
 * 已用 three.js 数值实验验证：相机 -Z 前向与物体三个局部轴换轴后逐轴吻合。
 */
export function threeQuatToBlender(q: Quat): Quat {
  const out = BASIS.clone().multiply(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  return { x: out.x, y: out.y, z: out.z, w: out.w };
}

export function blenderQuatToThree(q: Quat): Quat {
  const out = BASIS_INV.clone().multiply(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  return { x: out.x, y: out.y, z: out.z, w: out.w };
}

/** three 欧拉角（弧度，XYZ 序，上游 rotation3d/freeRotation 口径）-> blender 四元数。 */
export function threeEulerToBlenderQuat(e: Vec3): Quat {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(e.x, e.y, e.z, 'XYZ'));
  return threeQuatToBlender({ x: q.x, y: q.y, z: q.z, w: q.w });
}

/** 由机位与注视点求 three 空间相机姿态（-Z 朝目标，+Y 为上，与 Object3D.lookAt 一致）。 */
export function cameraQuaternionFromLookAt(position: Vec3, target: Vec3): Quat {
  const eye = new THREE.Vector3(position.x, position.y, position.z);
  const aim = new THREE.Vector3(target.x, target.y, target.z);
  if (eye.distanceToSquared(aim) < 1e-12) {
    return { x: 0, y: 0, z: 0, w: 1 }; // 退化：机位与目标重合，保持单位姿态
  }
  const up = new THREE.Vector3(0, 1, 0);
  // 视线与 up 平行时换一个 up，避免 lookAt 退化
  const dir = aim.clone().sub(eye).normalize();
  if (Math.abs(dir.dot(up)) > 0.9999) up.set(0, 0, 1);
  const m = new THREE.Matrix4().lookAt(eye, aim, up);
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}

/** 垂直 FOV（度）-> 35mm 等效焦距（mm），与上游 focalLengthFromFov 同式。 */
export function lensFromFov(fovDeg: number): number {
  return (SENSOR_HEIGHT_MM / 2) / Math.tan((Math.max(1, Math.min(179, fovDeg)) * Math.PI) / 360);
}

/** 焦距（mm，24mm 传感器高度、VERTICAL fit）-> 垂直 FOV（度）。 */
export function fovFromLens(lensMm: number): number {
  return (2 * Math.atan(SENSOR_HEIGHT_MM / 2 / Math.max(0.01, lensMm)) * 180) / Math.PI;
}

/** 画幅字符串（如 "16:9"）-> 渲染分辨率（长边 1920）。 */
export function resolutionFromAspect(aspect: string | undefined): { width: number; height: number } {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect ?? '16:9');
  const ratio = m ? Number(m[1]) / Number(m[2]) : 16 / 9;
  return ratio >= 1
    ? { width: 1920, height: Math.round(1920 / ratio) }
    : { width: Math.round(1920 * ratio), height: 1920 };
}