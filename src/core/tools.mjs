import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {realpath} from 'node:fs/promises'
const run=(bin,args)=>promisify(execFile)(bin,args,{timeout:30000,maxBuffer:1024*1024})
export async function inspectVideo(path,bin=process.env.FL4_FFMPEG||'ffmpeg'){
  const {stderr}=await run(bin,['-nostdin','-hide_banner','-xerror','-protocol_whitelist','file','-i',await realpath(path),'-map','0:v:0','-frames:v','1','-f','null','-'])
  const stream=stderr.split('\n').find(line=>line.includes('Video:'))
  if(!stream||! /frame=\s*1\b/.test(stderr)) throw Error('no decoded video frame')
  return stream.trim()
}
export async function cameraAt(frame,blend=null,bin=process.env.FL4_BLENDER||'/Applications/Blender.app/Contents/MacOS/Blender'){
  if(!Number.isSafeInteger(frame)||Math.abs(frame)>1048574) throw Error('invalid frame')
  const args=['--background','--factory-startup','--disable-autoexec']
  if(blend)args.push(await realpath(blend))
  const code='import bpy,json; s=bpy.context.scene; s.frame_set('+frame+'); c=s.camera.evaluated_get(bpy.context.evaluated_depsgraph_get()); print("FL4="+json.dumps(dict(frame=s.frame_current,lens_mm=c.data.lens,matrix_world=[list(r) for r in c.matrix_world],fps=s.render.fps/s.render.fps_base,scale_length=s.unit_settings.scale_length)))'
  const {stdout}=await run(bin,[...args,'--python-exit-code','1','--python-expr',code])
  return JSON.parse(stdout.split('\n').find(line=>line.startsWith('FL4=')).slice(4))
}
