import {createEmptyProject} from '../shared/schema.mjs'
import {validateProject} from '../shared/validate.mjs'
import {newId} from '../shared/ids.mjs'
import {openStore} from './store.mjs'
import {importMedia,verifyMedia} from './media.mjs'
import {mkdtempSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'fl4v1-'))
const ff=process.env.FL4_FFMPEG||'ffmpeg'
const db=openStore(dir,validateProject),p=createEmptyProject('契约联调')
const groupId=newId('group')
p.canvas.groups[groupId]={id:groupId,title:'素材'}
p.canvas.viewport={x:13,y:-5,zoom:1.3}
let last
for(const [kind,ext] of [['image','png'],['video','mp4'],['audio','wav']]){
  const input=join(dir,'测试.'+ext)
  const args=kind==='audio'?['sine=frequency=440','-t','0.2']:['color=size=64x48:rate=24','-frames:v',kind==='video'?'4':'1']
  execFileSync(ff,['-v','error','-f','lavfi','-i',...args,input])
  const assetId=newId('asset'),id=newId('node')
  p.assets[assetId]={id:assetId,kind,...await importMedia(dir,input)}
  renameSync(input,input+'.moved')
  p.canvas.nodes[id]={id,kind,assetId,groupId,x:Object.keys(p.assets).length*200,y:20}
  if(last){const edge=newId('edge');p.canvas.edges[edge]={id:edge,from:last,to:id}}
  last=id
}
db.save(p,0)
const result=execFileSync(process.execPath,['--input-type=module','-e',`
import {openStore} from './store.mjs'
import {validateProject} from '../shared/validate.mjs'
import {verifyMedia} from './media.mjs'
import {execFileSync} from 'node:child_process'
const [dir,ff]=process.argv.slice(1)
const p=openStore(dir,validateProject).load().project
for(const a of Object.values(p.assets)){
 const path=await verifyMedia(dir,a.path)
 execFileSync(ff,['-v','error','-xerror','-i',path,'-f','null','-'])
}
console.log(JSON.stringify(p))
`,dir,ff],{cwd:import.meta.dirname})
assert.deepEqual(JSON.parse(result),p)
console.log('PASS v1: 3 managed assets PNG MP4 WAV decoded after source move and process restart; viewport, 3 nodes, 2 edges, group preserved')
for(const edit of [x=>x.canvas.nodes[last].assetId='missing',x=>x.canvas.nodes[last].groupId='missing',x=>Object.values(x.canvas.edges)[0].to='missing',x=>x.canvas.nodes[last].url='blob:test']){
 const bad=structuredClone(p);edit(bad);assert.throws(()=>db.save(bad,1),/校验失败/)
}
assert.deepEqual(db.list(),[1])
console.log('PASS rejected dangling asset/group/edge and blob URL; head unchanged')
