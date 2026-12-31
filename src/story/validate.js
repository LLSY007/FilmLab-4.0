// FL4-04｜项目数据校验（结构、引用、节点连线、状态），并汇总关联/一致性/继承三类检查
// 零依赖；结构契约另见 specs/story/story-project.schema.json（供其他模块消费）。
import { ID_PREFIX, checkId } from './ids.js';
import {
  REF_USES, REF_STATUSES, CHARACTER_STATUSES, CAMERA_MOVES, BEAT_TYPES, DOC_STATUSES,
  NODE_TYPES, isEdgeAllowed, STATUS_ORDER, canTransition, statusRank, missingForStatus,
} from './rules.js';
import { storyShotLinks } from './links.js';
import { characterConsistency } from './consistency.js';
import { resolveAllPrompts } from './inherit.js';
import { toStoryView } from './view.js';
import { travelDistance } from './camera.js';
import { buildWorkflowPackage } from './workflowBridge.js';
import { validateProject as validateSharedProject } from '../shared/validate.mjs';


const TRACK_KINDS = ['dialogue', 'action', 'ambience', 'music'];
const byId = (list, id) => (list || []).find((x) => x.id === id) || null;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyStr = (v) => typeof v === 'string' && v.length > 0;

/** 各集合的实体类型名（用于 ID 前缀校验）。 */
const COLLECTIONS = {
  characters: 'character',
  locations: 'location',
  props: 'prop',
  scenes: 'scene',
  beats: 'beat',
  lines: 'line',
  shots: 'shot',
  prompts: 'prompt',
  refs: 'ref',
  nodes: 'node',
  edges: 'edge',
};

export const REQUIRED_FIELDS = {
  characters: ['name', 'identity', 'masterRef', 'status'],
  locations: ['name', 'interior', 'keyLight', 'axis', 'status'],
  props: ['name', 'initialState', 'status'],
  scenes: ['scriptId', 'order', 'code', 'slug', 'locationId', 'targetDurationSec', 'shotOrder', 'status'],
  beats: ['sceneId', 'order', 'type', 'text'],
  lines: ['sceneId', 'beatId', 'speakerId', 'text', 'shotIds'],
  shots: ['sceneId', 'order', 'code', 'durationSec', 'motivation', 'shotSize', 'camera', 'actions', 'characterIds', 'linkIn', 'linkOut', 'status'],
  prompts: ['shotId', 'version', 'status', 'inputs', 'modules', 'firstFrame', 'timeline', 'tailFrame', 'fixed', 'variable', 'acceptanceFrames', 'fallback', 'selfCheck'],
  refs: ['kind', 'targetType', 'targetId', 'version', 'status'],
  nodes: ['kind', 'entityId', 'x', 'y'],
  edges: ['from', 'to', 'kind'],
};

const TYPE_CHECKS = {
  'scenes.targetDurationSec': 'number',
  'shots.durationSec': 'number',
  'shots.order': 'number',
  'prompts.version': 'number',
  'refs.version': 'number',
  'nodes.x': 'number',
  'nodes.y': 'number',
  'locations.interior': 'boolean',
};

/** 连线是否与权威数据一致。 */
export function edgeMatchesData(project, edge, fromNode, toNode) {
  const scene = (id) => byId(project.scenes, id);
  const shot = (id) => byId(project.shots, id);
  switch (edge.kind) {
    case '包含':
      if (fromNode.kind === 'script') return (project.script.sceneOrder || []).includes(toNode.entityId);
      if (fromNode.kind === 'scene') return (scene(fromNode.entityId)?.shotOrder || []).includes(toNode.entityId);
      return false;
    case '出场':
      return (scene(fromNode.entityId)?.characterIds || []).includes(toNode.entityId);
    case '使用':
      if (fromNode.kind === 'scene') return scene(fromNode.entityId)?.locationId === toNode.entityId;
      if (fromNode.kind === 'shot' && toNode.kind === 'location') return scene(shot(fromNode.entityId)?.sceneId)?.locationId === toNode.entityId;
      if (fromNode.kind === 'shot' && toNode.kind === 'prop') return (shot(fromNode.entityId)?.propStates || []).some((p) => p.propId === toNode.entityId);
      return false;
    case '绑定':
      if (toNode.kind === 'prompt') return shot(fromNode.entityId)?.promptId === toNode.entityId;
      if (toNode.kind === 'ref') return (shot(fromNode.entityId)?.refs || []).some((r) => r.refId === toNode.entityId);
      return false;
    case '继承': {
      const prompt = byId(project.prompts, fromNode.entityId);
      return shot(prompt?.shotId)?.sceneId === toNode.entityId;
    }
    case '衔接':
      return shot(fromNode.entityId)?.linkOut?.toShotId === toNode.entityId;
    case '备注':
      return true;
    default:
      return false;
  }
}

/** 数据里存在、但画布上没有对应连线的关系统计（用于发现画布与数据漂移）。 */
export function expectedEdges(project) {
  const nodeByEntity = new Map((project.nodes || []).filter((n) => n.entityId).map((n) => [n.entityId, n]));
  const out = [];
  const want = (fromEntity, toEntity, kind) => {
    const from = nodeByEntity.get(fromEntity);
    const to = nodeByEntity.get(toEntity);
    if (from && to) out.push({ from: from.id, to: to.id, kind, fromEntity, toEntity });
  };
  for (const sceneId of project.script.sceneOrder || []) {
    want(project.script.id, sceneId, '包含');
    const scene = byId(project.scenes, sceneId);
    if (!scene) continue;
    for (const shotId of scene.shotOrder || []) want(scene.id, shotId, '包含');
    for (const charId of scene.characterIds || []) want(scene.id, charId, '出场');
    want(scene.id, scene.locationId, '使用');
    for (const shotId of scene.shotOrder || []) {
      const shot = byId(project.shots, shotId);
      if (!shot) continue;
      if (shot.promptId) want(shot.id, shot.promptId, '绑定');
      for (const p of shot.propStates || []) want(shot.id, p.propId, '使用');
      if (shot.linkOut?.toShotId) want(shot.id, shot.linkOut.toShotId, '衔接');
      if (shot.promptId) want(shot.promptId, scene.id, '继承');
    }
  }
  return out;
}

export function validateStoryView(project) {
  const errors = [];
  const warnings = [];
  const infos = [];
  const add = (list, code, msg, where) => list.push({ code, msg, where: where ?? null });

  // ── 顶层结构 ─────────────────────────────────────────────
  if (!isObj(project)) {
    add(errors, 'STR-001', '项目数据不是对象');
    return { ok: false, errors, warnings, infos, stats: {} };
  }
  for (const key of ['project', 'script']) {
    if (!isObj(project[key])) add(errors, 'STR-001', `缺少顶层对象 ${key}`);
  }
  for (const key of Object.keys(COLLECTIONS)) {
    if (!Array.isArray(project[key])) add(errors, 'STR-001', `缺少顶层数组 ${key}`);
  }
  if (errors.length) return { ok: false, errors, warnings, infos, stats: {} };

  // ── ID 与必填字段 ────────────────────────────────────────
  const seen = new Map();
  const registerId = (id, entityType, where) => {
    const res = checkId(id, entityType);
    if (!res.ok) add(errors, 'STR-003', res.error, where);
    if (seen.has(id)) add(errors, 'STR-004', `ID 重复：${id}（${seen.get(id)} 与 ${where}）`, where);
    else seen.set(id, where);
  };
  registerId(project.project.id, 'project', 'project');
  registerId(project.script.id, 'script', 'script');
  for (const [collection, entityType] of Object.entries(COLLECTIONS)) {
    for (const entity of project[collection]) {
      const where = `${collection}/${entity?.id ?? '?'}`;
      if (!isObj(entity)) { add(errors, 'STR-002', `${where} 不是对象`, where); continue; }
      registerId(entity.id, entityType, where);
      for (const field of REQUIRED_FIELDS[collection] || []) {
        if (entity[field] === undefined || entity[field] === null) add(errors, 'STR-002', `${where} 缺少必填字段 ${field}`, where);
      }
      for (const [key, type] of Object.entries(TYPE_CHECKS)) {
        const [col, field] = key.split('.');
        if (col === collection && entity[field] !== undefined && typeof entity[field] !== type) {
          add(errors, 'STR-002', `${where} 的 ${field} 应为 ${type}`, where);
        }
      }
    }
  }

  // 相机预设：ID 用 shared 的 cam_ 前缀，全项目唯一
  const presetIds = new Set();
  for (const shot of project.shots) {
    const preset = shot.cameraPreset;
    if (preset === undefined || preset === null) continue;
    const where = `shots/${shot.id}`;
    if (!isObj(preset) || typeof preset.label !== 'string') {
      add(errors, 'CAM-004', `镜头 ${shot.id} 的 cameraPreset 必须是含字符串 label 的对象`, where);
      continue;
    }
    const res = checkId(preset.id, 'camera');
    if (!res.ok) add(errors, 'CAM-004', `镜头 ${shot.id} 的相机预设 ID 不合法：${res.error}`, where);
    else if (presetIds.has(preset.id)) add(errors, 'CAM-005', `相机预设 ID 重复：${preset.id}`, where);
    else presetIds.add(preset.id);
  }

  // 视图里场次的 beatOrder 由 toStoryView 从 scene.beats 推导；两者不一致说明视图被手工改坏
  for (const scene of project.scenes) {
    if (Array.isArray(scene.beats)) {
      const derived = scene.beats.map((b) => b.id).join(',');
      if ((scene.beatOrder || []).join(',') !== derived) {
        add(errors, 'STR-006', `场次 ${scene.id} 的 beatOrder 与 beats 数组顺序不一致`, `scenes/${scene.id}`);
      }
    }
  }

  // ── 枚举 ────────────────────────────────────────────────
  const enumCheck = (value, allowed, where, field) => {
    if (value !== undefined && value !== null && !allowed.includes(value)) {
      add(errors, 'STR-005', `${where} 的 ${field} 值「${value}」不合法（允许：${allowed.join('、')}）`, where);
    }
  };
  enumCheck(project.project.status, DOC_STATUSES, 'project', 'status');
  enumCheck(project.script.status, DOC_STATUSES, 'script', 'status');
  for (const c of project.characters) enumCheck(c.status, CHARACTER_STATUSES, `characters/${c.id}`, 'status');
  for (const s of project.scenes) enumCheck(s.status, DOC_STATUSES, `scenes/${s.id}`, 'status');
  for (const b of project.beats) enumCheck(b.type, BEAT_TYPES, `beats/${b.id}`, 'type');
  for (const r of project.refs) {
    enumCheck(r.kind, REF_USES, `refs/${r.id}`, 'kind');
    enumCheck(r.status, REF_STATUSES, `refs/${r.id}`, 'status');
  }
  for (const s of project.shots) {
    enumCheck(s.status, STATUS_ORDER, `shots/${s.id}`, 'status');
    if (s.camera) {
      const cam = s.camera;
      enumCheck(cam.move, CAMERA_MOVES, `shots/${s.id}`, 'camera.move');
      const fixed = cam.move === '固定';
      if (fixed && (cam.to !== null || cam.speed !== null || (cam.focalLengthToMm ?? null) !== null)) {
        add(errors, 'CAM-001', `镜头 ${s.id} 标为固定机位，但 to／speed／focalLengthToMm 不全为空`, `shots/${s.id}`);
      }
      if (!fixed && !isObj(cam.to)) {
        add(errors, 'CAM-001', `镜头 ${s.id} 的机位在运动，缺少终点坐标 to`, `shots/${s.id}`);
      }
      if (!fixed && !(typeof cam.speed === 'number' && cam.speed > 0)) {
        add(errors, 'CAM-001', `镜头 ${s.id} 的机位在运动，speed 必须是正数（米/秒）`, `shots/${s.id}`);
      }
      if ((cam.move === '变焦' || cam.move === '复合') && !(typeof cam.focalLengthToMm === 'number' && cam.focalLengthToMm > 0)) {
        add(errors, 'CAM-001', `镜头 ${s.id} 的机位含变焦，缺少结束焦距 focalLengthToMm`, `shots/${s.id}`);
      }
      for (const key of ['from', 'to', 'target']) {
        const v = cam[key];
        if (v === null || v === undefined) continue;
        if (!isObj(v) || !['x', 'y', 'z'].every((a) => typeof v[a] === 'number' && Number.isFinite(v[a]))) {
          add(errors, 'CAM-003', `镜头 ${s.id} 的 camera.${key} 必须是含 x／y／z 有限数值的对象或 null`, `shots/${s.id}`);
        }
      }
      if (!(typeof cam.focalLengthMm === 'number' && cam.focalLengthMm > 0)) {
        add(errors, 'CAM-003', `镜头 ${s.id} 的 focalLengthMm 必须是正数`, `shots/${s.id}`);
      }
      if (!fixed && isObj(cam.to) && typeof cam.speed === 'number' && cam.speed > 0 && s.durationSec > 0) {
        const implied = travelDistance(cam) / s.durationSec;
        if (Math.abs(implied - cam.speed) / cam.speed > 0.1) {
          add(warnings, 'CAM-002', `镜头 ${s.id} 的机位速度 ${cam.speed} 米/秒与 from→to 距离÷时长（${implied.toFixed(2)} 米/秒）相差超过 10%`, `shots/${s.id}`);
        }
      }
    }
    for (const r of s.refs || []) enumCheck(r.use, REF_USES, `shots/${s.id}`, 'refs.use');
  }
  for (const p of project.prompts) enumCheck(p.status, STATUS_ORDER, `prompts/${p.id}`, 'status');

  // ── 引用完整性 ───────────────────────────────────────────
  const need = (id, list, where, what) => {
    if (id !== undefined && id !== null && !byId(list, id)) add(errors, 'REF-001', `${where} 引用的${what} ${id} 不存在`, where);
  };
  if (project.script.projectId !== project.project.id) add(errors, 'REF-002', '剧本的 projectId 与项目不一致', 'script');
  for (const c of project.characters) for (const rel of c.relations || []) need(rel.to, project.characters, `characters/${c.id}`, '角色');
  for (const l of project.locations) for (const refId of l.refs || []) need(refId, project.refs, `locations/${l.id}`, '参考');
  for (const p of project.props) {
    for (const refId of p.refs || []) need(refId, project.refs, `props/${p.id}`, '参考');
    for (const ch of p.stateChanges || []) {
      need(ch.sceneId, project.scenes, `props/${p.id}`, '场次');
      need(ch.shotId, project.shots, `props/${p.id}`, '镜头');
    }
  }
  for (const s of project.scenes) {
    need(s.scriptId, [project.script], `scenes/${s.id}`, '剧本');
    need(s.locationId, project.locations, `scenes/${s.id}`, '场景');
    for (const id of s.characterIds || []) need(id, project.characters, `scenes/${s.id}`, '角色');
    for (const id of s.propIds || []) need(id, project.props, `scenes/${s.id}`, '道具');
    for (const id of s.beatOrder || []) need(id, project.beats, `scenes/${s.id}`, '剧情单元');
    for (const id of s.shotOrder || []) need(id, project.shots, `scenes/${s.id}`, '镜头');
    if (s.linkIn?.fromSceneId) need(s.linkIn.fromSceneId, project.scenes, `scenes/${s.id}`, '上一场');
    if (s.linkOut?.toSceneId) need(s.linkOut.toSceneId, project.scenes, `scenes/${s.id}`, '下一场');
  }
  for (const b of project.beats) need(b.sceneId, project.scenes, `beats/${b.id}`, '场次');
  for (const l of project.lines) {
    need(l.sceneId, project.scenes, `lines/${l.id}`, '场次');
    need(l.beatId, project.beats, `lines/${l.id}`, '剧情单元');
    need(l.speakerId, project.characters, `lines/${l.id}`, '说话人');
    for (const id of l.shotIds || []) need(id, project.shots, `lines/${l.id}`, '镜头');
    const beat = byId(project.beats, l.beatId);
    if (beat && beat.sceneId !== l.sceneId) add(errors, 'REF-002', `台词 ${l.id} 的剧情单元属于别的场次`, `lines/${l.id}`);
    const scene = byId(project.scenes, l.sceneId);
    if (scene && !(scene.characterIds || []).includes(l.speakerId)) add(errors, 'REF-002', `台词 ${l.id} 的说话人不在场次出场角色中`, `lines/${l.id}`);
  }
  for (const s of project.shots) {
    need(s.sceneId, project.scenes, `shots/${s.id}`, '场次');
    const scene = byId(project.scenes, s.sceneId);
    if (scene) {
      for (const id of s.beatIds || []) {
        if (!byId(project.beats, id)) add(errors, 'REF-001', `镜头 ${s.id} 引用的剧情单元 ${id} 不存在`, `shots/${s.id}`);
        else if (!(scene.beatOrder || []).includes(id)) add(errors, 'REF-002', `镜头 ${s.id} 引用的剧情单元 ${id} 不属于本场`, `shots/${s.id}`);
      }
      for (const id of s.characterIds || []) {
        if (!byId(project.characters, id)) add(errors, 'REF-001', `镜头 ${s.id} 引用的角色 ${id} 不存在`, `shots/${s.id}`);
        else if (!(scene.characterIds || []).includes(id)) add(errors, 'REF-002', `镜头 ${s.id} 的角色 ${id} 不在本场出场角色中`, `shots/${s.id}`);
      }
      for (const ps of s.propStates || []) {
        if (!byId(project.props, ps.propId)) add(errors, 'REF-001', `镜头 ${s.id} 引用的道具 ${ps.propId} 不存在`, `shots/${s.id}`);
        else if (!(scene.propIds || []).includes(ps.propId)) add(errors, 'REF-002', `镜头 ${s.id} 的道具 ${ps.propId} 不在本场道具中`, `shots/${s.id}`);
        if (ps.holder && !(s.characterIds || []).includes(ps.holder)) add(errors, 'REF-002', `镜头 ${s.id} 的道具 ${ps.propId} 持有者不在本镜角色中`, `shots/${s.id}`);
      }
    }
    for (const r of s.refs || []) need(r.refId, project.refs, `shots/${s.id}`, '参考');
    if (s.linkIn?.fromShotId) need(s.linkIn.fromShotId, project.shots, `shots/${s.id}`, '上一镜');
    if (s.linkOut?.toShotId) need(s.linkOut.toShotId, project.shots, `shots/${s.id}`, '下一镜');
    if (s.promptId) {
      need(s.promptId, project.prompts, `shots/${s.id}`, '提示词');
      const prompt = byId(project.prompts, s.promptId);
      if (prompt && prompt.shotId !== s.id) add(errors, 'REF-002', `镜头 ${s.id} 绑定的提示词 ${s.promptId} 指向别的镜头`, `shots/${s.id}`);
    }
    // 首帧参考必须来自更靠前的镜头
    for (const r of s.refs || []) {
      if (r.use !== '首帧') continue;
      const ref = byId(project.refs, r.refId);
      if (!ref) continue;
      if (ref.targetType !== 'shot') add(errors, 'REF-002', `镜头 ${s.id} 的首帧参考 ${ref.id} 不是取自镜头`, `shots/${s.id}`);
      else if (ref.targetId === s.id) add(errors, 'REF-002', `镜头 ${s.id} 的首帧参考不能取自自身`, `shots/${s.id}`);
    }
  }
  for (const p of project.prompts) need(p.shotId, project.shots, `prompts/${p.id}`, '镜头');
  for (const r of project.refs) {
    const list = { character: project.characters, prop: project.props, location: project.locations, shot: project.shots }[r.targetType];
    if (!list) add(errors, 'REF-002', `参考 ${r.id} 的 targetType「${r.targetType}」不合法`, `refs/${r.id}`);
    else need(r.targetId, list, `refs/${r.id}`, r.targetType);
  }

  // ── 节点与连线 ───────────────────────────────────────────
  const nodeById = new Map();
  for (const n of project.nodes) {
    if (!(n.kind in NODE_TYPES)) {
      add(errors, 'NODE-001', `节点 ${n.id} 的类型「${n.kind}」未知`, `nodes/${n.id}`);
      continue;
    }
    nodeById.set(n.id, n);
    const collection = NODE_TYPES[n.kind];
    if (collection === null) continue;
    const exists = collection === 'script' ? n.entityId === project.script.id : Boolean(byId(project[collection], n.entityId));
    if (!exists) add(errors, 'NODE-002', `节点 ${n.id}（${n.kind}）指向的实体 ${n.entityId} 不存在`, `nodes/${n.id}`);
  }
  const edgeKeys = new Set();
  for (const e of project.edges) {
    const from = nodeById.get(e.from);
    const to = nodeById.get(e.to);
    if (!from || !to) {
      add(errors, 'NODE-003', `连线 ${e.id} 的端点不存在（${e.from} → ${e.to}）`, `edges/${e.id}`);
      continue;
    }
    if (!isEdgeAllowed(from.kind, e.kind, to.kind)) {
      add(errors, 'NODE-004', `连线 ${e.id} 不允许：${from.kind} -${e.kind}-> ${to.kind}`, `edges/${e.id}`);
      continue;
    }
    if (!edgeMatchesData(project, e, from, to)) {
      add(errors, 'NODE-005', `连线 ${e.id} 与数据不一致：${from.entityId} -${e.kind}-> ${to.entityId}`, `edges/${e.id}`);
    }
    edgeKeys.add(`${e.from}|${e.kind}|${e.to}`);
  }
  for (const want of expectedEdges(project)) {
    if (!edgeKeys.has(`${want.from}|${want.kind}|${want.to}`)) {
      add(warnings, 'NODE-006', `数据存在关系但画布缺连线：${want.fromEntity} -${want.kind}-> ${want.toEntity}`, 'edges');
    }
  }

  // ── 状态 ────────────────────────────────────────────────
  for (const s of project.shots) {
    for (const m of missingForStatus('shot', s)) add(errors, 'STATE-002', `镜头 ${s.id}（${s.status}）缺少：${m}`, `shots/${s.id}`);
    if (s.promptId) {
      const prompt = byId(project.prompts, s.promptId);
      if (prompt && statusRank(s.status) > statusRank(prompt.status)) {
        add(warnings, 'STATE-004', `镜头 ${s.id} 状态（${s.status}）超前于其提示词（${prompt.status}）`, `shots/${s.id}`);
      }
    }
  }
  for (const p of project.prompts) {
    for (const m of missingForStatus('prompt', p)) add(errors, 'STATE-002', `提示词 ${p.id}（${p.status}）缺少：${m}`, `prompts/${p.id}`);
  }
  for (const entry of project.changelog || []) {
    if (entry.field === 'status' && !canTransition(entry.from, entry.to)) {
      add(errors, 'STATE-003', `变更记录 #${entry.rev}：${entry.entity}/${entry.id} 不允许从「${entry.from}」迁到「${entry.to}」`, 'changelog');
    }
  }

  // ── 关联、一致性、继承 ───────────────────────────────────
  const links = storyShotLinks(project);
  for (const i of links.issues) {
    if (i.level === 'error') add(errors, i.code, i.msg);
    else if (i.level === 'warning') add(warnings, i.code, i.msg);
    else add(infos, i.code, i.msg);
  }
  const consistency = characterConsistency(project);
  for (const i of consistency.issues) {
    if (i.level === 'error') add(errors, i.code, i.msg);
    else if (i.level === 'warning') add(warnings, i.code, i.msg);
    else add(infos, i.code, i.msg);
  }
  const resolved = resolveAllPrompts(project);
  for (const r of resolved) {
    for (const c of r.conflicts) add(errors, c.code, c.msg, `prompts/${r.promptId}`);
    for (const w of r.warnings) add(warnings, w.code, w.msg, `prompts/${r.promptId}`);
  }

  const stats = {
    scenes: project.scenes.length,
    beats: project.beats.length,
    lines: project.lines.length,
    shots: project.shots.length,
    prompts: project.prompts.length,
    characters: project.characters.length,
    nodes: project.nodes.length,
    edges: project.edges.length,
    totalShotDurationSec: links.totalDuration,
    targetDurationSec: project.project.targetDurationSec,
  };
  return { ok: errors.length === 0, errors, warnings, infos, stats, links, consistency, resolved };
}

/**
 * 校验统一项目（src/shared v1 结构）：先跑 shared 的冻结校验器，再转成故事域视图做故事域检查。
 * @param {object} unifiedProject FilmLabProject 4.0.0
 */
export function validateProject(unifiedProject) {
  const sharedErrors = [];
  try {
    validateSharedProject(unifiedProject);
  } catch (err) {
    sharedErrors.push({ code: 'STR-000', msg: `src/shared 冻结校验未通过：${err.message}`, where: 'project' });
  }
  const view = toStoryView(unifiedProject);
  const result = validateStoryView(view);
  const errors = [...sharedErrors, ...result.errors];

  // 跨域引用：故事数据指向素材时，素材必须在 project.assets 里
  const assets = unifiedProject.assets || {};
  for (const ref of view.refs) {
    if (ref.assetId && !assets[ref.assetId]) errors.push({ code: 'REF-003', msg: `参考 ${ref.id} 的 assetId ${ref.assetId} 在 project.assets 中不存在`, where: `refs/${ref.id}` });
  }
  for (const shot of view.shots) {
    if (shot.resultAssetId && !assets[shot.resultAssetId]) errors.push({ code: 'REF-004', msg: `镜头 ${shot.id} 的 resultAssetId ${shot.resultAssetId} 在 project.assets 中不存在`, where: `shots/${shot.id}` });
  }
  for (const prompt of view.prompts) {
    if (prompt.resultAssetId && !assets[prompt.resultAssetId]) errors.push({ code: 'REF-004', msg: `提示词 ${prompt.id} 的 resultAssetId ${prompt.resultAssetId} 在 project.assets 中不存在`, where: `prompts/${prompt.id}` });
  }

  // 时间轴音轨线索：轨道与片段的形状由故事域提案（shared v1 未约束），引用必须落在故事数据与素材表里
  const shotsById = unifiedProject.story?.shots || {};
  const linesById = {};
  for (const scene of Object.values(unifiedProject.story?.scenes || {})) {
    for (const line of scene.lines || []) linesById[line.id] = line;
  }
  (unifiedProject.timeline?.tracks || []).forEach((track, ti) => {
    const where = `timeline.tracks[${ti}]`;
    if (!isObj(track) || !TRACK_KINDS.includes(track.kind)) {
      errors.push({ code: 'TL-001', msg: `${where} 的 kind 必须是 ${TRACK_KINDS.join('／')} 之一`, where });
      return;
    }
    if (!Array.isArray(track.clips)) {
      errors.push({ code: 'TL-002', msg: `${where} 的 clips 必须是数组`, where });
      return;
    }
    track.clips.forEach((clip, ci) => {
      const cw = `${where}.clips[${ci}]`;
      if (!isObj(clip)) { errors.push({ code: 'TL-002', msg: `${cw} 必须是对象`, where: cw }); return; }
      const shot = shotsById[clip.shotId];
      if (!shot) { errors.push({ code: 'TL-003', msg: `${cw} 引用的镜头 ${clip.shotId} 不存在`, where: cw }); return; }
      if (!(typeof clip.fromSec === 'number' && typeof clip.toSec === 'number' && clip.fromSec >= 0 && clip.toSec > clip.fromSec && clip.toSec <= shot.durationSec)) {
        errors.push({ code: 'TL-004', msg: `${cw} 的时间 ${clip.fromSec}–${clip.toSec} 秒越出镜头 ${clip.shotId} 的时长 ${shot.durationSec} 秒或起止颠倒`, where: cw });
      }
      for (const lineId of clip.lineIds || []) {
        const line = linesById[lineId];
        if (!line || !(line.shotIds || []).includes(clip.shotId)) {
          errors.push({ code: 'TL-005', msg: `${cw} 的台词 ${lineId} 不存在或不属于镜头 ${clip.shotId}`, where: cw });
        }
      }
      if (clip.assetPath !== undefined && clip.assetPath !== null) {
        const bad = typeof clip.assetPath !== 'string' || /^(blob:|data:)/i.test(clip.assetPath) || clip.assetPath.startsWith('/') || clip.assetPath.includes('..');
        if (bad) errors.push({ code: 'TL-006', msg: `${cw} 的 assetPath 必须是项目内相对路径，且不能是 blob:/data: 地址`, where: cw });
      }
      if (clip.assetId && !assets[clip.assetId]) {
        errors.push({ code: 'TL-007', msg: `${cw} 的 assetId ${clip.assetId} 在 project.assets 中不存在`, where: cw });
      }
    });
  });

  return { ...result, ok: errors.length === 0, errors, sharedOk: sharedErrors.length === 0 };
}

/**
 * 保存前校验：在结构与故事域规则之外，对状态已达「待生成」及以上的镜头，
 * 要求其工作流提交包（src/workflow/workflow.mjs 的 validatePackage）无错误。
 * @returns 校验结果，packages 列出被检查的镜头及其提交包是否就绪
 */
export function validateBeforeSave(unifiedProject) {
  const base = validateProject(unifiedProject);
  const errors = [...base.errors];
  const warnings = [...base.warnings];
  const packages = [];
  for (const shot of Object.values(unifiedProject.story?.shots || {})) {
    if (statusRank(shot.status) < statusRank('待生成')) continue;
    const r = buildWorkflowPackage(unifiedProject, shot.id);
    packages.push({ shotId: shot.id, status: shot.status, ready: r.ready });
    for (const e of r.errors) errors.push({ code: e.code, msg: `镜头 ${shot.id}（${shot.status}）提交包：${e.msg}`, where: `shots/${shot.id}` });
    for (const w of r.warnings) warnings.push({ code: w.code, msg: `镜头 ${shot.id} 提交包：${w.msg}`, where: `shots/${shot.id}` });
  }
  return { ...base, ok: errors.length === 0, errors, warnings, packages };
}

/** 给 openStore(projectDir, validateProject) 用的保存前校验函数：有错误即抛出。 */
export function createPreSaveValidator() {
  return (project) => {
    const r = validateBeforeSave(project);
    if (!r.ok) {
      const first = r.errors.slice(0, 5).map((e) => `${e.code} ${e.msg}`).join('；');
      throw new Error(`FilmLabProject 保存前校验失败（故事域）：${first}${r.errors.length > 5 ? ` 等共 ${r.errors.length} 项` : ''}`);
    }
    return true;
  };
}

/**
 * 生成可直接传给 src/core/store.mjs openStore(projectDir, validateProject) 的校验函数：
 * 先跑 src/shared 冻结校验，再跑故事域校验；有任何错误即抛出，警告与提示不阻塞保存。
 * @returns {(project: object) => true}
 */
export function createProjectValidator() {
  return (project) => {
    const r = validateProject(project);
    if (!r.ok) {
      const first = r.errors.slice(0, 5).map((e) => `${e.code} ${e.msg}`).join('；');
      throw new Error(`FilmLabProject 校验失败（故事域）：${first}${r.errors.length > 5 ? ` 等共 ${r.errors.length} 项` : ''}`);
    }
    return true;
  };
}

export { ID_PREFIX };
