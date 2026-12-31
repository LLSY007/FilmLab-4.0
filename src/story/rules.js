// FL4-04｜故事域业务规则
// 枚举与状态机已由 src/shared/enums.mjs（v1.1 冻结）统一提供，本文件只引用，不再自带副本（#101 任务 1）。
// 本文件保留故事域自己的三样东西：节点类型表、连线允许表、各状态的必填项。
import {
  EDGE_KINDS,
  FLOW_STATUS,
  FLOW_STATUS_TRANSITIONS,
  DOC_STATUS,
  REF_USES,
  REF_STATUS,
  CHARACTER_STATUS,
  BEAT_TYPES,
  PROMPT_MODULES,
  CAMERA_MOVES,
  canTransitionFlow,
} from '../shared/enums.mjs';

// 直接转出 shared 的枚举
export { REF_USES, REF_STATUS, CHARACTER_STATUS, BEAT_TYPES, PROMPT_MODULES, CAMERA_MOVES };

// 故事域内部沿用的别名（规格文档与校验器里已用这些名字）
export const REF_STATUSES = REF_STATUS;
export const CHARACTER_STATUSES = CHARACTER_STATUS;
export const DOC_STATUSES = DOC_STATUS;
export const STATUS_ORDER = FLOW_STATUS;
export const STATUS_FLOW = FLOW_STATUS_TRANSITIONS;

/** 每镜最多启用的提示词模块数：故事域自定上限，不进 shared。 */
export const MAX_PROMPT_MODULES = 4;

/** 节点类型 → 实体集合名。note 为画布便签，不指向实体。 */
export const NODE_TYPES = {
  script: 'script',
  scene: 'scenes',
  shot: 'shots',
  character: 'characters',
  location: 'locations',
  prop: 'props',
  prompt: 'prompts',
  ref: 'refs',
  note: null,
};

/** 允许的连线：kind → [fromType, toType][]。kind 的取值范围来自 shared 的 EDGE_KINDS。 */
export const EDGE_RULES = {
  包含: [['script', 'scene'], ['scene', 'shot']],
  出场: [['scene', 'character']],
  使用: [['scene', 'location'], ['shot', 'location'], ['shot', 'prop']],
  绑定: [['shot', 'prompt'], ['shot', 'ref']],
  继承: [['prompt', 'scene']],
  衔接: [['shot', 'shot']],
  备注: [['note', 'script'], ['note', 'scene'], ['note', 'shot'], ['note', 'character'], ['note', 'location'], ['note', 'prop'], ['note', 'prompt'], ['note', 'ref']],
};

export function isEdgeAllowed(fromType, kind, toType) {
  if (!EDGE_KINDS.includes(kind)) return false;
  return EDGE_RULES[kind].some(([f, t]) => f === fromType && t === toType);
}

/**
 * 镜头与提示词共用的状态机（六态，定义在 shared）：
 * 草案 → 自检通过 → 待生成 → 已生成待检 → 技术验收 → 导演采用；
 * 除导演采用外，任一状态可退回草案；导演采用后只能通过新建版本修订。
 */
export function canTransition(from, to) {
  return canTransitionFlow(from, to);
}

export function statusRank(status) {
  const i = STATUS_ORDER.indexOf(status);
  return i < 0 ? -1 : i;
}

/**
 * 各状态下的必填项。返回缺失项说明数组（空数组表示满足）。
 * prompt 与 shot 共用同一套状态名，但检查的字段不同。口径只此一处，不进 shared。
 */
export function missingForStatus(entityKind, entity) {
  const missing = [];
  const need = (cond, text) => { if (!cond) missing.push(text); };
  switch (entity.status) {
    case '自检通过':
      if (entityKind === 'prompt') {
        const rounds = new Set((entity.selfCheck || []).map((r) => r.round));
        need(rounds.has(1) && rounds.has(2) && rounds.has(3), '三轮自检记录（发现/已改/复查）');
        for (const r of entity.selfCheck || []) {
          need(Array.isArray(r.findings) && Array.isArray(r.fixed) && typeof r.recheck === 'string' && r.recheck.length > 0,
            `自检第 ${r.round} 轮缺少 findings/fixed/recheck`);
        }
        need((entity.fallback || []).length > 0, '回退方案');
        need((entity.acceptanceFrames || []).length > 0, '验收帧');
      } else {
        need(entity.acceptance && (entity.acceptance.frames || []).length > 0, '验收帧');
        need(entity.acceptance && (entity.acceptance.fallback || []).length > 0, '回退方案');
      }
      break;
    case '待生成':
      if (entityKind === 'prompt') {
        need(entity.inputs && entity.inputs.verifiedBy, '输入条件核对人');
        need(entity.inputs && entity.inputs.verifiedAt, '输入条件核对时间');
        need(entity.inputs && entity.inputs.model, '模型');
        need(entity.inputs && entity.inputs.maxSec, '单段上限');
      }
      break;
    case '已生成待检':
      need(entity.resultAssetId, '生成结果素材 ID');
      break;
    case '技术验收':
      need(entity.techAcceptedBy && entity.techAcceptedAt, '技术验收人与时间');
      need(entity.resultAssetId, '生成结果素材 ID');
      break;
    case '导演采用':
      need(entity.directorAdoptedBy && entity.directorAdoptedAt, '导演采用人与时间');
      need(entity.techAcceptedBy && entity.techAcceptedAt, '技术验收人与时间');
      need(entity.resultAssetId, '生成结果素材 ID');
      break;
    default:
      break;
  }
  return missing;
}
