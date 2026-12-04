import {expect,test} from 'bun:test'
import {projectRegistry} from '../../core/m5/registry'
import {bind} from '../../core/m5/resolver'
const commit='1'.repeat(40),blob='a'.repeat(40),build='sha256:'+'9'.repeat(64)
const binding={project:'p-one',target:'t-one',service:'api'},site={site:'site-a',classification:'D1',file:'src/Calc.ts',line:3,blob}
const scope={...binding,environment:'production',session:'session-one',capability:'source.locate'}
const entry={...binding,root:'r-one',commit,build,sites:[site]}
const observation={...binding,commit,build,site:'site-a',evidence:'ev-a'}, req={evidence:'ev-a'}
function fixture(over:any={}){
 const reads:any[]=[],events:any[]=[],r=projectRegistry([entry])
 const host={read:(q:any)=>{reads.push(q);return {head:commit,blob}},audit:(e:any)=>{events.push(e);return true},now:()=>1,...over}
 return {open:(o:any=observation)=>bind(r,scope,o,host),events,reads}
}
test('maps only trusted release line; repository and build differences are not source findings',()=>{
 const f=fixture(),s=f.open()
 expect(s.client.resolve(req)).toEqual({status:'mapped',classification:'D1',basis:'commit-tree',...binding,evidence:'ev-a',commit,build,file:site.file,line:3})
 expect(f.reads).toEqual([{root:'r-one',commit,file:site.file}])
 expect(f.events.map(x=>x.decision)).toEqual(['CHECK','MAPPED'])
 for(const [key,value,warning] of [['build','sha256:'+'2'.repeat(64),'BUILD_MISMATCH'],['commit','2'.repeat(40),'COMMIT_MISMATCH'],['site','other','SCOPE_DENIED']]){
  expect(f.open({...observation,[key]:value}).client.resolve(req)).toEqual({status:'unmapped',warning})
 }
 expect(f.reads.length).toBe(1)
})
test('two projects with the same service never share roots or grants',()=>{
 const r=projectRegistry([entry,{...entry,project:'p-two',root:'r-two',target:'t-two'}])
 expect(r.lookup('p-two','t-one','api')).toBeUndefined()
 expect(r.lookup('p-two','t-two','api')?.root).toBe('r-two')
 const host={read:()=>null,now:()=>1,audit:()=>true}
 for(const k of ['target','project','service'])expect(()=>bind(r,scope,{...observation,[k]:'other'},host)).toThrow()
 expect(()=>bind(r,{...scope,target:'t-two'},observation,host)).toThrow()
})
test('manifest is copied, immutable, unambiguous; no wildcard or extra fields',()=>{
 const row={...entry,sites:[{...site}]}
 const r=projectRegistry([row]);row.sites[0].line=99;row.root='other'
 expect(r.lookup('p-one','t-one','api')?.sites[0].line).toBe(3)
 for(const other of [entry,{...entry,root:'other',project:'other'},{...entry,target:'other',project:'other'},
    {...entry,root:'other',target:'other'}])expect(()=>projectRegistry([entry,other])).toThrow()
 for(const v of [[],Array(2),[{}],[{...entry,sites:[site,site]}],[{...entry,glob:'*'}],
   [{...entry,sites:[{...site,line:0}]}],[{...entry,build:build+'\n'}],[{...entry,commit:'HEAD'}]])expect(()=>projectRegistry(v)).toThrow()
})
test('source root, excluded classes and malformed segments rejected during provisioning',()=>{
 for(const file of ['src/a.ts\n','../src/Main.ts','/src/Main.ts','src/../env.ts','src/.env','src/key.pem','src/cert.crt',
   'src/api.p12','src/key.ts','src/obj/Main.cs','src/dist/a.js','src/vendor/a.go','src/generated/a.ts','build/a.ts',
   'src/a.ts.map','~/.ssh/id_test','src/a\\b.ts','src/a%2fb.ts','src/link//Main.cs','src/\u0000a.py']){
  expect(()=>projectRegistry([{...entry,sites:[{...site,file}]}])).toThrow()
 }
})
test('proposal accepts only opaque evidence ID; no reflection or untrusted error data',()=>{
 let touched=0
 for(const input of [{path:site.file},{...req,argv:[]},{project:entry.project,...req},{evidence:'other'},
    {get evidence(){touched++;return 'ev-a'}},null,['ev-a']]){
  const f=fixture();expect(f.open().client.resolve(input)).toEqual({status:'unmapped',warning:'REQUEST_DENIED'})
  expect(f.reads.length).toBe(0)
 }
 expect(touched).toBe(0)
 for(const v of [null,[],{head:commit,blob,extra:'synthetic-private'},{head:commit,blob:'invalid'},
  {get head(){touched++;return commit},blob}]){
  expect(fixture({read:()=>v}).open().client.resolve(req)).toEqual({status:'unmapped',warning:'SOURCE_UNAVAILABLE'})
 }
 expect(touched).toBe(0)
 expect(fixture({read:()=>{throw Error('synthetic-private')}}).open().client.resolve(req)).toEqual({status:'unmapped',warning:'SOURCE_UNAVAILABLE'})
})
test('result mismatch has stable warning only',()=>{
 for(const [head,value,warning] of [['2'.repeat(40),null,'COMMIT_MISMATCH'],[commit,'b'.repeat(40),'SOURCE_MISMATCH']]){
  expect(fixture({read:()=>({head,blob:value})}).open().client.resolve(req)).toEqual({status:'unmapped',warning})
 }
})
test('audit is required before read and before release',()=>{
 for(const phase of ['begin','end']){
  const f=fixture({audit:(e:any)=>e.phase!==phase}),s=f.open()
  expect(s.client.resolve(req)).toEqual({status:'unmapped',warning:'AUDIT_UNAVAILABLE'})
  expect(f.reads.length).toBe(phase==='begin'?0:1)
  expect(s.client.resolve(req)).toEqual({status:'unmapped',warning:'STOPPED'})
 }
})
test('bounded calls, monotonic expiry, stop during read, no concurrent reentry',()=>{
 let t=0
 const f=fixture({now:()=>t}),s=f.open()
 for(let i=0;i<20;i++)expect(s.client.resolve(req).status).toBe('mapped')
 expect(s.client.resolve(req)).toEqual({status:'unmapped',warning:'RESOURCE_LIMIT'})
 const a=f.open();t=180000
 expect(a.client.resolve(req)).toEqual({status:'unmapped',warning:'TIMEOUT'})
 const b=fixture({now:()=>t,read:()=>{t+=5000;return {head:commit,blob}}}).open()
 expect(b.client.resolve(req)).toEqual({status:'unmapped',warning:'TIMEOUT'})
 const c=fixture({read:()=>{expect(c.client.resolve(req)).toEqual({status:'unmapped',warning:'BUSY'});c.stop();return {head:commit,blob}}}).open()
 expect(c.client.resolve(req)).toEqual({status:'unmapped',warning:'STOPPED'})
})
test('explicit P0 grant and reviewed D1 locator required; multiple deployments may use one project',()=>{
 const r=projectRegistry([entry,{...entry,target:'t-staging'}])
 expect(r.lookup('p-one','t-staging','api')?.root).toBe('r-one')
 const host={read:()=>null,now:()=>1,audit:()=>true}
 for(const v of [{...scope,capability:'source.read'},{...scope,environment:'unknown'}])expect(()=>bind(r,v,observation,host)).toThrow()
 for(const classification of ['D2','D3','unknown'])expect(()=>projectRegistry([{...entry,sites:[{...site,classification}]}])).toThrow()
})
test('failed clocks/late stop cannot release a location; audits contain only reviewed identities and closed decisions',()=>{
 let t=4
 const f=fixture({now:()=>t,read:()=>{t=1;return {head:commit,blob}}}),s=f.open()
 expect(s.client.resolve(req)).toEqual({status:'unmapped',warning:'TIMEOUT'})
 expect(s.client.resolve(req)).toEqual({status:'unmapped',warning:'STOPPED'})
 const x=fixture({audit:()=>{throw Error('synthetic-private')}})
 expect(x.open().client.resolve(req)).toEqual({status:'unmapped',warning:'AUDIT_UNAVAILABLE'})
 expect(x.reads.length).toBe(0)
 const session=fixture({audit:(event:any)=>{if(event.phase==='end')session.stop();return true}}).open()
 expect(session.client.resolve(req)).toEqual({status:'unmapped',warning:'STOPPED'})
 const good=fixture();good.open().client.resolve(req)
 expect(good.events[1]).toEqual({...binding,evidence:'ev-a',session:'session-one',action:'source.locate',sequence:1,phase:'end',decision:'MAPPED'})
})
