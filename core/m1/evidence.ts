import {record,integer,refuse} from './validation'
import type {Plan} from './registry'

const utf8=new TextEncoder()
const suspicious=/-----BEGIN [^-]*(?:PRIVATE KEY)|(?:bearer|basic)\s+\S|(?:authorization|cookie|token|secret|password|api[_ -]?key)\s*[:=]|\w+:\/\/[^\s/@]+:[^\s/@]+@|\b(?:AKIA|ASIA)[A-Z0-9]{16}|\bsk-[a-z\d_-]{8,}/i
// Fixed response schemas, not a general-purpose log sanitizer. Discard *all* free text.
export function projectEvidence(plan:Pick<Plan,'action'|'maxBytes'|'risk'>, raw:unknown){
  const code='DATA_BLOCKED'
  const size=(o:object)=>{if(utf8.encode(JSON.stringify(o)).length>plan.maxBytes) refuse('RESOURCE_LIMIT')}
  switch(plan.action){
    case 'system.cpu.snapshot': {
      const p=record(raw,['cpuCount'],code), cpuCount=integer(p.cpuCount,1,4096,code)
      size({cpuCount});return {classification:'D0',cpuCount} as const
    }
    case 'project.metadata':
    case 'runtime.profile.fixture':{
      const p=record(raw,['available'],code)
      if(typeof p.available!=='boolean') return refuse(code)
      size({available:p.available});return {classification:'D1',available:p.available} as const
    }
    case 'service.logs.filtered':{
      const p=record(raw,['severity','message'],code)
      if(plan.risk!==2||typeof p.message!=='string'||p.message.length>plan.maxBytes||
        (p.severity!=='warn' && p.severity!=='error' && p.severity!=='info')) return refuse(code)
      // Known D3 blocks the whole sample; unknown text and PII are never passed through.
      if(classifyLogText(p.message)==='D3') return refuse(code)
      size(p);return {classification:'D2',severity:p.severity,redacted:true} as const
    }
    default:return refuse(code)
  }
}
export function sample(plan:Plan):unknown{
  switch(plan.action){
    case 'system.cpu.snapshot': return {cpuCount:4}
    case 'service.logs.filtered': return {severity:'warn',message:'synthetic diagnostic'}
    default:return {available:true}
  }
}

// Detection yields a label, not permission to pass a string through. Even an unmatched
// secret, PII or prompt injection in the designated D2 text field is wholly discarded.
export function classifyLogText(message:string):'D2'|'D3'{
  return suspicious.test(message)?'D3':'D2'
}
