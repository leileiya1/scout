import {Journal,checkpoint,type Actor} from './audit'
import {projectEvidence,sample} from './evidence'
import {targetRegistry,resolve,type Plan} from './registry'
import {integer,refuse,reason,type Code} from './validation'

type Result={ok:false,code:Code}|{ok:true,code:'OK',evidence:ReturnType<typeof projectEvidence>}
type Harness={now?:()=>number;responseFixture?:unknown;auditCapacity?:number}
type Ticket={binding:string;until:number;index:number}

// Only a trusted local configuration supplies these synthetic IDs. No persisted locks.
const activeTargets=new Set<string>()
type Halt=(code:Exclude<Code,'OK'>,actor:'control'|'core',atMs?:number|null)=>void
const hostSessions=new Set<WeakRef<Halt>>()
let hostStopped=false

// Trusted host entry only. Irreversible for this module instance, including future sessions.
// The latch is set before callbacks so a clock callback cannot authorize new work.
export function stopAllOfflineSessions():void{
  if(hostStopped)return
  hostStopped=true
  for(const ref of hostSessions)ref.deref()?.('HOST_STOPPED','control')
  hostSessions.clear()
}

// This factory is called by the trusted offline harness only. Neither its control object
// nor the factory is registered with Claude. There is deliberately no executor parameter.
export function createOfflineSession(configuration:unknown,harness:Harness={}){
  const sid=crypto.randomUUID()
  const now=harness.now??(()=>refuse('INACTIVE'))
  let target:ReturnType<typeof targetRegistry>|undefined, init:Exclude<Code,'OK'>='CONFIG_DENIED'
  let start=0,last=0,capacity=512
  function time(){
    const t=integer(now(),last,Number.MAX_SAFE_INTEGER,'INACTIVE')
    last=t;return t
  }
  try{
    if(hostStopped)refuse('HOST_STOPPED')
    capacity=integer(harness.auditCapacity??512,8,4096,'CONFIG_DENIED')
    start=time()
    target=targetRegistry(configuration)
  }catch(e){init=reason(e)}
  const audit=new Journal(sid,target?.id??null,capacity)
  const emergency=audit.reserve(1)
  const tickets=new Map<string,Ticket>()
  let stopped=false,issued=0,requests=0,dispatched=0
  // Registry entries do not keep abandoned session handles or raw fixture outputs alive.
  const registration=new WeakRef<Halt>(halt)
  function eventTime():number|null{
    try{return time()}catch{return null}
  }
  function halt(code:Exclude<Code,'OK'>,actor:Exclude<Actor,'client'>,atMs?:number|null){
    if(stopped)return
    stopped=true
    tickets.clear()
    hostSessions.delete(registration)
    // Disable first. Bad or regressing clocks cannot prevent a stop.
    emergency.append('stop',code,actor,atMs===undefined?eventTime():atMs,0)
    emergency.close()
  }
  function auditTime(){
    const stamp=eventTime()
    if(stamp===null)halt('INACTIVE','core',null)
    return stamp
  }
  if(hostStopped)halt('HOST_STOPPED','control')
  else if(target){
    for(const ref of hostSessions)if(!ref.deref())hostSessions.delete(ref)
    // A denied constructor still yields a closed session, never an untracked live one.
    if(hostSessions.size>=256){target=undefined;init='RESOURCE_LIMIT'}
    else hostSessions.add(registration)
  }
  function reserve(n:number){
    try{return audit.reserve(n)}catch{halt('AUDIT_UNAVAILABLE','core');return refuse('AUDIT_UNAVAILABLE')}
  }
  function active(){
    if(hostStopped)return refuse('HOST_STOPPED')
    if(stopped)return refuse('INACTIVE')
    if(!target)return refuse(init)
    const t=eventTime()
    if(t===null){halt('INACTIVE','core',null);return refuse('INACTIVE')}
    if(hostStopped)return refuse('HOST_STOPPED')
    if(stopped)return refuse('INACTIVE')
    if(t-start>=180000){halt('TIMEOUT','core',t);return refuse('TIMEOUT')}
    return target
  }
  function check(deadline:number){
    active()
    if(last>=deadline) refuse('TIMEOUT')
  }
  // Test-only stand-in for a trusted human gesture, never a model-facing tool.
  function approve(raw:unknown,ttlMs=30000):string|null{
    let entry:ReturnType<typeof reserve>|undefined
    try{
      entry=reserve(1)
      const plan=resolve(raw,active())
      active()
      integer(ttlMs,1,30000)
      if(plan.risk<2) refuse('RISK_DENIED')
      for(const [id,t] of tickets) if(t.until<=last) tickets.delete(id)
      if(tickets.size>=20) refuse('RESOURCE_LIMIT')
      const token=crypto.randomUUID()
      const index=++issued
      entry.append('approval','OK','control',last,0,plan.action,index)
      tickets.set(token,{index,binding:plan.binding,until:last+ttlMs})
      return token
    }catch(e){entry?.append('approval',reason(e),'control',auditTime(),0);return null}
    finally{entry?.close()}
  }
  function revoke(token:string){
    // Revoke before reading the clock or trying to allocate audit capacity.
    const grant=tickets.get(token)
    tickets.delete(token)
    let row:ReturnType<typeof reserve>|undefined
    try{
      row=reserve(1)
      const atMs=auditTime()
      if(atMs!==null && atMs-start>=180000)halt('TIMEOUT','core',atMs)
      const wasActive=grant!==undefined && atMs!==null && atMs<grant.until && !stopped && !hostStopped
      const code=atMs===null?'INACTIVE':wasActive?'OK':'APPROVAL_NOT_ACTIVE'
      row.append('revoke',code,'control',atMs,0,null,grant?.index??null)
      return wasActive
    }catch{return false}
    finally{row?.close()}
  }
  async function run(raw:unknown,token?:unknown):Promise<Result>{
    const request=++requests
    let rows:ReturnType<typeof reserve>|undefined
    let lock:string|null=null,admitted=false,action:Plan['action']|null=null,index:number|null=null
    try{
      rows=reserve(3)
      const trusted=active()
      const plan=resolve(raw,trusted)
      action=plan.action
      if(activeTargets.has(trusted.id)) refuse('BUSY')
      if(dispatched>=20) refuse('RESOURCE_LIMIT')
      let grant:Ticket|undefined
      if(plan.risk>=2 || token!==undefined){
        grant=typeof token==='string'?tickets.get(token):undefined
        if(!grant||grant.binding!==plan.binding||grant.until<=last) refuse('APPROVAL_REQUIRED')
        index=grant.index
      }
      const deadline=last+plan.timeoutMs
      lock=trusted.id;activeTargets.add(lock)
      // Give cancellation/revocation a checkpoint before committing to dispatch.
      await Promise.resolve()
      check(deadline)
      if(grant){
        if(tickets.get(token as string)!==grant||last>=grant.until) refuse('APPROVAL_REQUIRED')
        tickets.delete(token as string)
      }
      rows.append('admit','OK','client',last,request,action,index);admitted=true
      rows.append('dispatch','OK','core',last,request,action,index)
      dispatched++
      await Promise.resolve()
      check(deadline)
      const safe=projectEvidence(plan,Object.hasOwn(harness,'responseFixture')?harness.responseFixture:sample(plan))
      if(new TextEncoder().encode(JSON.stringify(safe)).length>plan.maxBytes) refuse('RESOURCE_LIMIT')
      // Digest only the finite projection, never the raw payload.
      const outputHash=await checkpointValue(safe)
      check(deadline)
      rows.append('finish','OK','core',last,request,action,index,outputHash)
      return {ok:true,code:'OK',evidence:safe}
    }catch(e){
      const code=reason(e)
      rows?.append(admitted?'finish':'deny',code,admitted?'core':'client',auditTime(),request,action,index)
      return {ok:false,code}
    }finally{rows?.close();if(lock!==null)activeTargets.delete(lock)}
  }
  return Object.freeze({
    client:Object.freeze({run}),
    control:Object.freeze({approve,revoke,stop:()=>halt('INACTIVE','control'),count:()=>dispatched,
      events:()=>audit.snapshot(),checkpoint:()=>checkpoint(audit.snapshot())})
  })
}

async function checkpointValue(value:ReturnType<typeof projectEvidence>){
  const bytes=new TextEncoder().encode(JSON.stringify(value))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
}
