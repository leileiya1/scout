// No IO or target selector. A caller supplies only an already-authorized stream and its
// trusted stop/timer callbacks. Single-use; no partial or late result is ever returned.
import {accept} from './wire'
type Part={stream:'stdout'|'stderr';text:string}
type Done={code:number|null;signal:string|null}
type Timer=(ms:number,cb:()=>void)=>{cancel():void}
export function receive(id:string,input:AsyncIterator<Part,Done>,stop:()=>void,timer:Timer,now:()=>number){
  let active=true, interrupt!:(x:null)=>void
  const stopped=new Promise<null>(resolve=>{interrupt=resolve})
  const cancel=()=>{if(!active)return;active=false;interrupt(null);try{stop()}catch{/* denial already latched */}}
  const result=(async()=>{
    const bytes=new Uint8Array(512);let n=0,clock:{cancel():void}|undefined
    try{
      const start=now();let last=start
      if(!Number.isSafeInteger(start)||start<0||!/^[a-f0-9]{32}$/.test(id))return null
      clock=timer(5000,cancel)
      // Race the entire pump once, not one Promise.race per chunk against the same deferred.
      const pump=async()=>{
        for(let steps=0;active&&steps<=512;steps++){
          const part=await input.next()
          if(!active)return null
          const at=now();if(!Number.isSafeInteger(at)||at<last||at-start>=5000)return null
          last=at
          if(part.done){
            if(part.value.signal!==null)return null
            return accept(id,part.value.code??-1,bytes.subarray(0,n),0)
          }
          const chunk=part.value
          if(chunk.stream!=='stdout'||typeof chunk.text!=='string'||chunk.text.length===0||chunk.text.length>512-n)return null
          for(let i=0;i<chunk.text.length;i++){const c=chunk.text.charCodeAt(i);if(c>127)return null;bytes[n++]=c}
        }
        return null
      }
      const safe=await Promise.race([pump(),stopped])
      if(!active||safe===null)return null
      active=false;return safe
    }catch{return null}finally{cancel();try{clock?.cancel()}catch{/* never grants */}bytes.fill(0)}
  })()
  return Object.freeze({result,cancel})
}
