// Offline, unregistered host-side codec. Never accepts an SSH address, argv or raw path.
const action = 'gateway.protocol.check'
const validId = (id: unknown): id is string =>
  typeof id === 'string' && id.length === 32 && !/[^0-9a-f]/.test(id)
export function request(id: string): string {
  if (!validId(id)) throw new Error('INVALID_REQUEST')
  return JSON.stringify({protocol_version:'1',request_id:id,target_id:'fixture-m2',
    service_id:'fixture-gateway',action_id:action,params:{},deadline_ms:5000,max_output_bytes:512})
}
// This action has exactly one canonical success frame. Reject malformed UTF-8,
// duplicate keys, extra frames, excess bytes, untrusted stderr and uncorrelated replies.
export function accept(id: string, exit: number, stdout: Uint8Array, stderrBytes: number) {
  if (!validId(id) || exit !== 0 || stderrBytes !== 0 || stdout.length > 512) return null
  const frame = new TextEncoder().encode(JSON.stringify({protocol_version:'1',request_id:id,
    action_id:action,status:'success',data:{ready:true}})+'\n')
  return stdout.length===frame.length && frame.every((v,i)=>v===stdout[i])
    ? Object.freeze({ready:true}) : null
}
