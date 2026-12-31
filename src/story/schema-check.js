// FL4-04｜JSON Schema 最小校验器（零依赖）
// 只支持本项目 schema 用到的关键字：$ref、$defs、type、const、enum、pattern、required、
// properties、additionalProperties（false 或子 schema）、items、minItems、maxItems。
// 用途：确认示例数据符合已发布契约、契约与代码里的必填字段不漂移。
// 不替代完整实现：src/shared 的统一 Schema 冻结后改用其官方校验器。

const SUPPORTED = new Set(['$schema', '$id', 'title', 'description', '$ref', '$defs', 'type', 'const', 'enum', 'pattern', 'required', 'properties', 'additionalProperties', 'items', 'minItems', 'maxItems', 'exclusiveMinimum']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function matchesType(inst, type) {
  switch (type) {
    case 'object': return isObj(inst);
    case 'array': return Array.isArray(inst);
    case 'string': return typeof inst === 'string';
    case 'number': return typeof inst === 'number' && Number.isFinite(inst);
    case 'integer': return Number.isInteger(inst);
    case 'boolean': return typeof inst === 'boolean';
    case 'null': return inst === null;
    default: return false;
  }
}

export function unsupportedKeywords(schema) {
  const found = new Set();
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!isObj(node)) return;
    for (const [key, value] of Object.entries(node)) {
      if (!SUPPORTED.has(key) && !key.startsWith('x-')) found.add(key);
      if (key === 'properties' || key === '$defs') {
        for (const sub of Object.values(value)) walk(sub);
      } else if (key !== 'enum' && key !== 'required' && key !== 'const') {
        walk(value);
      }
    }
  };
  walk(schema);
  return [...found];
}

export function validateAgainstSchema(instance, schema) {
  const errors = [];
  const resolve = (ref) => {
    if (!ref.startsWith('#/')) return null;
    let node = schema;
    for (const part of ref.slice(2).split('/')) node = node?.[part];
    return node ?? null;
  };
  const check = (inst, sch, path) => {
    if (!isObj(sch)) return;
    if (sch.$ref) {
      const target = resolve(sch.$ref);
      if (!target) errors.push(`${path}: 无法解析 $ref ${sch.$ref}`);
      else check(inst, target, path);
      return;
    }
    if (sch.const !== undefined && inst !== sch.const) errors.push(`${path}: 应为常量 ${JSON.stringify(sch.const)}`);
    if (sch.enum && !sch.enum.includes(inst)) errors.push(`${path}: 值 ${JSON.stringify(inst)} 不在枚举中`);
    if (sch.type) {
      const types = Array.isArray(sch.type) ? sch.type : [sch.type];
      if (!types.some((t) => matchesType(inst, t))) {
        errors.push(`${path}: 类型应为 ${types.join('|')}，实际为 ${inst === null ? 'null' : Array.isArray(inst) ? 'array' : typeof inst}`);
        return;
      }
    }
    if (typeof inst === 'number' && sch.exclusiveMinimum !== undefined && !(inst > sch.exclusiveMinimum)) {
      errors.push(`${path}: 数值必须大于 ${sch.exclusiveMinimum}`);
    }
    if (typeof inst === 'string' && sch.pattern && !new RegExp(sch.pattern).test(inst)) {
      errors.push(`${path}: 字符串不匹配 pattern ${sch.pattern}`);
    }
    if (Array.isArray(inst)) {
      if (sch.minItems !== undefined && inst.length < sch.minItems) errors.push(`${path}: 数组至少 ${sch.minItems} 项`);
      if (sch.maxItems !== undefined && inst.length > sch.maxItems) errors.push(`${path}: 数组最多 ${sch.maxItems} 项`);
      if (sch.items) inst.forEach((item, i) => check(item, sch.items, `${path}[${i}]`));
    }
    if (isObj(inst)) {
      for (const key of sch.required || []) {
        if (inst[key] === undefined) errors.push(`${path}: 缺少必填字段 ${key}`);
      }
      for (const [key, value] of Object.entries(inst)) {
        if (sch.properties && sch.properties[key]) check(value, sch.properties[key], `${path}.${key}`);
        else if (isObj(sch.additionalProperties)) check(value, sch.additionalProperties, `${path}.${key}`);
        else if (sch.additionalProperties === false) errors.push(`${path}: 不允许的字段 ${key}`);
      }
    }
  };
  check(instance, schema, '$');
  return errors;
}
