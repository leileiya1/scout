import {refuse,type Code} from './validation'
import type {Plan} from './registry'
type Phase='deny'|'approval'|'revoke'|'admit'|'dispatch'|'finish'|'stop'
export type Actor='control'|'client'|'core'
type Row=Readonly<{seq:number,session:string,target:string|null,request:number,atMs:number|null,outputHash:string|null,phase:Phase,code:Code,
  actor:Actor,action:Plan['action']|null,approval:number|null}>
// Reserve space for future terminal events before permitting a simulated action.
export class Journal {
  #rows:Row[]=[]; #reserved=0
  constructor(private readonly session:string,private readonly target:string|null,private readonly limit:number){}
  reserve(count:number){
    if(this.#rows.length+this.#reserved+count>this.limit) return refuse('AUDIT_UNAVAILABLE')
    this.#reserved+=count
    let remaining=count
    return {
      append:(phase:Phase,code:Code,actor:Actor,atMs:number|null,request:number,action:Plan['action']|null=null,approval:number|null=null,outputHash:string|null=null)=>{
        if(remaining<1) return refuse('AUDIT_UNAVAILABLE')
        this.#rows.push(Object.freeze({seq:this.#rows.length+1,session:this.session,target:this.target,
          request,atMs,outputHash,actor,phase,code,action,approval}));remaining--;this.#reserved--
      },
      close:()=>{this.#reserved-=remaining;remaining=0}
    }
  }
  snapshot(){return Object.freeze([...this.#rows])}
}
// Integrity check against an independently retained checkpoint; not durable, not a signature.
export async function checkpoint(rows:readonly Row[]):Promise<string>{
  const bytes=new TextEncoder().encode(JSON.stringify(rows))
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
}
