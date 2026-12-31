// FL4-04｜自测：基线通过 + 每类错误各有一个反例，确认校验器真的能拦住
// 运行：node selftest.js   （退出码 0 表示全部通过）
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { validateProject, validateStoryView, REQUIRED_FIELDS } from './validate.js';
import { toStoryView, fromStoryView } from './view.js';
import { validateAgainstSchema, unsupportedKeywords } from './schema-check.js';
import { resolvePrompt } from './inherit.js';
import { applyChange, revertChange } from './audit.js';
import { cameraAt, fovFromLensMm, lensMmFromFov, SENSOR_HEIGHT_MM } from './camera.js';
import * as rules from './rules.js';
import * as sharedEnums from '../shared/enums.mjs';
import { buildWorkflowPackage, buildPrevizPackage, timecode } from './workflowBridge.js';
import { validateBeforeSave, createPreSaveValidator } from './validate.js';
import { Workflow, sha256 } from '../workflow/workflow.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const unified = JSON.parse(readFileSync(join(here, 'examples', 'demo-project.json'), 'utf8'));
const base = toStoryView(unified); // 故事域反例在视图上做，集成用例在统一项目上做
const clone = () => structuredClone(base);
const find = (list, id) => list.find((x) => x.id === id);
const codes = (r) => new Set([...r.errors, ...r.warnings, ...r.infos].map((m) => m.code));

const cases = [];
const test = (name, mutate, expect = [], forbid = [], mustBeOk = false) => cases.push({ name, mutate, expect, forbid, mustBeOk });

test('基线：示例项目无错误', () => {}, [], ['STR-003', 'LINK-002', 'NODE-005', 'INH-102'], true);
test('缺引用：删除角色后引用报错', (p) => { p.characters = p.characters.filter((c) => c.id !== 'char_zhoumin'); }, ['REF-001']);
test('剧情单元未覆盖', (p) => { find(p.shots, 'shot_0303').beatIds = []; }, ['LINK-002']);
test('动作区间越界', (p) => { find(p.shots, 'shot_0303').actions[0].toSec = 12; }, ['LINK-008']);
test('动作区间不连续', (p) => { find(p.shots, 'shot_0303').actions[1].fromSec = 5; }, ['LINK-009']);
test('衔接链断裂', (p) => { find(p.shots, 'shot_0302').linkOut.toShotId = null; }, ['LINK-012']);
test('场次时长合计不符', (p) => { find(p.shots, 'shot_0301').durationSec = 9; }, ['LINK-014']);
test('台词估算超过镜头时长', (p) => {
  for (const id of ['line_0301', 'line_0302', 'line_0303']) find(p.lines, id).estimatedSec = 4;
}, ['LINK-007']);
test('不允许的连线类型', (p) => { p.edges.push({ id: 'edge_bad01', from: 'node_script', to: 'node_shot-0301', kind: '包含' }); }, ['NODE-004']);
test('连线与数据不一致', (p) => { p.edges.push({ id: 'edge_bad02', from: 'node_shot-0303', to: 'node_prompt-0301', kind: '绑定' }); }, ['NODE-005']);
test('数据有关系但画布缺连线', (p) => { p.edges = p.edges.filter((e) => e.id !== 'edge_14'); }, ['NODE-006']);
test('节点指向不存在的实体', (p) => { p.nodes[0].entityId = 'script_nope'; }, ['NODE-002']);
test('ID 前缀与实体类型不符', (p) => { p.shots[0].id = 'clip_0201'; }, ['STR-003']);
test('ID 重复', (p) => { p.shots[1].id = 'shot_0201'; }, ['STR-004']);
test('身份参考版本不在母图或年龄版本中', (p) => { find(p.shots, 'shot_0303').refs[0].version = 2; }, ['INH-309', 'CONS-002']);
test('同一角色绑定多个身份参考', (p) => {
  const s = find(p.shots, 'shot_0303');
  s.refs.push({ refId: 'ref_zhoumin-master', version: 1, use: '身份', priority: 1, status: '未试' });
}, ['INH-307']);
test('不变锚点被修改且无批准', (p) => {
  find(p.prompts, 'prompt_0303').overrides.characters = { char_zhoumin: { changedAnchors: ['骨相（待定）'] } };
}, ['INH-305']);
test('全片字段被覆盖且无批准', (p) => { find(p.prompts, 'prompt_0303').overrides.film = { fps: 30 }; }, ['INH-102']);
test('全片字段覆盖有批准记录', (p) => {
  find(p.prompts, 'prompt_0303').overrides.film = { fps: 30 };
  p.project.exceptions.push({ scope: 'film', field: 'fps', ownerId: 'prompt_0303', reason: '测试用', approvedBy: '总导演', approvedAt: '2026-12-13T00:00:00Z' });
}, ['INH-101'], ['INH-102']);
test('固定项与变化项重叠', (p) => { find(p.prompts, 'prompt_0303').variable.push('机位'); }, ['INH-501']);
test('启用模块超过上限', (p) => { find(p.prompts, 'prompt_0303').modules = ['身份', '肢体', '空间', '自然物理', '服饰']; }, ['INH-502']);
test('模块名不在允许列表', (p) => { find(p.prompts, 'prompt_0303').modules = ['道具', '氛围']; }, ['INH-503']);
test('提示词时间轴超出镜头时长', (p) => { find(p.prompts, 'prompt_0303').timeline[2].toSec = 11; }, ['INH-504']);
test('提示词时间轴与分镜动作区间不一致', (p) => { find(p.prompts, 'prompt_0303').timeline[1].toSec = 6; }, ['INH-505']);
test('字幕写进画面描述', (p) => { find(p.prompts, 'prompt_0303').firstFrame += ' 字幕：走了'; }, ['INH-506']);
test('参考用途不合法', (p) => { find(p.shots, 'shot_0303').refs[0].use = '风格'; }, ['STR-005', 'INH-402']);
test('参考登记用途与镜头用法不一致', (p) => { find(p.refs, 'ref_watch').kind = '空间'; }, ['INH-403']);
test('状态必填项缺失（自检通过但无三轮自检）', (p) => { find(p.prompts, 'prompt_0301').status = '自检通过'; }, ['STATE-002']);
test('非法状态迁移记录', (p) => {
  p.changelog.push({ rev: 1, at: '2026-12-13T00:00:00Z', actor: 'test', entity: 'prompt', id: 'prompt_0303', field: 'status', from: '草案', to: '导演采用' });
}, ['STATE-003']);
test('镜头状态超前于提示词', (p) => { find(p.shots, 'shot_0303').status = '自检通过'; }, ['STATE-004']);
test('固定机位字段矛盾', (p) => { find(p.shots, 'shot_0303').camera.to = { x: 1, y: 1, z: 1 }; }, ['CAM-001']);
test('运动机位缺速度', (p) => { const c = find(p.shots, 'shot_0303').camera; c.move = '平移'; c.to = { x: 2, y: 1, z: 1 }; }, ['CAM-001']);
test('变焦缺结束焦距', (p) => { const c = find(p.shots, 'shot_0303').camera; c.move = '变焦'; }, ['CAM-001']);
test('机位坐标非法', (p) => { find(p.shots, 'shot_0303').camera.from = { x: 1, y: '高', z: 0 }; }, ['CAM-003']);
test('机位速度与距离不符', (p) => { const c = find(p.shots, 'shot_0303').camera; c.move = '平移'; c.to = { x: 1.6, y: 1.0, z: 2.4 }; c.speed = 0.5; }, ['CAM-002']);
test('角色定版但母图未建立', (p) => { p.characters[0].status = '定版'; }, ['CONS-005']);
test('角色没有登记不变锚点', (p) => { p.characters[0].identity.immutableAnchors = []; }, ['CONS-006']);
test('同一场次内身份参考版本混用', (p) => {
  find(p.refs, 'ref_zhoumin-master').version = 2;
  p.characters[1].masterRef.version = 2;
  find(p.shots, 'shot_0303').refs[0].version = 2;
}, ['CONS-001']);

let failed = 0;
for (const c of cases) {
  const project = clone();
  c.mutate(project);
  const r = validateStoryView(project);
  const got = codes(r);
  const missing = c.expect.filter((code) => !got.has(code));
  const unexpected = c.forbid.filter((code) => got.has(code));
  const notOk = c.mustBeOk && !r.ok;
  const pass = missing.length === 0 && unexpected.length === 0 && !notOk;
  if (!pass) failed += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.name}${pass ? '' : `  缺少=${missing.join(',') || '无'} 误报=${unexpected.join(',') || '无'}${notOk ? ` 仍有错误=${r.errors.slice(0, 3).map((e) => `${e.code} ${e.msg}`).join(' | ')}` : ''}`}`);
}

// 继承解析：trace 必须能说明每个字段来自哪一层
{
  const r = resolvePrompt(base, 'prompt_0303');
  const fps = r.trace.find((t) => t.layer === 'film' && t.field === 'fps');
  const keyLight = r.trace.find((t) => t.layer === 'scene' && t.field === 'keyLight');
  const ok = fps && fps.from === 'film' && fps.value === 24 && keyLight && keyLight.from === 'scene' && r.conflicts.length === 0;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  继承解析 trace（全片 fps 来自 film 层、场次主光来自 scene 层）`);
}

// 变更与撤销
{
  const { project: p1, rev } = applyChange(base, { entity: 'prompt', id: 'prompt_0301', field: 'status', value: '自检通过', reason: '自测' }, 'selftest', '2026-12-13T00:00:00Z');
  const { project: p2 } = revertChange(p1, rev, 'selftest', '2026-12-13T00:01:00Z');
  let ok = find(p1.prompts, 'prompt_0301').status === '自检通过'
    && find(p2.prompts, 'prompt_0301').status === '草案'
    && p2.changelog.length === 2
    && base.prompts.find((x) => x.id === 'prompt_0301').status === '草案';
  let threw = false;
  try {
    applyChange(base, { entity: 'prompt', id: 'prompt_0301', field: 'status', value: '导演采用' }, 'selftest', '2026-12-13T00:00:00Z');
  } catch { threw = true; }
  ok = ok && threw;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  变更记录与撤销（应用→撤销回到原值，非法迁移被拒绝，原对象不被修改）`);
}

// 已发布契约（specs/story/story-project.schema.json）：示例必须符合，契约必填项必须覆盖代码必填项
{
  const schema = JSON.parse(readFileSync(join(here, '..', '..', 'specs', 'story', 'story-project.schema.json'), 'utf8'));
  const unsupported = unsupportedKeywords(schema);
  const schemaErrors = validateAgainstSchema(unified.story, schema);
  const defOf = {
    characters: 'character', locations: 'location', props: 'prop', scenes: 'scene', beats: 'beat',
    lines: 'line', shots: 'shot', prompts: 'prompt', refs: 'ref',
  };
  const drift = [];
  for (const [collection, def] of Object.entries(defOf)) {
    const required = new Set(schema.$defs[def].required || []);
    for (const field of REQUIRED_FIELDS[collection] || []) {
      if (!required.has(field)) drift.push(`${collection}.${field}`);
    }
  }
  const ok = unsupported.length === 0 && schemaErrors.length === 0 && drift.length === 0;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  project.story 符合已发布 JSON Schema，契约必填项覆盖代码必填项${ok ? '' : `  未支持关键字=${unsupported.join(',') || '无'} schema错误=${schemaErrors.slice(0, 3).join(' | ') || '无'} 漂移=${drift.join(',') || '无'}`}`);
}

// 集成：统一项目（src/shared v1）层面的检查
{
  const r = validateProject(unified);
  const ok = r.ok && r.sharedOk;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  统一项目通过 src/shared 冻结校验与故事域校验${ok ? '' : `  ${r.errors.slice(0, 3).map((e) => `${e.code} ${e.msg}`).join(' | ')}`}`);
}
{
  const round = fromStoryView(toStoryView(unified), unified);
  const strip = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
  const ok = strip(round.story) === strip(unified.story) && strip(round.canvas) === strip(unified.canvas);
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  视图往返无损（story 与 canvas 节点、连线逐字段一致）`);
}
{
  const p = structuredClone(unified);
  p.story.refs['ref_watch'].assetId = 'asset_missing01';
  const r = validateProject(p);
  const ok = !r.ok && r.errors.some((e) => e.code === 'REF-003');
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  参考指向不存在的素材被拦截（REF-003）`);
}
{
  const p = structuredClone(unified);
  p.story.prompts['prompt_0303'].firstFrame = 'blob:http://127.0.0.1/abc';
  const r = validateProject(p);
  const ok = !r.sharedOk && r.errors.some((e) => e.code === 'STR-000');
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  故事文本里的 blob: URL 被 src/shared 冻结校验拦截`);
}
{
  const p = structuredClone(unified);
  p.story.shots['shot_0303'].resultAssetId = 'asset_missing02';
  const r = validateProject(p);
  const ok = !r.ok && r.errors.some((e) => e.code === 'REF-004');
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  镜头生成结果指向不存在的素材被拦截（REF-004）`);
}

// 机位与 osc-blender-bridge/v1 口径一致：焦距换算、插值
{
  const lens = 50;
  const fov = fovFromLensMm(lens);
  const back = lensMmFromFov(fov);
  const formula = 12 / Math.tan((fov * Math.PI) / 360);
  const fixedShot = unified.story.shots['shot_0303'];
  const at0 = cameraAt(fixedShot, 0);
  const moving = structuredClone(fixedShot);
  moving.camera.move = '平移';
  moving.camera.to = { x: 1.6, y: 1.0, z: 2.4 };
  moving.camera.speed = 0.2;
  const mid = cameraAt(moving, moving.durationSec / 2);
  const zoom = structuredClone(fixedShot);
  zoom.camera.move = '变焦';
  zoom.camera.focalLengthToMm = 135;
  const zMid = cameraAt(zoom, zoom.durationSec / 2);
  const ok = SENSOR_HEIGHT_MM === 24
    && Math.abs(back - lens) < 1e-9
    && Math.abs(formula - lens) < 1e-9
    && at0.position.x === fixedShot.camera.from.x && at0.target.z === fixedShot.camera.target.z && at0.move === '固定'
    && Math.abs(mid.position.x - (1.6 + 1.6) / 2) < 1e-9 && Math.abs(mid.position.z - (0.4 + 2.4) / 2) < 1e-9
    && Math.abs(zMid.lensMm - (85 + 135) / 2) < 1e-9;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  机位口径与 osc-blender-bridge/v1 一致（24 mm 传感器高度、f=12/tan(fov/2)、固定／平移／变焦取值）`);
}

// 故事域不再自带枚举副本：与 src/shared/enums.mjs 逐项一致，连线表的 kind 不超出共享枚举
{
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ok = same(rules.REF_USES, sharedEnums.REF_USES)
    && same(rules.REF_STATUSES, sharedEnums.REF_STATUS)
    && same(rules.CHARACTER_STATUSES, sharedEnums.CHARACTER_STATUS)
    && same(rules.DOC_STATUSES, sharedEnums.DOC_STATUS)
    && same(rules.BEAT_TYPES, sharedEnums.BEAT_TYPES)
    && same(rules.PROMPT_MODULES, sharedEnums.PROMPT_MODULES)
    && same(rules.CAMERA_MOVES, sharedEnums.CAMERA_MOVES)
    && same(rules.STATUS_ORDER, sharedEnums.FLOW_STATUS)
    && same(rules.STATUS_FLOW, sharedEnums.FLOW_STATUS_TRANSITIONS)
    && Object.keys(rules.EDGE_RULES).every((k) => sharedEnums.EDGE_KINDS.includes(k))
    && sharedEnums.EDGE_KINDS.every((k) => k in rules.EDGE_RULES)
    && rules.canTransition('草案', '自检通过') && !rules.canTransition('草案', '导演采用')
    && !rules.isEdgeAllowed('script', '绑定', 'shot');
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  故事域枚举与 src/shared/enums.mjs 逐项一致，连线 kind 不超出共享枚举`);
}

// ── 工作流桥接（FL4-03）、相机预设、时间轴音轨、保存前校验 ──
{
  const r = buildWorkflowPackage(unified, 'shot_0303');
  const codesSeen = new Set(r.errors.map((e) => e.code));
  const priorities = r.pkg.referenceBindings.map((b) => b.priority);
  const ok = r.pkg !== null
    && r.ready === false
    && codesSeen.has('WF-003') && codesSeen.has('WF-004')
    && r.pkg.authorization.mode === 'mock'
    && r.pkg.promptPackage.trunkSha256 === sha256(r.pkg.promptPackage.trunk)
    && r.pkg.promptPackage.finalMarker === '|讨论稿'
    && new Set(priorities).size === priorities.length
    && r.pkg.referenceBindings.every((b) => ['identity', 'material', 'space', 'first_frame', 'last_frame'].includes(b.role))
    && r.pkg.frameChain.firstFrame.source === 'prev_last_frame'
    && r.pkg.frameChain.firstFrame.fromShotId === 'shot_0302'
    && r.pkg.frameChain.firstFrame.timecode === timecode(6, 24)
    && r.pkg.returnLevel === 'L3';
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  桥接：示例镜头如实产出提交包（mock 授权、主干哈希锁定、参考未测试与输入条件未核对被拦）`);
}
{
  const p = structuredClone(unified);
  p.assets = {
    asset_test01: { id: 'asset_test01', kind: 'image', name: 'master.png', path: 'media/master.png', sha256: 'a'.repeat(64), bytes: 1 },
    asset_test02: { id: 'asset_test02', kind: 'image', name: 'watch.png', path: 'media/watch.png', sha256: 'b'.repeat(64), bytes: 1 },
    asset_test03: { id: 'asset_test03', kind: 'image', name: 'tail.png', path: 'media/tail.png', sha256: 'c'.repeat(64), bytes: 1 },
  };
  for (const b of p.story.shots.shot_0303.refs) b.status = '已测试';
  p.story.refs['ref_zhoumin-master'].assetId = 'asset_test01';
  p.story.refs['ref_watch'].assetId = 'asset_test02';
  p.story.refs['ref_shot0302-tail'].assetId = 'asset_test03';
  Object.assign(p.story.prompts.prompt_0303.inputs, { model: 'mock-model', maxSec: 10, verifiedBy: 'selftest', verifiedAt: '2026-12-13T00:00:00Z' });
  const r = buildWorkflowPackage(p, 'shot_0303');
  const wf = new Workflow();
  const created = wf.createTask(r.pkg);
  const submitted = created.ok ? wf.submit(created.task) : { ok: false };
  const ran = submitted.ok ? wf.runMock(created.task) : { ok: false };
  const again = wf.createTask(r.pkg);
  const ok = r.ready && r.errors.length === 0 && created.ok && submitted.ok && ran.ok
    && created.task.state === 'accepted' && created.task.result.returnLevel === 'L3'
    && again.deduplicated === true;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  桥接：参考已测试且输入条件核对后提交包通过校验，mock 全链 draft→accepted，重复提交幂等`);
}
{
  const p = structuredClone(unified);
  for (const b of p.story.shots.shot_0303.refs) b.status = '已测试';
  for (const id of ['ref_zhoumin-master', 'ref_watch', 'ref_shot0302-tail']) p.story.refs[id].assetId = 'asset_x';
  Object.assign(p.story.prompts.prompt_0303.inputs, { model: 'mock-model', maxSec: 10, verifiedBy: 'selftest', verifiedAt: '2026-12-13T00:00:00Z' });
  // 讨论稿：finalMarker 不是「正式执行」，real 提交直接被拒，状态不变
  const draft = buildWorkflowPackage(p, 'shot_0303', { authorization: { mode: 'real' } });
  const wf1 = new Workflow();
  const c1 = wf1.createTask(draft.pkg);
  const s1 = c1.ok ? wf1.submit(c1.task) : { ok: true };
  // 正式执行标记但无批准人与额度：被额度闸门拦为 blocked
  p.story.prompts.prompt_0303.status = '待生成';
  const final = buildWorkflowPackage(p, 'shot_0303', { authorization: { mode: 'real' } });
  const wf2 = new Workflow();
  const c2 = wf2.createTask(final.pkg);
  const s2 = c2.ok ? wf2.submit(c2.task) : { ok: true };
  const ok = draft.pkg.authorization.mode === 'real' && draft.pkg.promptPackage.finalMarker === '|讨论稿'
    && c1.ok && s1.ok === false && c1.task.state === 'draft'
    && final.pkg.promptPackage.finalMarker === '|正式执行'
    && c2.ok && s2.ok === false && c2.task.state === 'blocked';
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  桥接：real 模式下讨论稿被标记闸门拒绝、正式执行标记但无批准被额度闸门拦为 blocked（桥接不伪造批准）`);
}
{
  const pv = buildPrevizPackage(unified, 'scene_03');
  const cams = pv.pkg.cameras;
  const ok = cams.length === 4
    && cams.every((c) => /^cam_/.test(c.camId) && c.keyframes.length === Math.round(c.keyframes.at(-1).tSec * 24) + 1)
    && cams.find((c) => c.camId === 'cam_0303').keyframes.at(-1).lensMm === 85
    && pv.errors.length === 1 && pv.errors[0].code === 'PV-003';
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  相机预设：场次四镜生成 cam_ 预演包，关键帧由机位推导；首尾帧未渲染如实报错`);
}
{
  const base = validateProject(unified);
  const bad = structuredClone(unified);
  bad.timeline.tracks[0].clips[0].toSec = 99;
  bad.timeline.tracks[0].clips[0].lineIds = ['line_0306'];
  bad.timeline.tracks[3].clips[0].assetPath = '/etc/passwd';
  const r = validateProject(bad);
  const codesSeen = new Set(r.errors.map((e) => e.code));
  const ok = base.ok && codesSeen.has('TL-004') && codesSeen.has('TL-005') && codesSeen.has('TL-006');
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  时间轴音轨：示例合法；片段越界、台词不属于该镜、绝对路径分别被拦（TL-004／005／006）`);
}
{
  const p = structuredClone(unified);
  p.story.shots.shot_0302.cameraPreset.id = 'cam_0301';
  const dup = validateProject(p);
  const q = structuredClone(unified);
  q.story.shots.shot_0302.cameraPreset.id = 'camera_0302';
  const badPrefix = validateProject(q);
  const ok = dup.errors.some((e) => e.code === 'CAM-005') && badPrefix.errors.some((e) => e.code === 'CAM-004');
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  相机预设：ID 重复与前缀不符分别被拦（CAM-005／CAM-004）`);
}
{
  const v = createPreSaveValidator();
  const okDemo = v(unified) === true;
  const p = structuredClone(unified);
  p.story.shots.shot_0303.status = '待生成';
  const r = validateBeforeSave(p);
  let threw = false;
  try { v(p); } catch { threw = true; }
  const ok = okDemo && threw && r.packages.length === 1 && r.packages[0].ready === false && r.errors.some((e) => e.code === 'WF-003' || e.code === 'WF-004');
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  保存前校验：草案镜头不阻塞；状态到「待生成」但提交包未就绪时被拦`);
}

console.log(`\n共 ${cases.length + 17} 项，失败 ${failed} 项`);
process.exit(failed === 0 ? 0 : 1);
