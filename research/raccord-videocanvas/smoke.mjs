import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const [a,b]=process.argv.slice(2)
const {castingRoleSentence}=await import(resolve(a,'src/shared/casting.ts'))
const {clipLength}=await import(resolve(b,'web/src/components/timeline-editor/model.ts'))
assert.match(castingRoleSentence('@Image1',{name:'Léa'}),/@Image1 is LÉA/)
assert.equal(clipLength({inMs:120,outMs:1120}),1000)
console.log(process.platform,process.arch,process.version,'PASS castingRoleSentence, clipLength')
