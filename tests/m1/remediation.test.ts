import {test,expect} from 'bun:test'
import {config,cpu,logs,offline} from './fixture'
const profile={...cpu,action:'runtime.profile.fixture',capability:'profile'}
for (const env of ['development','test','staging','production']){
  test('P3 explicit environment ceiling, including issuance: '+env,async()=>{
    const s=offline(config(env))
    const permitted=env==='development'||env==='test'
    expect((await s.client.run(profile)).code).toBe(permitted?'APPROVAL_REQUIRED':'RISK_DENIED')
    const token=s.control.approve(profile)
    expect(token!==null).toBe(permitted)
    expect((await s.client.run(profile,token)).code).toBe(permitted?'OK':'RISK_DENIED')
    expect(s.control.count()).toBe(permitted?1:0)
    s.control.stop()
  })
}
test('revocation failures are attributable but never echo supplied credentials',()=>{
  let t=10
  const s=offline(config(),{now:()=>t})
  const id=s.control.approve(logs)!
  t=20;expect(s.control.revoke(id)).toBe(true)
  t=30;expect(s.control.revoke(id)).toBe(false)
  t=40;expect(s.control.revoke('PRIVATE_SYNTHETIC_MARKER')).toBe(false)
  const rows=s.control.events()
  const failures=rows.filter(x=>x.code==='APPROVAL_NOT_ACTIVE')
  expect(rows[1]?.atMs).toBe(20)
  expect(failures.map(x=>[x.atMs,x.actor,x.phase,x.approval])).toEqual([
    [30,'control','revoke',null],[40,'control','revoke',null]])
  for(const text of [id,'PRIVATE_SYNTHETIC_MARKER'])expect(JSON.stringify(rows)).not.toContain(text)
  s.control.stop()
})
for(const clock of ['throws','regresses','invalid']){
  test('manual stop clears before clock faults: '+clock,async()=>{
    let broken=false
    const s=offline(config(),{now:()=>{
      if(!broken)return 100
      if(clock==='throws')throw Error('PRIVATE_CLOCK_FAULT')
      return clock==='invalid'?NaN:1
    }})
    const id=s.control.approve(logs)
    const pending=s.client.run(logs,id)
    broken=true;s.control.stop();s.control.stop()
    expect((await pending).ok).toBe(false);expect(s.control.count()).toBe(0)
    const stops=s.control.events().filter(x=>x.phase==='stop')
    expect(stops).toHaveLength(1)
    expect([stops[0]?.actor,stops[0]?.atMs]).toEqual(['control',null])
    expect(JSON.stringify(s.control.events())).not.toContain('PRIVATE_CLOCK_FAULT')
    broken=false;expect(s.control.approve(logs)).toBeNull()
  })
}
test('clock failure on revocation cancels session and never resurrects the grant',async()=>{
  let t=100
  const s=offline(config(),{now:()=>t}),id=s.control.approve(logs)!
  t=90;expect(s.control.revoke(id)).toBe(false)
  const rows=s.control.events()
  expect(rows.filter(x=>x.phase==='stop').map(x=>[x.actor,x.atMs,x.code])).toEqual([['core',null,'INACTIVE']])
  expect(rows.filter(x=>x.phase==='revoke').map(x=>[x.actor,x.atMs,x.code])).toEqual([['control',null,'INACTIVE']])
  t=110;expect((await s.client.run(logs,id)).ok).toBe(false);expect(s.control.count()).toBe(0)
})
test('audit unavailable: use reserved stop slot and actual time; no new dispatch',async()=>{
  let t=50
  const s=offline(config(),{now:()=>t,auditCapacity:8})
  for(let i=0;i<7;i++)expect(s.control.revoke('unknown')).toBe(false)
  t=70;expect((await s.client.run(cpu)).code).toBe('AUDIT_UNAVAILABLE')
  const rows=s.control.events()
  expect(rows).toHaveLength(8);expect(rows.at(-1)).toMatchObject({phase:'stop',code:'AUDIT_UNAVAILABLE',actor:'core',atMs:70})
  expect(s.control.count()).toBe(0)
})

test('expired but not yet swept ticket is not audited as an active revocation',async()=>{
  let t=100;const s=offline(config(),{now:()=>t})
  const id=s.control.approve(logs,3)!
  t=103
  expect(s.control.revoke(id)).toBe(false)
  expect(s.control.events().at(-1)).toMatchObject({phase:'revoke',actor:'control',atMs:103,code:'APPROVAL_NOT_ACTIVE'})
  expect((await s.client.run(logs,id)).ok).toBe(false)
  expect(s.control.count()).toBe(0);s.control.stop()
})
