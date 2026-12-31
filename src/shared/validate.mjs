// FilmLab 4.0｜src/shared/validate.mjs (Frozen v1)
// 同步项目校验器：直接作为 src/core/store.mjs openStore(projectDir, validateProject) 的参数。

import { checkId, isId } from './ids.mjs';
import { ASSET_KINDS, CANVAS_NODE_KINDS, SCHEMA_VERSION } from './schema.mjs';

const FORBIDDEN_URL_RE = /^(blob:|data:)/i;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`FilmLabProject 校验失败：${msg}`);
}

function scanForForbiddenUrls(value, path = '$') {
  if (typeof value === 'string') {
    if (FORBIDDEN_URL_RE.test(value.trim())) {
      throw new Error(`FilmLabProject 校验失败：${path} 禁止持久化 blob:/data: URL`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) scanForForbiddenUrls(value[i], `${path}[${i}]`);
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) scanForForbiddenUrls(v, `${path}.${k}`);
  }
}

export function validateProject(project) {
  assert(isPlainObject(project), '根节点必须是对象');
  assert(project.schemaVersion === SCHEMA_VERSION, `schemaVersion 必须为 ${SCHEMA_VERSION}`);
  const projIdCheck = checkId(project.id, 'project');
  assert(projIdCheck.ok, projIdCheck.error);
  assert(typeof project.name === 'string' && project.name.trim().length > 0, 'name 不能为空');

  // 禁止 blob: / data: URL 落盘
  scanForForbiddenUrls(project);

  // 1. assets 校验
  assert(isPlainObject(project.assets), 'assets 必须是字典');
  for (const [key, asset] of Object.entries(project.assets)) {
    assert(isPlainObject(asset), `assets.${key} 必须是对象`);
    const idOk = checkId(asset.id, 'asset');
    assert(idOk.ok && asset.id === key, `assets.${key} ID 不一致或不合法`);
    assert(ASSET_KINDS.includes(asset.kind), `assets.${key}.kind 非法：${asset.kind}`);
    assert(
      typeof asset.path === 'string' &&
        asset.path.length > 0 &&
        !asset.path.startsWith('/') &&
        !asset.path.includes('..'),
      `assets.${key}.path 必须是项目内相对路径`
    );
    if (asset.sha256 !== undefined) {
      assert(typeof asset.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(asset.sha256), `assets.${key}.sha256 格式非法`);
    }
    if (asset.bytes !== undefined) {
      assert(typeof asset.bytes === 'number' && asset.bytes >= 0, `assets.${key}.bytes 必须是非负数`);
    }
  }

  // 2. canvas 校验
  assert(isPlainObject(project.canvas), 'canvas 必须是对象');
  const { viewport, nodes, edges, groups } = project.canvas;
  assert(
    isPlainObject(viewport) &&
      typeof viewport.x === 'number' &&
      typeof viewport.y === 'number' &&
      typeof viewport.zoom === 'number' &&
      viewport.zoom > 0,
    'canvas.viewport 需要合法的 x/y/zoom(>0)'
  );
  assert(isPlainObject(nodes), 'canvas.nodes 必须是字典');
  assert(isPlainObject(edges), 'canvas.edges 必须是字典');
  assert(isPlainObject(groups), 'canvas.groups 必须是字典');

  for (const [key, group] of Object.entries(groups)) {
    assert(isPlainObject(group), `canvas.groups.${key} 必须是对象`);
    const idOk = checkId(group.id, 'group');
    assert(idOk.ok && group.id === key, `canvas.groups.${key} ID 不一致或不合法`);
    assert(typeof group.title === 'string', `canvas.groups.${key}.title 必须是字符串`);
  }

  for (const [key, node] of Object.entries(nodes)) {
    assert(isPlainObject(node), `canvas.nodes.${key} 必须是对象`);
    const idOk = checkId(node.id, 'node');
    assert(idOk.ok && node.id === key, `canvas.nodes.${key} ID 不一致或不合法`);
    assert(CANVAS_NODE_KINDS.includes(node.kind), `canvas.nodes.${key}.kind 非法：${node.kind}`);
    assert(typeof node.x === 'number' && typeof node.y === 'number', `canvas.nodes.${key} 缺少数值坐标 x/y`);
    if (node.assetId !== undefined && node.assetId !== null) {
      assert(Boolean(project.assets[node.assetId]), `canvas.nodes.${key}.assetId 引用不存在：${node.assetId}`);
    }
    if (node.groupId !== undefined && node.groupId !== null) {
      assert(Boolean(groups[node.groupId]), `canvas.nodes.${key}.groupId 引用不存在：${node.groupId}`);
    }
    if (node.entityId !== undefined && node.entityId !== null) {
      assert(isId(node.entityId), `canvas.nodes.${key}.entityId 非法：${node.entityId}`);
    }
  }

  for (const [key, edge] of Object.entries(edges)) {
    assert(isPlainObject(edge), `canvas.edges.${key} 必须是对象`);
    const idOk = checkId(edge.id, 'edge');
    assert(idOk.ok && edge.id === key, `canvas.edges.${key} ID 不一致或不合法`);
    assert(Boolean(nodes[edge.from]), `canvas.edges.${key}.from 节点不存在：${edge.from}`);
    assert(Boolean(nodes[edge.to]), `canvas.edges.${key}.to 节点不存在：${edge.to}`);
  }

  // 3. story / tasks / reviews / timeline 基础结构校验
  assert(isPlainObject(project.story), 'story 必须是对象');
  for (const col of ['scenes', 'shots', 'characters', 'locations', 'props', 'prompts', 'refs']) {
    assert(isPlainObject(project.story[col]), `story.${col} 必须是字典`);
  }
  assert(isPlainObject(project.tasks), 'tasks 必须是字典');
  assert(isPlainObject(project.reviews), 'reviews 必须是字典');
  assert(isPlainObject(project.timeline) && Array.isArray(project.timeline.tracks), 'timeline.tracks 必须是数组');

  return true;
}
