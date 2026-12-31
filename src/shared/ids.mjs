// FilmLab 4.0｜src/shared/ids.mjs (Frozen v1)
// 统一实体 ID 规范：所有模块共享，禁止各自硬编码不兼容前缀。

export const ID_PREFIX = {
  project: 'proj',
  script: 'script',
  scene: 'scene',
  beat: 'beat',
  line: 'line',
  character: 'char',
  location: 'loc',
  prop: 'prop',
  shot: 'shot',
  prompt: 'prompt',
  ref: 'ref',
  asset: 'asset',
  node: 'node',
  edge: 'edge',
  group: 'grp',
  task: 'task',
  revision: 'rev',
  review: 'review',
  camera: 'cam',
};

const SUFFIX = '[a-z0-9][a-z0-9-]{1,31}';
const PREFIXES = Object.values(ID_PREFIX).join('|');
export const ID_RE = new RegExp(`^(${PREFIXES})_${SUFFIX}$`);

export function isId(value) {
  return typeof value === 'string' && ID_RE.test(value);
}

export function idPrefix(value) {
  if (!isId(value)) return null;
  return value.split('_')[0];
}

export function checkId(id, entityType) {
  if (!isId(id)) return { ok: false, error: `ID 不合法：${String(id)}` };
  const expected = ID_PREFIX[entityType];
  if (!expected) return { ok: false, error: `未知实体类型：${String(entityType)}` };
  const actual = idPrefix(id);
  if (actual !== expected) {
    return { ok: false, error: `ID 前缀应为 ${expected}_，实际为 ${actual}_（${id}）` };
  }
  return { ok: true };
}

export function newId(entityType) {
  const prefix = ID_PREFIX[entityType];
  if (!prefix) throw new Error(`未知实体类型：${String(entityType)}`);
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);
  return `${prefix}_${suffix}`;
}
