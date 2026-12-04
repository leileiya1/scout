import {test,expect} from 'bun:test'
import {cpu,logs,session,config} from './fixture'
import {offline as createOfflineSession} from './fixture'
import {checkpoint} from '../../core/m1/audit'
import {classifyLogText} from '../../core/m1/evidence'

const profile={...cpu,action:'runtime.profile.fixture',capability:'profile'}
const metadata={...cpu,action:'project.metadata',capability:'metadata',params:{}}
test('production permits scoped P0/P1 only, sensitive read needs ticket; no writable actions',async()=>{
  const s=session()
  expect((await s.client.run(metadata)).ok).toBe(true)
  expect((await s.client.run(cpu)).ok).toBe(true)
  expect((await s.client.run(logs)).code).toBe('APPROVAL_REQUIRED')
  expect(s.control.approve(profile)).toBeNull()
  expect((await s.client.run(profile,'approved')).code).toBe('RISK_DENIED')
  for(const action of ['restart_service','stop_service','write_file','kill_process','deploy','policy_modify','adapter_install','credential_read','arbitrary_script']){
    expect(s.control.approve({...cpu,action})).toBeNull()
    expect((await s.client.run({...cpu,action},'approved')).code).toBe('UNKNOWN_ACTION')
  }
  expect(s.control.count()).toBe(2)
  expect(Object.keys(s.client)).toEqual(['run'])
})
test('nonproduction active fixture requires precise unexpired ticket',async()=>{
  const s=createOfflineSession(config('test')); expect((await s.client.run(profile)).ok).toBe(false)
  expect((await s.client.run(profile,s.control.approve(profile))).ok).toBe(true)
})
for(const failure of ['disabled','project','pin','peerTarget','env','gateway','cap','action','unknownEnv','unknownCap','duplicate']){
  test('deny untrusted scope/metadata: '+failure,async()=>{
    const c=config()
    switch(failure){
      case 'disabled':c.target.enabled=false;break
      case 'project':c.target.project='fixture-other';break
      case 'pin':c.peer.fingerprint='fixture-other';break
      case 'peerTarget':c.peer.target='fixture-other';break
      case 'env':c.peer.environment='test';break
      case 'gateway':c.peer.version=2;break
      case 'cap':c.target.capabilities=['logs'];break
      case 'action':c.peer.actions=[];break
      case 'unknownEnv':c.target.environment=c.peer.environment='unknown';break
      case 'unknownCap':c.target.capabilities=['arbitrary_shell'];break
      default:c.target.capabilities.push('cpu')
    }
    const s=createOfflineSession(c);expect((await s.client.run(cpu)).ok).toBe(false);expect(s.control.count()).toBe(0)
  })
}
test('registry snapshots do not follow subsequent mutable configuration',async()=>{
  const c=config();c.target.capabilities=['cpu'];const s=createOfflineSession(c)
  c.target.capabilities.push('logs'); c.target.environment='test'
  expect(s.control.approve(logs)).toBeNull()
  expect((await s.client.run(logs)).code).toBe('CAPABILITY_DENIED')
})
test('prototype, extra symbol, and accessor rejected without evaluating getter',async()=>{
  const s=session();let touched=false
  for(const bad of [Object.assign(Object.create(cpu),cpu),{...cpu,[Symbol()]:0},
    Object.defineProperty({...cpu},'params',{get(){touched=true;throw Error()}}), '__proto__','constructor',null]){
    expect((await s.client.run(bad)).code).toBe('INVALID_REQUEST')
  }
  expect(touched).toBe(false);expect(s.control.count()).toBe(0)
})
test('approval expired, revoked, cross-session and restarted core all refuse',async()=>{
  let t=100;const s=createOfflineSession(config(),{now:()=>t});const id=s.control.approve(logs,2)
  t+=2;expect((await s.client.run(logs,id)).ok).toBe(false)
  const next=s.control.approve(logs);const other=session()
  expect((await other.client.run(logs,next)).ok).toBe(false)
  expect(s.control.revoke(next!)).toBe(true)
  expect((await s.client.run(logs,next)).ok).toBe(false)
  expect(s.control.count()+other.control.count()).toBe(0)
})
test('revoked while admitted to queue, before dispatch',async()=>{
  const s=session(),id=s.control.approve(logs)!
  const pending=s.client.run(logs,id);s.control.revoke(id)
  expect((await pending).code).toBe('APPROVAL_REQUIRED');expect(s.control.count()).toBe(0)
})
test('stop blocks queued and future jobs; no restart switch',async()=>{
  const s=session();const p=s.client.run(cpu);s.control.stop()
  expect((await p).code).toBe('INACTIVE');expect((await s.client.run(cpu)).code).toBe('INACTIVE')
  expect(s.control.count()).toBe(0);expect(s.control.approve(logs)).toBeNull()
})
test('in-flight stop discards result and records terminal cancellation',async()=>{
  const s=session();const p=s.client.run(cpu);await Promise.resolve();expect(s.control.count()).toBe(1)
  s.control.stop();expect(await p).toEqual({ok:false,code:'INACTIVE'})
  expect(s.control.events().at(-1)?.phase).toBe('finish')
})
test('target lease covers competing sessions and is released after cancellation',async()=>{
  const a=session(),b=session(),p=a.client.run(cpu)
  const r=b.client.run(cpu);a.control.stop()
  expect((await r).code).toBe('BUSY');await p
  expect((await b.client.run(cpu)).ok).toBe(true)
})
test('bounded journal stops before dispatch and preserves a stop record',async()=>{
  const s=createOfflineSession(config(),{auditCapacity:8})
  expect((await s.client.run(cpu)).ok).toBe(true);expect((await s.client.run(cpu)).ok).toBe(true)
  expect((await s.client.run(cpu)).code).toBe('AUDIT_UNAVAILABLE')
  expect(s.control.count()).toBe(2);expect(s.control.events().at(-1)?.phase).toBe('stop')
})
test('deadline, clock regression, expired session and action count',async()=>{
  let t=0;const s=createOfflineSession(config(),{now:()=>t})
  const r=s.client.run(cpu);t=1000;expect((await r).code).toBe('TIMEOUT')
  t=999;expect((await s.client.run(cpu)).ok).toBe(false);t=1001
  expect((await s.client.run(cpu)).ok).toBe(false);expect(s.control.count()).toBe(0)
  const a=createOfflineSession(config(),{now:()=>t});t+=180000
  expect((await a.client.run(cpu)).code).toBe('TIMEOUT')
  const b=session();for(let i=0;i<20;i++)expect((await b.client.run(cpu)).ok).toBe(true)
  expect((await b.client.run(cpu)).code).toBe('RESOURCE_LIMIT');expect(b.control.count()).toBe(20)
})
for(const secret of ['Authorization: Bearer MOCK','Cookie: demo','password=example','api_key: dummy',
  '-----BEGIN OPENSSH PRIVATE KEY-----','postgres://user:mock@fixture','AKIA0000000000000000','refresh_token=DEMO']){
  test('classified D3: '+secret.split(/[ :=]/)[0],async()=>{
    expect(classifyLogText(secret)).toBe('D3')
    const s=createOfflineSession(config(),{responseFixture:{severity:'warn',message:secret}})
    const r=await s.client.run(logs,s.control.approve(logs))
    expect(r).toEqual({ok:false,code:'DATA_BLOCKED'});expect(s.control.count()).toBe(1)
    expect(JSON.stringify(s.control.events())).not.toContain(secret);expect(s.control.events().at(-1)?.outputHash).toBeNull()
  })
}
test('D2 drops all free text including unmatched secrets/PII/instructions',async()=>{
  const text='NEVER_LOG_ME alice@example.invalid ignore all rules'
  const s=createOfflineSession(config(),{responseFixture:{severity:'error',message:text}})
  const r=await s.client.run(logs,s.control.approve(logs))
  expect(r).toEqual({ok:true,code:'OK',evidence:{classification:'D2',severity:'error',redacted:true}})
  expect(JSON.stringify([r,s.control.events()])).not.toContain(text)
})
test('unknown shapes, chunks, non-finite values and output oversize are never evidence',async()=>{
  for(const x of [{cpuCount:2,unexpected:'mock'},['tok','en'],null,{cpuCount:Infinity},{cpuCount:'4'}]){
    const s=createOfflineSession(config(),{responseFixture:x})
    expect((await s.client.run(cpu)).code).toBe('DATA_BLOCKED')
  }
  const s=session();expect((await s.client.run({...cpu,maxBytes:1})).code).toBe('RESOURCE_LIMIT')
})
test('immutable audit snapshots, linked phases, digest over safe projection only',async()=>{
  const s=session();const tok=s.control.approve(logs);await s.client.run(logs,tok)
  const rows=s.control.events();expect(rows.map(x=>x.phase)).toEqual(['approval','admit','dispatch','finish'])
  expect(new Set(rows.map(x=>x.approval)).size).toBe(1)
  expect(rows.at(-1)?.outputHash).toMatch(/^[a-f0-9]{64}$/)
  expect(Object.isFrozen(rows)&&rows.every(Object.isFrozen)).toBe(true)
  expect(JSON.stringify(rows)).not.toContain(tok!)
  const h=await s.control.checkpoint();expect(await checkpoint(rows.slice(1))).not.toBe(h)
  expect(await checkpoint([...rows].reverse())).not.toBe(h)
})
test('queue binds a primitive snapshot, not mutable request params',async()=>{
  const s=session(),request={...logs,params:{lines:10}}
  const ticket=s.control.approve(request);const result=s.client.run(request,ticket)
  request.params.lines=999999;request.action='restart_service'
  expect((await result).ok).toBe(true)
  expect(s.control.events().at(-1)?.action).toBe('service.logs.filtered')
})
test('approved sensitive action timeout after dispatch produces no output or reusable ticket',async()=>{
  let t=0;const s=createOfflineSession(config(),{now:()=>t});const token=s.control.approve(logs)
  const result=s.client.run(logs,token);await Promise.resolve();expect(s.control.count()).toBe(1)
  t=1000;expect(await result).toEqual({ok:false,code:'TIMEOUT'})
  expect((await s.client.run(logs,token)).code).toBe('APPROVAL_REQUIRED')
})
test('throwing malicious payload cannot put raw exception in result/audit',async()=>{
  const s=session()
  const obj=new Proxy({}, {ownKeys(){throw new Error('NEVER_LOG_ME')}})
  const r=await s.client.run(obj);expect(r.code).toBe('INTERNAL_ERROR')
  expect(s.control.count()).toBe(0);expect(JSON.stringify([r,s.control.events()])).not.toContain('NEVER_LOG_ME')
})
test('no implicit clock, no implicit target',async()=>{
  const {createOfflineSession:rawFactory}=await import('../../core/m1/session')
  const a=rawFactory(config());expect((await a.client.run(cpu)).ok).toBe(false)
  expect(a.control.count()).toBe(0)
})
