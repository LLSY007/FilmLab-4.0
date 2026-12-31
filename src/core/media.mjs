import {createReadStream,createWriteStream} from 'node:fs'
import {mkdir,realpath,lstat,link,unlink} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {join,extname} from 'node:path'
import {pipeline} from 'node:stream/promises'

async function folder(root){
  const dir=join(await realpath(root),'media')
  await mkdir(dir,{recursive:true,mode:0o700})
  if(!(await lstat(dir)).isDirectory()) throw Error('unsafe media directory')
  return dir
}
export async function verifyMedia(root,relative){
  const match=/^media\/([0-9a-f]{64})\.[a-z0-9]{1,8}$/.exec(relative)
  if(!match)throw Error('invalid media key')
  const path=join(await folder(root),relative.slice(6))
  if(!(await lstat(path)).isFile())throw Error('invalid media file')
  const hash=createHash('sha256')
  for await(const block of createReadStream(path))hash.update(block)
  if(hash.digest('hex')!==match[1])throw Error('media checksum mismatch')
  return path
}
// Call from the native host with a user-selected file, never through MCP.
export async function importMedia(root,source){
  const ext=extname(source).toLowerCase()
  if(!/^\.(png|jpe?g|webp|gif|heic|avif|mov|mp4|m4v|webm|mkv|wav|aac|m4a|mp3|ogg|flac)$/.test(ext))throw Error('unsupported extension')
  if(!(await lstat(source)).isFile())throw Error('regular file required')
  const dir=await folder(root),tmp=join(dir,'.stage-'+randomUUID())
  const hash=createHash('sha256')
  let bytes=0
  try{
    await pipeline(createReadStream(source),async function*(blocks){
      for await(const b of blocks){hash.update(b);bytes+=b.length;yield b}
    },createWriteStream(tmp,{flags:'wx',mode:0o600,flush:true}))
    if(!bytes)throw Error('empty media')
    const sha256=hash.digest('hex'),name=sha256+ext,path='media/'+name
    try{await link(tmp,join(dir,name))}
    catch(e){if(e.code!=='EEXIST')throw e;await verifyMedia(root,path)}
    return {sha256,path,bytes}
  }finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e})}
}
