// Native test fixture, never installed. The build copies ONLY a sealed synthetic locator and metadata.
import type {Register} from 'claude-code'
import {projectRegistry} from '../core/m5/registry'
import {bind} from '../core/m5/resolver'
import {row,observation,verified} from './sealed'
export const register:Register=(on)=>{
 on('session.start',async($,e,next)=>{
  await $.command.register({name:'aiops-m5-proof',description:'Show the preverified M5 synthetic commit locator only'})
  return next(e)
 })
 on('command.run',{command:'aiops-m5-proof'},(_$,e)=>{
  if(e.args!=='')return {text:'REQUEST_DENIED',isTextDisplayOnly:true}
  const {project,target,service}=row
  const audit:unknown[]=[]
  const host={read:()=>verified,now:()=>0,audit:(entry:unknown)=>{audit.push(entry);return true}}
  const s=bind(projectRegistry([row]),{project,target,service,environment:'test',session:'host-test',capability:'source.locate'},observation,host)
  const v=s.client.resolve({evidence:observation.evidence})
  return {text:v.status==='mapped'?'FIXTURE '+v.file+':'+v.line:'UNMAPPED',isTextDisplayOnly:true}
 }).catch(()=>({text:'UNMAPPED',isTextDisplayOnly:true}))
}
