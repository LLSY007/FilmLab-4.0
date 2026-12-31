// FL4-04｜示例项目演示：加载示例 → 校验 → 关联/一致性/继承报告
// 运行：node demo.js [项目 JSON 路径]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { validateProject } from './validate.js';

const here = dirname(fileURLToPath(import.meta.url));
const path = process.argv[2] || join(here, 'examples', 'demo-project.json');
const project = JSON.parse(readFileSync(path, 'utf8'));

const t0 = performance.now();
const result = validateProject(project);
const ms = (performance.now() - t0).toFixed(1);

console.log(`项目：${project.name}（${project.id}）  schema=${project.schemaVersion}  src/shared 冻结校验：${result.sharedOk ? '通过' : '未通过'}`);
console.log(`数据：场次 ${result.stats.scenes}｜剧情单元 ${result.stats.beats}｜台词 ${result.stats.lines}｜镜头 ${result.stats.shots}｜提示词 ${result.stats.prompts}｜角色 ${result.stats.characters}｜节点 ${result.stats.nodes}｜连线 ${result.stats.edges}`);
console.log(`镜头时长合计 ${result.stats.totalShotDurationSec} 秒（项目目标 ${result.stats.targetDurationSec} 秒，未写完的场次不计入）`);
console.log(`校验耗时 ${ms} ms｜错误 ${result.errors.length}｜警告 ${result.warnings.length}｜提示 ${result.infos.length}`);

console.log('\n── 剧情-镜头关联 ──');
for (const s of result.links.scenes) {
  console.log(`${s.code}（${s.sceneId}） 镜头 ${s.shots.length} 个，合计 ${s.durationSum}/${s.targetDurationSec} 秒，衔接链 ${s.chain.every((c) => c.ok) ? '连续' : '有断点'}`);
  for (const b of s.beats) console.log(`  剧情单元 ${b.beatId}［${b.type}］→ ${b.covered ? `镜头 ${b.shots.join('、')}` : '未覆盖'}`);
  for (const l of s.lines) console.log(`  台词 ${l.lineId}「${l.text}」→ 镜头 ${l.shots.join('、')}，时长${l.estimatedSec == null ? '待实测' : ` ${l.estimatedSec} 秒`}`);
}

console.log('\n── 角色一致性 ──');
for (const c of result.consistency.characters) {
  const used = c.usages.filter((u) => u.refId).map((u) => `${u.shotId}:${u.refId}@v${u.version}`).join('，');
  console.log(`${c.name}（${c.characterId}，${c.status}） 母图 ${c.masterRef.refId}@v${c.masterRef.version}（${c.masterRef.status}）`);
  console.log(`  不变锚点：${c.immutableAnchors.join('、')}；允许变化：${c.allowChange.join('、')}`);
  console.log(`  镜头使用：${used || '无'}`);
  for (const f of c.flags) console.log(`  标记：${f}`);
}

console.log('\n── 提示词继承 ──');
for (const r of result.resolved) {
  const layers = r.trace.reduce((m, t) => { m[t.layer] = (m[t.layer] || 0) + 1; return m; }, {});
  console.log(`${r.promptId}：继承字段 ${Object.entries(layers).map(([k, v]) => `${k} ${v}`).join('，')}；冲突 ${r.conflicts.length}，警告 ${r.warnings.length}`);
  console.log(`  全片层 fps=${r.resolved.film.fps}，画幅=${r.resolved.film.aspect}；场次层主光=${r.resolved.scene.keyLight}`);
  console.log(`  角色层：${r.resolved.characters.map((c) => `${c.name}（身份参考 ${c.identityRef ? `${c.identityRef.refId}@v${c.identityRef.version}` : '未绑定'}）`).join('，')}`);
  console.log(`  固定项：${r.resolved.prompt.fixed.join('、')}；变化项：${r.resolved.prompt.variable.join('、')}`);
  for (const c of r.conflicts) console.log(`  冲突 ${c.code}：${c.msg}`);
  for (const w of r.warnings) console.log(`  警告 ${w.code}：${w.msg}`);
}

if (result.errors.length) {
  console.log('\n── 错误 ──');
  for (const e of result.errors) console.log(`${e.code} ${e.msg}${e.where ? `（${e.where}）` : ''}`);
}
if (result.warnings.length) {
  console.log('\n── 警告 ──');
  for (const w of result.warnings) console.log(`${w.code} ${w.msg}${w.where ? `（${w.where}）` : ''}`);
}
if (result.infos.length) {
  console.log('\n── 提示 ──');
  for (const i of result.infos) console.log(`${i.code} ${i.msg}`);
}

console.log(`\n结论：${result.ok ? '通过（无错误）' : '未通过'}；警告与提示需人工确认，不阻塞结构正确性。`);
process.exit(result.ok ? 0 : 1);
