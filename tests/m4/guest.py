"""Disposable VM administrator fixture. Never deployed with the collector."""
import json
import os
from pathlib import Path
import selectors
import subprocess as sp
import sys
import time

if not (os.getuid()==0 and Path('/run/aiops-m4-disposable').is_file() and
        os.readlink('/proc/1/ns/net')!=os.readlink('/proc/self/ns/net') and os.listdir('/sys/class/net')==['lo']):
    raise RuntimeError('not the private M4 fixture')
os.umask(0o077)
base=Path('/opt/m4-lab')
bin=Path('/usr/local/libexec/m4-lab')
snap=Path('/etc/aiops-m4/runtime.snapshot')
case=sys.argv[1]
if case=='setup':
    if bin.exists() or snap.parent.exists():raise RuntimeError('not fresh')
    for p in [bin,snap.parent,Path('/etc/aiops-m3')]:
        p.mkdir(parents=True);p.chmod(0o755)
    # install -D may have to make libexec in a minimal image; ensure traversal.
    bin.parent.chmod(0o755)
    for f in ['inspector','linux','go-export','emit-python.py']:
        sp.run(['install','-m','0555',base/f,bin/f],check=True)
    sp.run(['groupadd','-g','24042','aiops_ro'],check=True)
    sp.run(['useradd','-M','-s','/usr/sbin/nologin','-g','24042','-u','24042','aiops_ro'],check=True)
    slot=Path('/etc/aiops-m3/slot');slot.touch();slot.chmod(0o444)
    sys.exit(0)

fixtures={
 'jvm':('hotspot','21.0.1',{'heapUsedBytes':2048,'liveThreads':6}),
 'go':('go','1.25.1',{'goroutines':2,'heapAllocBytes':1024}),
 'python':('cpython','3.12.2',{'allocatedBlocks':22,'liveThreads':1}),
 'node':('nodejs','22.1.0',{'heapUsedBytes':16384,'rssBytes':65536}),
 'dotnet':('coreclr','8.0.7',{'gcHeapBytes':1024,'threadPoolThreads':2}),
 'other':('native','1.0.0',{}),
}
def source(k,live=False):
    name,v,m=fixtures[k]
    p=dict(runtime=name,version=v,metrics=m)
    if live and k in ('go','python'):
        args=[bin/'go-export'] if k=='go' else ['/usr/bin/python3','-I','-S',bin/'emit-python.py']
        p=json.loads(sp.check_output(args,env={},user=24043,group=24043,extra_groups=[],timeout=2,cwd='/'))
    return {**p,'schema':'passive.v1','target':'fixture-m3','service':'fixture-service','at':int(time.time())}
def write(p):
    if snap.is_symlink(): snap.unlink()
    snap.write_bytes(p if isinstance(p,bytes) else json.dumps(p).encode())
    snap.chmod(0o444)
def run(req,exe='inspector',uid=24042):
    data=req if isinstance(req,bytes) else json.dumps(req).encode()
    with sp.Popen([bin/exe],stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.PIPE,user=uid,group=uid,extra_groups=[],
                  env={},cwd='/') as p:
        try:
            try:p.stdin.write(data);p.stdin.close()
            except BrokenPipeError:pass
            with selectors.DefaultSelector() as sel:
                buffers=[bytearray(),bytearray()];caps=(1024,48);deadline=time.monotonic()+5.5
                for i,stream in enumerate((p.stdout,p.stderr)):sel.register(stream,selectors.EVENT_READ,i)
                while sel.get_map():
                    left=deadline-time.monotonic()
                    if left<=0:raise TimeoutError('collector')
                    for key,_ in sel.select(left):
                        i=key.data;b=os.read(key.fd,caps[i]+1-len(buffers[i]))
                        if b:buffers[i].extend(b)
                        else:sel.unregister(key.fd)
                        if len(buffers[i])>caps[i]:raise ValueError('output exceeded budget')
                return p.wait(timeout=max(.01,deadline-time.monotonic())),bytes(buffers[0]),bytes(buffers[1])
        finally:
            if p.poll() is None:p.kill();p.wait()

if case=='matrix':
    r=dict(protocol_version='1',request_id='0123456789abcdef'*2,target_id='fixture-m3',service_id='fixture-service',
           action_id='runtime.inspect',params={},deadline_ms=5000,max_output_bytes=1024)
    def deny(label,reason,req=r,uid=24042):
        rc,o,e=run(req,uid=uid)
        if not(rc!=0 and not o and e==reason.encode()+b'\n'):raise RuntimeError(label)
        print('PASS '+label,flush=True)
    for k in ['jvm','go','python','node','dotnet']:
        p=source(k);write({**p,'metrics':{**p['metrics'],'source':'PRIVATE_MARKER'}});deny(k+' unknown metric blocked','DATA_BLOCKED')
        write({**p,'service':'other'});deny(k+' changed source binding','IDENTITY_DENIED')
        write({**p,'at':int(time.time())-30});deny(k+' expired snapshot','STALE_SNAPSHOT')
        write({**p,'version':'1../PRIVATE_MARKER'});deny(k+' invalid version','DATA_BLOCKED')
        write({**p,'metrics':dict.fromkeys(p['metrics'],2**53)});deny(k+' numeric overflow','DATA_BLOCKED')
        write(p);deny(k+' params cannot enable execution','INVALID_PARAMS',{**r,'params':{'approved':True}})
        deny(k+' active action refused','UNKNOWN_ACTION',{**r,'action_id':'runtime.'+k+'.profile'})
        deny(k+' tiny output bound','OUTPUT_LIMIT',{**r,'max_output_bytes':1})
        write({**p,'version':'99.0.0'})
        rc,o,e=run(r)
        if rc or e or json.loads(o)['data']!={'supported':0}:raise RuntimeError('version fallback')
        print('PASS '+k+' unsupported version: no metric returned')
    write(b'x'*2049);deny('oversized snapshot','DATA_BLOCKED')
    p=source('jvm');write(json.dumps(p).replace('"schema":','"schema":"x","schema":').encode());deny('duplicate key','DATA_BLOCKED')
    write(p);snap.chmod(0o666);deny('writable snapshot','IDENTITY_DENIED')
    write(p);os.chown(snap,24042,24042);deny('snapshot not admin owned','IDENTITY_DENIED');os.chown(snap,0,0)
    snap.unlink();snap.symlink_to('/dev/null');deny('symlink refused','SNAPSHOT_UNAVAILABLE');snap.unlink()
    deny('missing source is not unknown runtime','SNAPSHOT_UNAVAILABLE')
    deny('root denied','IDENTITY_DENIED',uid=0)
    sys.exit(0)
if case not in {*fixtures,'fallback'}:sys.exit(2)
if case!='fallback':write(source(case,live=True))
rc,o,e=run(sys.stdin.buffer.read(4097),exe='linux' if case=='fallback' else 'inspector')
sys.stdout.buffer.write(o);sys.stderr.buffer.write(e);sys.exit(rc)
