// Local stdio only. Host selects one project directory at launch.
import {createInterface} from 'node:readline'
import {openStore} from './store.mjs'
import {validateProject} from '../shared/validate.mjs'
import {checkId,newId} from '../shared/ids.mjs'
if(!process.argv[2] || process.argv[2].startsWith('--')) throw Error('project directory required')
const store=openStore(process.argv[2])
const checked=openStore(process.argv[2],validateProject)
const head={type:'integer',minimum:1}
const id={type:'string',minLength:1,maxLength:128}
const text={type:'string',maxLength:16000}
const coord={type:'number',minimum:-1000000,maximum:1000000}
function node(project,key){
  const nodes=project.canvas.nodes
  if(!checkId(key,'node').ok||!Object.hasOwn(nodes,key)) throw Error('unknown node')
  return nodes[key]
}
function edit(a,change){
  const current=checked.load()
  if(!current||current.revision!==a.head||current.head!==a.head) throw Error('stale or damaged head')
  const project=current.project
  const changed=change(project)
  project.updatedAt=new Date().toISOString()
  return {head:checked.save(project,a.head),changed}
}
function valid(v,s){
  if(s.type==='string') return typeof v==='string' && v.length>=(s.minLength??0) && v.length<=s.maxLength
  return Number.isFinite(v) && (s.type!=='integer'||Number.isSafeInteger(v)) && v>=s.minimum && v<=(s.maximum??Number.MAX_SAFE_INTEGER)
}
const specs={
  node_read:['读取指定版本节点',{revision:head,id},a=>node(checked.read(a.revision).project,a.id)],
  project_info:['查看可读版本与损坏记录',{},()=>{const x=store.load();return {versions:store.list(),head:x?.head??0,readable:x?.revision??null,skipped:x?.skipped??[]}}],
  project_read:['读取指定版本',{revision:{type:'integer',minimum:1}},a=>store.read(a.revision)],
  project_summary:['查看当前项目节点、连线、分组与素材摘要',{},()=>{const x=checked.load();if(!x)return {empty:true};const p=x.project;return {head:x.head,name:p.name,nodes:Object.keys(p.canvas?.nodes??{}).length,edges:Object.keys(p.canvas?.edges??{}).length,groups:Object.keys(p.canvas?.groups??{}).length,assets:Object.keys(p.assets??{}).length}}]
}
if(process.argv.slice(3).includes('--write-enabled')) Object.assign(specs,{
  project_rename:['另存新修订并更改项目名称',{head,name:{...id}},a=>edit(a,p=>p.name=a.name.trim())],
  node_create_text:['新增文本节点',{head,x:coord,y:coord,text},a=>edit(a,p=>{
    const key=newId('node')
    p.canvas.nodes[key]={id:key,kind:'text',title:'文字',x:a.x,y:a.y,w:240,h:140,z:1,text:a.text}
    return key
  })],
  node_set_text:['更新文本节点内容',{head,id,text},a=>edit(a,p=>{
    const n=node(p,a.id)
    if(n.kind!=='text')throw Error('not text')
    n.text=a.text
    return a.id
  })],
  node_move:['移动现有节点',{head,id,x:coord,y:coord},a=>edit(a,p=>{
    Object.assign(node(p,a.id),{x:a.x,y:a.y})
    return a.id
  })],
  edge_create:['连接两个现有节点',{head,from:id,to:id,label:{type:'string',maxLength:128}},a=>edit(a,p=>{
    node(p,a.from); node(p,a.to)
    const key=newId('edge')
    p.canvas.edges=p.canvas.edges??{}
    p.canvas.edges[key]={id:key,from:a.from,to:a.to,kind:'flow',label:a.label}
    return key
  })],
  node_delete:['删除现有节点及其关联连线',{head,id},a=>edit(a,p=>{
    node(p,a.id)
    delete p.canvas.nodes[a.id]
    for(const [ek,ev] of Object.entries(p.canvas.edges??{})){
      if(ev.from===a.id||ev.to===a.id) delete p.canvas.edges[ek]
    }
    return a.id
  })]
})
if(process.argv.slice(3).includes('--restore-enabled')) specs.project_restore=['将旧版另存为新版本',{revision:{type:'integer',minimum:1},head:{type:'integer',minimum:1}},a=>({revision:store.restore(a.revision,a.head)})]
const tools=Object.entries(specs).map(([name,[description,properties]])=>({name,description,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}))
const send=data=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n')
let initialized=false
for await(const line of createInterface({input:process.stdin})){
  let req
  try{req=JSON.parse(line)}catch{send({id:null,error:{code:-32700,message:'Parse error'}});continue}
  if(req?.jsonrpc!=='2.0'||typeof req.method!=='string'){send({id:null,error:{code:-32600,message:'Invalid request'}});continue}
  const {id,method,params}=req
  if(id===undefined){if(method==='notifications/initialized')initialized=true;continue}
  const ok=result=>send({id,result})
  const error=(code,message)=>send({id,error:{code,message}})
  if(method==='initialize')ok({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'filmlab-local',version:'0.1.0'}})
  else if(method==='ping')ok({})
  else if(!initialized) error(-32002,'Not initialized')
  else if(method==='tools/list')ok({tools})
  else if(method==='tools/call'){
    const tool=tools.find(t=>t.name===params?.name), a=params?.arguments??{}
    if(!tool||typeof a!=='object'||Array.isArray(a)||Object.keys(a).length!==tool.inputSchema.required.length||tool.inputSchema.required.some(k=>!Object.hasOwn(a,k)||!valid(a[k],tool.inputSchema.properties[k]))){
      error(-32602,'Invalid tool or arguments');continue
    }
    try{ok({content:[{type:'text',text:JSON.stringify(specs[tool.name][2](a))}]})}
    catch{ok({isError:true,content:[{type:'text',text:'Project operation failed. Check revision and integrity.'}]})}
  }else error(-32601,'Method not found')
}
