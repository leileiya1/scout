"""Trusted VM test caller, fixed OpenSSH readiness action ONLY. Not shipped or loaded as a Mod."""
import hashlib,json,os,selectors,sqlite3,subprocess as sp,time,uuid
from pathlib import Path
from contextlib import closing

def bounded(child,deadline,cancel=lambda:False):
    """At most 512 payload bytes retained; stderr is a one-byte rejection signal, never copied."""
    buf=bytearray()
    try:
        with selectors.DefaultSelector() as sel:
            for stream in (child.stdout,child.stderr):sel.register(stream,selectors.EVENT_READ)
            while sel.get_map():
                left=deadline-time.monotonic()
                if cancel() or left<=0:return None
                for key,_ in sel.select(min(.02,left)):
                    iserr=key.fileobj is child.stderr
                    part=os.read(key.fd,1 if iserr else min(64,513-len(buf)))
                    if not part:sel.unregister(key.fd)
                    elif iserr or len(buf)+len(part)>512:return None
                    else:buf.extend(part)
        while child.poll() is None:
            if cancel() or time.monotonic()>=deadline:return None
            time.sleep(.005)
        return bytes(buf) if child.returncode==0 and not cancel() and time.monotonic()<deadline else None
    finally:
        if child.poll() is None:child.kill()
        child.wait(timeout=1)
        for f in (child.stdout,child.stderr):f.close()

def dbopen(path):
    c=sqlite3.connect(path.as_uri()+'?mode=rw',uri=True,isolation_level=None,timeout=.2)
    c.execute('PRAGMA synchronous=FULL');return c
def fixed(path,report):
    # Only a clean private test namespace created for this job can supply paths/keys.
    assert os.geteuid()==0 and os.listdir('/sys/class/net')==['lo'] and Path('/run/aiops-disposable-lab').is_file()
    assert os.readlink('/proc/1/ns/net')!=os.readlink('/proc/self/ns/net')
    ident=uuid.uuid4().hex;expected=json.dumps(dict(protocol_version="1",request_id=ident,action_id='gateway.protocol.check',status='success',data={'ready':True}),separators=(',',':')).encode()+b'\n'
    req=dict(protocol_version='1',request_id=ident,target_id='fixture-m2',service_id='fixture-gateway',
             action_id='gateway.protocol.check',params={},deadline_ms=5000,max_output_bytes=512)
    with closing(dbopen(path)) as c:
        # If this fails there is no spawn. Commit a receipt before releasing an accepted result.
        c.execute("INSERT INTO local VALUES(?, 'STARTED', '')",(ident,))
        args=['/usr/bin/ssh','-F','/dev/null','-p','22022','-i','/run/aiops-m2/client','-T']
        for opt in ['IdentitiesOnly=yes','IdentityAgent=none','BatchMode=yes','StrictHostKeyChecking=yes',
                    'GlobalKnownHostsFile=/dev/null','UserKnownHostsFile=/run/aiops-m2/known','UpdateHostKeys=no',
                    'ClearAllForwardings=yes','ForwardAgent=no','ControlMaster=no','ConnectionAttempts=1','ConnectTimeout=2']:
            args+=['-o',opt]
        deadline=time.monotonic()+5
        with sp.Popen([*args,'aiops_ro@127.0.0.1'],stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.PIPE,env={}) as child:
            report.append('spawn');child.stdin.write(json.dumps(req).encode());child.stdin.close()
            data=bounded(child,deadline)
        ok=data==expected
        digest=hashlib.sha256(expected).hexdigest() if ok else ''
        c.execute('UPDATE local SET state=?,digest=? WHERE id=?',('ACCEPTED' if ok else 'DENIED',digest,ident))
        if ok:return ident,digest
def verify():
    path=Path('/opt/m2-lab/client-receipts')
    with closing(sqlite3.connect(path)) as c:c.execute('CREATE TABLE local(id TEXT PRIMARY KEY,state TEXT,digest TEXT)');c.commit()
    path.chmod(0o600);calls=[]
    id,digest=fixed(path,calls)
    with closing(dbopen(path)) as c:
        assert c.execute('SELECT * FROM local').fetchall()==[(id,'ACCEPTED',digest)]
    with closing(dbopen(Path('/var/lib/aiops-audit-m2/ledger'))) as remote:
        assert remote.execute("SELECT count(*) FROM events WHERE kind='READY' AND r=? AND v=?",(id,digest)).fetchone()==(1,)
    print('PASS independent reopened client/server journals match request id and canonical response hash',flush=True)
    path.rename(path.with_suffix('.archive'))
    try:fixed(path,calls)
    except sqlite3.Error:pass
    else:raise AssertionError('missing journal')
    assert calls==['spawn']
    print('PASS missing local journal causes zero additional SSH processes',flush=True)
