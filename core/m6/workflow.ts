import {analyze,plan,project,scope,target,service,type Evidence} from './policy'
type Phase='IDLE'|'INITIALIZING'|'TARGET_VALIDATION'|'DISCOVERING'|'COLLECTING'|'WAITING_APPROVAL'|
  'ANALYZING'|'VERIFYING'|'REPORTING'|'COMPLETED'|'CANCELLED'|'FAILED'
type Terminal='COMPLETED'|'CANCELLED'|'FAILED'
export type Host={now:()=>number;after:(ms:number,callback:()=>void)=>{cancel:()=>void};changed:()=>void}
const next:Record<Phase,readonly Phase[]>={
  IDLE:['INITIALIZING'],INITIALIZING:['TARGET_VALIDATION'],TARGET_VALIDATION:['DISCOVERING'],
  DISCOVERING:['COLLECTING'],COLLECTING:['WAITING_APPROVAL','ANALYZING'],WAITING_APPROVAL:['ANALYZING'],
  ANALYZING:['VERIFYING'],VERIFYING:['REPORTING'],REPORTING:['COMPLETED'],COMPLETED:[],CANCELLED:[],FAILED:[]}
const terminal=(s:Phase):s is Terminal=>s==='FAILED'||s==='CANCELLED'||s==='COMPLETED'
type Review=Readonly<{run:number;target:string;service:string;action:'service.logs.filtered';lines:10;
  risk:2;durationMs:3000;maxBytes:256;expires:number;binding:string}>
type Archive=Readonly<{run:number;phase:Terminal;count:number;report:string}>
const wait=1200
export function createWorkflow(host:Host, samples:readonly unknown[]=[{cpuCount:1},{cpuCount:4}]){
  let phase:Phase='IDLE',run=0,killed=false,dispatched=0,startAt=0,last=0,serial=0,reviewMode=false
  let timer:{cancel:()=>void}|null=null, pending:Review|null=null,registry:ReturnType<typeof scope>|null=null
  let evidence:Evidence[]=[],finding:ReturnType<typeof analyze>|null=null,report='',events:string[]=[]
  let recent='NONE'
  const history:Archive[]=[]
  function redraw(){try{host.changed()}catch{/* display is never a grant */}}
  function clock(){
    const t=host.now()
    if(!Number.isSafeInteger(t)||t<last)throw Error('CLOCK_INVALID')
    return last=t
  }
  function move(p:Phase){
    if(!next[phase].includes(p))throw Error('INVALID_TRANSITION')
    phase=p;events.push(p)
  }
  function disarm(){
    serial++;const old=timer;timer=null
    if(old)try{old.cancel()}catch{recent='TIMER_CANCEL_ERROR';killed=true}
  }
  function finish(p:Terminal,why:string){
    if(phase==='IDLE'||terminal(phase))return false
    if(p==='COMPLETED')move(p);else {phase=p;events.push(p)}
    pending=null;disarm();registry=null
    if(p!=='COMPLETED'){finding=null;report='';recent=why}
    history.push(Object.freeze({run,phase:p,count:evidence.length,report:report||why}))
    redraw();return true
  }
  function schedule(ms:number,fn:()=>void){
    const stamp=++serial,id=run
    timer=host.after(ms,()=>{
      if(stamp!==serial||id!==run||terminal(phase)||killed)return
      ++serial;timer=null // consume before execution; a duplicate wake is inert
      try{if(clock()-startAt>=180000){finish('FAILED','TASK_TIMEOUT');return}
        fn()
      }catch{if(id===run&&!terminal(phase))finish('FAILED','DATA_OR_POLICY_DENIED')}
      redraw()
    })
  }
  function summarize(){
    move('ANALYZING');const f=analyze(run,evidence);move('VERIFYING')
    if([...f.supporting,...f.contradicting].some(id=>!evidence.some(e=>e.id===id)))throw Error('UNBOUND')
    finding=f;move('REPORTING')
    report='R'+run+' | 合成实验 | '+f.title+' '+f.verdict+'；支持：'+(f.supporting.join(',')||'无')+
      '；反证：'+(f.contradicting.join(',')||'无')+'。'+f.limitation+' 未读取日志或源码。'
    finish('COMPLETED','OK')
  }
  function sample(window:1|2){
    if(phase!=='COLLECTING'||!registry||window!==evidence.length+1||dispatched>=2)throw Error('DENIED')
    const p=plan('cpu',registry)
    if(p.risk!==1)throw Error('DENIED')
    const id=run,due=last+p.timeoutMs;events.push('ADMIT_CPU_'+window);dispatched++
    const value=project(run,window,samples[window-1])
    const at=clock()
    if(run!==id||phase!=='COLLECTING'||killed)return // cancelled or superseded during projection
    if(at>=due||at-startAt>=180000)throw Error('TIMEOUT')
    evidence.push(value)
    if(window===1)schedule(wait,()=>sample(2))
    else if(!reviewMode)summarize()
    else{
      const q=plan('logs',registry)
      if(q.risk!==2)throw Error('DENIED')
      move('WAITING_APPROVAL')
      pending=Object.freeze({run,target,service,action:'service.logs.filtered',lines:10,risk:2,
        durationMs:3000,maxBytes:256,expires:last+30000,binding:q.binding})
      schedule(30000,()=>{recent='APPROVAL_EXPIRED';events.push(recent);pending=null;summarize()})
    }
  }
  function start(mode:'baseline'|'review'){
    if(killed||run>=16||(!terminal(phase)&&phase!=='IDLE')||(mode!=='baseline'&&mode!=='review'))return false
    run++;phase='IDLE';events=[];evidence=[];pending=null;report='';finding=null;dispatched=0;reviewMode=mode==='review'
    try{
      move('INITIALIZING');startAt=clock();move('TARGET_VALIDATION');registry=scope()
      move('DISCOVERING');plan('cpu',registry);move('COLLECTING');schedule(wait,()=>sample(1));redraw();return true
    }catch{finish('FAILED','INIT_DENIED');return false}
  }
  function decline(card:Review|null){
    if(!card||card!==pending||card.run!==run||phase!=='WAITING_APPROVAL'||!registry||killed)return false
    try{
      if(plan('logs',registry).binding!==card.binding)throw Error('BINDING')
      const at=clock()
      if(at-startAt>=180000){finish('FAILED','TASK_TIMEOUT');return false}
      disarm();pending=null
      if(killed){finish('FAILED','TIMER_CANCEL_ERROR');return false}
      recent=at>=card.expires?'APPROVAL_EXPIRED':'APPROVAL_DECLINED'
      events.push(recent);summarize();return true
    }catch{finish('FAILED','REVIEW_DENIED');return false}
  }
  function cancel(id:number){return id===run&&finish('CANCELLED','USER_CANCELLED')}
  function kill(){killed=true;recent='KILL_SWITCH';finish('CANCELLED','KILL_SWITCH');redraw()}
  function deny(code:'REQUEST_DENIED'|'ORIGIN_DENIED'|'START_DENIED'){
    if(code==='REQUEST_DENIED'||code==='ORIGIN_DENIED'||code==='START_DENIED')recent=code
  }
  // A refused host timer may not fire. Reconcile on the next command; never resume old work.
  function reconcile(){
    if(phase==='IDLE'||terminal(phase))return
    try{
      const at=clock()
      if(at-startAt>=180000)finish('FAILED','TASK_TIMEOUT')
      else if(pending&&at>=pending.expires)decline(pending)
    }catch{finish('FAILED','CLOCK_INVALID')}
  }
  function snapshot(){
    return Object.freeze({phase,run,killed,pending,dispatched,evidence:Object.freeze([...evidence]),finding,
      history:Object.freeze([...history]),events:Object.freeze([...events]),report,recent})
  }
  return Object.freeze({start,decline,cancel,kill,deny,reconcile,snapshot})
}
export type Board=ReturnType<typeof createWorkflow>
export type View=ReturnType<Board['snapshot']>
