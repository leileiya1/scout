// Stage the actual register module before running. Deterministic clock for an undelivered host timer.
import {register} from './hooks/register'
import assert from 'node:assert/strict'
const old=Date.now
try {
 for(const surface of ['command','pane'])for(const verb of ['cancel','kill'])for(const elapsed of [30000,180000]){
  const hooks:any={}, wakes:Function[]=[];let time=100
  Date.now=()=>time
  register(((name:string,...args:any[])=>{hooks[name]=args.at(-1);return {catch(){}}}) as any)
  const host={ui:{invalidate(){},resolve(){return {Box:(v:any)=>v,Text:(v:any)=>v,Button:(v:any)=>v}}},clock:{after(_ms:number,cb:Function){wakes.push(cb);return {cancel(){}}}}}
  const cmd=(args:string)=>hooks['command.run'](host,{origin:{kind:'composer'},args,presentation:{}})
  await cmd('review');for(let i=0;i<2;i++){time+=1200;wakes[i]!()}
  const draw=()=>hooks['ui.render'](host,{requestId:'aiops-m6',props:{placement:'dock'}},()=>{})
  function find(x:any,key:string):any{if(x.key===key)return x;for(const c of x.children||[])if(typeof c==='object'){const v=find(c,key);if(v)return v}}
  let press:Function
  if(surface==='pane'){find(draw(),verb==='kill'?'tab-Security':'tab-Diagnosis').onPress();press=find(draw(),verb).onPress}else press=()=>cmd(verb)
  time+=elapsed;await press();await press();for(const cb of wakes)cb()
  assert.match((await cmd('status')).text,/CANCELLED · R1 · samples=2/);assert.equal((await cmd('report')).text,'NO_VERIFIED_REPORT')
  if(verb==='kill')assert.equal((await cmd('run')).text,'START_DENIED')
  console.log('PASS',surface,verb,'overdue',elapsed,'stale wake, duplicate stop, no late report')
 }
}finally{Date.now=old}
