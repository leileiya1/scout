// Trusted fixture host owns construction/clock/dispatch. No descriptor receives an executor.
import {riskAllowed} from '../m1/registry'
import {record} from '../m1/validation'
import {prepare as linux} from '../m3/wire'
import {adapters,detect} from './catalog'
const generic=['cpu','memory','disk','load','processes','network','status'] as const
type Generic=typeof generic[number]
const known=(s:unknown):s is Generic|'runtime.inspect'=>s==='runtime.inspect'||generic.some(k=>k===s)
const bad=(s:string):never=>{throw Error(s)}
function grants(a:unknown){
  if(!Array.isArray(a)||Object.getPrototypeOf(a)!==Array.prototype||a.length>8)return bad('CONFIG_DENIED')
  const out=new Set<string>()
  for(let i=0;i<a.length;i++){
    const d=Object.getOwnPropertyDescriptor(a,i)
    if(!d||!('value' in d)||!known(d.value)||out.has(d.value))return bad('CONFIG_DENIED')
    out.add(d.value)
  }
  return out
}
function normalize(id:string,code:number,buf:Uint8Array,stderr:number){
  if(code!==0||stderr!==0||buf.length>1024)return null
  try{
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buf)
    const input=JSON.parse(text).data
    const n=(k:string,max=Number.MAX_SAFE_INTEGER)=>{
      const v=input[k];if(!Number.isSafeInteger(v)||v<0||v>max)bad('DATA_BLOCKED')
      return v as number
    }
    const wrap=(data:object)=>JSON.stringify({protocol_version:'1',request_id:id,action_id:'runtime.inspect',status:'success',data})+'\n'
    if(text===wrap({supported:0}))return Object.freeze({kind:'unsupported_runtime' as const})
    const major=n('major',65535),minor=n('minor',65535),patch=n('patch',65535),a=detect(n('family',5),major,minor)
    if(!a)return null
    const metrics:Record<string,number>=Object.create(null)
    for(const k of a.metrics)metrics[k]=n(k)
    const data:Record<string,number>={...metrics,family:a.tag,major,minor,patch}
    const sorted=Object.fromEntries(Object.keys(data).sort().map(k=>[k,data[k]]))
    if(text!==wrap(sorted))return null // includes duplicate, misplaced or extra fields
    return Object.freeze({kind:'runtime.passive.v1' as const,classification:'D1' as const,adapter:a.adapter_id,
      version:[major,minor,patch].join('.'),metrics:Object.freeze(metrics),sourceMapping:'unsupported' as const})
  }catch{return null}
}
export function openLab(config:unknown,now:()=>number){
  const c=record(config,['target','service','environment','allowed','peer'],'CONFIG_DENIED')
  if(c.target!=='fixture-m3'||c.service!=='fixture-service'||typeof c.environment!=='string'||
    !riskAllowed(c.environment,1,false))bad('CONFIG_DENIED')
  const allowed=grants(c.allowed),peer=grants(c.peer)
  let stopped=false,last=0,count=0,pending=false
  function time(){
    let t:number;try{t=now()}catch{stopped=true;return bad('INACTIVE')}
    if(!Number.isSafeInteger(t)||t<last){stopped=true;return bad('INACTIVE')}
    return last=t
  }
  const start=time()
  const authorize=(k:string)=>allowed.has(k)&&peer.has(k)
  const fallback=()=>Object.freeze(generic.filter(authorize))
  function propose(input:unknown){
    const {capability}=record(input,['capability'])
    const specific=typeof capability==='string'?adapters.find(a=>a.provided_capabilities.includes(capability)):undefined
    const k=specific?'runtime.inspect':capability
    if(!known(k)||!authorize(k))return bad('CAPABILITY_DENIED')
    const t=time()
    if(stopped||t-start>=180000)return bad('INACTIVE')
    if(pending)return bad('BUSY')
    if(count>=20)return bad('RESOURCE_LIMIT')
    const m3=k==='runtime.inspect'?null:linux(k as Generic)
    const id=crypto.randomUUID().replaceAll('-','')
    const stdin=m3?.stdin??JSON.stringify({protocol_version:'1',request_id:id,target_id:'fixture-m3',
      service_id:'fixture-service',action_id:'runtime.inspect',params:{},deadline_ms:5000,max_output_bytes:1024})
    let done=false;pending=true;count++
    return Object.freeze({registry:k==='runtime.inspect'?'m4-local':'m3-local',stdin,
      cancel(){if(!done){done=true;pending=false}},
      accept(code:number,buf:Uint8Array,err:number){
        if(done)return null
        done=true;pending=false
        const at=time()
        if(stopped||at-t>=5000||at-start>=180000)return null
        if(m3)return m3.accept(code,buf,err)
        const evidence=normalize(id,code,buf,err)
        if(specific && (evidence?.kind!=='runtime.passive.v1'||evidence.adapter!==specific.adapter_id))return null
        return evidence?.kind==='unsupported_runtime'?Object.freeze({...evidence,fallback:fallback()}):evidence
      }})
  }
  return Object.freeze({client:Object.freeze({propose}),stop(){stopped=true}})
}
