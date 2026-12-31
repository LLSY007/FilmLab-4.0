import {createHostServer} from '../host/server.mjs'
import {newId} from '../shared/ids.mjs'
import {mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'fl4-http-'))
const ff=process.env.FL4_FFMPEG||'ffmpeg'
async function session(run){
 const s=createHostServer({projectDir:dir})
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve))
 try{await run((url,options)=>fetch('http://127.0.0.1:'+s.address().port+url,options))}
 finally{await new Promise(resolve=>s.close(resolve))}
}
const media=[]
const data=(body,method='PUT')=>({method,body:JSON.stringify(body),headers:{'Content-Type':'application/json'}})
let saved
await session(async request=>{
 const {project}=await (await request('/api/project')).json()
 for(const [kind,ext] of [['image','png'],['video','mp4'],['audio','wav']]){
  const name='镜头 01.'+ext,file=join(dir,name)
  execFileSync(ff,['-v','error','-f','lavfi','-i',...(kind==='audio'?['sine=frequency=440','-t','0.2']:['color=size=64x48:rate=24','-frames:v',kind==='video'?'4':'1']),file])
  const body=readFileSync(file)
  const res=await request('/api/media/import',{method:'POST',headers:{'X-Filename':encodeURIComponent(name)},body})
  const {asset,previewUrl}=await res.json()
  assert.equal(res.status,200);assert.equal(asset.kind,kind)
  media.push({body,previewUrl})
  project.assets[asset.id]=asset
  const id=newId('node')
  project.canvas.nodes[id]={id,kind,x:media.length*150,y:20,assetId:asset.id}
 }
 const save=expectedHead=>request('/api/project',data({project,expectedHead}))
 saved=(await (await save(0)).json()).project
 assert.equal((await save(0)).status,409)
 project.name='revision two'
 assert.equal((await save(1)).status,200)
})
await session(async request=>{
 const restore=expectedHead=>request('/api/revisions/restore',data({revision:1,expectedHead},'POST'))
 assert.equal((await restore(2)).status,200)
 const state=await (await request('/api/project')).json()
 assert.equal(state.head,3);assert.deepEqual(state.project,saved)
 for(const {body,previewUrl} of media){
  const range=await request(previewUrl,{headers:{Range:'bytes=3-24'}})
  assert.equal(range.status,206)
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),body.subarray(3,25))
  const full=Buffer.from(await (await request(previewUrl)).arrayBuffer())
  assert.deepEqual(full,body)
  execFileSync(ff,['-v','error','-xerror','-i','pipe:0','-f','null','-'],{input:full})
 }
 console.log('PASS PNG MP4 WAV upload, save conflict 409, host restart, restore 1 as 3, HTTP 206 exact bytes + full FFmpeg decode')
 const stale=await restore(2)
 assert.equal(stale.status,409)
 assert.equal((await (await request('/api/project')).json()).head,3)
 console.log('PASS stale restore 409; head unchanged')
})
