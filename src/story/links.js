// FL4-04｜剧情与镜头的关联（覆盖、台词、衔接、时长）
// 权威关系：script.sceneOrder → scene.beatOrder / scene.shotOrder → shot.beatIds / line.shotIds。
// 本模块把这些关系整理成可审阅的报告，并找出缺口。

const byId = (list, id) => (list || []).find((x) => x.id === id) || null;

export function storyShotLinks(project) {
  const issues = [];
  const scenes = [];
  const shotById = new Map((project.shots || []).map((s) => [s.id, s]));

  for (const sceneId of project.script.sceneOrder || []) {
    const scene = byId(project.scenes, sceneId);
    if (!scene) {
      issues.push({ level: 'error', code: 'LINK-001', msg: `剧本场次顺序引用了不存在的场次 ${sceneId}` });
      continue;
    }
    const beats = (scene.beatOrder || []).map((id) => byId(project.beats, id)).filter(Boolean);
    const shots = (scene.shotOrder || []).map((id) => shotById.get(id)).filter(Boolean);
    const lines = (project.lines || []).filter((l) => l.sceneId === scene.id);

    const beatReport = beats.map((beat) => {
      const covering = shots.filter((s) => (s.beatIds || []).includes(beat.id)).map((s) => s.id);
      const covered = covering.length > 0 || beat.skip === true;
      if (!covered) {
        issues.push({ level: 'error', code: 'LINK-002', msg: `剧情单元 ${beat.id} 没有任何镜头覆盖，且未标为不拍` });
      }
      if (beat.skip && !beat.skipReason) {
        issues.push({ level: 'warning', code: 'LINK-003', msg: `剧情单元 ${beat.id} 标为不拍，但未写原因` });
      }
      return { beatId: beat.id, type: beat.type, text: beat.text, shots: covering, covered };
    });

    const lineReport = lines.map((line) => {
      const covering = (line.shotIds || []).filter((id) => shotById.has(id));
      if (covering.length === 0) {
        issues.push({ level: 'error', code: 'LINK-004', msg: `台词 ${line.id} 没有分配到任何镜头` });
      }
      for (const shotId of covering) {
        const shot = shotById.get(shotId);
        if (shot.sceneId !== scene.id) {
          issues.push({ level: 'error', code: 'LINK-005', msg: `台词 ${line.id} 分配到别的场次的镜头 ${shotId}` });
        }
      }
      if (line.estimatedSec == null) {
        issues.push({ level: 'info', code: 'LINK-006', msg: `台词 ${line.id} 未估算时长（语速待实测）` });
      }
      return { lineId: line.id, speakerId: line.speakerId, text: line.text, shots: covering, estimatedSec: line.estimatedSec };
    });

    // 台词时长与镜头时长：只有全部台词都有估算时才检查
    for (const shot of shots) {
      const shotLines = lineReport.filter((l) => l.shots.includes(shot.id));
      if (shotLines.length && shotLines.every((l) => l.estimatedSec != null)) {
        const sum = shotLines.reduce((a, l) => a + l.estimatedSec, 0);
        if (sum > shot.durationSec) {
          issues.push({ level: 'error', code: 'LINK-007', msg: `镜头 ${shot.id} 的台词估算合计 ${sum} 秒，超过镜头时长 ${shot.durationSec} 秒` });
        }
      }
    }

    // 动作区间
    for (const shot of shots) {
      const actions = shot.actions || [];
      let prevTo = 0;
      for (const a of actions) {
        if (!(a.toSec > a.fromSec && a.toSec <= shot.durationSec)) {
          issues.push({ level: 'error', code: 'LINK-008', msg: `镜头 ${shot.id} 的动作区间 ${a.fromSec}–${a.toSec} 起止颠倒或超出镜头时长 ${shot.durationSec} 秒` });
        } else if (a.fromSec < prevTo) {
          issues.push({ level: 'error', code: 'LINK-008', msg: `镜头 ${shot.id} 的动作区间 ${a.fromSec}–${a.toSec} 与上一段重叠或倒退` });
        } else if (a.fromSec > prevTo) {
          issues.push({ level: 'warning', code: 'LINK-009', msg: `镜头 ${shot.id} 的动作区间在 ${prevTo}–${a.fromSec} 秒有空档` });
        }
        prevTo = Math.max(prevTo, a.toSec);
      }
      if (actions.length) {
        if (actions[0].fromSec !== 0 || prevTo !== shot.durationSec) {
          issues.push({ level: 'warning', code: 'LINK-009', msg: `镜头 ${shot.id} 的动作区间未从 0 秒连续覆盖到 ${shot.durationSec} 秒` });
        }
      } else {
        issues.push({ level: 'error', code: 'LINK-010', msg: `镜头 ${shot.id} 没有动作区间` });
      }
    }

    const chain = shots.map((shot) => ({ shotId: shot.id, prev: shot.linkIn?.fromShotId ?? null, next: shot.linkOut?.toShotId ?? null, ok: true }));

    const durationSum = shots.reduce((a, s) => a + s.durationSec, 0);
    if (durationSum !== scene.targetDurationSec) {
      issues.push({ level: 'error', code: 'LINK-014', msg: `场次 ${scene.id} 的镜头时长合计 ${durationSum} 秒，与目标 ${scene.targetDurationSec} 秒不一致` });
    }

    scenes.push({
      sceneId: scene.id,
      code: scene.code,
      beats: beatReport,
      lines: lineReport,
      shots: shots.map((s) => ({ shotId: s.id, code: s.code, durationSec: s.durationSec, beatIds: s.beatIds, promptId: s.promptId, status: s.status })),
      chain,
      durationSum,
      targetDurationSec: scene.targetDurationSec,
    });
  }

  // 场次之间的衔接
  const order = project.script.sceneOrder || [];
  for (let i = 0; i < order.length; i += 1) {
    const scene = byId(project.scenes, order[i]);
    if (!scene) continue;
    const expectedPrev = i === 0 ? null : order[i - 1];
    const expectedNext = i === order.length - 1 ? null : order[i + 1];
    if ((scene.linkIn?.fromSceneId ?? null) !== expectedPrev) {
      issues.push({ level: 'error', code: 'LINK-015', msg: `场次 ${scene.id} 的 linkIn 应指向 ${expectedPrev ?? '空'}` });
    }
    if ((scene.linkOut?.toSceneId ?? null) !== expectedNext) {
      issues.push({ level: 'error', code: 'LINK-016', msg: `场次 ${scene.id} 的 linkOut 应指向 ${expectedNext ?? '空'}` });
    }
  }

  // 全片镜头衔接链（跨场次）：按剧本场次顺序展开全部镜头，逐镜核对 linkIn / linkOut
  const globalShots = [];
  for (const sceneId of order) {
    const scene = byId(project.scenes, sceneId);
    if (!scene) continue;
    for (const shotId of scene.shotOrder || []) {
      const shot = shotById.get(shotId);
      if (shot) globalShots.push(shot);
    }
  }
  const chainOk = new Map();
  for (let i = 0; i < globalShots.length; i += 1) {
    const shot = globalShots[i];
    const expectedPrev = i === 0 ? null : globalShots[i - 1].id;
    const expectedNext = i === globalShots.length - 1 ? null : globalShots[i + 1].id;
    const gotPrev = shot.linkIn?.fromShotId ?? null;
    const gotNext = shot.linkOut?.toShotId ?? null;
    const okIn = gotPrev === expectedPrev;
    const okOut = gotNext === expectedNext;
    if (!okIn) issues.push({ level: 'error', code: 'LINK-011', msg: `镜头 ${shot.id} 的 linkIn 应指向 ${expectedPrev ?? '空'}，实际为 ${gotPrev ?? '空'}` });
    if (!okOut) issues.push({ level: 'error', code: 'LINK-012', msg: `镜头 ${shot.id} 的 linkOut 应指向 ${expectedNext ?? '空'}，实际为 ${gotNext ?? '空'}` });
    if (!shot.linkIn?.note || !shot.linkOut?.note) {
      issues.push({ level: 'warning', code: 'LINK-013', msg: `镜头 ${shot.id} 的衔接说明不完整` });
    }
    chainOk.set(shot.id, okIn && okOut);
  }
  for (const sceneReport of scenes) {
    for (const c of sceneReport.chain) c.ok = chainOk.get(c.shotId) === true;
  }

  // 剧本层：场次顺序必须覆盖全部场次
  const ordered = new Set(order);
  for (const scene of project.scenes || []) {
    if (!ordered.has(scene.id)) issues.push({ level: 'error', code: 'LINK-019', msg: `场次 ${scene.id} 未进入剧本场次顺序` });
    if (scene.scriptId !== project.script.id) issues.push({ level: 'error', code: 'LINK-020', msg: `场次 ${scene.id} 的 scriptId 与剧本不一致` });
  }
  const totalDuration = scenes.reduce((a, s) => a + s.durationSum, 0);
  return { scenes, issues, totalDuration };
}
