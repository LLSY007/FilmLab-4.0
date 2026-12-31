import * as fs from 'node:fs'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
function check(value, message) {
  if (!value) throw Error(message)
}
function conflict() {
  return Object.assign(new Error('revision conflict'), {status:409})
}
function jsonValue(value) {
  if (value===null || ['string','boolean'].includes(typeof value) || Number.isFinite(value)) return
  check(value && typeof value==='object' && (Array.isArray(value)||Object.getPrototypeOf(value)===Object.prototype),'non-JSON field')
  for (const item of Array.isArray(value)?value:Object.values(value)) jsonValue(item)
}

// One trusted local directory per project. No mutable HEAD or separate database.
export function openStore(directory, validate = () => true) {
  fs.mkdirSync(directory,{recursive:true,mode:0o700})
  const root=fs.realpathSync(directory)
  const file=n=>join(root,'fl4-'+n+'.json')
  function list(){
    return fs.readdirSync(root).filter(x=>/^fl4-[1-9]\d*\.json$/.test(x))
      .map(x=>Number(x.slice(4,-5))).sort((a,b)=>b-a)
  }
  function read(n){
    check(Number.isSafeInteger(n)&&n>0,'invalid revision')
    const path=file(n)
    check(fs.lstatSync(path).isFile(),'invalid file')
    const {sha256,...data}=JSON.parse(fs.readFileSync(path,'utf8'))
    check(data.revision===n && hash(data)===sha256,'corrupt revision')
    check(validate(data.project)!==false,'schema rejected')
    return data
  }
  function load(){
    const versions=list(), skipped=[]
    for(const n of versions){
      try {return {...read(n),head:versions[0],skipped}}
      catch(e){skipped.push({revision:n,error:e.message})}
    }
    check(!versions.length,'no readable revision')
    return null
  }
  function save(project,expectedHead,restoredFrom=null){
    const prev=load(), head=prev?.head??0
    if(expectedHead!==head) throw conflict()
    check(project && typeof project==='object'&&!Array.isArray(project),'invalid project')
    jsonValue(project)
    check(validate(project)!==false,'schema rejected')
    if(prev) check((prev.project.id??prev.project.projectId)===(project.id??project.projectId),'project mismatch')
    const revision=head+1
    const data={revision,restoredFrom,savedAt:new Date().toISOString(),project}
    const tmp=join(root,'.stage-'+randomUUID())
    fs.writeFileSync(tmp,JSON.stringify({...data,sha256:hash(data)}),{flag:'wx',mode:0o600,flush:true})
    try {
      // Exclusive publication. A concurrent writer cannot replace an existing revision.
      fs.linkSync(tmp,file(revision))
    } catch (error) {
      if(error.code==='EEXIST') throw conflict()
      throw error
    } finally {fs.unlinkSync(tmp)}
    return revision
  }
  return {save,load,list,read,restore:(revision,head)=>save(read(revision).project,head,revision)}
}
