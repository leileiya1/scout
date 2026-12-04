import {request,accept} from '../../core/m2/wire'
import {prepareFixtureProbe} from '../../core/m2/ssh'
const id=Bun.env.M2_FIXTURE_ID ?? '0123456789abcdef0123456789abcdef'
const expected='{"protocol_version":"1","request_id":"'+id+'","action_id":"gateway.protocol.check","status":"success","data":{"ready":true}}\n'
const enc=new TextEncoder()
const mode=Bun.argv[2]
if(mode==='plan')process.stdout.write(JSON.stringify(prepareFixtureProbe()))
else if(mode==='request')process.stdout.write(request(id))
else if(mode==='expected')process.stdout.write(expected)
else if(mode==='verify'){
 const raw=new Uint8Array(await Bun.stdin.arrayBuffer())
 if(accept(id,0,raw,0)?.ready!==true)throw Error('response rejected')
 console.log('PASS TypeScript accepted actual correlated SSH response')
}else{
 for(const bad of [expected+expected,expected.trimEnd(),expected.replace(id,'f'.repeat(32)),
   expected.replace('true','false'),expected.replace('"ready":','"ready":true,"ready":'),expected+'x'.repeat(513)]){
  if(accept(id,0,enc.encode(bad),0)!==null)throw Error('unexpected evidence')
 }
 for(const [exit,err] of [[1,0],[0,1]])if(accept(id,exit,enc.encode(expected),err)!==null)throw Error('transport failed open')
 console.log('PASS malformed, mismatched, oversized, duplicate, nonzero exit and stderr frames rejected')
}
