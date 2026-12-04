// Trusted synthetic registry, never populated from UI, model, project files or a server.
import {resolve,targetRegistry} from '../m1/registry'
import {integer,record} from '../m1/validation'
export const target='fixture-m6',service='fixture-api'
const cpu='system.cpu.snapshot',logs='service.logs.filtered'
export function scope(){
  const identity={project:'fixture-project',environment:'production',fingerprint:'fixture-pin'}
  return targetRegistry({version:1,project:identity.project,target:{...identity,id:target,service,
    enabled:true,capabilities:['cpu','logs']},peer:{target,environment:identity.environment,
    fingerprint:identity.fingerprint,version:1,actions:[cpu,logs]}})
}
export function plan(kind:'cpu'|'logs',registry:ReturnType<typeof scope>){
  if(kind!=='cpu'&&kind!=='logs')throw Error('UNKNOWN_ACTION')
  return resolve({target,service,capability:kind,action:kind==='cpu'?cpu:logs,
    params:kind==='cpu'?{seconds:1}:{lines:10},timeoutMs:3000,maxBytes:256},registry)
}
export type Evidence=Readonly<{id:string;run:number;window:1|2;action:'system.cpu.snapshot';cpu:number;classification:'D0';source:'synthetic'}>
export function project(run:number,window:1|2,raw:unknown):Evidence{
  const o=record(raw,['cpuCount'],'DATA_BLOCKED')
  return Object.freeze({id:'R'+run+'-E'+window,run,window,action:cpu,cpu:integer(o.cpuCount,1,4096,'DATA_BLOCKED'),
    classification:'D0',source:'synthetic'})
}
export function analyze(run:number,e:readonly Evidence[]){
  if(e.length!==2||e[0]?.window!==1||e[1]?.window!==2||e.some(x=>x.run!==run))throw Error('INCOMPLETE')
  const support=e.filter(x=>x.cpu<4).map(x=>x.id),counter=e.filter(x=>x.cpu>=4).map(x=>x.id)
  return Object.freeze({id:'R'+run+'-F1',title:'逻辑 CPU 是否持续少于夹具基线 4 个？',
    supporting:Object.freeze(support),contradicting:Object.freeze(counter),
    verdict:support.length===2?'两次均低于基线':counter.length===2?'两次均未低于基线':'两次观测不一致',
    limitation:'CPU 数量不是利用率；不能据此判定故障根因。'})
}
