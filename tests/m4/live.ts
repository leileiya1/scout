// Developer harness only. Keep the actual plan and its monotonic deadline alive across transport.
import {openLab} from '../../core/m4/session'
import {performance} from 'node:perf_hooks'
const config={target:'fixture-m3',service:'fixture-service',environment:'production',allowed:['runtime.inspect','cpu'],peer:['cpu','runtime.inspect']}
const session=openLab(config,()=>Math.floor(performance.now()))
function invoke(k:string,cap:string){
  const p=session.client.propose({capability:cap})
  if((p.registry==='m3-local')!==(k==='fallback'))throw Error('dispatch registry mismatch')
  const r=Bun.spawnSync(['limactl','shell','m4lab','--','sudo','-n','systemd-run','--quiet','--pipe','--wait','--collect',
    '-p','PrivateNetwork=yes','-p','MemoryMax=192M','-p','TasksMax=64','/usr/bin/python3','/opt/m4-lab/guest.py',k],
    {stdin:new TextEncoder().encode(p.stdin),stdout:'pipe',stderr:'pipe',maxBuffer:4096,timeout:5000})
  const e=p.accept(r.exitCode,r.stdout,r.stderr.length)
  if(!e)throw Error('no valid evidence: '+k+' exit='+r.exitCode)
  return e
}
for(const k of ['jvm','go','python','node','dotnet']){
 const e=invoke(k,k+'.passive')
 if(!('adapter' in e)||e.adapter!=='builtin.'+k)throw Error('wrong adapter')
 console.log('PASS '+k+' '+(['go','python'].includes(k)?'VM self-export':'contract fixture')+' '+JSON.stringify(e))
}
const u=invoke('other','runtime.inspect')
if(!('fallback' in u)||JSON.stringify(u.fallback)!=='["cpu"]')throw Error('incorrect fallback offer')
const e=invoke('fallback','cpu')
if(!('capability' in e)||e.capability!=='cpu')throw Error('incorrect M3 evidence')
console.log('PASS unknown runtime -> independently authorized M3 CPU '+JSON.stringify(e))
