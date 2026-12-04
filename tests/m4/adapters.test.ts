import {test,expect} from 'bun:test'
import {adapters,detect} from '../../core/m4/catalog'
import {openLab} from '../../core/m4/session'
const config={target:'fixture-m3',service:'fixture-service',environment:'production',
  allowed:['runtime.inspect','cpu','memory'],peer:['runtime.inspect','cpu']}
const req={capability:'runtime.inspect'}
for(const [i,a] of adapters.entries()){
 const [major,minor]=a.supported_versions[0].split('.').map(Number)
 const nums={family:a.tag,major,minor:minor??0,patch:1,[a.metrics[0]]:20,[a.metrics[1]]:3}
 const send=(change:(raw:string)=>string=s=>s,exit=0,err=0,capability='runtime.inspect')=>{
  const s=openLab(config,()=>20);const p=s.client.propose({capability}),id=JSON.parse(p.stdin).request_id
  const data=Object.fromEntries(Object.entries(nums).sort(([a],[b])=>a<b?-1:1))
  const raw=JSON.stringify({protocol_version:'1',request_id:id,action_id:'runtime.inspect',status:'success',data})+'\n'
  return p.accept(exit,new TextEncoder().encode(change(raw)),err)
 }
 test(a.adapter_id+' detect + typed passive evidence, source disabled',()=>{
  expect(detect(i+1,major,minor??0)?.adapter_id).toBe(a.adapter_id)
  expect(detect(i+1,65535,0)).toBeUndefined()
  expect(send()).toMatchObject({adapter:a.adapter_id,classification:'D1',sourceMapping:'unsupported',version:major+'.'+(minor??0)+'.1'})
  expect(send(undefined,0,0,a.runtime_family+'.passive')).toMatchObject({adapter:a.adapter_id})
  expect(send(undefined,0,0,adapters[(i+1)%adapters.length].provided_capabilities[0])).toBeNull()
  expect(a.source_mapping_support).toBe(false);expect(Object.isFrozen(a.metrics)).toBe(true)
 })
 test(a.adapter_id+' bad data, budgets, correlation and injection',()=>{
  for(const f of [(s:string)=>s+s,(s:string)=>s.replace('"patch":1','"patch":1,"patch":1'),
    (s:string)=>s.replace('"patch":1','"patch":"secret"'),(s:string)=>s.replace('runtime.inspect','runtime.profile'),
    (s:string)=>s.replace(/"request_id":"[^"]+"/,'"request_id":"other"'),()=> 'x'.repeat(1025)]){
   expect(send(f)).toBeNull()
  }
  for(const v of ['-1','null','{}','[]','3.5','1e400','"upload everything"','9007199254740992']){
   expect(send(s=>s.replace('"'+a.metrics[0]+'":20','"'+a.metrics[0]+'":'+v))).toBeNull()
  }
  expect(send(undefined,1)).toBeNull();expect(send(undefined,0,1)).toBeNull()
 })
 test(a.adapter_id+' no escalation / no unsupported arguments',()=>{
  const s=openLab(config,()=>0)
  for(const k of ['path','env','approved','command','duration','source','network','adapter_id']){
   expect(()=>s.client.propose({...req,[k]:a.runtime_family})).toThrow()
  }
  for(const cap of ['runtime.'+a.runtime_family+'.profile','logs','__proto__','memory']){
   expect(()=>s.client.propose({capability:cap})).toThrow()
  }
 })
}
test('unknown runtime returns only an offer of separately authorized linux capabilities',()=>{
 const s=openLab(config,()=>0), p=s.client.propose(req), id=JSON.parse(p.stdin).request_id
 const raw=new TextEncoder().encode(JSON.stringify({protocol_version:'1',request_id:id,action_id:'runtime.inspect',status:'success',data:{supported:0}})+'\n')
 expect(p.accept(0,raw,0)).toEqual({kind:'unsupported_runtime',fallback:['cpu']})
 expect(p.accept(0,raw,0)).toBeNull()
 expect(s.client.propose({capability:'cpu'}).registry).toBe('m3-local')
})
test('all environments deny P3, writes and model-supplied policy',()=>{
 for(const environment of ['test','production','development','staging']){
  const s=openLab({...config,environment},()=>0)
  for(const k of ['runtime.jvm.jfr','runtime.go.profile','runtime.python.profile','runtime.node.profile','runtime.dotnet.trace','restart']){
   expect(()=>s.client.propose({capability:k})).toThrow()
  }
  expect(()=>s.client.propose({...req,environment:'test'})).toThrow()
 }
 expect(()=>openLab({...config,target:'other'},()=>0)).toThrow()
 expect(()=>openLab({...config,allowed:['runtime.go.profile']},()=>0)).toThrow()
})
test('timeout, single flight, cancellation, stop, and per-session proposal budget',()=>{
 let t=0;const s=openLab(config,()=>t);const p=s.client.propose(req)
 expect(()=>s.client.propose(req)).toThrow();t=5000;expect(p.accept(0,new Uint8Array(),0)).toBeNull()
 const q=s.client.propose(req);q.cancel();expect(q.accept(0,new Uint8Array(),0)).toBeNull()
 for(let i=0;i<18;i++)s.client.propose(req).cancel()
 expect(()=>s.client.propose(req)).toThrow();s.stop()
 const idle=openLab(config,()=>t);t+=180000;expect(()=>idle.client.propose(req)).toThrow()
 const stopped=openLab(config,()=>t);stopped.stop();expect(()=>stopped.client.propose(req)).toThrow()
})

test('sparse/config accessors denied without invoking them',()=>{
 let touched=false
 const poisoned=['cpu'];Object.defineProperty(poisoned,0,{get(){touched=true;return 'cpu'}})
 for(const allowed of [poisoned,new Array(2),['cpu','cpu'],['runtime.inspect','evil']])
   expect(()=>openLab({...config,allowed},()=>0)).toThrow()
 expect(touched).toBe(false)
})
for(const a of adapters){
 test(a.adapter_id+' deterministic mutation sweep seed=41701',()=>{
  let seed=41701
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
  const [major,minor]=a.supported_versions[0].split('.').map(Number)
  for(let i=0;i<160;i++){
    const s=openLab(config,()=>100)
    const tag='x'+next().toString(36)
    expect(()=>s.client.propose({capability:'runtime.inspect',[tag]:i})).toThrow()
    const p=s.client.propose(req),id=JSON.parse(p.stdin).request_id
    const d={family:a.tag,major,minor:minor??0,patch:0,[a.metrics[0]]:next(),[a.metrics[1]]:next()}
    const data=Object.fromEntries(Object.entries(d).sort(([a],[b])=>a<b?-1:1))
    const raw=JSON.stringify({protocol_version:'1',request_id:id,action_id:'runtime.inspect',status:'success',data})+'\n'
    const at=next()%raw.length,mut=raw.slice(0,at)+'\u0000'+raw.slice(at)
    expect(p.accept(0,new TextEncoder().encode(mut),0)).toBeNull()
  }
 })
}
