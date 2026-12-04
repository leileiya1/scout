"""Disposable VM witness fixture; NOT a product daemon, install script or a model API.
Parent directory belongs to a separate audit UID. No shared groups, business data or Internet.
Fixed vocabulary and fixed paths only. Stop after this test window (at most 120s).
"""
import hashlib, os, re, signal, socket, sqlite3, stat, struct, sys, time
from contextlib import closing
from pathlib import Path
def need(v):
    if not v: raise ValueError('witness invariant')
mode,scope=sys.argv[1:];need(scope in ('m2','m3') and mode in ('provision','serve'))
dbroot=Path('/var/lib/aiops-audit-'+scope);sockroot=Path('/run/aiops-audit-'+scope)
db=dbroot/'ledger';port=sockroot/'port'
need(os.getuid()==0 and os.listdir('/sys/class/net')==['lo'] and
     os.readlink('/proc/self/ns/net')!=os.readlink('/proc/1/ns/net') and
     Path('/run/'+('aiops-disposable-lab' if scope=='m2' else 'aiops-m3-disposable')).is_file())
os.umask(0o077)
if mode=='provision':
    dbroot.mkdir();sockroot.mkdir()
    os.chown(dbroot,24043,24043);os.chown(sockroot,24043,24043)
    dbroot.chmod(0o700);sockroot.chmod(0o711)
os.setgroups([]);os.setgid(24043);os.setuid(24043)
H=lambda b:hashlib.sha256(b).hexdigest()
gen=H(('aiops-v2:'+scope).encode())
def connect():
    dbstat=db.lstat()
    need(stat.S_ISREG(dbstat.st_mode) and dbstat.st_uid==24043 and stat.S_IMODE(dbstat.st_mode)==0o600 and dbstat.st_nlink==1)
    con=sqlite3.connect(db.as_uri()+'?mode=rw',uri=True,isolation_level=None,timeout=.2)
    con.execute('PRAGMA synchronous=FULL');con.execute('PRAGMA trusted_schema=OFF')
    return con
if mode=='provision':
    with closing(sqlite3.connect(db)) as c:
        c.executescript('CREATE TABLE events(n INTEGER PRIMARY KEY,kind TEXT,k TEXT,r TEXT,v TEXT,t INTEGER,h TEXT); CREATE TABLE checkpoint(n INTEGER,h TEXT); CREATE UNIQUE INDEX spent ON events(k) WHERE kind="CLAIM";')
        c.execute('INSERT INTO checkpoint VALUES(0,?)',(gen,));c.commit()
    sys.exit(0)
def digest(prev,n,kind,k,r,v,t):return H('|'.join(map(str,(prev,n,kind,k,r,v,t))).encode())
def snapshot(c):
    # Bounded reads even for damaged state; missing checkpoints/schema never initialize a ledger.
    need(db.stat().st_size<=2**21)
    cp=c.execute('SELECT n,h FROM checkpoint LIMIT 2').fetchall()
    last=gen;n=0;pending=None
    for idx,kind,k,r,v,t,h in c.execute('SELECT * FROM events ORDER BY n LIMIT 4097'):
        n+=1;need(n<=4096 and idx==n and h==digest(last,n,kind,k,r,v,t));last=h
        if kind=='CLAIM':need(pending is None);pending=(k,r)
        elif kind=='BEGIN':need(pending==(k,'-'));pending=(k,r)
        elif kind in ('READY','DENY','INTERRUPTED'):need(pending==(k,r));pending=None
        else:need(kind=='REFUSED')
    need(cp==[(n,last)]);return n,last,pending
def append(c,kind,k,r='-',v='-'):
    c.execute('BEGIN IMMEDIATE')
    try:
        n,prev,pending=snapshot(c)
        need(n<4096 and (kind!='CLAIM' or n<4092));t=time.time_ns()
        h=digest(prev,n+1,kind,k,r,v,t)
        c.execute('INSERT INTO events VALUES(?,?,?,?,?,?,?)',(n+1,kind,k,r,v,t,h))
        c.execute('UPDATE checkpoint SET n=?,h=?',(n+1,h));c.commit()
    except BaseException:c.rollback();raise
def handle(conn):
    cred=conn.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12)
    need(struct.unpack('3i',cred)[1:]==(24042,24042))
    conn.settimeout(11)
    with closing(connect()) as c:
        _,_,left=snapshot(c)
        if left:append(c,'INTERRUPTED',*left)
        req=conn.recv(200);pat=rb'CLAIM ([0-9a-f]{64}) '+(rb'(-)' if scope=='m2' else rb'([0-9a-f]{32})')
        match=re.fullmatch(pat,req);need(match)
        k,r=(x.decode('ascii') for x in match.groups())
        if c.execute("SELECT 1 FROM events WHERE kind='CLAIM' AND k=?",(k,)).fetchone():
            append(c,'REFUSED',k,r);return
        append(c,'CLAIM',k,r);conn.sendall(b'1')
        try:
            while True:
                raw=conn.recv(200)
                if raw==b'DENY':append(c,'DENY',k,r)
                elif r=='-' and re.fullmatch(rb'BEGIN [0-9a-f]{32}',raw):
                    r=raw[6:].decode();append(c,'BEGIN',k,r);conn.sendall(b'1');continue
                elif r!='-' and re.fullmatch(rb'READY [0-9a-f]{64}',raw):append(c,'READY',k,r,raw[6:].decode())
                else:return
                conn.sendall(b'1');return
        finally:
            _,_,left=snapshot(c)
            if left:append(c,'INTERRUPTED',*left)
if port.is_socket():port.unlink() # private owner; fixture launches only one process at a time
with socket.socket(socket.AF_UNIX,socket.SOCK_SEQPACKET) as srv:
    srv.bind(str(port));port.chmod(0o622);srv.listen(4);srv.settimeout(.25)
    signal.alarm(120)
    while True:
        try:peer,_=srv.accept()
        except socket.timeout:continue
        with peer:
            try:handle(peer)
            except (ValueError,sqlite3.Error,OSError): pass # closed socket = no receipt; never release
