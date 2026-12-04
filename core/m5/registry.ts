// Trusted provisioning only: never load this table from a checkout, adapter, or model reply.
import {record} from '../m1/validation'
const fail=():never=>{throw Error('CONFIG_DENIED')}
const exact=(v:unknown,re:RegExp,max:number):string=>{
  if(typeof v!=='string'||!v.length||v.length>max||re.exec(v)?.[0]!==v)return fail()
  return v
}
export const id=(v:unknown)=>exact(v,/[a-z][a-z0-9-]{0,31}/,32)
export const oid=(v:unknown)=>exact(v,/[0-9a-f]{40}/,40)
export const buildId=(v:unknown)=>exact(v,/sha256:[0-9a-f]{64}/,71)
// Deliberately narrow: one reviewed file per site, not open-ended glob-based access.
function file(v:unknown){
  const p=exact(v,/src\/(?:[a-z][a-z0-9_]{0,23}\/){0,3}[A-Za-z][A-Za-z0-9_]{0,47}\.(?:java|kt|go|py|ts|js|cs|rs|cpp|c)/,132)
  if(/(?:^|\/)(?:dist|target|out|build|generated|vendor|node_modules|coverage|bin|obj|artifacts|secrets?|credentials?|certs?|keys?)(?:\/|\.)/i.test(p))return fail()
  return p
}
function list<T>(v:unknown,cap:number,f:(v:unknown)=>T){
  if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||v.length<1||v.length>cap||
    Reflect.ownKeys(v).length!==v.length+1)return fail()
  const out:T[]=[]
  for(let i=0;i<v.length;i++){
    const d=Object.getOwnPropertyDescriptor(v,i)
    if(!d||!('value' in d))return fail()
    out.push(f(d.value))
  }
  return Object.freeze(out)
}
function entry(raw:unknown){
  const p=record(raw,['project','root','target','service','commit','build','sites'],'CONFIG_DENIED')
  const sites=list(p.sites,32,x=>{
    const s=record(x,['site','file','line','blob','classification'],'CONFIG_DENIED')
    if(s.classification!=='D1'||typeof s.line!=='number'||!Number.isSafeInteger(s.line)||s.line<1||s.line>100000)return fail()
    return Object.freeze({site:id(s.site),file:file(s.file),line:s.line,blob:oid(s.blob)})
  })
  if(new Set(sites.map(s=>s.site)).size!==sites.length)return fail()
  return Object.freeze({project:id(p.project),root:id(p.root),target:id(p.target),service:id(p.service),
    commit:oid(p.commit),build:buildId(p.build),sites})
}
export function projectRegistry(raw:unknown){
  const entries=list(raw,16,entry)
  // A project may have multiple deployments; identities/roots must remain one-to-one.
  const roots=new Map<string,string>(),projects=new Map<string,string>(),services=new Set<string>()
  for(const x of entries){
    const key=x.target+':'+x.service
    if(services.has(key)||(roots.has(x.root)&&roots.get(x.root)!==x.project)||
      (projects.has(x.project)&&projects.get(x.project)!==x.root))return fail()
    services.add(key);roots.set(x.root,x.project);projects.set(x.project,x.root)
  }
  return Object.freeze({lookup:(project:string,target:string,service:string)=>
    entries.find(x=>x.project===project&&x.target===target&&x.service===service)})
}
