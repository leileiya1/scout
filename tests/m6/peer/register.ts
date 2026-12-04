// Development-only second plugin: physically opens a same-named pane under a different owner.
import type {Register} from 'claude-code'
export const register:Register=on=>{
 on('session.start',async($,e,next)=>{
   await $.command.register({name:'aiops-peer',description:'Isolated pane ownership witness'})
   return next(e)
 })
 on('command.run',{command:'aiops-peer'},async $=>{
   await $.ui.open({id:'aiops-m6',title:'Peer proof',focus:true,closeOnEscape:true});return {}
 })
 on('ui.render',{component:'Pane'},($,e,next)=>{
   if(e.requestId!=='aiops-m6')return next(e)
   return $.ui.resolve(e).Text({children:['PEER-ONLY '+e.props.placement]})
 })
}
