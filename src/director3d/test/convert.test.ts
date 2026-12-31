import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  threeToBlenderVec, blenderToThreeVec, threeToBlenderScale,
  threeQuatToBlender, blenderQuatToThree, threeEulerToBlenderQuat,
  cameraQuaternionFromLookAt, lensFromFov, fovFromLens, resolutionFromAspect,
} from '../bridge/convert';
import { buildBridgeDocument } from '../bridge/exportBridge';
import {
  importFromBlender, blenderQuatToThreeEuler, targetFromQuaternion, toEntityId,
  type BlenderExportDocument,
} from '../bridge/importBridge';
import { isValidBridgeId, type BridgeItemInput, type BridgeSampleInput } from '../bridge/types';

import {checkId} from '../../shared/ids.mjs';

const near = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('坐标换算', () => {
  it('位置往返一致', () => {
    const v = { x: 1.5, y: 2.25, z: -3.75 };
    const back = blenderToThreeVec(threeToBlenderVec(v));
    near(back.x, v.x); near(back.y, v.y); near(back.z, v.z);
  });
  it('轴映射 (x,y,z)->(x,-z,y)', () => {
    const b = threeToBlenderVec({ x: 1, y: 2, z: 3 });
    expect(b).toEqual({ x: 1, y: -3, z: 2 });
  });
  it('缩放轴重排', () => {
    expect(threeToBlenderScale({ x: 2, y: 3, z: 4 })).toEqual({ x: 2, y: 4, z: 3 });
  });
  it('四元数往返一致', () => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -0.7, 1.1, 'XYZ'));
    const t = { x: q.x, y: q.y, z: q.z, w: q.w };
    const back = blenderQuatToThree(threeQuatToBlender(t));
    near(back.x, t.x, 1e-12); near(back.y, t.y, 1e-12); near(back.z, t.z, 1e-12); near(back.w, t.w, 1e-12);
  });
});

describe('摄影机姿态', () => {
  const cases: Array<[THREE.Vector3, THREE.Vector3]> = [
    [new THREE.Vector3(0, 1.6, 6), new THREE.Vector3(-2, 1.05, 0)],
    [new THREE.Vector3(1, 3, 2), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(0, 5, 0.001), new THREE.Vector3(0, 1, 0)], // 近顶视
    [new THREE.Vector3(-4, 0.5, -4), new THREE.Vector3(2, 1.6, 3)],
  ];
  for (const [eye, aim] of cases) {
    it(`前向吻合 eye=${eye.toArray()} aim=${aim.toArray()}`, () => {
      const q = cameraQuaternionFromLookAt(
        { x: eye.x, y: eye.y, z: eye.z },
        { x: aim.x, y: aim.y, z: aim.z },
      );
      const qb = threeQuatToBlender(q);
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(qb.x, qb.y, qb.z, qb.w));
      const want = new THREE.Vector3(aim.x - eye.x, -(aim.z - eye.z), aim.y - eye.y).normalize();
      expect(fwd.distanceTo(want)).toBeLessThan(1e-9);
    });
  }
  it('欧拉角换算与四元数路径一致', () => {
    const e = { x: 0.2, y: 0.9, z: -0.4 };
    const viaQuat = threeQuatToBlender((() => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(e.x, e.y, e.z, 'XYZ'));
      return { x: q.x, y: q.y, z: q.z, w: q.w };
    })());
    const direct = threeEulerToBlenderQuat(e);
    near(direct.x, viaQuat.x, 1e-12); near(direct.w, viaQuat.w, 1e-12);
  });
  it('机位与目标重合时退化为单位姿态', () => {
    const q = cameraQuaternionFromLookAt({ x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 1 });
    expect(q).toEqual({ x: 0, y: 0, z: 0, w: 1 });
  });
});

describe('镜头口径', () => {
  it('24mm 传感器垂直视角参考值', () => {
    for (const [fov,mm] of [[90,12],[60,12*Math.sqrt(3)],[45,12*(1+Math.sqrt(2))]]) {
      near(lensFromFov(fov), mm, 1e-12);
    }
  });
  it('焦距往返', () => {
    for (const fov of [10, 35, 60, 100]) near(fovFromLens(lensFromFov(fov)), fov, 1e-9);
  });
  it('画幅解析', () => {
    expect(resolutionFromAspect('16:9')).toEqual({ width: 1920, height: 1080 });
    expect(resolutionFromAspect('9:16')).toEqual({ width: 1080, height: 1920 });
    expect(resolutionFromAspect('21:9').width).toBe(1920);
    expect(resolutionFromAspect(undefined)).toEqual({ width: 1920, height: 1080 });
  });
});

describe('ID 规范（shared v1 对齐）', () => {
  it('机位 ID 与 shared 校验一致', () => {
    for (const key of ['cam_a1','cam_','cam_bad.id','cam_main','cam_大']) expect(isValidBridgeId(key)).toBe(checkId(key,'camera').ok);
  });
  it('合法/非法样例', () => {
    expect(isValidBridgeId('cam_main')).toBe(true);
    expect(isValidBridgeId('char_jia')).toBe(true);
    expect(isValidBridgeId('prop_box-2')).toBe(true);
    expect(isValidBridgeId('person-a')).toBe(false); // 旧前缀不合法
    expect(isValidBridgeId('Cam_main')).toBe(false); // 大写不合法
    expect(isValidBridgeId('cam_')).toBe(false); // 后缀太短
  });
  it('toEntityId：合法名直用，非法名按类别分配', () => {
    expect(toEntityId('char_jia', 'person')).toBe('char_jia');
    expect(toEntityId('甲', 'person')).toBe('char_obj');
    expect(toEntityId('Wooden Box', 'object')).toBe('prop_wooden-box');
  });
});

describe('导出文档（纯数据输入）', () => {
  const items: BridgeItemInput[] = [
    { id: 'char_jia', label: '甲', category: 'person', base: { position: { x: -2, y: 0, z: 0 } } },
  ];
  const sampling: BridgeSampleInput = {
    durationSeconds: 2,
    sampleAt: (t) => ({
      camera: {
        position: { x: 0, y: 1.6, z: 6 - 1.5 * t }, // 线性推近 6 -> 3
        target: { x: 0, y: 1, z: 0 },
        fov: 42,
      },
      objects: {
        char_jia: { position: { x: -2 + 2 * t, y: 0, z: 0 } }, // -2 -> 2
      },
    }),
  };
  const doc = buildBridgeDocument({ name: 'test', commit: 'abc', items, sampling, aspectRatio: '16:9' });

  it('帧数与帧号', () => {
    expect(doc.frameCount).toBe(49); // 2s * 24fps + 1
    expect(doc.camera!.frames[0].frame).toBe(1);
    expect(doc.camera!.frames[48].frame).toBe(49);
  });
  it('机位 ID 默认 cam_main 且可自定义', () => {
    expect(doc.camera!.id).toBe('cam_main');
    const custom = buildBridgeDocument({ name: 't', commit: 'a', items, sampling, cameraId: 'cam_sh02-01' });
    expect(custom.camera!.id).toBe('cam_sh02-01');
  });
  it('中点线性插值正确', () => {
    const mid = doc.camera!.frames[24]; // t=1
    near(mid.location.x, 0); near(mid.location.y, -4.5); near(mid.location.z, 1.6);
    const objMid = doc.objects[0].frames[24];
    near(objMid.location.x, 0, 1e-9);
  });
  it('无采样数据时导出静态基态', () => {
    const staticDoc = buildBridgeDocument({ name: 'test', commit: 'abc', items });
    expect(staticDoc.camera).toBeNull();
    const loc = staticDoc.objects[0].frames[0].location;
    near(loc.x, -2); near(loc.y, 0); near(loc.z, 0);
  });
  it('非法 ID / 前缀-类别不匹配 / 重复 ID / 非法机位 ID / 悬空跟拍引用均拒绝', () => {
    expect(() => buildBridgeDocument({ name: 't', commit: 'a', items: [{ id: 'person-a', label: 'x', category: 'person' }] })).toThrow(/ID/);
    expect(() => buildBridgeDocument({ name: 't', commit: 'a', items: [{ id: 'prop_jia', label: 'x', category: 'person' }] })).toThrow(/前缀/);
    expect(() => buildBridgeDocument({ name: 't', commit: 'a', items: [items[0], items[0]] })).toThrow(/重复/);
    expect(() => buildBridgeDocument({ name: 't', commit: 'a', items, sampling, cameraId: 'shot_1' })).toThrow(/cam_/);
    const badTrack: BridgeSampleInput = {
      durationSeconds: 1,
      sampleAt: () => ({ camera: { position: { x: 0, y: 1, z: 3 }, target: { x: 0, y: 1, z: 0 }, fov: 40, trackTargetId: 'char_ghost' } }),
    };
    expect(() => buildBridgeDocument({ name: 't', commit: 'a', items, sampling: badTrack })).toThrow(/不存在/);
  });
});

describe('反向导入（Blender → 导演台）', () => {
  // 构造 blender 系导出：机位从 (0,-6,1.6) 推到 (0,-3,1.6)，恒注视 (0,0,1)（three (0,1,0)）
  const eyeA = { x: 0, y: 1.6, z: 6 };
  const eyeB = { x: 0, y: 1.6, z: 3 };
  const aim = { x: 0, y: 1, z: 0 };
  const qA = threeQuatToBlender(cameraQuaternionFromLookAt(eyeA, aim));
  const qB = threeQuatToBlender(cameraQuaternionFromLookAt(eyeB, aim));
  const objQ = threeEulerToBlenderQuat({ x: 0.2, y: 0.9, z: -0.4 });
  const doc: BlenderExportDocument = {
    schema: 'blender-director-export/v1',
    fps: 24, frameStart: 1, frameEnd: 49,
    sensor: { fit: 'VERTICAL', heightMm: 24 },
    camera: {
      name: 'DirectorCam',
      keyframes: [
        { frame: 1, location: threeToBlenderVec(eyeA), rotationQuaternion: qA, lensMm: lensFromFov(42) },
        { frame: 49, location: threeToBlenderVec(eyeB), rotationQuaternion: qB, lensMm: lensFromFov(28) },
      ],
    },
    objects: [
      {
        name: 'char_jia', category: 'person',
        keyframes: [
          { frame: 1, location: threeToBlenderVec({ x: -2, y: 0, z: 0 }), rotationQuaternion: objQ, scale: { x: 1, y: 1, z: 1 } },
          { frame: 49, location: threeToBlenderVec({ x: 2, y: 0, z: 0 }), rotationQuaternion: objQ, scale: { x: 2, y: 4, z: 3 } },
        ],
      },
    ],
  };
  const res = importFromBlender(doc);

  it('机位轨道回到 three 系且 FOV 还原', () => {
    expect(res.motion.cameraTrack.length).toBe(2);
    const k0 = res.motion.cameraTrack[0];
    near(k0.position.x, 0); near(k0.position.y, 1.6); near(k0.position.z, 6);
    near(k0.fov, 42, 1e-9);
    near(res.motion.cameraTrack[1].fov, 28, 1e-9);
    near(res.motion.durationSeconds, 2);
  });
  it('注视点沿 -Z 前向重建，方向与原 aim 一致', () => {
    const k0 = res.motion.cameraTrack[0];
    const dir = new THREE.Vector3(
      k0.target.x - k0.position.x, k0.target.y - k0.position.y, k0.target.z - k0.position.z,
    ).normalize();
    const want = new THREE.Vector3(aim.x - eyeA.x, aim.y - eyeA.y, aim.z - eyeA.z).normalize();
    expect(dir.distanceTo(want)).toBeLessThan(1e-9);
  });
  it('对象位置/欧拉/缩放往返一致', () => {
    const track = res.motion.objectTracks['char_jia'];
    near(track[0].position.x, -2); near(track[1].position.x, 2);
    near(track[0].rotation.x, 0.2, 1e-9); near(track[0].rotation.y, 0.9, 1e-9); near(track[0].rotation.z, -0.4, 1e-9);
    expect(track[1].scale).toEqual({ x: 2, y: 3, z: 4 }); // blender (2,4,3) -> three (2,3,4)
    expect(res.items[0].id).toBe('char_jia');
  });
  it('故事域投影：from/to/target/焦距端点', () => {
    const sc = res.storyCamera!;
    expect(sc.camId).toBe('cam_main');
    near(sc.from.z, 6); near(sc.to!.z, 3);
    near(sc.focalLengthMm, lensFromFov(42), 1e-9);
    near(sc.focalLengthToMm!, lensFromFov(28), 1e-9);
  });
  it('固定机位 to=null、定焦 focalLengthToMm=null', () => {
    const fixed: BlenderExportDocument = {
      ...doc,
      camera: { name: 'C', keyframes: [{ frame: 1, location: threeToBlenderVec(eyeA), rotationQuaternion: qA, lensMm: 35 }] },
    };
    const r = importFromBlender(fixed);
    expect(r.storyCamera!.to).toBeNull();
    expect(r.storyCamera!.focalLengthToMm).toBeNull();
  });
  it('非法 schema / 非法机位 ID 拒绝；重名对象自动去重', () => {
    expect(() => importFromBlender({ ...doc, schema: 'x' as never })).toThrow(/格式/);
    expect(() => importFromBlender(doc, { cameraId: 'shot_1' })).toThrow(/cam_/);
    const dup: BlenderExportDocument = { ...doc, objects: [doc.objects[0], doc.objects[0]] };
    const r = importFromBlender(dup);
    expect(new Set(r.items.map((i) => i.id)).size).toBe(2);
  });
  it('欧拉往返辅助函数与 targetFromQuaternion 距离正确', () => {
    const e = blenderQuatToThreeEuler(objQ);
    near(e.x, 0.2, 1e-9); near(e.y, 0.9, 1e-9); near(e.z, -0.4, 1e-9);
    const q = cameraQuaternionFromLookAt(eyeA, aim);
    const t = targetFromQuaternion(eyeA, q, 5);
    const d = Math.hypot(t.x - eyeA.x, t.y - eyeA.y, t.z - eyeA.z);
    near(d, 5, 1e-9);
  });
});
