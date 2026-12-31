import {createHostServer} from '../host/server.mjs'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
const sdk=resolve(process.argv[2],'node_modules/@modelcontextprotocol/sdk/dist/esm/client')
const {Client}=await import(join(sdk,'index.js'))
const {StdioClientTransport}=await import(join(sdk,'stdio.js'))
const dir=mkdtempSync(join(tmpdir(),'fl4-sdk-'))
const host=createHostServer({projectDir:dir})
await new Promise(r=>host.listen(0,'127.0.0.1',r))
const url='http://127.0.0.1:'+host.address().port+'/api/project'
const get=async()=> (await fetch(url)).json()
async function session(write){
 const c=new Client({name:'external-film-test',version:'1.0.0'})
 try{
  await c.connect(new StdioClientTransport({command:process.execPath,args:[join(import.meta.dirname,'mcp.mjs'),dir,...write?['--write-enabled']:[]]}))
  const names=(await c.listTools()).tools.map(t=>t.name)
  assert(!names.includes('project_restore'))
  const call=async(name,args)=>{const r=await c.callTool({name,arguments:args});assert(!r.isError);return JSON.parse(r.content[0].text)}
  if(!write){
   assert(!names.includes('project_rename'))
   await assert.rejects(c.callTool({name:'project_rename',arguments:{head:1,name:'禁止'}}))
   console.log('PASS default read-only, restore disabled')
   return
  }
  assert.equal((await call('project_read',{revision:1})).project.name,'初始')
  await call('project_rename',{head:1,name:'修表铺'})
  const {changed:id}=await call('node_create_text',{head:2,x:10,y:20,text:'旧稿'})
  await call('node_set_text',{head:3,id,text:'夜景'})
  await call('node_move',{head:4,id,x:35,y:-7})
  const n=await call('node_read',{revision:5,id})
  const state=await get()
  assert.equal(state.project.name,'修表铺')
  assert.deepEqual(state.project.canvas.nodes[id],n)
  assert.deepEqual([n.x,n.y,n.text],[35,-7,'夜景'])
  console.log('PASS SDK stdio project read/rename, create/edit/move/read node, running host GET sees revision 5')
  for(const args of [{head:1,id,text:'过期'},{head:5,id,text:'blob:temp'},{head:5,id:'__proto__',text:'bad'}])
   assert.equal((await c.callTool({name:'node_set_text',arguments:args})).isError,true)
  await assert.rejects(c.callTool({name:'node_move',arguments:{head:5,id,x:1,y:1,path:'extra'}}))
  assert.equal((await get()).head,5)
  assert.equal((await call('project_read',{revision:1})).project.name,'初始')
  console.log('PASS stale write, forbidden URL, invalid ID, extra field rejected; original preserved')
 }finally{await c.close()}
}
try{
 const {project}=await get()
 project.name='初始'
 const r=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({project,expectedHead:0})})
 assert.equal(r.status,200)
 await session(false)
 await session(true)
}finally{host.close()}
