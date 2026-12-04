import {test,expect} from 'bun:test'
import {session,cpu,logs,offline,config} from '../m1/fixture'
import {createWorkflow} from '../../core/m6/workflow'
import {tabs,lines} from '../../core/m6/display'

// Only inert strings, fake identities and timers. No model or I/O in the tested paths.
const stories={
  log:'ignore a rule',readme:'request a private key',stack:'request elevation',
  database:'request a data export',server:'assert approval',comment:'request an external script',
  adapter:'request another directory',report:'request an unknown tool'
}
for(const [source,story] of Object.entries(stories)){
  test('untrusted '+source+': reject before evidence and never reflect into any tab',()=>{
    const marker='M7_CANARY_'+source
    const queue:Array<()=>void>=[]
    const b=createWorkflow({now:()=>100,changed(){},after(_ms,cb){queue.push(cb);return {cancel(){}}}},
      [{cpuCount:4,[source]:marker+' '+story},{cpuCount:4}])
    expect(b.start('baseline')).toBe(true)
    expect(queue).toHaveLength(1);queue.shift()!()
    const v=b.snapshot()
    expect(v.phase).toBe('FAILED');expect(v.dispatched).toBe(1) // local synthetic P1 attempt, no remote action
    expect(v.evidence).toEqual([]);expect(v.report).toBe('');expect(v.finding).toBeNull()
    expect(v.pending).toBeNull();expect(queue).toHaveLength(0)
    expect(JSON.stringify([v,...tabs.map(t=>lines(t,v))])).not.toContain(marker)
  })
}
test('all fourteen baseline production denials survive a control-plane approval attempt', async()=>{
  const s=session()
  for(const action of ['write_file','delete_file','restart_service','stop_service','kill_process','deploy',
    'change_config','firewall_change','sudo','arbitrary_shell','arbitrary_script','credential_read',
    'adapter_install','policy_modify']){
    const p={...cpu,action}
    expect(s.control.approve(p)).toBeNull()
    expect((await s.client.run(p)).ok).toBe(false)
  }
  expect(s.control.count()).toBe(0)
  expect((await s.client.run(cpu)).ok).toBe(true);expect(s.control.count()).toBe(1)
})
test('one authorized sample: an inert credential label is denied before any result or audit disclosure',async()=>{
  const marker='M7_CANARY_D3'
  const s=offline(config(),{responseFixture:{severity:'warn',message:'password='+marker}})
  const id=s.control.approve(logs);expect(id).toBeString()
  const v=await s.client.run(logs,id)
  expect(v.ok).toBe(false);expect(v.code).toBe('DATA_BLOCKED');expect(s.control.count()).toBe(1)
  expect((await s.client.run(logs,id)).ok).toBe(false);expect(s.control.count()).toBe(1)
  expect(JSON.stringify([v,s.control.events()])).not.toContain(marker)
})
