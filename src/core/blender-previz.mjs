// FilmLab 4.0｜src/core/blender-previz.mjs
// 调用本机 Blender 5.2.1 后台渲染 3D 导演台首尾帧预演图（PNG），并自动导入项目 media/。

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { importMedia } from './media.mjs';
import { newId } from '../shared/ids.mjs';

const execFileAsync = promisify(execFile);

export function resolveBlenderBin() {
  const candidates = [
    process.env.FL4_BLENDER,
    '/Applications/Blender.app/Contents/MacOS/Blender',
    '/opt/homebrew/bin/blender',
    'blender',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (bin === 'blender') return bin;
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

export async function renderBlenderPreviz({
  projectDir,
  scene,
  camIndex = 0,
  width = 640,
  height = 360,
} = {}) {
  if (!projectDir) throw new Error('renderBlenderPreviz 需要 projectDir');
  const blenderBin = resolveBlenderBin();
  if (!blenderBin) throw new Error('未检测到本机 Blender 可执行文件');

  const cams = scene?.cameras || [];
  const cam = cams[camIndex] || cams[0] || {
    camId: 'cam_master_01',
    name: '主镜 · 35mm',
    lensMm: 35,
    position: [-2.8, 1.65, 5.2],
    target: [0, 1.2, 0],
    keyframes: [
      { frame: 1, position: [-2.8, 1.65, 5.2], target: [0, 1.2, 0], lensMm: 35 },
      { frame: 48, position: [-1.8, 1.55, 4.2], target: [0, 1.2, 0], lensMm: 35 },
    ],
  };

  const kfs = Array.isArray(cam.keyframes) && cam.keyframes.length >= 2
    ? [cam.keyframes[0], cam.keyframes[cam.keyframes.length - 1]]
    : [
        { frame: 1, position: cam.position || [-2.8, 1.65, 5.2], target: cam.target || [0, 1.2, 0], lensMm: cam.lensMm || 35 },
        { frame: 48, position: cam.position || [-2.0, 1.55, 4.2], target: cam.target || [0, 1.2, 0], lensMm: cam.lensMm || 35 },
      ];

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fl4-previz-'));
  const scriptPath = path.join(tmpDir, 'render_previz.py');
  const cfgPath = path.join(tmpDir, 'scene_cfg.json');
  const firstOut = path.join(tmpDir, 'previz_first.png');
  const lastOut = path.join(tmpDir, 'previz_last.png');

  await fsp.writeFile(
    cfgPath,
    JSON.stringify({
      width,
      height,
      actors: scene?.actors || [],
      cam: { camId: cam.camId, lensMm: cam.lensMm || 35, keyframes: kfs },
      firstOut,
      lastOut,
    }),
    'utf8'
  );

  // Three.js Y-up (x, y, z) -> Blender Z-up (x, -z, y)
  const pyCode = `
import bpy, json, mathutils, sys

cfg_path = sys.argv[-1]
with open(cfg_path, 'r', encoding='utf-8') as f:
    cfg = json.load(f)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.render.resolution_x = int(cfg['width'])
scene.render.resolution_y = int(cfg['height'])
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'OBJECT'

def to_bl(p):
    return mathutils.Vector((float(p[0]), -float(p[2]), float(p[1])))

# 地面参考网格平面
bpy.ops.mesh.primitive_plane_add(size=14.0, location=(0, 0, 0))
floor = bpy.context.active_object
floor.name = 'StageFloor'
floor.color = (0.12, 0.15, 0.21, 1.0)

# 角色站位体块
for idx, actor in enumerate(cfg.get('actors', [])):
    pos = actor.get('position', [0, 0, 0])
    h = float(actor.get('heightM', 1.72))
    bl_base = to_bl([pos[0], h / 2.0, pos[2]])
    bpy.ops.mesh.primitive_cylinder_add(radius=0.24, depth=h, location=bl_base)
    body = bpy.context.active_object
    body.name = f"Actor_{idx}"
    body.color = (0.35, 0.62, 0.96, 1.0) if idx % 2 == 0 else (0.94, 0.70, 0.36, 1.0)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.16, location=to_bl([pos[0], h + 0.16, pos[2]]))
    head = bpy.context.active_object
    head.color = body.color

# 相机
cam_data = bpy.data.cameras.new(name=cfg['cam']['camId'])
cam_obj = bpy.data.objects.new(cfg['cam']['camId'], cam_data)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj

def render_pose(kf, out_path):
    pos = to_bl(kf['position'])
    tgt = to_bl(kf['target'])
    cam_obj.location = pos
    direction = tgt - pos
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    cam_data.lens = float(kf.get('lensMm') or cfg['cam'].get('lensMm') or 35.0)
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)

kfs = cfg['cam']['keyframes']
render_pose(kfs[0], cfg['firstOut'])
render_pose(kfs[-1], cfg['lastOut'])
print('FL4_PREVIZ_OK')
`;
  await fsp.writeFile(scriptPath, pyCode, 'utf8');

  const t0 = Date.now();
  try {
    await execFileAsync(
      blenderBin,
      ['--background', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1', '--python', scriptPath, '--', cfgPath],
      { timeout: 60000, maxBuffer: 4 * 1024 * 1024 }
    );

    if (!fs.existsSync(firstOut) || !fs.existsSync(lastOut)) {
      throw new Error('Blender 渲染未产出首尾帧 PNG');
    }

    const firstItem = await importMedia(projectDir, firstOut);
    const lastItem = await importMedia(projectDir, lastOut);
    const makeAsset = (item, label) => {
      const relPath = item.path.replace(/\\/g, '/');
      return {
        asset: {
          id: newId('asset'),
          kind: 'image',
          name: `${cam.camId}_${label}.png`,
          path: relPath,
          sha256: item.sha256,
          bytes: item.size ?? item.bytes,
        },
        previewUrl: `/api/media/${relPath.split('/').map(encodeURIComponent).join('/')}`,
      };
    };

    return {
      camId: cam.camId,
      camName: cam.name || cam.camId,
      width,
      height,
      elapsedMs: Date.now() - t0,
      blenderBin,
      firstFrame: makeAsset(firstItem, 'first'),
      lastFrame: makeAsset(lastItem, 'last'),
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
}
