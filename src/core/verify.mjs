import {openStore} from './store.mjs'
import {inspectVideo,cameraAt} from './tools.mjs'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
process.chdir(import.meta.dirname)
const root=mkdtempSync(join(tmpdir(),'fl4-'))
const s=openStore(root)
const project={id:'demo',canvas:{nodes:[{id:'A',assetId:'a'},{id:'B'}],edges:[{source:'A',target:'B'}],groups:[{id:'G',members:['A','B']}]},assets:[{id:'a',path:'./试片.mp4'}],tasks:[],review:[]}
assert.equal(s.load(),null)
assert.equal(s.save(project,0),1)
assert.equal(s.save({...project,title:'编辑'},1),2)
assert.throws(()=>s.save(project,1),/conflict/)
assert.throws(()=>s.save({...project,id:'other'},2),/mismatch/)
assert.throws(()=>s.save({...project,n:NaN},2),/JSON/)
assert.throws(()=>openStore(root,()=>false).load(),/readable/)
const before=readFileSync(join(root,'fl4-1.json'))
writeFileSync(join(root,'fl4-3.json'),'{"partial":')
writeFileSync(join(root,'fl4-4.json'),'{"revision":4,"sha256":"wrong"}')
assert.equal(s.load().revision,2)
assert.equal(s.load().skipped.length,2)
assert.throws(()=>s.restore(1,2),/conflict/)
assert.equal(s.restore(1,4),5)
assert.deepEqual(s.load().project,project)
assert.deepEqual(before,readFileSync(join(root,'fl4-1.json')))
console.log('PASS roundtrip, conflict, id, invalid numbers, validator, truncated + hash fallback, restore, immutable original')
function client(write){
 const lines=['initialize','notifications/initialized','tools/list','tools/call','tools/call','tools/call','tools/call'].map((method,i)=>JSON.stringify({jsonrpc:'2.0',id:i===1?undefined:i,method,params:[{protocolVersion:'2025-06-18',clientInfo:{name:'test',version:'1'},capabilities:{}},{},{},{name:'project_read',arguments:{revision:5}},{name:'project_info'},{name:'project_restore',arguments:{revision:2,head:5}},{name:'project_read',arguments:{revision:'../'}}][i]}))
 const out=execFileSync(process.execPath,['mcp.mjs',root,...(write?['--restore-enabled']:[])],{input:lines.join('\n')+'\n',encoding:'utf8'}).trim().split('\n').map(x=>JSON.parse(x))
 assert.equal(out[0].result.protocolVersion,'2025-06-18')
 assert.equal(out[1].result.tools.length,write?4:3)
 assert.deepEqual(JSON.parse(out[2].result.content[0].text).project,project)
 assert.equal(JSON.parse(out[3].result.content[0].text).head,5)
 assert.equal(out[5].error.code,-32602)
 if(write)assert.equal(JSON.parse(out[4].result.content[0].text).revision,6)
 else assert.equal(out[4].error.code,-32602)
}
client(false);client(true)
assert.equal(s.load().project.title,'编辑')
console.log('PASS fresh processes MCP initialize/list/read/info/restore opt-in/invalid argument')
const camera=await cameraAt(12)
assert.equal(camera.frame,12);assert.equal(camera.matrix_world.length,4);assert.ok(camera.lens_mm>0)
console.log('PASS Blender',camera.frame,camera.lens_mm,camera.fps)
const ff=process.env.FL4_FFMPEG||'ffmpeg'
const clip=join(root,'测试 video.mp4')
execFileSync(ff,['-v','error','-f','lavfi','-i','color=size=64x48:rate=24','-frames:v','2','-c:v','mpeg4',clip])
const stream=await inspectVideo(clip)
assert.match(stream,/64x48/)
await assert.rejects(inspectVideo(join(root,'fl4-1.json')))
console.log('PASS FFmpeg decode + rejection',stream)
import {importMedia,verifyMedia} from './media.mjs'
import {renameSync} from 'node:fs'
const asset=await importMedia(root,clip)
assert.deepEqual(await importMedia(root,clip),asset)
s.save({...project,assets:[{id:'a',...asset}]},6)
renameSync(clip,clip+'.moved')
execFileSync(process.execPath,['--input-type=module','-e',`
import {openStore} from './store.mjs'
import {verifyMedia} from './media.mjs'
import {inspectVideo} from './tools.mjs'
const root=process.argv[1]
const item=openStore(root).load().project.assets[0]
await inspectVideo(await verifyMedia(root,item.path))
`,root])
await assert.rejects(verifyMedia(root,'../test'))
const managed=join(root,asset.path)
writeFileSync(managed,'bad')
await assert.rejects(verifyMedia(root,asset.path),/checksum/)
console.log('PASS import, dedup, moved synthetic source, restart + decode, traversal rejection, media corruption')
const broken=mkdtempSync(join(tmpdir(),'fl4-failure-'))
const store=openStore(broken)
store.save(project,0)
renameSync(broken,broken+'.unavailable')
assert.throws(()=>store.save(project,1),/ENOENT/)
assert.deepEqual(openStore(broken+'.unavailable').load().project,project)
console.log('PASS unavailable directory save fails, previous snapshot preserved')
