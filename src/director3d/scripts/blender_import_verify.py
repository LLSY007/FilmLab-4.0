# FL4-06: 在 Blender 内导入 bridge.json，重建场景/摄影机动画并做取景一致性核对。
# 运行: Blender --background --python scripts/blender_import_verify.py -- out/bridge.json out/verify.json
import bpy, json, sys, math
from mathutils import Vector, Quaternion
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index('--') + 1:]
bridge_path, out_path = argv[0], argv[1]
doc = json.load(open(bridge_path))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = doc['fps']
scene.frame_start = 1
scene.frame_end = doc['frameCount']
scene.render.resolution_x = doc['resolution']['width']
scene.render.resolution_y = doc['resolution']['height']
scene.render.resolution_percentage = 100

def vec(d): return Vector((d['x'], d['y'], d['z']))
def quat(d): return Quaternion((d['w'], d['x'], d['y'], d['z']))

# ---- 对象（占位空物体；真实网格替换属后续接口工作）----
for obj in doc['objects']:
    empty = bpy.data.objects.new(obj['label'] or obj['id'], None)
    empty.empty_display_type = 'CUBE'
    empty.empty_display_size = 0.5
    scene.collection.objects.link(empty)
    for kf in obj['frames']:
        empty.location = vec(kf['location'])
        empty.rotation_mode = 'QUATERNION'
        empty.rotation_quaternion = quat(kf['rotationQuaternion'])
        empty.scale = vec(kf['scale'])
        empty.keyframe_insert('location', frame=kf['frame'])
        empty.keyframe_insert('rotation_quaternion', frame=kf['frame'])
        empty.keyframe_insert('scale', frame=kf['frame'])

# ---- 摄影机 ----
cam_data = bpy.data.cameras.new('DirectorCam')
cam_data.sensor_fit = doc['sensor']['fit']
cam_data.sensor_height = doc['sensor']['heightMm']
cam = bpy.data.objects.new('DirectorCam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.rotation_mode = 'QUATERNION'

cam_frames = doc['camera']['frames'] if doc['camera'] else []
for kf in cam_frames:
    cam.location = vec(kf['location'])
    cam.rotation_quaternion = quat(kf['rotationQuaternion'])
    cam_data.lens = kf['lensMm']
    cam.keyframe_insert('location', frame=kf['frame'])
    cam.keyframe_insert('rotation_quaternion', frame=kf['frame'])
    cam_data.keyframe_insert('lens', frame=kf['frame'])

# ---- 取景一致性核对 ----
# 对每个采样帧：把 bridge 中的注视点与探针点（blender 世界系）经 Blender 相机投影到 NDC，
# 与 three.js 侧独立算出的期望 NDC（verify 输入里带）比对。
expected = doc.get('expectedNdc')  # 由 three 侧核对脚本写入
results = []
max_err = 0.0
for i, kf in enumerate(cam_frames):
    scene.frame_set(kf['frame'])
    bpy.context.view_layer.update()
    points = [kf['target']] + doc['probePoints']
    for j, p in enumerate(points):
        co = world_to_camera_view(scene, cam, vec(p))
        got = (co.x, co.y)
        if expected:
            exp = expected[i][j]
            err = max(abs(got[0] - exp[0]), abs(got[1] - exp[1]))
            max_err = max(max_err, err)
            results.append({'frame': kf['frame'], 'point': j, 'blenderNdc': list(got), 'threeNdc': exp, 'err': err})
        else:
            results.append({'frame': kf['frame'], 'point': j, 'blenderNdc': list(got)})

# 注视点应落在画面中心 (0.5, 0.5)
center_err = max(
    max(abs(r['blenderNdc'][0] - 0.5), abs(r['blenderNdc'][1] - 0.5))
    for r in results if r['point'] == 0
) if cam_frames else None

report = {
    'blenderVersion': bpy.app.version_string,
    'frames': len(cam_frames),
    'objects': len(doc['objects']),
    'targetCenterMaxErr': center_err,
    'threeVsBlenderMaxNdcErr': max_err if expected else None,
    'samples': results[:12],
}
json.dump(report, open(out_path, 'w'), indent=2)
print('VERIFY_REPORT ' + json.dumps({k: v for k, v in report.items() if k != 'samples'}))