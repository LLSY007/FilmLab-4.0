// FL4-03 simulated acceptance: zero generation quota, mock executor only.
import { Workflow, validatePackage, validatePreviz, sha256} from "./workflow.mjs";
let pass = 0, fail = 0;
const check = (name, cond) => { cond? pass++: fail++; console.log(`${cond? "PASS": "FAIL"} ${name}`);};
const trunk = "首帧延续上一镜尾帧。0-5秒缓慢推近，人物视线先行。尾帧停在近景。";
const basePkg = (over = {}) => ({
shotId: "SH03-03", version: 1, returnLevel: "L3",
referenceBindings: [
{ assetId: "ast_face", version: 2, role: "identity", priority: 1, tested: "confirmed", note: "锁骨相"},
{ assetId: "ast_prev_tail", version: 1, role: "first_frame", priority: 2, tested: "tested", note: "上一镜尾帧"},
],
promptPackage: {
trunk, trunkAuthor: "GPT", trunkSha256: sha256(trunk),
finalMarker: "FORMAL-EXECUTE 正式执行", restrictions: ["禁止切镜"],
timeline: [{ fromSec: 0, toSec: 5, action: "推近"}], fixed: ["空间"], variable: ["表情"],
inputConditions: { model: "mock", segmentLimitSec: 10, durationSec: 5, aspect: "16:9", fps: 24, audio: false, allowCuts: false},
},
frameChain: { firstFrame: { source: "prev_last_frame", fromShotId: "SH03-02", fromVersion: 1, timecode: "00:00:06:00"}, lastFrameTarget: "近景静止"},
authorization: { mode: "mock"},
...over,
});

// 1. Full happy path draft->accepted with progress events + L3 result
const wf = new Workflow();
const { task} = wf.createTask(basePkg());
check("create draft", task.state === "draft");
check("submit mock (no quota)", wf.submit(task).ok && task.state === "submitted");
check("mock run to accepted", wf.runMock(task).ok && task.state === "accepted");
check("progress events recorded", task.events.filter(e => e.progress01!== undefined).length >= 4);
check("result L3 + measuredSpec", task.result.returnLevel === "L3" && task.result.measuredSpec.synthetic === true);
// 2. Idempotency: same shot+version+trunk returns same task
const dup = wf.createTask(basePkg());
check("idempotent resubmit deduplicated", dup.deduplicated === true && dup.task.id === task.id);
// 3. Illegal transition rejected
check("illegal accepted->draft rejected",!wf.transition(task, "draft").ok);
// 4. Trunk tamper rejected
const tampered = basePkg(); tampered.promptPackage = {...tampered.promptPackage, trunk: trunk + "改"};
check("trunk hash mismatch rejected", validatePackage(tampered).some(e => e.includes("hash")));
// 5. Untested reference blocked; over-limit duration blocked
const untested = basePkg(); untested.referenceBindings = [{ assetId: "a", role: "identity", priority: 1, tested: "untested"}];
check("untested reference blocked", validatePackage(untested).length > 0);
const over = basePkg(); over.promptPackage = {...over.promptPackage, inputConditions: {...over.promptPackage.inputConditions, durationSec: 20}};
check("duration>segment limit blocked", validatePackage(over).some(e => e.includes("segment")));
// 6. Real generation without authorization -> blocked; discussion draft cannot go real
const wf2 = new Workflow();
const real = wf2.createTask(basePkg({ version: 2, authorization: { mode: "real"}})).task;
check("real w/o authorization blocked",!wf2.submit(real).ok && real.state === "blocked");
const draft2 = basePkg({ version: 3, authorization: { mode: "real", approvedBy: "总导演", budgetSegments: 1}});
draft2.promptPackage = {...draft2.promptPackage, finalMarker: "讨论稿"};
const t3 = wf2.createTask(draft2).task;
check("discussion draft cannot submit real",!wf2.submit(t3).ok);
// 7. QC fail path: rejected with issues, back to draft for prompt revision
const wf3 = new Workflow(); const tq = wf3.createTask(basePkg({ version: 4})).task;
wf3.submit(tq); wf3.runMock(tq, { qcPass: false});
check("qc fail -> rejected with issues", tq.state === "rejected" && tq.result.frameCheck.issues.length === 1);
check("rejected -> draft for revision", wf3.transition(tq, "draft").ok);
// 8. Blender previz package validation (bridge/v1, cam_ prefix, first/last frames)
check("previz valid", validatePreviz({ bridge: "osc-blender-bridge/v1", fps: 24,
cameras: [{ camId: "cam_main", lensMm: 35, keyframes: [{ frame: 1, position: [0,1.6,3], target: [0,1.5,0]}]}],
outputs: { firstFrame: "media/a.png", lastFrame: "media/b.png", topView: "media/t.png"}}).length === 0);
check("previz bad cam id rejected", validatePreviz({ bridge: "osc-blender-bridge/v1", fps: 24,
cameras: [{ camId: "camera1", keyframes: [{ frame: 1}]}], outputs: { firstFrame: "x", lastFrame: "y"}}).length > 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail? 1: 0);
