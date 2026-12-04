// Trusted development bridge; no subprocess or FS is exposed by the two product TS modules.
import {resolve as abs} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {projectRegistry} from '../../core/m5/registry'
import {bind,type Query} from '../../core/m5/resolver'
const [lab,python]=process.argv.slice(2)
const rows=JSON.parse(readFileSync(abs(lab,'registry.json'),'utf8')),reg=projectRegistry(rows)
let reads=0
function read(q:Query){
  reads++
  const r=Bun.spawnSync([python,'-B','-I','tests/m5/bridge.py',lab],{stdin:new TextEncoder().encode(JSON.stringify(q)),
    stdout:'pipe',stderr:'pipe',timeout:4000,maxBuffer:1024})
  if(r.exitCode!==0||r.stderr.length)throw Error('SOURCE_UNAVAILABLE')
  return JSON.parse(r.stdout.toString())
}
function observe(which:'one'|'two'){
 const deployed=abs(lab,'deployed-'+which)
 return {project:'p-'+which,target:'t-'+which,service:'api',evidence:'ev-one',site:'return-site',
  commit:readFileSync(abs(deployed,'commit'),'ascii').trimEnd(),
  build:'sha256:'+createHash('sha256').update(readFileSync(abs(deployed,'service.pyc'))).digest('hex')}
}
for(const row of rows){
 const {project,target,service}=row, scope={project,target,service,session:'s-lab',environment:'production',capability:'source.locate'}
 const which=project==='p-one'?'one':'two',observation=observe(which)
 const audit:any[]=[]
 const host={read,audit:(e:any)=>{audit.push(e);return true},now:()=>Math.floor(performance.now())}
 const run=(o:any)=>bind(reg,scope,o,host).client.resolve({evidence:'ev-one'})
 const result=run(observation)
 assert.equal(result.status,'mapped')
 if(result.status==='mapped'){assert.equal(result.line,4);assert.equal(result.project,project);assert.equal(result.file,'src/Calc.py')}
 assert.deepEqual(audit.map(e=>e.decision),['CHECK','MAPPED'])
 assert(!JSON.stringify([result,...audit]).includes(lab))
 console.log('PASS real repository + compiled build + TS binding',JSON.stringify(result))
 const prev=reads,other=rows.find((r:any)=>r.project!==project)
 assert.deepEqual(run({...observation,build:other.build}),{status:'unmapped',warning:'BUILD_MISMATCH'})
 assert.deepEqual(run({...observation,commit:other.commit}),{status:'unmapped',warning:'COMMIT_MISMATCH'})
 assert.throws(()=>run({...observation,target:other.target}))
 assert.equal(reads,prev)
 const artifact=abs(lab,'deployed-'+which,'service.pyc'),original=readFileSync(artifact)
 try{
  writeFileSync(artifact,Buffer.concat([original,Buffer.from([1])]))
  assert.deepEqual(run(observe(which)),{status:'unmapped',warning:'BUILD_MISMATCH'})
  assert.equal(reads,prev)
 }finally{writeFileSync(artifact,original)}
 console.log('PASS independent deployed fixture mismatches and cross-target denied before I/O',project)
}
const row=rows[0], {project,target,service}=row, scope={project,target,service,session:'s-head',environment:'test',capability:'source.locate'}
const obs={project,target,service,site:'return-site',commit:row.commit,build:row.build,evidence:'ev-head'}
const host={read,audit:()=>true,now:()=>Math.floor(performance.now())}
const head=abs(lab,'one','.git','HEAD'),original=readFileSync(head)
try {
 writeFileSync(head,rows[1].commit+'\n')
 assert.deepEqual(bind(reg,scope,obs,host).client.resolve({evidence:'ev-head'}),{status:'unmapped',warning:'COMMIT_MISMATCH'})
}finally{writeFileSync(head,original)}
const wrong=projectRegistry([{...row,sites:[{...row.sites[0],blob:rows[1].sites[0].blob}]}])
assert.deepEqual(bind(wrong,scope,obs,host).client.resolve({evidence:'ev-head'}),{status:'unmapped',warning:'SOURCE_MISMATCH'})
console.log('PASS changed local Git HEAD and incorrect released blob each suppress location')
