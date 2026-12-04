import {test,expect,mock} from 'claude-code/testing'
const pres={isFullscreen:true,columns:160}
const cmd=(args:string)=>({command:'aiops-m6',args,origin:{kind:'composer' as const},presentation:pres})
const pane={surface:'terminal' as const,component:'Pane' as const,plugin:'aiops-m6',requestId:'aiops-m6',
  viewport:{columns:160,rows:40},props:{title:'diagnosis',isFocused:true,placement:'dock' as const,
    bodyColumns:64,scroll:{offset:0,bodyRows:22},view:{}}}
test('pane tabs, bound pending card, skip only, findings and report',async($,on)=>{
 const c=mock.clock(on)
 const v=await $.ui.mount(pane)
 expect(await v.findAll({type:'Button'})).toHaveLength(9)
 expect((await $.command.run(cmd('review'))).text).toBe('STARTED · 两次合成采样')
 await c.advance(2500)
 await v.press({key:'tab-Approvals'})
 expect(await v.find({key:'decline'})).toBeDefined()
 expect(await v.find({key:'approve'})).toBeUndefined()
 await v.press({key:'decline'})
 await v.press({key:'tab-Findings'})
 expect(await v.find({type:'Text',text:'反证：R1-E2'})).toBeDefined()
 expect((await $.command.run(cmd('report'))).text).toContain('R1-E1')
 await v.press({key:'tab-History'})
 expect(JSON.stringify(await v.drawn())).toContain('COMPLETED')
 await v.unmount()
})
test('pane cancellation and kill stop native scheduled callbacks',async($,on)=>{
 const c=mock.clock(on),v=await $.ui.mount(pane)
 await $.command.run(cmd('run'));await c.advance(1250)
 await v.press({key:'tab-Diagnosis'});await v.press({key:'cancel'})
 await c.advance(6000)
 expect((await $.command.run(cmd('status'))).text).toContain('CANCELLED · R1 · samples=1')
 await v.press({key:'tab-Security'});await v.press({key:'kill'})
 expect((await $.command.run(cmd('run'))).text).toBe('START_DENIED')
 await v.unmount()
})
test('foreign instance, narrow/no surface and non-composer cannot escalate',async($,on)=>{
 on('ui.open',()=>({value:{isPlaced:false,reason:'test: no surface'}}))
 const v=await $.ui.mount({...pane,requestId:'different'})
 expect(await v.find({key:'tab-Security'})).toBeUndefined()
 for(const presentation of [pres,{isFullscreen:false,columns:68}]){
  const r=await $.command.run({...cmd(''),presentation})
  expect(r.text).toContain('status');expect(r.isTextDisplayOnly).toBe(true)
 }
 expect((await $.command.run({...cmd('run'),origin:{kind:'plugin',name:'other'}})).text).toBe('ORIGIN_DENIED')
 expect((await $.command.run(cmd('approve --force'))).text).toBe('REQUEST_DENIED')
 await v.unmount()
})
test('foreign handle cannot press a control as its own',async $=>{
 const v=await $.ui.mount({...pane,plugin:'other-mod'})
 let rejected=false
 try{ await v.press({key:'tab-Security'}) }catch{rejected=true}
 expect(rejected).toBe(true)
 await v.unmount()
})
