"""Inside a fresh Linux network namespace, no external interface, only synthetic keys."""
import json
import os
import pwd
import subprocess as sp
import time
from pathlib import Path

root = Path("/run/aiops-m2")
dest = "aiops_ro@127.0.0.1"
def opts(pin="known", key="client"):
    args = ["-F", "/dev/null", "-i", str(root/key)]
    for opt in ["Port=22022", "IdentitiesOnly=yes", "IdentityAgent=none", "BatchMode=yes",
                "StrictHostKeyChecking=yes", "GlobalKnownHostsFile=/dev/null",
                "UserKnownHostsFile="+str(root/pin), "ConnectTimeout=2",
                "UpdateHostKeys=no", "ControlMaster=no", "ForwardAgent=no"]:
        args += ["-o", opt]
    return args

def call(args, data=b"", **kwargs):
    return sp.run(args, input=data, capture_output=True, timeout=15, **kwargs)

def check(label, condition):
    if not condition:
        raise RuntimeError(label)
    print("PASS", label, flush=True)

ssh = ["ssh", *opts()]
body = Path("/opt/m2-lab/request").read_bytes()  # TypeScript-produced fixture
plan=json.loads(Path("/opt/m2-lab/plan").read_text())
for _ in range(20):
    r = call([plan["executable"],*plan["argv"]], body)
    if r.returncode == 0 or b"Connection refused" not in r.stderr:
        break
    time.sleep(.05)
check("pinned key + dedicated user + forced binary + one request",
      r.returncode == 0 and r.stdout == Path("/opt/m2-lab/expected").read_bytes() and not r.stderr)
Path("/run/aiops-m2/result").write_bytes(r.stdout)
for pin,key,reason in [("empty","client",b"Host key verification failed"),
                       ("wrong","client",b"Host key verification failed"),
                       ("known","other",b"Permission denied")]:
    r = call(["ssh",*opts(pin,key),"-T",dest],body)
    check(f"auth rejects {pin}/{key}", r.returncode == 255 and not r.stdout and reason in r.stderr)
for label,args,data,code in [
    ("original command",["-T",dest,"unregistered"],body,b"ACTION_DENIED"),
    ("interactive empty session",["-T",dest],b"",b"INVALID_REQUEST"),
    ("unregistered action",["-T",dest],body.replace(b"gateway.protocol.check",b"service.logs.filtered"),b"UNKNOWN_ACTION"),
    ("extra frame",["-T",dest],body+body,b"INVALID_REQUEST"),
    ("oversized stdin",["-T",dest],b"x"*4097,b"RESOURCE_LIMIT"),
    ("output limit",["-T",dest],body.replace(b'"max_output_bytes":512',b'"max_output_bytes":1'),b"OUTPUT_LIMIT"),
    ("cross target",["-T",dest],body.replace(b"fixture-m2",b"real-host"),b"TARGET_DENIED"),
    ("cross service",["-T",dest],body.replace(b"fixture-gateway",b"other"),b"SERVICE_DENIED")]:
    r = call([*ssh,*args],data)
    check(label,r.returncode == 1 and r.stdout == b"" and r.stderr.strip()==code)

for name,args,reason in [
    ("pty",["-tt",dest],b"PTY allocation request failed"),
    ("direct forwarding",["-W","localhost:22022",dest],b"administratively prohibited"),
    ("remote forwarding",["-o","ExitOnForwardFailure=yes","-R","0:localhost:22022","-N",dest],b"forwarding failed"),
    ("subsystem",["-s",dest,"sftp"],b"subsystem request failed")]:
    r=call([*ssh,*args])
    check(name, r.returncode!=0 and reason.lower() in r.stderr.lower())
for name,cmd in [("sftp",["sftp","-b","-",*opts(),dest]),
                 ("legacy scp",["scp","-O",*opts(),dest+":not-a-file","/run/aiops-m2/unused"])]:
    r=call(cmd)
    check(name,r.returncode!=0 and not (root/"unused").exists())

entry="/usr/local/libexec/aiops-gateway-m2"
u=pwd.getpwnam("aiops_ro")
check("dedicated uid/gid, no ordinary login shell",u.pw_uid==u.pw_gid==24042 and u.pw_shell==entry)
as_user=["setpriv","--reuid=24042","--regid=24042","--init-groups","--"]
for path in [entry,"/usr/local/libexec","/usr/local","/usr","/etc/aiops-m2","/etc","/",
             "/etc/aiops-m2/authorized_keys","/etc/aiops-m2/sshd_config","/etc/aiops-m2/slot"]:
    check("protected "+path,call([*as_user,"test","-w",path]).returncode==1)
check("no supplementary privileges",call([*as_user,"id","-G"]).stdout.strip()==b"24042")
check("no sudo grant",call([*as_user,"sudo","-n","-l"]).returncode!=0)
check("no setuid/setgid/capabilities",not os.stat(entry).st_mode & 0o6000 and "security.capability" not in os.listxattr(entry))

# Hold stdin open, wait for verified server process, inspect real limits and cleanup.
def running():
    for p in Path("/proc").iterdir():
        if p.name.isdecimal():
            try:
                if os.readlink(p/"exe")==entry:return p
            except OSError:pass
def hold(argv=None, env=None):
    p=sp.Popen(argv or [*ssh,"-T",dest],env=env,stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.PIPE)
    for _ in range(100):
        child=running()
        if child: return p,child
        time.sleep(.04)
    raise RuntimeError("gateway did not start")
# Ask for both forwardings and a user-supplied environment marker, over a real channel.
# A disposable ssh-agent with no keys is sufficient to request agent forwarding.
agent=sp.Popen(["ssh-agent","-D","-a",str(root/"empty-agent")],stdout=sp.DEVNULL,stderr=sp.DEVNULL)
try:
    for _ in range(50):
        if (root/"empty-agent").exists():break
        time.sleep(.02)
    check("temporary agent ready",(root/"empty-agent").exists())
    env={**os.environ,"SSH_AUTH_SOCK":str(root/"empty-agent"),"DISPLAY":":9","M2_MARKER":"fixture"}
    p,child=hold(["ssh","-vv","-A","-Y","-o","IdentityAgent="+str(root/"empty-agent"),
                  "-o","SendEnv=M2_MARKER",*opts(),"-T",dest],env)
    initial=(child/"environ").read_bytes().split(b"\x00")
    check("agent, X11 and client environment not delivered",
          not any(x.startswith((b"SSH_AUTH_SOCK=",b"DISPLAY=",b"M2_MARKER=")) for x in initial))
    _,debug=p.communicate(body,timeout=3)
    print("forward requests: agent=%s x11=%s" % (b"Requesting authentication agent forwarding" in debug,b"Requesting X11 forwarding" in debug),flush=True)
    check("agent and X11 forwarding requested",
          b"Requesting authentication agent forwarding" in debug and b"Requesting X11 forwarding" in debug)
finally:
    agent.terminate();agent.wait(timeout=3)
p,child=hold()
# Observe after admission hardening, not merely after exec(2) or on the leader.
slot_inode = str(Path("/etc/aiops-m2/slot").stat().st_ino)
for _ in range(100):
    locks = (line.split() for line in Path("/proc/locks").read_text().splitlines())
    if any(len(f) >= 6 and f[1:5] == ["FLOCK","ADVISORY","WRITE",child.name]
           and f[5].rsplit(":",1)[-1] == slot_inode for f in locks):
        break
    time.sleep(.02)
else:
    raise RuntimeError("gateway not holding admission lock")
samples = []
for _ in range(3):
    tasks = list((child/"task").glob("*/status"))
    samples.append(bool(tasks) and all("NoNewPrivs:\t1" in task.read_text().splitlines() for task in tasks))
    time.sleep(.03)
check("all sampled gateway threads have no_new_privs after lock acquisition",all(samples))
r=call([*ssh,"-T",dest],body)
check("parallel connection cannot dispatch",r.returncode==1 and r.stderr.strip()==b"RESOURCE_LIMIT")
p.kill();p.wait(timeout=2);p.stdin.close()
for _ in range(280):
    if not child.exists():break
    time.sleep(.04)
check("disconnected gateway exited within hard deadline",not child.exists())
p,child=hold()
check("stalled stdin hard deadline",p.wait(timeout=12)==124)
p.stdin.close()
check("fresh request after timeout",call([*ssh,"-T",dest],body).returncode==0)

# Normal OpenSSH multiplex operation, fixed readiness request only; no external address.
control=str(root/'test-master')
master=sp.Popen(['ssh','-M','-S',control,'-N',*opts(),dest],stdout=sp.DEVNULL,stderr=sp.DEVNULL)
try:
    for _ in range(100):
        if Path(control).is_socket():break
        time.sleep(.03)
    check("private transport established",master.poll() is None and Path(control).is_socket())
    channel=['ssh','-S',control,*opts(),'-T',dest]
    a=call(channel,body);b=call(channel,body)
    check("one readiness action across sequential channels on same transport",
          a.returncode==0 and b.returncode!=0 and not b.stdout and b'ADMISSION_DENIED' in b.stderr)
finally:master.terminate();master.wait(timeout=3)
check("new independent transport still admitted",call([*ssh,'-T',dest],body).returncode==0)
import sqlite3,hashlib
journal=Path('/var/lib/aiops-audit-m2/ledger')
con=sqlite3.connect(journal);events=con.execute('SELECT kind,r,v FROM events').fetchall()
digest=hashlib.sha256(Path('/run/aiops-m2/result').read_bytes()).hexdigest()
check('remote durable audit correlates original id and safe response hash',('READY',plan['id'],digest) in events)
check('denied, repeated and interrupted admissions survived gateway process exit',
      {'DENY','REFUSED','INTERRUPTED'}.issubset({r[0] for r in events}))
check('diagnostic account cannot read or change evidence ledger',
      all(call([*as_user,'test',mode,str(journal)]).returncode==1 for mode in ['-r','-w']))
from host_receipt import verify as verify_receipts
verify_receipts()
# Independent sink fails shut on dropped record. Only mutate test state at the end.
con.execute('DELETE FROM events WHERE n=(SELECT max(n) FROM events)');con.commit();con.close()
r=call([*ssh,'-T',dest],body)
check('missing audit record suppresses all readiness output',r.returncode!=0 and not r.stdout)
