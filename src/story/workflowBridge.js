// FL4-04｜故事域 → 工作流（FL4-03）桥接
// 把镜头、提示词、参考绑定、首尾帧继承转换成 src/workflow/workflow.mjs 可校验的提交包 pkg。
// 原则：
//   1. 只做转换，不伪造状态：参考未测试、输入条件未核对、提示词未绑定，都如实变成校验错误。
//   2. 默认 authorization.mode = "mock"，零生成额度；real 模式必须由调用方显式传入批准信息。
//   3. 提示词主干（trunk）由故事域确定性拼装并锁定哈希；restrictions 初始为空，由执行方只追加。
import { validatePackage, validatePreviz, sha256 } from '../workflow/workflow.mjs';
import { resolvePrompt } from './inherit.js';
import { cameraAt } from './camera.js';
import { statusRank } from './rules.js';
import { toStoryView } from './view.js';

const USE_TO_ROLE = { 身份: 'identity', 材质: 'material', 空间: 'space', 首帧: 'first_frame', 尾帧: 'last_frame' };
const STATUS_TO_TESTED = { 已测试: 'tested', 用户确认: 'confirmed', 未试: 'untested', 未建立: 'untested' };
const ROLE_ORDER = ['identity', 'material', 'space', 'first_frame', 'last_frame'];

/** 秒 → 时间码 HH:MM:SS:FF（按 fps 取整到帧）。 */
export function timecode(seconds, fps = 24) {
  const totalFrames = Math.round(seconds * fps);
  const ff = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

function buildTrunk(prompt) {
  const lines = [];
  lines.push(`首帧：${prompt.firstFrame}`);
  for (const seg of prompt.timeline || []) lines.push(`${seg.fromSec}–${seg.toSec} 秒：${seg.text}`);
  lines.push(`尾帧：${prompt.tailFrame}`);
  if ((prompt.fixed || []).length) lines.push(`固定项：${prompt.fixed.join('、')}`);
  if ((prompt.variable || []).length) lines.push(`变化项：${prompt.variable.join('、')}`);
  if (prompt.lightMaterialPhysics) lines.push(`光源／材质／物理：${prompt.lightMaterialPhysics}`);
  if ((prompt.hardConstraints || []).length) lines.push(`硬约束：${prompt.hardConstraints.join('；')}`);
  return lines.join('\n');
}

function buildBindings(project, shot) {
  const bindings = [];
  const sorted = [...(shot.refs || [])].sort((a, b) => {
    const ra = ROLE_ORDER.indexOf(USE_TO_ROLE[a.use] ?? '');
    const rb = ROLE_ORDER.indexOf(USE_TO_ROLE[b.use] ?? '');
    if (ra !== rb) return ra - rb;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return String(a.refId).localeCompare(String(b.refId));
  });
  sorted.forEach((binding, index) => {
    const ref = (project.refs || []).find((r) => r.id === binding.refId);
    bindings.push({
      refId: binding.refId,
      assetId: ref?.assetId ?? binding.refId,
      assetPending: !ref?.assetId,
      version: binding.version,
      role: USE_TO_ROLE[binding.use] ?? binding.use,
      priority: index + 1, // 工作流要求全表唯一，故事域的同用途优先级在此统一重排
      appliesTo: ref?.targetType === 'character' ? ref.targetId : '全镜',
      tested: STATUS_TO_TESTED[binding.status] ?? 'untested',
      note: ref?.note ?? '',
    });
  });
  return bindings;
}

function buildFrameChain(project, shot, prompt, fps) {
  const firstFrameRef = (shot.refs || []).find((r) => r.use === '首帧');
  const ref = firstFrameRef ? (project.refs || []).find((r) => r.id === firstFrameRef.refId) : null;
  let firstFrame = { source: 'none' };
  if (ref && ref.targetType === 'shot') {
    const prev = (project.shots || []).find((s) => s.id === ref.targetId);
    firstFrame = {
      source: 'prev_last_frame',
      assetId: ref.assetId ?? null,
      fromShotId: ref.targetId,
      fromVersion: prev?.version ?? null,
      timecode: prev ? timecode(prev.durationSec, fps) : null,
    };
  } else if (ref) {
    firstFrame = { source: 'reference', assetId: ref.assetId ?? null, fromShotId: null, fromVersion: null, timecode: null };
  }
  return {
    firstFrame,
    lastFrameTarget: prompt.tailFrame,
    consistencyMethod: '无厂商锁脸：人物描述逐字复用 + 上一镜尾帧接续 + 接缝抽帧验收',
  };
}

/**
 * 生成某个镜头的工作流提交包。
 * @param {object} project 统一项目（src/shared v1 结构）
 * @param {string} shotId
 * @param {{authorization?: object, returnLevel?: string}} [options]
 * @returns {{pkg: object|null, errors: object[], warnings: object[], ready: boolean}}
 */
export function buildWorkflowPackage(unifiedProject, shotId, options = {}) {
  const errors = [];
  const warnings = [];
  const project = toStoryView(unifiedProject);
  const shot = project.shots.find((s) => s.id === shotId);
  if (!shot) return { pkg: null, errors: [{ code: 'WF-001', msg: `镜头 ${shotId} 不存在` }], warnings, ready: false };
  const prompt = shot.promptId ? project.prompts.find((p) => p.id === shot.promptId) : null;
  if (!prompt) return { pkg: null, errors: [{ code: 'WF-002', msg: `镜头 ${shotId} 未绑定提示词，无法生成提交包` }], warnings, ready: false };

  const resolved = resolvePrompt(project, prompt.id);
  for (const c of resolved.conflicts) errors.push({ code: c.code, msg: c.msg });
  for (const w of resolved.warnings) warnings.push({ code: w.code, msg: w.msg });

  const film = resolved.resolved.film;
  const inputs = prompt.inputs || {};
  const trunk = buildTrunk(prompt);
  const bindings = buildBindings(project, shot);
  for (const b of bindings) {
    if (b.assetPending) errors.push({ code: 'WF-003', msg: `参考 ${b.refId} 尚未绑定素材（ref.assetId 为空），不能进入生成` });
  }

  const pkg = {
    shotId,
    version: prompt.version ?? shot.version ?? 1,
    promptPackage: {
      trunk,
      trunkAuthor: prompt.trunkAuthor ?? '未记录',
      trunkSha256: sha256(trunk),
      finalMarker: statusRank(prompt.status) >= statusRank('待生成') ? '|正式执行' : '|讨论稿',
      restrictions: [],
      timeline: (prompt.timeline || []).map((s) => ({ fromSec: s.fromSec, toSec: s.toSec, action: s.text })),
      fixed: prompt.fixed || [],
      variable: prompt.variable || [],
      lighting: resolved.resolved.scene.keyLight ?? null,
      sound: { inGeneration: (prompt.soundSplit?.sync || []).join('、'), post: (prompt.soundSplit?.post || []).join('、') },
      inputConditions: {
        model: inputs.model ?? null,
        segmentLimitSec: inputs.maxSec ?? null,
        durationSec: shot.durationSec,
        aspect: inputs.aspect ?? film.aspect ?? null,
        fps: film.fps ?? null,
        audio: inputs.audio ?? false,
        allowCuts: inputs.allowCut ?? false,
      },
    },
    referenceBindings: bindings,
    frameChain: buildFrameChain(project, shot, prompt, film.fps ?? 24),
    authorization: options.authorization ?? { mode: 'mock' },
    returnLevel: options.returnLevel ?? 'L3',
  };

  for (const msg of validatePackage(pkg)) errors.push({ code: 'WF-004', msg: `工作流包校验：${msg}` });
  return { pkg, errors, warnings, ready: errors.length === 0 };
}

/** 为所有已绑定提示词的镜头生成提交包。 */
export function buildWorkflowPackages(unifiedProject, options = {}) {
  const view = toStoryView(unifiedProject);
  return view.shots
    .filter((shot) => shot.promptId)
    .map((shot) => ({ shotId: shot.id, ...buildWorkflowPackage(unifiedProject, shot.id, options) }));
}

/**
 * 由镜头机位生成预演包（osc-blender-bridge/v1 口径，坐标为导演台世界坐标）。
 * 预演首尾帧文件由导演台或 Blender 侧渲染后回填；未渲染时 validatePreviz 会如实报错。
 */
export function buildPrevizPackage(unifiedProject, sceneId) {
  const project = toStoryView(unifiedProject);
  const scene = project.scenes.find((sc) => sc.id === sceneId);
  if (!scene) return { pkg: null, errors: [{ code: 'PV-001', msg: `场次 ${sceneId} 不存在` }] };
  const fps = project.project.filmSpec?.fps ?? 24;
  const cameras = [];
  const errors = [];
  for (const shotId of scene.shotOrder || []) {
    const shot = project.shots.find((s) => s.id === shotId);
    if (!shot) continue;
    const preset = shot.cameraPreset;
    if (!preset) {
      errors.push({ code: 'PV-002', msg: `镜头 ${shotId} 没有 cam_ 相机预设` });
      continue;
    }
    const frames = [];
    const steps = Math.max(1, Math.round(shot.durationSec * fps));
    for (let f = 0; f <= steps; f += 1) {
      const t = Math.min(shot.durationSec, f / fps);
      const cam = cameraAt(shot, t);
      frames.push({ frame: f + 1, tSec: Number(t.toFixed(4)), position: cam.position, target: cam.target, lensMm: Number(cam.lensMm.toFixed(3)), fovDeg: Number(cam.fovDeg.toFixed(3)) });
    }
    cameras.push({ camId: preset.id, label: preset.label ?? shot.code, shotId, keyframes: frames });
  }
  const pkg = {
    bridge: 'osc-blender-bridge/v1',
    fps,
    sceneId,
    cameras,
    outputs: { firstFrame: null, lastFrame: null, pending: true },
  };
  for (const msg of validatePreviz(pkg)) errors.push({ code: 'PV-003', msg: `预演包校验：${msg}` });
  return { pkg, errors };
}
