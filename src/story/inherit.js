// FL4-04｜提示词继承与角色一致性（解析层）
// 三层继承：全片（project.filmSpec）→ 场次（scene + location）→ 镜头（shot + prompt）。
// 规则：
//   1. 下层不写就继承上层；下层要改上层字段，必须在 prompt.overrides 里显式声明，
//      且该字段已有 project.exceptions 中的批准记录，否则记为冲突。
//   2. 角色不变锚点（骨相、脸部标记、头身比例）不可被镜头层修改，只能走例外批准。
//   3. 每条解析结果带 trace（字段 → 来源层 → 来源实体），用于追溯与审阅。
import { REF_USES, PROMPT_MODULES, MAX_PROMPT_MODULES } from './rules.js';

export const FILM_FIELDS = ['cameraRef', 'lensRef', 'aspect', 'resolution', 'fps', 'grain', 'color', 'eraTaboos'];
export const SCENE_FIELDS = ['locationId', 'locationName', 'interior', 'era', 'keyLight', 'fillLight', 'axis', 'landmarks', 'timeOfDay', 'blocking'];

const byId = (list, id) => (list || []).find((x) => x.id === id) || null;

function findException(project, scope, field, ownerId) {
  return (project.project.exceptions || []).find(
    (e) => e.scope === scope && e.field === field && e.ownerId === ownerId && e.approvedBy && e.approvedAt,
  ) || null;
}

/**
 * 解析一条提示词的完整继承结果。
 * @returns {{promptId: string, resolved: object, trace: object[], conflicts: object[], warnings: object[]}}
 */
export function resolvePrompt(project, promptId) {
  const conflicts = [];
  const warnings = [];
  const trace = [];
  const prompt = byId(project.prompts, promptId);
  if (!prompt) {
    return { promptId, resolved: null, trace, conflicts: [{ code: 'INH-000', msg: `找不到提示词 ${promptId}` }], warnings };
  }
  const shot = byId(project.shots, prompt.shotId);
  if (!shot) {
    return { promptId, resolved: null, trace, conflicts: [{ code: 'INH-001', msg: `提示词 ${promptId} 的镜头 ${prompt.shotId} 不存在` }], warnings };
  }
  const scene = byId(project.scenes, shot.sceneId);
  const location = scene ? byId(project.locations, scene.locationId) : null;
  const resolved = { film: {}, scene: {}, characters: [], shot: {}, prompt: {} };

  // ── 全片层 ───────────────────────────────────────────────
  const filmSpec = project.project.filmSpec || {};
  for (const field of FILM_FIELDS) {
    let value = filmSpec[field] ?? null;
    let from = 'film';
    let sourceId = project.project.id;
    const override = (prompt.overrides?.film || {})[field];
    if (override !== undefined) {
      const ex = findException(project, 'film', field, prompt.id);
      if (ex) {
        value = override;
        from = 'exception';
        sourceId = ex.approvedBy;
        warnings.push({ code: 'INH-101', msg: `全片字段 ${field} 被 ${prompt.id} 覆盖，已凭例外批准（${ex.approvedBy}）` });
      } else {
        conflicts.push({ code: 'INH-102', msg: `全片字段 ${field} 不可被镜头覆盖：${prompt.id} 未附 project.exceptions 批准记录` });
        value = override;
        from = 'override';
      }
    }
    resolved.film[field] = value;
    trace.push({ layer: 'film', field, value, from, sourceId });
  }

  // ── 场次层 ───────────────────────────────────────────────
  const sceneBase = scene && location ? {
    locationId: location.id,
    locationName: location.name,
    interior: location.interior,
    era: location.era,
    keyLight: location.keyLight,
    fillLight: location.fillLight,
    axis: location.axis,
    landmarks: location.landmarks,
    timeOfDay: scene.timeOfDay,
    blocking: scene.blocking,
  } : {};
  for (const field of SCENE_FIELDS) {
    let value = sceneBase[field] ?? null;
    let from = 'scene';
    let sourceId = scene ? scene.id : null;
    const override = (prompt.overrides?.scene || {})[field];
    if (override !== undefined) {
      const ex = findException(project, 'scene', field, prompt.id);
      if (ex) {
        value = override;
        from = 'exception';
        sourceId = ex.approvedBy;
        warnings.push({ code: 'INH-201', msg: `场次字段 ${field} 被 ${prompt.id} 覆盖，已凭例外批准（${ex.approvedBy}）` });
      } else {
        conflicts.push({ code: 'INH-202', msg: `场次字段 ${field} 不可被镜头覆盖：${prompt.id} 未附 project.exceptions 批准记录` });
        value = override;
        from = 'override';
      }
    }
    resolved.scene[field] = value;
    trace.push({ layer: 'scene', field, value, from, sourceId });
  }
  if (!scene || !location) {
    conflicts.push({ code: 'INH-002', msg: `镜头 ${shot.id} 的场次或场景缺失，场次层无法解析` });
  }

  // ── 角色层 ───────────────────────────────────────────────
  const identityRefs = (shot.refs || []).filter((r) => r.use === '身份');
  for (const charId of shot.characterIds || []) {
    const character = byId(project.characters, charId);
    if (!character) {
      conflicts.push({ code: 'INH-301', msg: `镜头 ${shot.id} 引用了不存在的角色 ${charId}` });
      continue;
    }
    const override = (prompt.overrides?.characters || {})[charId] || {};
    const entry = {
      characterId: charId,
      name: character.name,
      immutableAnchors: character.identity.immutableAnchors,
      allowChange: character.identity.allowChange,
      masterRef: character.masterRef,
      wardrobeId: override.wardrobeId ?? (character.wardrobe[0]?.id ?? null),
      ageVariantId: override.ageVariantId ?? null,
      identityRef: null,
    };
    if (override.wardrobeId && !character.wardrobe.some((w) => w.id === override.wardrobeId)) {
      conflicts.push({ code: 'INH-302', msg: `角色 ${charId} 的服装 ${override.wardrobeId} 未在角色服装表中登记` });
    }
    if (override.ageVariantId && !character.ageVariants.some((v) => v.id === override.ageVariantId)) {
      conflicts.push({ code: 'INH-303', msg: `角色 ${charId} 的年龄版本 ${override.ageVariantId} 未登记` });
    }
    for (const anchor of override.changedAnchors || []) {
      if (!character.identity.immutableAnchors.includes(anchor)) {
        conflicts.push({ code: 'INH-304', msg: `角色 ${charId} 的锚点「${anchor}」不在不变锚点表中，无法按例外处理` });
        continue;
      }
      const ex = findException(project, 'character', `${charId}.${anchor}`, prompt.id);
      if (!ex) {
        conflicts.push({ code: 'INH-305', msg: `角色 ${charId} 的不变锚点「${anchor}」被 ${prompt.id} 修改，未附批准记录` });
      } else {
        warnings.push({ code: 'INH-306', msg: `角色 ${charId} 的锚点「${anchor}」凭例外批准修改（${ex.approvedBy}）` });
      }
    }
    const mine = identityRefs.filter((r) => {
      const ref = byId(project.refs, r.refId);
      return ref && ref.targetId === charId;
    });
    if (mine.length > 1) {
      conflicts.push({ code: 'INH-307', msg: `镜头 ${shot.id} 为角色 ${charId} 绑定了 ${mine.length} 个身份参考，只能有一个` });
    } else if (mine.length === 0) {
      warnings.push({ code: 'INH-308', msg: `镜头 ${shot.id} 未为角色 ${charId} 绑定身份参考（若该镜不出现其面部或手部特征，可忽略）` });
    } else {
      const binding = mine[0];
      const ref = byId(project.refs, binding.refId);
      entry.identityRef = { refId: ref.id, version: binding.version, status: binding.status };
      const allowedVersions = [character.masterRef.version, ...character.ageVariants.map((v) => v.version)];
      if (!allowedVersions.includes(binding.version)) {
        conflicts.push({
          code: 'INH-309',
          msg: `镜头 ${shot.id} 使用的 ${charId} 身份参考版本 v${binding.version} 不在母图或年龄版本中（允许：${allowedVersions.join(', ')}）`,
        });
      }
    }
    resolved.characters.push(entry);
    trace.push({ layer: 'character', field: charId, value: entry.immutableAnchors, from: 'character', sourceId: charId });
  }

  // ── 镜头层 ───────────────────────────────────────────────
  resolved.shot = {
    shotId: shot.id,
    code: shot.code,
    durationSec: shot.durationSec,
    shotSize: shot.shotSize,
    angle: shot.angle,
    camera: shot.camera,
    actions: shot.actions,
    eyeline: shot.eyeline,
    light: shot.light,
    landmarks: shot.landmarks,
    propStates: shot.propStates,
    sound: shot.sound,
    postItems: shot.postItems,
  };
  for (const [field, value] of Object.entries(resolved.shot)) {
    trace.push({ layer: 'shot', field, value, from: 'shot', sourceId: shot.id });
  }

  // ── 提示词层 ─────────────────────────────────────────────
  resolved.prompt = {
    modules: prompt.modules,
    hardConstraints: prompt.hardConstraints,
    firstFrame: prompt.firstFrame,
    timeline: prompt.timeline,
    tailFrame: prompt.tailFrame,
    fixed: prompt.fixed,
    variable: prompt.variable,
    lightMaterialPhysics: prompt.lightMaterialPhysics,
    soundSplit: prompt.soundSplit,
    postItems: prompt.postItems,
    acceptanceFrames: prompt.acceptanceFrames,
    fallback: prompt.fallback,
    inputs: prompt.inputs,
  };
  for (const [field, value] of Object.entries(resolved.prompt)) {
    trace.push({ layer: 'prompt', field, value, from: 'prompt', sourceId: prompt.id });
  }

  // ── 参考绑定 ─────────────────────────────────────────────
  resolved.refs = [];
  for (const binding of shot.refs || []) {
    const ref = byId(project.refs, binding.refId);
    if (!ref) {
      conflicts.push({ code: 'INH-401', msg: `镜头 ${shot.id} 引用了不存在的参考 ${binding.refId}` });
      continue;
    }
    if (!REF_USES.includes(binding.use)) {
      conflicts.push({ code: 'INH-402', msg: `参考 ${ref.id} 的用途「${binding.use}」不合法（只允许 ${REF_USES.join('、')}）` });
    } else if (ref.kind !== binding.use) {
      conflicts.push({ code: 'INH-403', msg: `参考 ${ref.id} 登记用途为「${ref.kind}」，镜头按「${binding.use}」使用` });
    }
    if (binding.status === '未试' || ref.status === '未建立') {
      warnings.push({ code: 'INH-404', msg: `参考 ${ref.id}（${binding.use}）状态为 ${ref.status}／绑定状态 ${binding.status}，不得进入待生成` });
    }
    resolved.refs.push({ refId: ref.id, version: binding.version, use: binding.use, priority: binding.priority, status: binding.status, refStatus: ref.status });
  }
  // 优先级只在同一用途内比较；身份类参考按角色各自绑定，跨角色不比较优先级（同一角色多个身份参考已由 INH-307 判错）
  for (const use of REF_USES.filter((u) => u !== '身份')) {
    const priorities = (shot.refs || []).filter((r) => r.use === use).map((r) => r.priority);
    if (new Set(priorities).size !== priorities.length) {
      warnings.push({ code: 'INH-405', msg: `镜头 ${shot.id} 的「${use}」类参考优先级有重复，冲突时无法判定顺序` });
    }
  }

  // ── 提示词内部一致性 ─────────────────────────────────────
  const fixed = new Set(prompt.fixed || []);
  const overlap = (prompt.variable || []).filter((v) => fixed.has(v));
  if (overlap.length) {
    conflicts.push({ code: 'INH-501', msg: `${prompt.id} 的固定项与变化项重叠：${overlap.join('、')}` });
  }
  if ((prompt.modules || []).length > MAX_PROMPT_MODULES) {
    conflicts.push({ code: 'INH-502', msg: `${prompt.id} 启用 ${prompt.modules.length} 个模块，超过上限 ${MAX_PROMPT_MODULES}` });
  }
  for (const m of prompt.modules || []) {
    if (!PROMPT_MODULES.includes(m)) conflicts.push({ code: 'INH-503', msg: `${prompt.id} 的模块「${m}」不在允许列表中` });
  }
  for (const seg of prompt.timeline || []) {
    if (!(seg.fromSec >= 0 && seg.toSec > seg.fromSec && seg.toSec <= shot.durationSec)) {
      conflicts.push({ code: 'INH-504', msg: `${prompt.id} 的时间轴区间 ${seg.fromSec}–${seg.toSec} 超出镜头时长 ${shot.durationSec} 秒或起止颠倒` });
    }
  }
  const shotBounds = (shot.actions || []).map((a) => `${a.fromSec}-${a.toSec}`).join(',');
  const promptBounds = (prompt.timeline || []).map((a) => `${a.fromSec}-${a.toSec}`).join(',');
  if (shotBounds !== promptBounds) {
    warnings.push({ code: 'INH-505', msg: `${prompt.id} 的时间轴分段（${promptBounds}）与分镜动作区间（${shotBounds}）不一致` });
  }
  const textFields = [prompt.firstFrame, prompt.tailFrame, ...(prompt.timeline || []).map((s) => s.text)].filter(Boolean);
  if (textFields.some((t) => t.includes('字幕'))) {
    warnings.push({ code: 'INH-506', msg: `${prompt.id} 的画面描述里出现「字幕」，字幕应列为后期项` });
  }
  if (!prompt.inputs || !prompt.inputs.verifiedBy) {
    warnings.push({ code: 'INH-507', msg: `${prompt.id} 的输入条件（模型、单段上限、参考数、是否出声）尚未核对` });
  }

  return { promptId, resolved, trace, conflicts, warnings };
}

/** 解析全部提示词。 */
export function resolveAllPrompts(project) {
  return (project.prompts || []).map((p) => resolvePrompt(project, p.id));
}
