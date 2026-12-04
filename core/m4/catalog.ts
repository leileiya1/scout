// The only adapters are immutable data, NOT classes, callbacks or modules loaded from a project.
export type Family='jvm'|'go'|'python'|'node'|'dotnet'
function descriptor(family:Family, tag:number, name:string, versions:string[], keys:string[]){
  return Object.freeze({
    adapter_id:'builtin.'+family,adapter_version:'1.0.0',runtime_family:family,tag,
    runtime_names:Object.freeze([name]),supported_versions:Object.freeze(versions),
    required_capabilities:Object.freeze(['runtime.inspect']),provided_capabilities:Object.freeze([family+'.passive']),
    required_actions:Object.freeze(['runtime.inspect']),risk_level:1,possible_side_effects:'bounded local snapshot read',
    max_duration_ms:5000,max_output_bytes:1024,supported_evidence_types:Object.freeze(['runtime.passive.v1']),
    source_mapping_support:false,security_review_status:'builtin-lab-only; human release review pending',
    // Keys are sorted, as in the Go wire encoder. No free-form string metric or arbitrary series name.
    metrics:Object.freeze(keys),
  })
}
export const adapters=Object.freeze([
  descriptor('jvm',1,'hotspot',['17','21','25'],['heapUsedBytes','liveThreads']),
  descriptor('go',2,'go',['1.22','1.23','1.24','1.25','1.26','1.27'],['goroutines','heapAllocBytes']),
  descriptor('python',3,'cpython',['3.11','3.12','3.13','3.14'],['allocatedBlocks','liveThreads']),
  descriptor('node',4,'nodejs',['20','22','24'],['heapUsedBytes','rssBytes']),
  descriptor('dotnet',5,'coreclr',['8','9','10'],['gcHeapBytes','threadPoolThreads']),
])
export function detect(tag:number,major:number,minor:number){
  return adapters.find(a=>a.tag===tag && a.supported_versions.includes(
    a.runtime_family==='go'||a.runtime_family==='python'?major+'.'+minor:String(major)))
}
