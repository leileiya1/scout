// Fixed lab transport descriptor only; no process API, no input host/path/argv,
// no registration as a tool. The caller owns cancellation, byte cap and stderr disposal.
import {request} from './wire'
const options=['Port=22022','BatchMode=yes','IdentitiesOnly=yes','IdentityAgent=none',
  'StrictHostKeyChecking=yes','UserKnownHostsFile=/run/aiops-m2/known',
  'GlobalKnownHostsFile=/dev/null','UpdateHostKeys=no','VerifyHostKeyDNS=no',
  'ControlMaster=no','ClearAllForwardings=yes','ForwardAgent=no','ForwardX11=no',
  'ConnectionAttempts=1','ConnectTimeout=2','PasswordAuthentication=no',
  'KbdInteractiveAuthentication=no','PreferredAuthentications=publickey'] as const
export function prepareFixtureProbe() {
  const id=crypto.randomUUID().replaceAll('-','')
  const argv=Object.freeze(['-F','/dev/null','-i','/run/aiops-m2/client',
    ...options.flatMap(value=>['-o',value]),'-T','aiops_ro@127.0.0.1'])
  return Object.freeze({id, executable:'/usr/bin/ssh',argv,stdin:request(id)})
}
