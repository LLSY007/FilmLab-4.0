// FL4-04｜统一项目（src/shared v1）⇄ 故事域视图
// 统一项目里故事数据是字典（project.story.*），剧情单元与台词嵌在场次里；
// 故事域内部用数组视图做校验与解析，视图只做形状转换，不改任何值。
//
// 约定（需 Antigravity 在 shared v1.1 确认）：
//   - 全片故事参数（logline、pov、filmSpec、exceptions 等）暂挂在 story.script 下，不新增 story 顶层键。
//   - 剧情单元与台词嵌在 story.scenes[sceneId].beats / .lines，顺序即权威顺序，不再另设 beatOrder。
//   - 画布节点用 shared 的 kind；连线上的 kind 字段（包含/出场/使用/绑定/继承/衔接/备注）是故事域语义，shared v1 未约束。

const asArray = (dict) => Object.values(dict || {});

/** 统一项目 → 故事域视图。 */
export function toStoryView(project) {
  const story = project.story || {};
  const script = story.script || {};
  const scenes = asArray(story.scenes).map((scene) => ({
    ...scene,
    beatOrder: (scene.beats || []).map((b) => b.id),
  }));
  return {
    project: {
      id: project.id,
      title: project.name,
      note: script.note ?? null,
      language: script.language ?? 'zh-CN',
      logline: script.logline ?? null,
      pov: script.pov ?? null,
      genre: script.genre ?? null,
      targetDurationSec: script.targetDurationSec ?? null,
      status: script.status ?? '草案',
      filmSpec: script.filmSpec ?? {},
      exceptions: script.exceptions ?? [],
    },
    script: {
      id: script.id,
      projectId: project.id,
      version: script.version,
      status: script.status ?? '草案',
      synopsis: script.synopsis ?? {},
      sceneOrder: script.sceneOrder || [],
    },
    characters: asArray(story.characters),
    locations: asArray(story.locations),
    props: asArray(story.props),
    scenes,
    beats: scenes.flatMap((s) => s.beats || []),
    lines: scenes.flatMap((s) => s.lines || []),
    shots: asArray(story.shots),
    prompts: asArray(story.prompts),
    refs: asArray(story.refs),
    nodes: asArray(project.canvas?.nodes),
    edges: asArray(project.canvas?.edges),
    changelog: [],
  };
}

/** 故事域视图 → 写回统一项目（只改 story 与 canvas 的节点、连线，其余域不动）。 */
export function fromStoryView(view, project) {
  const next = structuredClone(project);
  const byId = (list) => Object.fromEntries((list || []).map((x) => [x.id, structuredClone(x)]));
  const scenes = byId(view.scenes);
  for (const scene of Object.values(scenes)) {
    scene.beats = [];
    scene.lines = [];
    delete scene.beatOrder;
  }
  for (const beat of view.beats || []) scenes[beat.sceneId]?.beats.push(structuredClone(beat));
  for (const line of view.lines || []) scenes[line.sceneId]?.lines.push(structuredClone(line));
  next.story = {
    script: {
      id: view.script.id,
      version: view.script.version,
      status: view.script.status,
      note: view.project.note,
      language: view.project.language,
      logline: view.project.logline,
      pov: view.project.pov,
      genre: view.project.genre,
      targetDurationSec: view.project.targetDurationSec,
      synopsis: structuredClone(view.script.synopsis),
      sceneOrder: [...view.script.sceneOrder],
      filmSpec: structuredClone(view.project.filmSpec),
      exceptions: structuredClone(view.project.exceptions),
    },
    scenes,
    shots: byId(view.shots),
    characters: byId(view.characters),
    locations: byId(view.locations),
    props: byId(view.props),
    prompts: byId(view.prompts),
    refs: byId(view.refs),
  };
  next.canvas.nodes = byId(view.nodes);
  next.canvas.edges = byId(view.edges);
  return next;
}
