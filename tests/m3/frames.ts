import {prepare,project,type Capability} from '../../core/m3/wire'
const caps:Capability[]=['cpu','memory','disk','load','processes','network','status','logs']
const mode=Bun.argv[2]
if(mode==='plan')console.log(JSON.stringify(caps.map(cap=>({cap,request:JSON.parse(prepare(cap).stdin)}))))
else if(mode==='verify'){
 const rows=JSON.parse(await Bun.stdin.text())
 if(rows.length!==caps.length)throw Error('missing evidence')
 for(const [i,{cap,id,frame}] of rows.entries()){
  const evidence=project(cap,id,0,new TextEncoder().encode(frame),0)
  if(cap!==caps[i]||!evidence)throw Error('invalid evidence')
  console.log('EVIDENCE '+JSON.stringify(evidence))
  console.log('PASS actual VM frame '+cap)
 }
}else{
 const p=prepare('memory'),r=JSON.parse(p.stdin)
 const frame=JSON.stringify({protocol_version:'1',request_id:r.request_id,action_id:r.action_id,
    status:'success',data:{freeMiB:1,totalMiB:2}})+'\n'
 const enc=new TextEncoder()
 if(!p.accept(0,enc.encode(frame),0))throw Error('valid frame refused')
 for(const bad of [frame+frame,frame.replace(r.request_id,'x'),frame.replace('freeMiB','other'),
    frame.replace('1,"total','3,"total'),frame.replace('"freeMiB":1','"freeMiB":1,"freeMiB":1'),
    frame.replace('1,"total','"sensitive","total'),'x'.repeat(1025)]){
   if(p.accept(0,enc.encode(bad),0))throw Error('bad evidence accepted')
 }
 if(p.accept(1,enc.encode(frame),0)||p.accept(0,enc.encode(frame),1))throw Error('untrusted transport')
 console.log('PASS client correlation, canonical syntax, range, size, exit and stderr')
}
