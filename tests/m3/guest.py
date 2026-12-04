"""Administrator fixture in a disposable offline VM only. Collector runs as uid/gid 24042."""
import contextlib, secrets, hashlib
import json
import os
from pathlib import Path
import selectors
import socket
import subprocess as sp
import tempfile
import time

if not (os.getuid()==0 and Path('/run/aiops-m3-disposable').is_file() and
        os.readlink('/proc/1/ns/net')!=os.readlink('/proc/self/ns/net') and os.listdir('/sys/class/net')==['lo']):
    raise RuntimeError('not a disposable private lab')
os.umask(0o077)
def admin(*argv):
    return sp.check_output(argv,timeout=10,text=True).strip()
def check(label,cond):
    if not cond: raise RuntimeError(label)
    print('PASS '+label,flush=True)
base=Path('/opt/m3-lab')
exe='/usr/local/libexec/aiops-collector-m3'
cfg=Path('/etc/aiops-m3');cfg.mkdir(mode=0o755);cfg.chmod(0o755)
if Path(exe).exists(): raise RuntimeError('not fresh')
admin('install','-D','-o','0','-g','0','-m','0555',str(base/'collector'),exe)
admin('groupadd','-g','24042','aiops_ro')
admin('useradd','-M','-s','/usr/sbin/nologin','-u','24042','-g','24042','aiops_ro')
(cfg/'slot').touch();(cfg/'slot').chmod(0o444)
wcmd=['/usr/bin/python3',str(base/'witness.py')]
admin(*wcmd,'provision','m3')
def start_witness():
    proc=sp.Popen([*wcmd,'serve','m3'])
    for _ in range(100):
        if proc.poll() is not None:raise RuntimeError('witness exited')
        if Path('/run/aiops-audit-m3/port').is_socket(): return proc
        time.sleep(.02)
    raise RuntimeError('witness startup')
witness=start_witness()
unit='aiops-m3-fixture.service'
admin('systemd-run','--unit='+unit,'--quiet','-p','DynamicUser=yes','-p','PrivateNetwork=yes',
      '-p','NoNewPrivileges=yes','--setenv=M3_PRIVATE=PRIVATE_ENV_CANARY',
      '/usr/bin/python3','-c','import time;time.sleep(180)','PRIVATE_ARGV_CANARY')
def snapshot(at=None, state=None):
    state=state or admin('systemctl','show','--property=ActiveState','--value',unit)
    f=cfg/'service.snapshot';f.write_text(f'{at if at is not None else int(time.time())} {state}\n');f.chmod(0o444)
def now():return int(time.time())
def grant(r,lines,ttl=20):
    header=['grant-v2',secrets.token_hex(16),'fixture-m3','fixture-service','fixture-m3-pin-v1','service.logs.filtered',r['request_id'],hashlib.sha256(b'{}').hexdigest(),'2',str(r['deadline_ms']),str(r['max_output_bytes']),'fixture-admin',str(now()),str(now()+ttl)]
    return (' '.join(header)+'\n'+lines).encode()

@contextlib.contextmanager
def descriptor(payload,untrusted_owner=False,writable=False):
    if payload is None: yield ();return
    # Anonymous root-owned readonly slice; signal authority out-of-band, never in model inputs.
    with tempfile.NamedTemporaryFile(dir=base,delete=False) as f:
        f.write(payload)
        if untrusted_owner: os.fchown(f.fileno(),24042,24042)
        os.fchmod(f.fileno(),0o400);name=f.name
    fd=os.open(name,os.O_RDWR if writable else os.O_RDONLY);os.unlink(name)
    if fd!=3: raise RuntimeError('unexpected private fixture fd layout')
    try:yield (fd,)
    finally:os.close(fd)

def invoke(req,payload=None,priv=False,**fd_options):
    data=json.dumps(req,separators=(',',':')).encode() if isinstance(req,dict) else req
    with descriptor(payload,**fd_options) as inherited:
        with sp.Popen([exe],stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.PIPE,pass_fds=inherited,
                      user=0 if priv else 24042,group=0 if priv else 24042,extra_groups=[],
                      env={'M3_PRIVATE':'PRIVATE_ENV_CANARY'}) as child:
            try:
                child.stdin.write(data);child.stdin.close()
                with selectors.DefaultSelector() as sel:
                    buffers=[bytearray(),bytearray()];caps=(1024,48);deadline=time.monotonic()+6
                    for i,stream in enumerate((child.stdout,child.stderr)):sel.register(stream,selectors.EVENT_READ,i)
                    while sel.get_map():
                        left=deadline-time.monotonic()
                        if left<=0:raise TimeoutError('collector')
                        for k,_ in sel.select(left):
                            i=k.data;chunk=os.read(k.fd,caps[i]+1-len(buffers[i]))
                            if not chunk:sel.unregister(k.fd)
                            else:buffers[i].extend(chunk)
                            if len(buffers[i])>caps[i]:raise RuntimeError('stream cap')
                    rc=child.wait(timeout=max(.01,deadline-time.monotonic()))
                    return rc,bytes(buffers[0]),bytes(buffers[1])
            finally:
                if child.poll() is None:child.kill();child.wait()
plan=json.loads((base/'plan.json').read_text())
reqs={p['cap']:p['request'] for p in plan}
def denial(label,r,code,payload=None,priv=False,**fd_options):
    rc,out,err=invoke(r,payload,priv,**fd_options)
    check(label,rc!=0 and out==b'' and err==code.encode()+b'\n')
try:
    snapshot()
    rows=[];actual={}
    for cap,r in reqs.items():
        payload=grant(r,f'{now()} warn\n{now()} info\n{now()} warn\n') if cap=='logs' else None
        rc,out,err=invoke(r,payload)
        check(cap+' finite success',rc==0 and not err and len(out)<=1024 and b'PRIVATE_' not in out)
        obj=json.loads(out);actual[cap]=obj['data']
        rows.append(dict(cap=cap,id=r['request_id'],frame=out.decode('ascii')))
    (base/'result').write_text(json.dumps(rows))
    mem=int(Path('/proc/meminfo').read_text().splitlines()[0].split()[1])//1024
    check('memory matches independent MemTotal',actual['memory']['totalMiB']==mem)
    fs=os.statvfs('/');check('disk matches root statvfs',actual['disk']['totalMiB']==fs.f_blocks*fs.f_frsize//1048576)
    check('cpu matches affinity and cumulative ticks',actual['cpu']['logicalCpus']==len(os.sched_getaffinity(0))
          and actual['cpu']['idleTicks']>0)
    check('load matches proc within sampling tolerance',abs(actual['load']['oneMilli']/1000-os.getloadavg()[0])<1)
    check('service ActiveState and mapped process count',actual['status']=={'activeState':1} and
          actual['processes']=={'unitProcessCount':1})
    check('network only numeric counters in private namespace',set(actual['network'])=={'tcpInUse','udpInUse'}
          and all(type(v) is int and v>=0 for v in actual['network'].values()))
    # Positive signal in this private namespace only: no listener on a host interface.
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as u, socket.socket() as t:
        u.bind(('127.0.0.1',0));t.bind(('127.0.0.1',0));t.listen(1)
        rc,buf,err=invoke(reqs['network'])
        check('loopback-only socket count increases without disclosing endpoints',rc==0 and not err and
              json.loads(buf)['data']=={k:v+1 for k,v in actual['network'].items()})
    check('P2 slice yields counts only',actual['logs']=={'info':1,'warn':2,'error':0})
    l=reqs['logs'];c=reqs['cpu']
    # Use the exact same admin bytes across fresh collector processes and a witness restart.
    fresh=dict(l,request_id=secrets.token_hex(16));token=grant(fresh,f'{now()} info\n')
    for label,changed in [('duration',dict(fresh,deadline_ms=fresh['deadline_ms']-1)),
                          ('output budget',dict(fresh,max_output_bytes=fresh['max_output_bytes']-1))]:
        denial('grant binding '+label,changed,'APPROVAL_REQUIRED',token)
    for label,before,after in [('host pin',b'fixture-m3-pin-v1',b'other-pin'),('actor',b'fixture-admin',b'other-actor'),
                              ('risk',b' 2 ',b' 3 '),('params hash',hashlib.sha256(b'{}').hexdigest().encode(),b'0'*64)]:
        denial('grant binding '+label,fresh,'APPROVAL_REQUIRED',token.replace(before,after,1))
    check('same correctly bound grant accepted after rejected mutations',invoke(fresh,token)[0]==0)
    witness.terminate();witness.wait(timeout=3);Path('/run/aiops-audit-m3/port').unlink()
    denial('no durable witness no release',fresh,'AUDIT_UNAVAILABLE',grant(fresh,''))
    witness=start_witness()
    denial('grant replay rejected after independent witness restart',fresh,'APPROVAL_REQUIRED',token)
    # Both launches receive the same approved input. Fixed slot and persistent UNIQUE consume enforce <=1.
    # Independent temporary descriptors must be fd 3 in each isolated admin process.
    race=dict(l,request_id=secrets.token_hex(16));same=grant(race,'')
    def contender():
        try:os._exit(0 if invoke(race,same)[0]==0 else 1)
        except BaseException:os._exit(2)
    contenders=[]
    for _ in range(2):
        pid=os.fork()
        if not pid:contender()
        contenders.append(pid)
    rc=sorted(os.waitstatus_to_exitcode(os.waitpid(pid,0)[1]) for pid in contenders)
    check('two collector processes with one grant exactly one ready',rc==[0,1])
    denial('no grant',l,'APPROVAL_REQUIRED')
    denial('self-authored grant rejected',l,'APPROVAL_REQUIRED',grant(l,''),untrusted_owner=True)
    denial('writable grant fd rejected',l,'APPROVAL_REQUIRED',grant(l,''),writable=True)
    denial('wrong scoped grant',l,'APPROVAL_REQUIRED',grant(l,'').replace(b'fixture-service',b'other-service'))
    denial('expired grant',l,'APPROVAL_REQUIRED',grant(l,'',-1))
    denial('cross-request grant',l,'APPROVAL_REQUIRED',grant(c,''))
    denial('old log window',l,'DATA_BLOCKED',grant(l,f'{now()-70} warn'))
    denial('raw message / synthetic secret never returned',l,'DATA_BLOCKED',grant(l,f'{now()} warn password=PRIVATE_SECRET'))
    denial('log rows bounded',l,'DATA_BLOCKED',grant(l,(f'{now()} info\n')*33))
    denial('log bytes bounded',l,'DATA_BLOCKED',grant(l,'x'*4096))
    denial('wrong target',dict(c,target_id='another'),'TARGET_DENIED')
    denial('wrong service',dict(c,service_id='another'),'SERVICE_DENIED')
    denial('free path rejected',dict(c,params={'path':'/etc/forbidden'}),'INVALID_PARAMS')
    denial('Docker unavailable',dict(c,action_id='docker.status'),'UNSUPPORTED')
    denial('unregistered action',dict(c,action_id='service.restart'),'UNKNOWN_ACTION')
    denial('tiny output budget',dict(c,max_output_bytes=1),'OUTPUT_LIMIT')
    denial('root cannot collect',c,'IDENTITY_DENIED',priv=True)
    # Check the M3 process itself after its admission lock is held (not just the M2 binary).
    with sp.Popen([exe],stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.PIPE,user=24042,group=24042,
                  extra_groups=[],env={}) as held:
        try:
            ino=str((cfg/'slot').stat().st_ino)
            for _ in range(100):
                locks=[line.split() for line in Path('/proc/locks').read_text().splitlines()]
                if any(len(x)>5 and x[1:5]==['FLOCK','ADVISORY','WRITE',str(held.pid)] and
                       x[5].rsplit(':',1)[-1]==ino for x in locks):break
                time.sleep(.02)
            else:raise RuntimeError('no admission lock')
            states=list((Path('/proc')/str(held.pid)/'task').glob('*/status'))
            check('all M3 task samples set NoNewPrivs',bool(states) and all('NoNewPrivs:\t1' in
                  f.read_text().splitlines() for f in states))
            denial('parallel collection refused',c,'RESOURCE_LIMIT')
            check('incomplete input exits within hard deadline',held.wait(timeout=6)==124)
        finally:
            if held.poll() is None:held.kill()
    denial('zero requested deadline denied',dict(c,deadline_ms=0),'RESOURCE_LIMIT')
    snapshot(now()-40);denial('stale status not interpreted as healthy',reqs['status'],'UNSUPPORTED')
    (cfg/'service.snapshot').unlink();(cfg/'service.snapshot').symlink_to('/dev/null')
    denial('snapshot symlink rejected',reqs['status'],'UNSUPPORTED')
    check('dedicated group only',admin('id','-G','aiops_ro')=='24042')
finally:
    admin('systemctl','stop',unit)
    witness.terminate();witness.wait(timeout=3)
