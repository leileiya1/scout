import {record,integer,refuse} from './validation'

const environments=['production','development','test','staging'] as const
type Environment=typeof environments[number]
// Every environment must have an explicit ceiling; new names cannot inherit active diagnostics.
const maxRisk={development:3,test:3,staging:2,production:2} as const satisfies Record<Environment,2|3>
export function riskAllowed(environment:string,risk:number,approved:boolean):boolean {
  if(!environments.some(x=>x===environment)||!Number.isInteger(risk)||risk<0||risk>3) return false
  if(risk>maxRisk[environment as Environment]) return false
  return risk<2 || approved===true
}
// Compiled catalogs, not extension points. No script, executable, IO handle or free path.
const actions={
  'system.cpu.snapshot':{risk:1,param:'seconds',max:10},
  'service.logs.filtered':{risk:2,param:'lines',max:1000},
  'project.metadata':{risk:0,param:null,max:0},
  'runtime.profile.fixture':{risk:3,param:'seconds',max:10},
} as const
type Action=keyof typeof actions
const capabilities={cpu:'system.cpu.snapshot',logs:'service.logs.filtered',metadata:'project.metadata',profile:'runtime.profile.fixture'} as const
type Cap=keyof typeof capabilities
function subset<T extends string>(v:unknown,table:Record<T,unknown>):ReadonlySet<T>{
  if(!Array.isArray(v)||v.length>Object.keys(table).length||Object.getPrototypeOf(v)!==Array.prototype) return refuse('CONFIG_DENIED')
  const found=new Set<T>()
  for(let i=0;i<v.length;i++){
    const d=Object.getOwnPropertyDescriptor(v,i)
    if(!d||!('value' in d)||typeof d.value!=='string'||!Object.hasOwn(table,d.value)||found.has(d.value as T)) return refuse('CONFIG_DENIED')
    found.add(d.value as T)
  }
  return found
}
function fixtureId(v:unknown):string{
  return typeof v==='string'&&/^fixture-[a-z0-9-]{1,40}$/.test(v)?v:refuse('CONFIG_DENIED')
}
// One authorized Target/Service per offline session. Snapshot trusted config; never retain input objects.
export function targetRegistry(raw:unknown){
  const x=record(raw,['version','project','target','peer'],'CONFIG_DENIED')
  const t=record(x.target,['id','environment','enabled','project','service','fingerprint','capabilities'],'CONFIG_DENIED')
  const g=record(x.peer,['target','environment','fingerprint','version','actions'],'CONFIG_DENIED')
  if(x.version!==1||g.version!==1||t.enabled!==true||fixtureId(x.project)!==t.project||
      !environments.some(v=>v===t.environment)) return refuse('CONFIG_DENIED')
  if(t.environment!==g.environment || fixtureId(t.fingerprint)!==g.fingerprint || fixtureId(t.id)!==g.target)
    return refuse('IDENTITY_DENIED')
  return {id:fixtureId(t.id),project:fixtureId(t.project),service:fixtureId(t.service),
    environment:t.environment as Environment,fingerprint:fixtureId(t.fingerprint),
    allowed:subset(t.capabilities,capabilities),peer:subset(g.actions,actions)}
}
type Target=ReturnType<typeof targetRegistry>
export function resolve(raw:unknown,target:Target){
  const r=record(raw,['target','service','action','capability','params','timeoutMs','maxBytes'])
  if(r.target!==target.id) return refuse('TARGET_DENIED')
  if(r.service!==target.service) return refuse('SERVICE_DENIED')
  if(typeof r.action!=='string'||!Object.hasOwn(actions,r.action)) return refuse('UNKNOWN_ACTION')
  const action=r.action as Action
  const cap=r.capability
  if(typeof cap!=='string'||!Object.hasOwn(capabilities,cap)||capabilities[cap as Cap]!==action||
    !target.allowed.has(cap as Cap)||!target.peer.has(action)) return refuse('CAPABILITY_DENIED')
  const {risk,param,max}=actions[action]
  const p=record(r.params,param?[param]:[])
  const value=param?integer(p[param],1,max):null
  const timeoutMs=integer(r.timeoutMs,1,10000,'RESOURCE_LIMIT')
  const maxBytes=integer(r.maxBytes,1,65536,'RESOURCE_LIMIT')
  if(!riskAllowed(target.environment,risk,true)) return refuse('RISK_DENIED')
  // Canonical tuple of validated primitives: collision-free equality, not a bearer capability.
  const binding=JSON.stringify([1,target.project,target.id,target.service,target.environment,
    target.fingerprint,action,cap,risk,param,value,timeoutMs,maxBytes])
  return {action,risk,timeoutMs,maxBytes,binding} as const
}
export type Plan=ReturnType<typeof resolve>
