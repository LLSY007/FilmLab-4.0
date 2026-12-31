/** three 类型由 @types/three（devDependency，与运行时 0.179.1 同版本线）提供。 */
/** FilmLab 自有冻结模块（src/shared/ids.mjs），运行时直连，类型按冻结 v1 声明。 */
declare module '*/shared/ids.mjs' {
  export const ID_RE: RegExp;
  export const ID_PREFIX: Record<string, string>;
  export function isId(value: unknown): boolean;
  export function idPrefix(value: unknown): string | null;
  export function checkId(id: string, entityType: string): { ok: boolean; error?: string };
  export function newId(entityType: string): string;
}