// Offline P0 core. Reader and evidence provisioning belong only to the trusted local host.
import {record} from '../m1/validation'
import {riskAllowed} from '../m1/registry'
import {id,oid,buildId,projectRegistry} from './registry'
export type Query=Readonly<{root:string;commit:string;file:string}>
type Code='SCOPE_DENIED'|'REQUEST_DENIED'|'BUILD_MISMATCH'|'COMMIT_MISMATCH'|'SOURCE_MISMATCH'|
  'SOURCE_UNAVAILABLE'|'STOPPED'|'RESOURCE_LIMIT'|'BUSY'|'AUDIT_UNAVAILABLE'|'TIMEOUT'
type Result=Readonly<{status:'unmapped';warning:Code}>|
  Readonly<{status:'mapped';classification:'D1';basis:'commit-tree';project:string;target:string;
    service:string;evidence:string;commit:string;build:string;file:string;line:number}>
type Audit=Readonly<{project:string;target:string;service:string;evidence:string;session:string;action:'source.locate';sequence:number;phase:'begin'|'end';decision:'CHECK'|'MAPPED'|Code}>
export function bind(registry:ReturnType<typeof projectRegistry>,scope:unknown,observation:unknown,
  host:{read:(q:Query)=>unknown;audit:(event:Audit)=>boolean;now:()=>number}){
  // Capture immutable primitives. A repository or model cannot provision a session/evidence.
  const k=record(scope,['project','target','service','session','environment','capability'])
  if(k.capability!=='source.locate'||typeof k.environment!=='string'||!riskAllowed(k.environment,0,false))throw Error('SCOPE_DENIED')
  const session=id(k.session)
  const match=registry.lookup(id(k.project),id(k.target),id(k.service))
  if(!match)throw Error('SCOPE_DENIED')
  const project=match
  const s=record(observation,['project','target','service','evidence','site','commit','build'])
  if(s.project!==project.project||s.target!==project.target||s.service!==project.service)throw Error('SCOPE_DENIED')
  const evidence=id(s.evidence),site=project.sites.find(x=>x.site===id(s.site)),commit=oid(s.commit),build=buildId(s.build)
  let halted=false,busy=false,sequence=0,last=0
  const clock=()=>{
    let t:number
    try{t=host.now()}catch{halted=true;throw Error('TIMEOUT')}
    if(!Number.isSafeInteger(t)||t<last){halted=true;throw Error('TIMEOUT')}
    return last=t
  }
  const start=clock()
  const denied=(warning:Code):Result=>Object.freeze({status:'unmapped',warning})
  function audit(n:number,phase:Audit['phase'],decision:Audit['decision']){
    try {return host.audit(Object.freeze({project:project.project,target:project.target,service:project.service,evidence,session,action:'source.locate',sequence:n,phase,decision}))===true}catch{return false}
  }
  function resolve(request:unknown):Result{
    if(halted)return denied('STOPPED')
    if(busy)return denied('BUSY')
    if(sequence>=20)return denied('RESOURCE_LIMIT')
    busy=true
    const n=++sequence
    try{
      if(!audit(n,'begin','CHECK')){halted=true;return denied('AUDIT_UNAVAILABLE')}
      const decide=():Result=>{
        let t:number
        try{t=clock()}catch{halted=true;return denied('TIMEOUT')}
        if(halted)return denied('STOPPED')
        if(t-start>=180000){halted=true;return denied('TIMEOUT')}
        try{if(record(request,['evidence']).evidence!==evidence)return denied('REQUEST_DENIED')}
        catch{return denied('REQUEST_DENIED')}
        if(!site)return denied('SCOPE_DENIED')
        if(build!==project.build)return denied('BUILD_MISMATCH')
        if(commit!==project.commit)return denied('COMMIT_MISMATCH')
        if(halted)return denied('STOPPED')
        try{
          const raw=host.read(Object.freeze({root:project.root,commit,file:site.file}))
          if(halted)return denied('STOPPED')
          const at=clock()
          if(at-t>=5000||at-start>=180000){halted=true;return denied('TIMEOUT')}
          const v=record(raw,['head','blob'])
          if(oid(v.head)!==commit)return denied(v.blob===null?'COMMIT_MISMATCH':'SOURCE_UNAVAILABLE')
          if(oid(v.blob)!==site.blob)return denied('SOURCE_MISMATCH')
          return Object.freeze({status:'mapped',classification:'D1',basis:'commit-tree',project:project.project,
            target:project.target,service:project.service,evidence,commit,build,file:site.file,line:site.line})
        }catch{return denied(halted?'TIMEOUT':'SOURCE_UNAVAILABLE')}
      }
      const out=decide()
      if(!audit(n,'end',out.status==='mapped'?'MAPPED':out.warning)){halted=true;return denied('AUDIT_UNAVAILABLE')}
      return halted&&out.status==='mapped'?denied('STOPPED'):out
    }finally{busy=false}
  }
  return Object.freeze({client:Object.freeze({resolve}),stop(){halted=true}})
}
