/**
 * 【研究隔离区，勿并入产品 src/】上游采样适配器（ISS-18 整改配套）。
 * 本文件是 src/director3d 与上游 Open Storyboard Canvas 源码的唯一连接点：
 * 调上游 sampleDirectorMotion 逐帧采样，适配为交换桥的纯数据输入 BridgeSampleInput。
 * 上游许可：MIT 仅覆盖新增代码；原项目 Storyboard-Copilot by henjicc/痕继痕迹
 * 为聊天授权（须保留署名+原链接），故本适配器仅限 research/ 研究验证用途。
 */
import type { BlueprintItem, DirectorMotionProjectV1 } from '@/features/canvas/domain/canvasNodes';
import { sampleDirectorMotion } from '@/features/canvas/application/directorMotion';
import type { BridgeSampleInput, BridgeItemInput } from '../../../src/director3d/bridge/types';

/** 上游条目 → 交换桥独立条目（ID 由调用方按 shared 规范给定，此处仅透传）。 */
export function toBridgeItems(items: BlueprintItem[]): BridgeItemInput[] {
  return items.map((item) => ({
    id: item.id,
    label: item.label,
    category: (item.category ?? 'object') as BridgeItemInput['category'],
    base: {
      position: item.pos3d ?? { x: 0, y: 0, z: 0 },
      rotation: item.rotation3d ?? { x: 0, y: 0, z: 0 },
      scale: item.scale3d ?? { x: 1, y: 1, z: 1 },
    },
  }));
}

/** 上游运动工程 → 交换桥逐帧采样数据源（逐帧调上游采样器，纯数据输出）。 */
export function toBridgeSampling(
  motionProject: DirectorMotionProjectV1,
  items: BlueprintItem[],
): BridgeSampleInput {
  return {
    durationSeconds: motionProject.durationSeconds,
    sampleAt: (t: number) => {
      const s = sampleDirectorMotion(motionProject, t, items);
      return {
        camera: s.camera
          ? {
              position: s.camera.position,
              target: s.camera.target,
              fov: s.camera.fov,
              trackTargetId: s.camera.trackTargetId ?? null,
            }
          : null,
        objects: s.objects,
      };
    },
  };
}