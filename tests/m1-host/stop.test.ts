// Run in a fresh process: the host latch intentionally has no reset operation.
import {test,expect} from 'bun:test'
import {config,offline,logs,cpu} from '../m1/fixture'
import {stopAllOfflineSessions} from '../../core/m1/session'
test('trusted host emergency stop covers active, queued, idle and future sessions',async()=>{
  const held=Array.from({length:256},()=>offline(config()))
  const overflow=offline(config())
  expect((await overflow.client.run(cpu)).code).toBe('RESOURCE_LIMIT')
  expect(overflow.control.count()).toBe(0)
  held.forEach(s=>s.control.stop())
  expect((await overflow.client.run(cpu)).code).toBe('RESOURCE_LIMIT') // never silently activated

  let t=100,broken=false
  const a=offline(config(),{now:()=>t})
  const c=config();c.target.id=c.peer.target='fixture-other'
  const b=offline(c,{now:()=>t})
  const idle=offline(config(),{now:()=>broken?NaN:t})
  const others={...logs,target:'fixture-other'}
  const ta=a.control.approve(logs),tb=b.control.approve(others),ti=idle.control.approve(logs)
  const started=a.client.run(logs,ta)
  await Promise.resolve()
  expect(a.control.count()).toBe(1)
  const queued=b.client.run(others,tb)
  t=700;broken=true;stopAllOfflineSessions();stopAllOfflineSessions()
  // Inspect idle session *before* any new request; the stop event is not lazy.
  expect(idle.control.events().at(-1)).toMatchObject({phase:'stop',actor:'control',atMs:null,code:'HOST_STOPPED'})
  expect(await started).toEqual({ok:false,code:'HOST_STOPPED'})
  expect(await queued).toEqual({ok:false,code:'HOST_STOPPED'})
  expect(b.control.count()).toBe(0)
  for(const s of [a,b,idle]){
    expect(s.control.events().filter(x=>x.phase==='stop')).toHaveLength(1)
    expect(Object.keys(s.client)).toEqual(['run'])
  }
  expect(a.control.events().find(x=>x.phase==='stop')).toMatchObject({atMs:700,actor:'control'})
  expect(typeof ti).toBe('string')
  broken=false
  expect(idle.control.revoke(ti!)).toBe(false)
  // No private-table entry remains, even when the clock is healthy again.
  expect(idle.control.events().at(-1)).toMatchObject({phase:'revoke',code:'APPROVAL_NOT_ACTIVE',approval:null})
  const fresh=offline(config())
  expect(fresh.control.approve(logs)).toBeNull()
  expect(await fresh.client.run(logs,ta)).toEqual({ok:false,code:'HOST_STOPPED'})
  expect(fresh.control.count()).toBe(0)
})
