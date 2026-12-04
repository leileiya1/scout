import {test,expect} from 'bun:test'
import {createWorkflow} from '../../core/m6/workflow'
import {lines,tabs} from '../../core/m6/display'
import {plan,scope,project} from '../../core/m6/policy'
function fixture(samples?:unknown[]){
 let time=10,n=0;const timers=new Map<number,{at:number;cb:()=>void}>(),all:(()=>void)[]=[]
 const b=createWorkflow({now:()=>time,changed(){},after(ms,cb){const i=++n;all.push(cb);timers.set(i,{at:time+ms,cb})
   return {cancel(){timers.delete(i)}}}},samples)
 function tick(ms:number){const end=time+ms
   for(const [i,t] of timers){if(t.at>end)break;timers.delete(i);time=t.at;t.cb()}time=end}
 return {b,tick,timers,all,set:(x:number)=>{time=x}}
}
test('normal state graph, one evidence per time window, report tied to both observations',()=>{
 const {b,tick}=fixture();expect(b.start('baseline')).toBe(true);expect(b.start('review')).toBe(false)
 tick(2400);const v=b.snapshot()
 expect(v.events).toEqual(['INITIALIZING','TARGET_VALIDATION','DISCOVERING','COLLECTING','ADMIT_CPU_1','ADMIT_CPU_2','ANALYZING','VERIFYING','REPORTING','COMPLETED'])
 expect(v.evidence.length).toBe(2);expect(v.finding?.supporting).toEqual(['R1-E1']);expect(v.finding?.contradicting).toEqual(['R1-E2'])
 expect(v.report).toContain('不能据此判定故障根因');expect(v.history[0]?.report).toBe(v.report)
})
test('cancel removes actual work; stale/double callbacks and old controls cannot touch next task',()=>{
 const {b,tick,timers,all}=fixture();b.start('baseline');tick(1200);expect(timers.size).toBe(1)
 const stale=all[1]!;expect(b.cancel(1)).toBe(true);expect(timers.size).toBe(0);b.start('review')
 stale();expect(b.snapshot().dispatched).toBe(0);expect(b.cancel(1)).toBe(false)
 tick(2400);stale();expect(b.snapshot().dispatched).toBe(2)
 const card=b.snapshot().pending!;expect(b.decline({...card,lines:11} as any)).toBe(false)
 expect(b.decline(card)).toBe(true);expect(b.decline(card)).toBe(false)
 b.start('review');tick(2400);expect(b.decline(card)).toBe(false);expect(b.snapshot().phase).toBe('WAITING_APPROVAL')
})
test('approval is per complete M1 tuple, no setter/grant; expires without dispatching sensitive action',()=>{
 const {b,tick}=fixture();b.start('review');tick(2400);const c=b.snapshot().pending!
 expect(c.binding).toBe(plan('logs',scope()).binding);expect(c.binding).toContain('production')
 expect(Object.keys(b)).not.toContain('approve');tick(30000)
 expect(b.snapshot().phase).toBe('COMPLETED');expect(b.snapshot().recent).toBe('APPROVAL_EXPIRED');expect(b.snapshot().dispatched).toBe(2)
})
test('kill-latch during wait cancels timer, emits no late report and blocks new runs',()=>{
 const {b,tick,timers,all}=fixture();b.start('review');tick(2400);b.kill();for(const cb of all)cb()
 expect(timers.size).toBe(0);expect(b.snapshot().report).toBe('');expect(b.snapshot().phase).toBe('CANCELLED')
 expect(b.start('baseline')).toBe(false)
})
test('uncertain/free text/extra keys never enter UI, history, or report',()=>{
 for(const raw of [{cpuCount:1,log:'synthetic-private'},'synthetic-private',NaN,{cpuCount:99999}]){
  const {b,tick}=fixture([raw,{}]);b.start('baseline');tick(2500);const v=b.snapshot()
  expect(v.phase).toBe('FAILED');expect(v.evidence.length).toBe(0)
  expect(JSON.stringify([v,...tabs.map(t=>lines(t,v))])).not.toContain('synthetic-private')
 }
 let hit=false;expect(()=>project(1,1,{get cpuCount(){hit=true;return 1}})).toThrow();expect(hit).toBe(false)
 expect(()=>plan('profile' as any,scope())).toThrow()
})
test('delayed/backward wake never acts; 16-run retention limit does not discard prior reports',()=>{
 for(const time of [0,180010]){const {b,set,all}=fixture();b.start('baseline');set(time);all[0]!()
  expect(b.snapshot().phase).toBe('FAILED');expect(b.snapshot().dispatched).toBe(0)}
 const {b,tick}=fixture();for(let i=0;i<16;i++){expect(b.start('baseline')).toBe(true);tick(2400)}
 expect(b.start('baseline')).toBe(false);expect(b.snapshot().history.length).toBe(16)
})
test('refused timer does not promote pending work; next command checks deadline',()=>{
 const {b,set}=fixture();b.start('baseline');set(200000);b.reconcile()
 expect(b.snapshot().phase).toBe('FAILED');expect(b.snapshot().dispatched).toBe(0)
 b.deny('synthetic-private' as any);expect(b.snapshot().recent).toBe('TASK_TIMEOUT')
})
test('mid-projection stop cannot commit late evidence or schedule the next window',()=>{
 let stop=()=>{}
 const raw=new Proxy({cpuCount:1},{getPrototypeOf(o){stop();return Object.getPrototypeOf(o)}})
 const {b,tick,timers}=fixture([raw,{cpuCount:4}]);stop=b.kill
 b.start('baseline');tick(4000);const v=b.snapshot()
 expect(v.phase).toBe('CANCELLED');expect(v.evidence).toEqual([]);expect(timers.size).toBe(0);expect(v.report).toBe('')
})
