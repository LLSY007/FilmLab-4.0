# FL4-06: Blender → 导演台反向导出。
# 从 bridge.json 重建场景（与 blender_import_verify.py 同法），再逐帧烘焙导出
# blender-director-export/v1，供 importBridge.ts 反向导入实测（完整往返闭环）。
# 运行: Blender --background --python scripts/blender_export.py -- out/bridge.json out/blender-export.json
import bpy, json, sys
from mathutils import Vector, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
bridge_path, out_path = argv[0], argv[1]
doc = json.load(open(bridge_path))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = doc['fps']
scene.frame_start = 1
scene.frame_end = doc['frameCount']

def vec(d): return Vector((d['x'], d['y'], d['z']))
def quat(d): return Quaternion((d['w'], d['x'], d['y'], d['z']))
def v3(v): return {'x': v.x, 'y': v.y, 'z': v.z}
def q4(q): return {'x': q.x, 'y': q.y, 'z': q.z, 'w': q.w}

# ---- 重建对象（占位空物体，名字用 shared 合法 ID 以便反向保留）----
obj_map = []
for obj in doc['objects']:
    empty = bpy.data.objects.new(obj['id'], None)
    scene.collection.objects.link(empty)
    empty.rotation_mode = 'QUATERNION'
    for kf in obj['frames']:
        empty.location = vec(kf['location'])
        empty.rotation_quaternion = quat(kf['rotationQuaternion'])
        empty.scale = vec(kf['scale'])
        empty.keyframe_insert('location', frame=kf['frame'])
        empty.keyframe_insert('rotation_quaternion', frame=kf['frame'])
        empty.keyframe_insert('scale', frame=kf['frame'])
    obj_map.append((obj, empty))

# ---- 重建摄影机（名字用 cam_ 实体 ID）----
cam = None
if doc.get('camera'):
    cam_data = bpy.data.cameras.new(doc['camera'].get('id', 'cam_main'))
    cam_data.sensor_fit = doc['sensor']['fit']
    cam_data.sensor_height = doc['sensor']['heightMm']
    cam = bpy.data.objects.new(doc['camera'].get('id', 'cam_main'), cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.rotation_mode = 'QUATERNION'
    for kf in doc['camera']['frames']:
        cam.location = vec(kf['location'])
        cam.rotation_quaternion = quat(kf['rotationQuaternion'])
        cam_data.lens = kf['lensMm']
        cam.keyframe_insert('location', frame=kf['frame'])
        cam.keyframe_insert('rotation_quaternion', frame=kf['frame'])
        cam_data.keyframe_insert('lens', frame=kf['frame'])

# ---- 逐帧烘焙导出（在关键帧帧号上采样，值精确）----
cam_keys = []
obj_keys = {obj['id']: [] for obj, _ in obj_map}
for f in range(scene.frame_start, scene.frame_end + 1):
    scene.frame_set(f)
    bpy.context.view_layer.update()
    if cam is not None:
        m = cam.matrix_world
        cam_keys.append({
            'frame': f,
            'location': v3(m.translation),
            'rotationQuaternion': q4(m.to_quaternion()),
            'lensMm': cam.data.lens,
        })
    for obj, empty in obj_map:
        m = empty.matrix_world
        obj_keys[obj['id']].append({
            'frame': f,
            'location': v3(m.translation),
            'rotationQuaternion': q4(m.to_quaternion()),
            'scale': v3(m.to_scale()),
        })

out = {
    'schema': 'blender-director-export/v1',
    'fps': scene.render.fps / scene.render.fps_base,
    'frameStart': scene.frame_start,
    'frameEnd': scene.frame_end,
    'sensor': {'fit': cam.data.sensor_fit if cam else 'VERTICAL',
               'heightMm': cam.data.sensor_height if cam else doc['sensor']['heightMm']},
    'camera': {'name': cam.name, 'keyframes': cam_keys} if cam else None,
    'objects': [{'name': obj['id'], 'category': obj['category'], 'keyframes': obj_keys[obj['id']]}
                for obj, _ in obj_map],
}
json.dump(out, open(out_path, 'w'), indent=2)
print('EXPORT_OK frames=%d camera=%s objects=%d' % (len(cam_keys), cam.name if cam else None, len(obj_map)))