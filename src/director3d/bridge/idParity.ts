/**
 * ID 防漂移对照：直接读团队冻结的 src/shared/ids.mjs（FilmLab 自有代码，非上游），
 * 供单测校验 types.ts 内独立转录的 SHARED_ID_RE 与冻结 v1 逐字符一致。
 * 仅测试用途；产品路径不依赖本文件。
 */
// @ts-ignore -- shared 冻结模块为 .mjs，vitest/vite-node 运行时直接解析
import { ID_RE } from '../../shared/ids.mjs';

export const SHARED_ID_RE_SOURCE: string = (ID_RE as RegExp).source;