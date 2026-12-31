import {it,expect} from 'vitest'
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {importFromBlender} from '../bridge/importBridge'
import {checkId} from '../../shared/ids.mjs'
const bin=process.env.FL4_BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender'
it.skipIf(!existsSync(bin))('Blender factory camera → FilmLab preserves cam ID, timed pose and zoom',()=>{
 const py=`
import bpy, json, math
s=bpy.context.scene
c=s.camera
c.name='cam_live01'
c.data.sensor_fit='VERTICAL'
c.data.sensor_height=24
c.rotation_euler=(math.pi/2,0,0)
for f,y,lens in [(1,-6,35),(25,-3,50)]:
    c.location=(2,y,1)
    c.keyframe_insert(data_path='location',frame=f)
    c.data.lens=lens
    c.data.keyframe_insert(data_path='lens',frame=f)
keys=[]
for f in [1,25]:
    s.frame_set(f)
    m=c.matrix_world
    keys.append(dict(frame=f,location=dict(zip('xyz',m.translation)),rotationQuaternion=dict(zip('wxyz',m.to_quaternion())),lensMm=c.data.lens))
print('FL4='+json.dumps(dict(schema='blender-director-export/v1',fps=s.render.fps/s.render.fps_base,frameStart=1,frameEnd=25,sensor=dict(fit=c.data.sensor_fit,heightMm=c.data.sensor_height),camera=dict(name=c.name,keyframes=keys),objects=[])))
`
 const log=execFileSync(bin,['--background','--factory-startup','--disable-autoexec','--python-exit-code','1','--python-expr',py],{encoding:'utf8',timeout:25000})
 const doc=JSON.parse(log.split('\n').find(x=>x.startsWith('FL4='))!.slice(4))
 const {storyCamera:cam,motion}=importFromBlender(doc,{targetDistance:6})
 expect(checkId(cam!.camId,'camera').ok).toBe(true)
 expect(cam!.camId).toBe('cam_live01')
 expect(cam!.from).toEqual({x:2,y:1,z:6})
 expect(cam!.to).toEqual({x:2,y:1,z:3})
 expect(cam!.target.z).toBeCloseTo(0,5)
 expect([cam!.focalLengthMm,cam!.focalLengthToMm]).toEqual([35,50])
 expect(motion.cameraTrack.map(k=>k.time)).toEqual([0,1])
},30000)
