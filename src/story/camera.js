// FL4-04｜镜头机位：与 osc-blender-bridge/v1（FL4-06，#83 采纳为接口草案）对齐
// 约定（与 src/director3d/bridge/convert.ts 一致）：
//   - 故事域机位坐标是导演台（Three.js）世界坐标：x 向东、y 向上、z 向南，单位米。
//   - 摄影机朝向由「机位 + 注视点」决定（-Z 朝目标、+Y 为上，同 Object3D.lookAt）。
//   - 焦距口径：24 mm 传感器高度、VERTICAL fit，f = 12 / tan(fov/2)，fov 为垂直视角。
//   - 换算到 Blender（(x,y,z)→(x,-z,y)，姿态 q_b = Rx(+90°)·q_t）由 director3d 的交换桥负责，
//     本模块只提供桥的「源」一侧：position、target、fovDeg、lensMm。
export const SENSOR_HEIGHT_MM = 24;

/** 焦距（mm）→ 垂直 FOV（度）。 */
export function fovFromLensMm(lensMm, sensorHeightMm = SENSOR_HEIGHT_MM) {
  return (2 * Math.atan(sensorHeightMm / 2 / Math.max(0.01, lensMm)) * 180) / Math.PI;
}

/** 垂直 FOV（度）→ 焦距（mm）。 */
export function lensMmFromFov(fovDeg, sensorHeightMm = SENSOR_HEIGHT_MM) {
  return sensorHeightMm / 2 / Math.tan((Math.max(1, Math.min(179, fovDeg)) * Math.PI) / 360);
}

const lerp = (a, b, k) => a + (b - a) * k;

/**
 * 取镜头在 tSec 时刻的机位（导演台世界坐标）。
 * 固定机位：position = from。非固定：from → to 线性插值。
 * 变焦或复合：focalLengthMm → focalLengthToMm 线性插值。
 * target 为空表示朝向未定义，由导演台或 Blender 侧给定，本模块不猜。
 * @returns {{position: {x:number,y:number,z:number}, target: {x:number,y:number,z:number}|null, lensMm: number, fovDeg: number, move: string}}
 */
export function cameraAt(shot, tSec) {
  const cam = shot.camera;
  const duration = shot.durationSec;
  const k = duration > 0 ? Math.min(1, Math.max(0, tSec / duration)) : 0;
  const position = cam.to
    ? { x: lerp(cam.from.x, cam.to.x, k), y: lerp(cam.from.y, cam.to.y, k), z: lerp(cam.from.z, cam.to.z, k) }
    : { x: cam.from.x, y: cam.from.y, z: cam.from.z };
  const lensTo = cam.focalLengthToMm ?? cam.focalLengthMm;
  const lensMm = lerp(cam.focalLengthMm, lensTo, k);
  return {
    position,
    target: cam.target ? { x: cam.target.x, y: cam.target.y, z: cam.target.z } : null,
    lensMm,
    fovDeg: fovFromLensMm(lensMm),
    move: cam.move,
  };
}

/** from → to 的直线距离（米）；固定机位返回 0。 */
export function travelDistance(cam) {
  if (!cam.to) return 0;
  return Math.hypot(cam.to.x - cam.from.x, cam.to.y - cam.from.y, cam.to.z - cam.from.z);
}
