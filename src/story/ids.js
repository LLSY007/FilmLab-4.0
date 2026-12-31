// FL4-04｜故事域 ID 规则
// src/shared/ids.mjs 已冻结（v1），故事域不再自带规则，直接转出，保证与画布、核心、协作各域一致。
// 约束：后缀只允许小写字母、数字和连字符，不允许下划线（shared v1）。
export { ID_PREFIX, ID_RE, isId, idPrefix, checkId, newId } from '../shared/ids.mjs';
