// FL4-04｜变更记录与撤销（故事域）
// 需求 9「重要操作可撤销、可恢复、可追溯」在故事域的最小实现：
// 每次字段变更写一条 changelog，撤销按记录反向写回并追加一条记录，不删历史。
// 说明：版本与快照由 src/core 统一管理（FL4-01）；本模块只负责故事域字段级追溯，
// 待 core 的版本管理落地后，changelog 应并入 core 的统一变更日志，届时只保留 applyChange 的校验部分。

import { canTransition } from './rules.js';

const COLLECTION_OF = {
  project: null,
  script: null,
  character: 'characters',
  location: 'locations',
  prop: 'props',
  scene: 'scenes',
  beat: 'beats',
  line: 'lines',
  shot: 'shots',
  prompt: 'prompts',
  ref: 'refs',
};

function locate(project, entity, id) {
  if (entity === 'project') return project.project;
  if (entity === 'script') return project.script;
  const collection = COLLECTION_OF[entity];
  if (!collection) throw new Error(`未知实体类型：${entity}`);
  const found = (project[collection] || []).find((x) => x.id === id);
  if (!found) throw new Error(`找不到实体 ${entity}/${id}`);
  return found;
}

function nextRev(project) {
  return (project.changelog || []).reduce((m, e) => Math.max(m, e.rev || 0), 0) + 1;
}

/**
 * 应用一次字段变更并记录。
 * @param {object} project 原项目（不修改）
 * @param {{entity: string, id: string, field: string, value: any, reason?: string}} change
 * @param {string} actor 操作者
 * @param {string} at ISO 时间
 * @returns {{project: object, rev: number}}
 */
export function applyChange(project, change, actor, at) {
  const next = structuredClone(project);
  const target = locate(next, change.entity, change.id);
  const from = target[change.field];
  if (change.field === 'status' && !canTransition(from, change.value)) {
    throw new Error(`非法状态迁移：${change.entity}/${change.id} 不能从「${from}」迁到「${change.value}」`);
  }
  target[change.field] = change.value;
  const rev = nextRev(next);
  next.changelog.push({ rev, at, actor, entity: change.entity, id: change.id, field: change.field, from, to: change.value, reason: change.reason ?? null });
  return { project: next, rev };
}

/**
 * 撤销一条变更记录：把字段写回 from，并追加一条撤销记录。
 * @returns {{project: object, rev: number}}
 */
export function revertChange(project, rev, actor, at) {
  const next = structuredClone(project);
  const entry = (next.changelog || []).find((e) => e.rev === rev);
  if (!entry) throw new Error(`找不到变更记录 #${rev}`);
  const target = locate(next, entry.entity, entry.id);
  if (entry.field === 'status' && !canTransition(target.status, entry.from)) {
    throw new Error(`无法撤销：${entry.entity}/${entry.id} 不能从「${target.status}」回到「${entry.from}」`);
  }
  const current = target[entry.field];
  target[entry.field] = entry.from;
  const newRev = nextRev(next);
  next.changelog.push({ rev: newRev, at, actor, entity: entry.entity, id: entry.id, field: entry.field, from: current, to: entry.from, reason: `撤销 #${rev}`, reverts: rev });
  return { project: next, rev: newRev };
}
