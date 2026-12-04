import type {Register} from 'claude-code'
import {createWorkflow,type Board,type Host} from '../core/m6/workflow'
import {lines,tabs,type Tab} from '../core/m6/display'

export const register:Register=on=>{
  let board:Board|undefined,tab:Tab='Overview'
  const get=(host:Host)=>board??=createWorkflow(host)
  const text=(s:string)=>({text:s,isTextDisplayOnly:true as const})
  on('session.start',async($,e,next)=>{
    await $.command.register({name:'aiops-m6',description:'本地合成诊断：打开面板，或 run / review / status / cancel / skip / kill / report'})
    return next(e)
  })
  on('session.end',(_$,e,next)=>{board?.kill();return next(e)})
  on('command.run',{command:'aiops-m6'},async($,e)=>{
    if(e.origin.kind!=='composer'){board?.deny('ORIGIN_DENIED');return text('ORIGIN_DENIED')}
    const b=get({now:()=>Date.now(),after:(ms,cb)=>$.clock.after(ms,cb),changed:()=>{$.ui.invalidate('ui.render')}})
    // No reconciliation may complete an in-flight run once its stop event has been received.
    if(e.args==='cancel')return text(b.cancel(b.snapshot().run)?'CANCELLED':'NO_ACTIVE_TASK')
    if(e.args==='kill'){b.kill();return text('KILL_SWITCH')}
    b.reconcile();const v=b.snapshot()
    switch(e.args){
      case '':
        if(e.presentation.isFullscreen&&e.presentation.columns>=100){
          try{if((await $.ui.open({id:'aiops-m6',title:'AI Ops · 诊断',focus:true,closeOnEscape:true})).isPlaced)return {}}catch{/* display only */}
        }
        return text('M6-CLI '+tab+'\n'+lines(tab,v).join('\n')+'\n/aiops-m6 run | review | status | cancel | skip | kill | report | <Tab>')
      case 'run':case 'review':
        if(b.start(e.args==='run'?'baseline':'review'))return text('STARTED · 两次合成采样')
        b.deny('START_DENIED');return text('START_DENIED')
      case 'status':return text('M6 '+v.phase+' · R'+v.run+' · samples='+v.dispatched+' · kill='+v.killed)
      case 'skip':return text(b.decline(v.pending)?'NOT_APPROVED':'NO_PENDING_REVIEW')
      case 'report':return text(v.report||'NO_VERIFIED_REPORT')
      default:{
        const named=tabs.find(t=>t===e.args)
        if(named)return text(lines(named,v).join('\n'))
        b.deny('REQUEST_DENIED');return text('REQUEST_DENIED')
      }
    }
  }).catch(()=>text('M6_UNAVAILABLE'))
  on('ui.render',{component:'Pane'},($,e,next)=>{
    // Pane hooks default-match their owner. In 2.1.335 test kit the optional plugin field is absent.
    if((e.plugin!==undefined&&e.plugin!=='aiops-m6')||e.requestId!=='aiops-m6')return next(e)
    const redraw=()=>{$.ui.invalidate('ui.render')}
    const b=get({now:()=>Date.now(),after:(ms,cb)=>$.clock.after(ms,cb),changed:redraw})
    const v=b.snapshot(),{Box,Text,Button}=$.ui.resolve(e)
    const row=(a:readonly Tab[])=>Box({flexDirection:'row',columnGap:1,children:a.map(t=>Button({
      key:'tab-'+t,label:t,plain:true,dimColor:t!==tab,onPress:()=>{tab=t;redraw()}}))})
    const content=lines(tab,v).map(s=>Text({children:[s]}))
    // Capture the run/review from this draw. A stale callback cannot affect its successor.
    if(tab==='Diagnosis'&&!['IDLE','COMPLETED','FAILED','CANCELLED'].includes(v.phase))
      content.push(Button({key:'cancel',label:'取消此任务',onPress:()=>{b.cancel(v.run)}}))
    if(tab==='Approvals'&&v.pending)
      content.push(Button({key:'decline',label:'拒绝并仅使用已有证据',onPress:()=>{b.decline(v.pending)}}))
    if(tab==='Security'&&!v.killed)
      content.push(Button({key:'kill',label:'停止本模块全部任务',onPress:()=>{b.kill()}}))
    return Box({flexDirection:'column',children:[
      Text({children:['M6-LAB '+e.props.placement+' | '+tab+' | '+v.phase]}),
      row(tabs.slice(0,3)),row(tabs.slice(3,6)),row(tabs.slice(6)),...content,
      Text({dimColor:true,children:['/aiops-m6 run 或 review 启动 · Esc 仅收起面板']})]})
  })
}
