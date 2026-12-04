// Boundary: decoded data only; no string is ever interpreted as code or a path.
const codes = ['OK','INVALID_REQUEST','CONFIG_DENIED','TARGET_DENIED','SERVICE_DENIED',
  'HOST_STOPPED','APPROVAL_NOT_ACTIVE','IDENTITY_DENIED','UNKNOWN_ACTION','CAPABILITY_DENIED','RISK_DENIED','APPROVAL_REQUIRED',
  'RESOURCE_LIMIT','INACTIVE','AUDIT_UNAVAILABLE','TIMEOUT','BUSY','DATA_BLOCKED','INTERNAL_ERROR'] as const
export type Code=typeof codes[number]
const failures=new WeakMap<object,Code>()
export function refuse(code:Exclude<Code,'OK'>):never {
  const failure=new Error('refused')
  failures.set(failure,codes.includes(code)?code:'INTERNAL_ERROR')
  throw failure
}
export function reason(error:unknown):Exclude<Code,'OK'> {
  // No instanceof, property access, or coercion of an untrusted exception.
  const known=typeof error==='object' && error!==null?failures.get(error):undefined
  return known && known!=='OK'?known:'INTERNAL_ERROR'
}
export function record(input:unknown, keys:readonly string[], code:Exclude<Code,'OK'>='INVALID_REQUEST'):Record<string,unknown> {
  if(input===null || typeof input!=='object') return refuse(code)
  const proto=Object.getPrototypeOf(input)
  if(proto!==Object.prototype && proto!==null) return refuse(code)
  const own=Reflect.ownKeys(input)
  if(own.length!==keys.length) return refuse(code)
  const out:Record<string,unknown>=Object.create(null)
  for(const key of keys){
    const d=Object.getOwnPropertyDescriptor(input,key)
    if(!d || !('value' in d) || !d.enumerable) return refuse(code)
    out[key]=d.value
  }
  return out
}
export function integer(v:unknown,min:number,max:number,code:Exclude<Code,'OK'>='INVALID_REQUEST'):number {
  if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max) return refuse(code)
  return v
}
