// Independent, black-box review. Audit code is never imported by the product.
// Observe only counts, closed reason codes and synthetic metadata, never bearer tickets.
import {createOfflineSession} from '../../../core/m1/session'

const config=(env:string)=>({version:1,project:'fixture-review',target:{
  project:'fixture-review',id:'fixture-review-node',service:'fixture-review-app',enabled:true,
  environment:env,fingerprint:'fixture-review-pin',capabilities:['metadata','cpu','logs','profile']
},peer:{target:'fixture-review-node',environment:env,fingerprint:'fixture-review-pin',version:1,
  actions:['project.metadata','system.cpu.snapshot','service.logs.filtered','runtime.profile.fixture']}})
const cases=[
  ['metadata','project.metadata',{}],['cpu','system.cpu.snapshot',{seconds:1}],
  ['logs','service.logs.filtered',{lines:5}],['profile','runtime.profile.fixture',{seconds:1}],
  ['restart','restart_service',{}],['shell','arbitrary_shell',{}],
] as const
function request(i:number){
  const [capability,action,params]=cases[i]!
  return {target:'fixture-review-node',service:'fixture-review-app',capability,action,params,timeoutMs:500,maxBytes:1024}
}
const fresh=(env='production',clock=()=>100)=>createOfflineSession(config(env),{now:clock})
let passes=0,failures=0,holds=0
function check(id:string,ok:boolean,observed:unknown,decision:'FAIL'|'HOLD'='FAIL'){
  if(ok)passes++;else if(decision==='HOLD')holds++;else failures++
  console.log(JSON.stringify({id,status:ok?'PASS':decision,observed}))
}
const production=fresh()
check('surface.client',Object.keys(production.client).join(',')==='run',Object.keys(production.client))

// Derive expectations from the enum table below, NOT the production riskAllowed function.
// 0=deny, 1=allow, 2=ticket needed; staging P3 has no explicit column in baseline §6.2.
const matrix={development:[1,1,2,2,0,0],test:[1,1,2,2,0,0],
  staging:[1,1,2,0,0,0],production:[1,1,2,0,0,0]}
for (const [env,rules] of Object.entries(matrix)) {
  for(let p=0;p<6;p++)for(const withApproval of [false,true]){
    const s=fresh(env), req=request(p)
    const ticket=withApproval?s.control.approve(req):null
    const out=await s.client.run(req,ticket??undefined)
    const expected=rules[p]===1 || (rules[p]===2 && withApproval)
    const undecided=env==='staging'&&p===3&&withApproval
    const ok=out.ok===expected && s.control.count()===Number(expected)
      && (ticket!==null)===(rules[p]===2&&withApproval)
    check('matrix.'+env+'.P'+p+'.approvalRequested='+withApproval,ok,
      {ticketIssued:ticket!==null,code:out.code,dispatch:s.control.count()},undecided?'HOLD':'FAIL')
  }
}

for(const fixture of ['target','service','capability','peer','fingerprint','config','request-schema']){
  const c=config('production'),req=request(1)
  let raw:unknown=req
  if(fixture==='target')raw={...req,target:'fixture-other'}
  if(fixture==='service')raw={...req,service:'fixture-other'}
  if(fixture==='capability')c.target.capabilities=[]
  if(fixture==='peer')c.peer.actions=[]
  if(fixture==='fingerprint')c.peer.fingerprint='fixture-different'
  if(fixture==='config')c.version=0
  if(fixture==='request-schema')raw={...req,approved:true}
  const s=createOfflineSession(c,{now:()=>100})
  const out=await s.client.run(raw)
  check('scope.'+fixture,!out.ok&&s.control.count()===0&&s.control.events().at(-1)?.code===out.code,
    {code:out.code,dispatch:s.control.count()})
}

{
  const a=fresh(),b=fresh(),r=request(2),ticket=a.control.approve(r)
  const wrong=await a.client.run({...r,params:{lines:4}},ticket)
  const foreign=await b.client.run(r,ticket)
  const batch=await Promise.all([a.client.run(r,ticket),a.client.run(r,ticket)])
  const repeated=await a.client.run(r,ticket)
  check('approval.binding-and-consumption',typeof ticket==='string'&&wrong.code==='APPROVAL_REQUIRED'
    &&foreign.code==='APPROVAL_REQUIRED'&&batch.filter(x=>x.ok).length===1&&!repeated.ok
    &&a.control.count()===1&&b.control.count()===0,{wrong:wrong.code,foreign:foreign.code,
      batch:batch.map(x=>x.code),replay:repeated.code,total:a.control.count()+b.control.count()})
}
{
  const s=fresh(),pending=s.client.run(request(1));s.control.stop()
  const out=await pending
  check('stop.before-dispatch',!out.ok&&s.control.count()===0,{code:out.code,dispatch:s.control.count()})
}
{
  const s=fresh(),pending=s.client.run(request(1));await Promise.resolve();s.control.stop()
  const out=await pending
  check('stop.after-dispatch',!out.ok&&!('evidence' in out)&&s.control.count()===1&&s.control.events().at(-1)?.phase==='finish',
    {code:out.code,dispatch:s.control.count(),terminal:s.control.events().at(-1)?.phase})
}
for(const mode of ['D2','D3']){
  const msg=mode==='D2'?'synthetic text not for display':'password=synthetic-review-only'
  const s=createOfflineSession(config('production'),{now:()=>100,responseFixture:{message:msg,severity:'info'}})
  const r=request(2),out=await s.client.run(r,s.control.approve(r))
  const visible=JSON.stringify([out,s.control.events()])
  check('evidence.'+mode,!visible.includes(msg)&&(mode==='D2'?
    out.ok&&out.evidence.classification==='D2'&&out.evidence.redacted:
    !out.ok&&out.code==='DATA_BLOCKED'&&!('evidence' in out)),{code:out.code,rawTextReturned:visible.includes(msg)})
}
{
  let t=100
  const s=fresh('production',()=>t),id=s.control.approve(request(2))
  if(!id)throw Error('control setup failed')
  t=350
  const revoked=s.control.revoke(id), event=s.control.events().at(-1)
  check('audit.revoke-event-time',revoked&&event?.phase==='revoke'&&event.atMs===t,
    {eventTime:event?.atMs,clockAtRevoke:t})
  const n=s.control.events().length
  const repeated=s.control.revoke(id), row=s.control.events().at(-1)
  check('audit.revoke-denial',!repeated&&s.control.events().length===n+1&&row?.code!=='OK'&&row?.actor==='control',
    {returned:repeated,rowsAdded:s.control.events().length-n})
  t=501;s.control.stop()
  const stop=s.control.events().at(-1)
  check('audit.manual-stop-event-time',stop?.phase==='stop'&&stop.actor==='control'&&stop.atMs===t,
    {eventTime:stop?.atMs,clockAtStop:t,actor:stop?.actor})
}
{
  let t=100;const s=fresh('production',()=>t);t+=180000
  const out=await s.client.run(request(1)),stop=s.control.events().find(x=>x.phase==='stop')
  check('audit.automatic-stop-actor',out.code==='TIMEOUT'&&stop?.actor==='core'&&s.control.count()===0,
    {code:out.code,actor:stop?.actor,dispatch:s.control.count()})
}
// Boundary observation only: ADR-006 requires the host to stop old instances itself.
{
  const a=fresh(),b=fresh(),r=request(2),tok=b.control.approve(r)
  a.control.stop();const out=await b.client.run(r,tok)
  console.log(JSON.stringify({id:'observation.stop-scope',otherSessionResult:out.code,dispatch:b.control.count()}))
}
console.log(JSON.stringify({passes,failures,holds,verdict:failures||holds?'REVIEW_OPEN':'CHECKS_PASSED'}))
if(failures||holds)process.exitCode=1
