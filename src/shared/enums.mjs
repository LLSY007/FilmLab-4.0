// FilmLab 4.0｜src/shared/enums.mjs (Frozen v1.1)
// 统一共享枚举与状态机：完全向后兼容 v1，供 story / canvas / workflow / director3d / host 共用。

export const EDGE_KINDS = ['包含', '出场', '使用', '绑定', '继承', '衔接', '备注'];

export const FLOW_STATUS = ['草案', '自检通过', '待生成', '已生成待检', '技术验收', '导演采用'];

export const FLOW_STATUS_TRANSITIONS = {
  草案: ['自检通过'],
  自检通过: ['待生成', '草案'],
  待生成: ['已生成待检', '草案'],
  已生成待检: ['技术验收', '草案'],
  技术验收: ['导演采用', '草案'],
  导演采用: [],
};

export const DOC_STATUS = ['草案', '自检通过', '已验收'];

export const REF_USES = ['身份', '材质', '空间', '首帧', '尾帧'];

export const REF_STATUS = ['已测试', '用户确认', '未试', '未建立'];

export const CHARACTER_STATUS = ['定版', '暂定', '仅参考'];

export const BEAT_TYPES = ['进入信息', '冲突', '动作', '揭示', '离开信息'];

export const PROMPT_MODULES = [
  '身份', '肢体', '空间', '自然物理', '服饰',
  '摄影', '灯光', '历史', '群体', '道具', '声音',
];

export const CAMERA_MOVES = ['固定', '平移', '旋转', '变焦', '复合'];

// AI 员工只读浮层六状态（对齐 FL4-05 交互规范）
export const AGENT_STATES = ['idle', 'queued', 'running', 'done', 'blocked', 'failed'];

export function canTransitionFlow(from, to) {
  return Array.isArray(FLOW_STATUS_TRANSITIONS[from]) && FLOW_STATUS_TRANSITIONS[from].includes(to);
}
