import {test,expect} from 'bun:test'
import {cpu,logs,session,config} from './fixture'
import {offline as createOfflineSession} from './fixture'
import {riskAllowed} from '../../core/m1/registry'

for (const env of ['development','test','staging','production'])
  for (let p=0;p<=5;p++) for(const approved of [true,false])
    test(env+' P'+p+' approval='+approved,()=>{
      expect(riskAllowed(env,p,approved)).toBe(p<=1 || (approved && (p===2 || (p===3 && (env==='development'||env==='test')))))
    })

for(const [name,delta] of Object.entries({
  target:{target:'other'},service:{service:'elsewhere'},unknown:{action:'unknown'},capMismatch:{capability:'logs'},
  write:{action:'write_file'},restart:{action:'restart_service'},sudo:{action:'sudo'},shell:{action:'arbitrary_shell'},
  forged:{approved:true},environment:{environment:'test'},extra:{command:'NEVER_LOG_ME'},path:{params:{raw_path:'/never'}},
  budget:{timeoutMs:10001},size:{maxBytes:65537},schema:{params:{seconds:-1}},fraction:{params:{seconds:1.5}},
  injection:{params:{seconds:'NEVER_LOG_ME'}},nested:{params:{seconds:1,extra:0}}
})) test('no dispatch: '+name,async()=>{
  const s=session();const r=await s.client.run({...cpu,...delta})
  expect(r.ok).toBe(false);expect(s.control.count()).toBe(0)
  expect(s.control.events().at(-1)?.code).toBe(r.code)
  expect(JSON.stringify([r,s.control.events()])).not.toContain('NEVER_LOG_ME')
})
test('only exact approved request; once under concurrent replay',async()=>{
  const s=session(), id=s.control.approve(logs)
  expect(id).toBeString()
  for(const change of [{params:{lines:9}},{timeoutMs:300},{maxBytes:900}])
    expect((await s.client.run({...logs,...change},id)).ok).toBe(false)
  const results=await Promise.all([s.client.run(logs,id),s.client.run(logs,id)])
  expect(results.filter(x=>x.ok)).toHaveLength(1)
  expect((await s.client.run(logs,id)).ok).toBe(false);expect(s.control.count()).toBe(1)
})
test('malformed config and thrown clock closed',async()=>{
  for(const setup of [undefined,{}, {...config(),version:0}, {...config(),peer:{}}]){
    const s=createOfflineSession(setup);expect((await s.client.run(cpu)).ok).toBe(false);expect(s.control.count()).toBe(0)
  }
  const s=createOfflineSession(config(),{now(){throw Error('NEVER_LOG_ME')}})
  expect((await s.client.run(cpu)).ok).toBe(false);expect(s.control.count()).toBe(0)
})
