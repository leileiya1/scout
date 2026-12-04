import { createOfflineSession } from '../../core/m1/session'
export const cpu = {target:'fixture-a',service:'fixture-api',capability:'cpu',action:'system.cpu.snapshot',params:{seconds:2},timeoutMs:1000,maxBytes:2048}
export const logs = {...cpu,capability:'logs',action:'service.logs.filtered',params:{lines:10}}
export function config(env='production') {
  return {version:1,project:'fixture-project',target:{id:'fixture-a',environment:env,enabled:true,
    project:'fixture-project',service:'fixture-api',fingerprint:'fixture-pin-a',capabilities:['cpu','logs','profile','metadata']},
    peer:{target:'fixture-a',environment:env,fingerprint:'fixture-pin-a',version:1,
      actions:['system.cpu.snapshot','service.logs.filtered','runtime.profile.fixture','project.metadata']}}
}
export const offline = (c:unknown,h:Parameters<typeof createOfflineSession>[1]={}) =>
  createOfflineSession(c,{now:()=>100,...h})
export const session = () => offline(config())
