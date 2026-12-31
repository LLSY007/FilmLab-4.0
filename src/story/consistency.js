// FL4-04｜角色一致性检查
// 识别锚点以 05 章为准：骨相、脸部标记、头身比例属于不变锚点；年龄、表情、服装、姿态属于允许变化项。
// 本模块只做「同一角色跨镜头是否用同一版身份参考、未试参考是否进入正式状态」的登记与核对，
// 不判断画面是否像同一个人（那需要人审或图像比对）。

const byId = (list, id) => (list || []).find((x) => x.id === id) || null;

export function characterConsistency(project) {
  const issues = [];
  const report = [];
  const shots = project.shots || [];

  for (const character of project.characters || []) {
    const usages = [];
    for (const shot of shots) {
      if (!(shot.characterIds || []).includes(character.id)) continue;
      const scene = byId(project.scenes, shot.sceneId);
      const bindings = (shot.refs || []).filter((r) => r.use === '身份' && byId(project.refs, r.refId)?.targetId === character.id);
      for (const b of bindings) {
        const ref = byId(project.refs, b.refId);
        usages.push({
          shotId: shot.id,
          sceneId: shot.sceneId,
          sceneCode: scene?.code ?? null,
          refId: ref.id,
          version: b.version,
          bindingStatus: b.status,
          refStatus: ref.status,
        });
      }
      if (bindings.length === 0) {
        usages.push({ shotId: shot.id, sceneId: shot.sceneId, sceneCode: scene?.code ?? null, refId: null, version: null, bindingStatus: null, refStatus: null });
        issues.push({ level: 'warning', code: 'CONS-008', msg: `镜头 ${shot.id} 有角色 ${character.id} 出场，但未绑定身份参考（若该镜不出现其面部或手部特征，可忽略）` });
      }
    }

    const flags = [];
    // 同一场次内身份参考版本混用
    const byScene = new Map();
    for (const u of usages) {
      if (!u.refId) continue;
      if (!byScene.has(u.sceneId)) byScene.set(u.sceneId, new Set());
      byScene.get(u.sceneId).add(`${u.refId}@v${u.version}`);
    }
    for (const [sceneId, set] of byScene) {
      if (set.size > 1) {
        flags.push(`场次 ${sceneId} 内身份参考版本混用：${[...set].join('、')}`);
        issues.push({ level: 'error', code: 'CONS-001', msg: `角色 ${character.id} 在场次 ${sceneId} 内使用了多个身份参考版本` });
      }
    }
    // 与母图版本不一致
    for (const u of usages) {
      if (!u.refId) {
        flags.push(`镜头 ${u.shotId} 未绑定身份参考`);
        continue;
      }
      const allowed = [character.masterRef.version, ...(character.ageVariants || []).map((v) => v.version)];
      if (!allowed.includes(u.version)) {
        issues.push({ level: 'error', code: 'CONS-002', msg: `镜头 ${u.shotId} 的 ${character.id} 身份参考 v${u.version} 不在母图或年龄版本中` });
      }
      if (u.refStatus === '未建立') {
        issues.push({ level: 'warning', code: 'CONS-003', msg: `镜头 ${u.shotId} 引用的 ${character.id} 身份参考尚未建立` });
      }
      if (u.bindingStatus === '未试') {
        issues.push({ level: 'info', code: 'CONS-004', msg: `镜头 ${u.shotId} 的 ${character.id} 身份参考绑定状态为未试` });
      }
    }
    // 角色状态与母图状态
    if (character.status === '定版' && character.masterRef.status !== '已测试' && character.masterRef.status !== '用户确认') {
      issues.push({ level: 'error', code: 'CONS-005', msg: `角色 ${character.id} 标为定版，但母图状态为 ${character.masterRef.status}` });
    }
    if (!character.identity?.immutableAnchors?.length) {
      issues.push({ level: 'error', code: 'CONS-006', msg: `角色 ${character.id} 没有登记不变锚点` });
    }
    if (character.masterRef.status === '未建立' && character.status !== '暂定' && character.status !== '仅参考') {
      issues.push({ level: 'warning', code: 'CONS-007', msg: `角色 ${character.id} 母图未建立，状态却是 ${character.status}` });
    }

    report.push({
      characterId: character.id,
      name: character.name,
      status: character.status,
      masterRef: character.masterRef,
      immutableAnchors: character.identity?.immutableAnchors ?? [],
      allowChange: character.identity?.allowChange ?? [],
      usages,
      flags,
    });
  }

  return { characters: report, issues };
}
