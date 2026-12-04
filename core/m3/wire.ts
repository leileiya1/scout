// Local lab capability catalog only. No process, filesystem, network, target or path input.
const catalog = {
  cpu:['system.cpu.snapshot',['idleTicks','logicalCpus','systemTicks','userTicks']],
  memory:['system.memory.snapshot',['freeMiB','totalMiB']],
  disk:['system.disk.snapshot',['availableMiB','totalMiB']],
  load:['system.load.snapshot',['fifteenMilli','fiveMilli','oneMilli']],
  processes:['process.list.safe',['unitProcessCount']],
  network:['network.connections.summary',['tcpInUse','udpInUse']],
  status:['service.status',['activeState']],
  logs:['service.logs.filtered',['error','info','warn']],
} as const
export type Capability = keyof typeof catalog
export function prepare(capability: Capability) {
  if (!Object.hasOwn(catalog,capability)) throw Error('UNKNOWN_CAPABILITY')
  const [action, keys]=catalog[capability],id=crypto.randomUUID().replaceAll('-','')
  const stdin=JSON.stringify({protocol_version:'1',request_id:id,target_id:'fixture-m3',
    service_id:'fixture-service',action_id:action,params:{},deadline_ms:5000,max_output_bytes:1024})
  return Object.freeze({stdin, accept:(code:number, bytes:Uint8Array, stderrBytes:number)=>
    project(capability,id,code,bytes,stderrBytes)})
}
// Accept only the Go encoder's canonical frame. Reconstruct from allowlisted numbers;
// rejecting duplicates/unknown keys and arbitrary strings rather than redacting in-place.
export function project(cap:Capability,id:string,code:number,bytes:Uint8Array,stderrBytes:number) {
  if(!Object.hasOwn(catalog,cap)||id.length!==32||/[^a-f0-9]/.test(id)||code!==0||stderrBytes!==0||bytes.length>1024)return null
  const [action,keys]=catalog[cap]
  try{
    const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
    const r=JSON.parse(raw),data:Record<string,number>=Object.create(null)
    for(const key of keys){
      const n=r.data[key]
      if(!Number.isSafeInteger(n)||n<0)return null
      data[key]=n
    }
    if(cap==='cpu'&&(data.logicalCpus<1||data.logicalCpus>1048576))return null
    if(cap==='memory'&&(data.totalMiB<1||data.freeMiB>data.totalMiB))return null
    if(cap==='disk'&&(data.totalMiB<1||data.availableMiB>data.totalMiB))return null
    if(cap==='status'&&data.activeState>5)return null
    if(cap==='logs'&&data.error+data.warn+data.info>32)return null
    if(raw!==JSON.stringify({protocol_version:'1',request_id:id,action_id:action,status:'success',data})+'\n')return null
    return Object.freeze({capability:cap,classification:cap==='logs'?'D2':'D1',data:Object.freeze(data)})
  }catch{return null}
}
