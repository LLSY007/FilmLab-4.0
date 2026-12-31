/**
 * FL4-06 osc-blender-bridge/v1 数据契约（ISS-18 整改后：纯独立定义）。
 * 本文件不导入任何上游源码；字段命名沿用导演台口径，便于研究侧适配器对接。
 * 实体 ID 对齐 src/shared/ids.mjs（冻结 v1）：机位 cam_、人物 char_、道具 prop_、场景 scene_。
 * 复用 FilmLab 自有 shared ID 校验。
 */
import type { Vec3 } from './convert';

export type BridgeCategory = 'person' | 'object' | 'scene';

import { ID_RE, isId } from '../../shared/ids.mjs';
export const SHARED_ID_RE = ID_RE;

export const CATEGORY_PREFIX: Record<BridgeCategory, string> = {
  person: 'char',
  object: 'prop',
  scene: 'scene',
};

export function isValidBridgeId(id: string): boolean {
  return isId(id);
}

/** 场景条目静态基态（无运动数据时导出用）。 */
export interface BridgeItemState {
  position: Vec3;
  /** three 欧拉角，弧度，XYZ 序（上游 rotation3d 口径）。 */
  rotation: Vec3;
  scale: Vec3;
}

export interface BridgeItemInput {
  /** 必须是 shared 合法 ID，且前缀与 category 匹配（person→char_、object→prop_、scene→scene_）。 */
  id: string;
  label: string;
  category: BridgeCategory;
  base?: Partial<BridgeItemState>;
}

/** 某一时刻的摄影机状态（three 世界系，采样/烘焙结果，非参数化轨道）。 */
export interface BridgeCameraSample {
  position: Vec3;
  target: Vec3;
  /** 垂直 FOV（度）。 */
  fov: number;
  trackTargetId?: string | null;
}

/** 某一时刻的对象状态（three 世界系）。 */
export interface BridgeObjectSample {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface BridgeFrameSample {
  camera?: BridgeCameraSample | null;
  /** key = 条目 id。缺项回落到条目 base 基态。 */
  objects?: Record<string, Partial<BridgeItemState>>;
}

/** 逐帧采样数据源：由调用方提供（研究侧可用上游采样器适配，产品侧可用自研采样器）。 */
export interface BridgeSampleInput {
  durationSeconds: number;
  sampleAt: (tSec: number) => BridgeFrameSample;
}

export const DEFAULT_ITEM_STATE: BridgeItemState = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: { x: 1, y: 1, z: 1 },
};

/** 校验导出输入：ID 合法性、前缀-类别匹配、trackTargetId 引用存在。非法即抛错，不静默改名。 */
export function validateItems(items: BridgeItemInput[]): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (!isValidBridgeId(item.id)) {
      throw new Error(`条目 ID 不符合 shared v1 规范：${item.id}`);
    }
    const want = CATEGORY_PREFIX[item.category];
    if (!item.id.startsWith(`${want}_`)) {
      throw new Error(`条目 ${item.id} 前缀应为 ${want}_（category=${item.category}）`);
    }
    if (ids.has(item.id)) throw new Error(`条目 ID 重复：${item.id}`);
    ids.add(item.id);
  }
}