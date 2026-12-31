// FL4-03 workflow v1: handoff package validation, task state machine,
// mock executor (zero generation quota), quota gate, idempotency, QC loop.
// Zero dependencies, Node 18+. Spec: specs/workflow/FL4-03_*.md
import { createHash, randomUUID } from "node:crypto";

export const ROLES = ["identity", "material", "space", "first_frame", "last_frame"];
export const STATES = ["draft","ready","submitted","running","result_ready","qc","accepted","rejected","failed","blocked","cancelled"];
const TRANSITIONS = {
  draft: ["ready","blocked","cancelled"],
  ready: ["submitted","blocked","cancelled"],
  submitted: ["running","failed","blocked","cancelled"],
  running: ["result_ready","failed","blocked"],
  result_ready: ["qc"],
  qc: ["accepted","rejected"],
  rejected: ["draft"],
  failed: ["draft","cancelled"],
  blocked: ["draft","ready","cancelled"],
  accepted: [], cancelled: [],
};
export const sha256 = (s) => createHash("sha256").update(s).digest("hex");

export function validatePackage(pkg) {
  const errors = [];
  if (!pkg?.shotId) errors.push("shotId required");
  const pp = pkg?.promptPackage;
  if (!pp?.trunk) errors.push("promptPackage.trunk required");
  else if (pp.trunkSha256 !== sha256(pp.trunk)) errors.push("trunk hash mismatch (trunk must be immutable)");
  if (!Array.isArray(pp?.restrictions)) errors.push("restrictions must be array (append-only)");
  const ic = pp?.inputConditions;
  if (!ic?.model || !(ic.durationSec > 0) || !(ic.segmentLimitSec > 0)) errors.push("inputConditions incomplete");
  else if (ic.durationSec > ic.segmentLimitSec) errors.push("duration exceeds segment limit; split into segments");
  const seenPriority = new Set();
  for (const b of pkg?.referenceBindings ?? []) {
    if (!ROLES.includes(b.role)) errors.push(`bad reference role: ${b.role}`);
    if (b.tested === "untested") errors.push(`untested reference ${b.assetId} cannot enter generation`);
    if (seenPriority.has(b.priority)) errors.push(`duplicate reference priority ${b.priority}`);
    seenPriority.add(b.priority);
    if (b.path && /^(blob:|data:)/.test(b.path)) errors.push("blob:/data: URLs forbidden in project data");
  }
  if (pkg?.frameChain?.firstFrame?.source === "prev_last_frame" && !pkg.frameChain.firstFrame.fromShotId)
    errors.push("prev_last_frame inheritance must declare fromShotId+timecode");
  return errors;
}

export function validatePreviz(p) {
  const errors = [];
  if (p?.bridge !== "osc-blender-bridge/v1") errors.push("bridge must be osc-blender-bridge/v1");
  if (!(p?.fps > 0)) errors.push("fps required");
  for (const c of p?.cameras ?? []) {
    if (!/^cam_/.test(c.camId ?? "")) errors.push(`camera id must use cam_ prefix: ${c.camId}`);
    if (!c.keyframes?.length) errors.push(`camera ${c.camId} needs keyframes`);
  }
  if (!p?.outputs?.firstFrame || !p?.outputs?.lastFrame) errors.push("previz must export first+last frame");
  return errors;
}

export class Workflow {
  constructor() { this.tasks = new Map(); this.byKey = new Map(); }
  createTask(pkg) {
    const errors = validatePackage(pkg);
    if (errors.length) return { ok: false, errors };
    const key = sha256(`${pkg.shotId}+${pkg.version}+${pkg.promptPackage.trunkSha256}`);
    if (this.byKey.has(key)) return { ok: true, task: this.byKey.get(key), deduplicated: true };
    const task = { id: `tsk_${randomUUID().slice(0, 8)}`, pkg, state: "draft", events: [], result: null, idempotencyKey: key };
    this.tasks.set(task.id, task); this.byKey.set(key, task);
    this.#event(task, "draft", 0, "created");
    return { ok: true, task };
  }
  #event(task, state, progress01, note) {
    task.events.push({ evtId: `evt_${randomUUID().slice(0, 8)}`, taskId: task.id, at: new Date().toISOString(), state, progress01, note });
  }
  transition(task, to, note = "") {
    if (!TRANSITIONS[task.state].includes(to)) return { ok: false, error: `illegal transition ${task.state} -> ${to}` };
    task.state = to; this.#event(task, to, to === "accepted" ? 1 : undefined, note);
    return { ok: true };
  }
  // Quota gate + final-marker gate. Mock mode never consumes generation quota.
  submit(task) {
    const { promptPackage, authorization } = task.pkg;
    if (!String(promptPackage.finalMarker ?? "").includes("正式执行") && authorization?.mode === "real")
      return { ok: false, error: "non-final marker cannot submit real generation" };
    if (authorization?.mode === "real" && (!authorization.approvedBy || !(authorization.budgetSegments > 0))) {
      this.transition(task, "blocked", "awaiting_authorization");
      return { ok: false, error: "real generation requires approvedBy + budgetSegments" };
    }
    if (task.state === "draft") this.transition(task, "ready");
    return this.transition(task, "submitted", `mode=${authorization?.mode ?? "mock"}`);
  }
  // Mock executor: deterministic progress + synthetic result package (no media generated).
  runMock(task, { qcPass = true } = {}) {
    let r = this.transition(task, "running"); if (!r.ok) return r;
    for (const p of [0.25, 0.5, 0.75, 1]) this.#event(task, "running", p, `mock progress ${p}`);
    task.result = {
      returnLevel: task.pkg.returnLevel ?? "L3",
      files: [{ path: `media/${sha256(task.id)}.mp4`, bytes: 0, sha256: sha256(task.id), synthetic: true }],
      measuredSpec: { durationSec: task.pkg.promptPackage.inputConditions.durationSec, width: 640, height: 360, fps: 24, audioTracks: 0, synthetic: true },
      frameCheck: qcPass
        ? { verdict: "pass", issues: [] }
        : { verdict: "fail", issues: [{ timecode: "00:00:03:00", problem: "seam identity drift (simulated)", fixInNextPrompt: "reuse character description verbatim; add restriction clause" }] },
      seamCheck: { prevTailVsHead: "simulated", verdict: qcPass ? "pass" : "fail" },
    };
    this.transition(task, "result_ready"); this.transition(task, "qc");
    return this.transition(task, qcPass ? "accepted" : "rejected", qcPass ? "qc pass" : "qc fail: issues written to result.frameCheck");
  }
}
