import {expect,test} from 'bun:test'
import {receive} from '../../core/m2/receive'
const id='a'.repeat(32),out=JSON.stringify({protocol_version:'1',request_id:id,action_id:'gateway.protocol.check',status:'success',data:{ready:true}})+'\n'
const end={done:true,value:{code:0,signal:null}}
function fixture(parts:any[],times:number[]=[0]){
 let reads=0,stops=0,remove=0,fire=()=>{}
 const s=receive(id,{next(){reads++;const v=parts.shift();return v===undefined?new Promise(()=>{}):Promise.resolve(v)}},()=>{stops++},(_,cb)=>{fire=cb;return {cancel(){remove++}}},()=>times.length>1?times.shift()!:times[0])
 return {s,fire:()=>fire(),counts:()=>[reads,stops,remove]}
}
const o=(text:string)=>({done:false,value:{stream:'stdout',text}})
test('accept only complete canonical success from bounded single-character chunks',async()=>{
 const f=fixture([...out].map(o).concat([end] as any));expect(await f.s.result).toEqual({ready:true});expect(f.counts()).toEqual([out.length+1,0,1])
})
test('stdout over limit in a single or multiple chunks, stderr, unicode, wrong completion, id or junk stop immediately',async()=>{
 for(const parts of [[o('x'.repeat(513))],[o('x'.repeat(512)),o('x')],[{value:{stream:'stderr',text:'x'}}],[o('高')],[o('')],[o(out),{done:true,value:{code:0,signal:'TERM'}}],[o(out.replace(id,'b'.repeat(32))),end]]){
 const f=fixture([...parts,end]);expect(await f.s.result).toBeNull();expect(f.counts()).toEqual([parts.length,1,1])
 }
})
test('timeout or cancel during a pending read returns without a late grant',async()=>{
 for(const manual of [true,false]){const f=fixture([]);manual?f.s.cancel():f.fire();expect(await f.s.result).toBeNull();f.fire();expect(f.counts()).toEqual([1,1,1])}
 const f=fixture([o(out),end],[0,5000]);expect(await f.s.result).toBeNull();expect(f.counts()).toEqual([1,1,1])
})
