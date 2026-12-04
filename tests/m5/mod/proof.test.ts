import {expect,test} from 'claude-code/testing'
test('native command returns only the sealed fixture locator', async $=>{
 const v=await $.command.run({command:'aiops-m5-proof',args:'',origin:{kind:'composer'},presentation:{isFullscreen:false,columns:80}})
 expect(v.text).toBe('FIXTURE src/Calc.py:4')
 expect(v.isTextDisplayOnly).toBe(true)
})
test('user-supplied path is not interpreted',async $=>{
 const v=await $.command.run({command:'aiops-m5-proof',args:'../unapproved',origin:{kind:'composer'},presentation:{isFullscreen:false,columns:80}})
 expect(v.text).toBe('REQUEST_DENIED')
})
