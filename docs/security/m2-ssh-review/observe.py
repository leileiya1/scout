"""Defensive observations only. Executed in the disposable guest, not on the host."""
import json
import os
import re
import stat
import subprocess
import time
from collections import Counter
from pathlib import Path


def observe():
    if (os.getuid() != 0 or not Path('/run/aiops-disposable-lab').is_file()
        or os.readlink('/proc/self/ns/net') == os.readlink('/proc/1/ns/net')
        or {p.name for p in Path('/sys/class/net').iterdir()} != {'lo'}):
        raise RuntimeError("requires the private lab namespace")

    def row(name, good, detail):
        print("M2REVIEW " + json.dumps(dict(id=name, status='PASS' if good else 'FAIL',
                                             observed=detail), sort_keys=True), flush=True)

    def settings(args):
        out = subprocess.check_output(args, stderr=subprocess.DEVNULL, text=True, timeout=3)
        result = {}
        for line in out.splitlines():
            key, sep, value = line.partition(' ')
            if sep:
                result.setdefault(key, []).append(value)
        return result

    cfg = '/etc/aiops-m2/sshd_config'
    s = settings(['/usr/sbin/sshd', '-T', '-f', cfg, '-C',
                  'user=aiops_ro,host=localhost,addr=127.0.0.1'])
    remote = dict(allowusers='aiops_ro', forcecommand='/usr/local/libexec/aiops-gateway-m2',
                  listenaddress='127.0.0.1:22022', permitrootlogin='no', permittunnel='no',
                  authenticationmethods='publickey', passwordauthentication='no',
                  kbdinteractiveauthentication='no', hostbasedauthentication='no', strictmodes='yes',
                  authorizedkeysfile='/etc/aiops-m2/authorized_keys', permituserrc='no',
                  permituserenvironment='no', disableforwarding='yes', permittty='no',
                  allowtcpforwarding='no', allowstreamlocalforwarding='no', allowagentforwarding='no',
                  x11forwarding='no', maxsessions='1')
    for name,val in remote.items():
        row('server.'+name,s.get(name)==[val],s.get(name))
    row('server.no-acceptenv-or-subsystem', not(s.get('acceptenv') or s.get('subsystem')),
        {k:len(s.get(k,[])) for k in ('acceptenv','subsystem')})

    base=Path('/opt/m2-lab')
    plan=json.loads((base/'plan').read_text())
    args=[plan['executable'],*plan['argv']]
    if args[0]!='/usr/bin/ssh' or args[-1]!='aiops_ro@127.0.0.1':
        raise RuntimeError('unexpected client endpoint')
    c=settings([args[0],'-G',*args[1:]])
    local=dict(hostname='127.0.0.1',port='22022',user='aiops_ro',stricthostkeychecking='true',
               identityfile='/run/aiops-m2/client',identitiesonly='yes',identityagent='none',
               userknownhostsfile='/run/aiops-m2/known',globalknownhostsfile='/dev/null',
               clearallforwardings='yes',forwardagent='no',forwardx11='no',requesttty='false',
               controlmaster='false',batchmode='yes',updatehostkeys='false')
    for name,val in local.items():
        row('client.'+name,c.get(name)==[val],c.get(name))
    row('client.no-proxy-or-control-path',all(k not in c or c[k]==['none'] for k in
        ('proxycommand','proxyjump','controlpath','knownhostscommand','remotecommand')),
        'effective options; no raw config emitted')

    key=Path('/etc/aiops-m2/authorized_keys')
    for name in ['/run/aiops-m2','/run/aiops-m2/host','/run/aiops-m2/client','/run/aiops-m2/known',
                 str(key),cfg,'/etc/aiops-m2/slot','/usr/local/libexec/aiops-gateway-m2']:
        st=Path(name).lstat()
        private=name in ('/run/aiops-m2/host','/run/aiops-m2/client','/run/aiops-m2')
        mode=stat.S_IMODE(st.st_mode)
        row('file.'+name, st.st_uid==st.st_gid==0 and not stat.S_ISLNK(st.st_mode)
            and not mode & (0o077 if private else 0o022),
            {'uid':st.st_uid,'gid':st.st_gid,'mode':oct(mode)})
    # Administrative query, not sudo executed by or granted to the diagnostic user.
    result=subprocess.run(['/usr/bin/sudo','-n','-l','-U','aiops_ro'],capture_output=True,
                          env={'PATH':'/usr/sbin:/usr/bin:/bin','LC_ALL':'C'},timeout=3)
    message=(result.stdout+result.stderr).strip()
    lines=[line.strip().lower() for line in message.splitlines() if line.strip()]
    policy=[line for line in lines if b'not allowed to run sudo' in line]
    # sudo may prefix its sentence, use different punctuation, or emit a separate warning.
    # Require the named subject and explicit English denial, never an exit-code-only pass.
    denied=(len(policy)==1 and re.search(rb'\baiops_ro\b',policy[0]) is not None
            and not any(b'may run' in line or b'nopasswd:' in line or line.startswith(b'(') for line in lines))
    row('account.authoritative-sudo-denial',result.returncode in (0,1) and denied,
        {'exit':result.returncode,'explicit_policy_denial':denied})

    child=subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    try:
        # Select the process that actually holds the fixed flock (after hardening), not a startup race.
        inode=Path('/etc/aiops-m2/slot').stat().st_ino
        for _ in range(100):
            for line in Path('/proc/locks').read_text().splitlines():
                m=re.match(r'^\d+: FLOCK\s+ADVISORY\s+WRITE\s+(\d+)\s+[\da-f]+:[\da-f]+:(\d+) ',line)
                if m and int(m[2])==inode:
                    proc=Path('/proc')/m[1]
                    if os.readlink(proc/'exe')==remote['forcecommand']:break
            else:
                time.sleep(.025);continue
            break
        else:raise RuntimeError('did not observe gateway after lock acquisition')
        times=[]
        for _ in range(3):
            states=[dict(line.split(':',1) for line in p.read_text().splitlines() if ':' in line)
                    for p in sorted((proc/'task').glob('*/status'))]
            if not states:raise RuntimeError('no live tasks')
            times.append(dict(Counter(x['NoNewPrivs'].strip() for x in states)))
            time.sleep(.03)
        row('runtime.all-threads-nnp',all(set(sample)=={'1'} for sample in times),times)
        row('runtime.thread-creds',all(set(x['Uid'].split())=={'24042'} and
            set(x['Gid'].split())=={'24042'} and all(int(x[k],16)==0 for k in
            ('CapEff','CapPrm','CapAmb','CapInh')) for x in states),{'tasks_checked':len(states)})
        limits=(proc/'limits').read_text()
        for label,value in [('Max cpu time',2),('Max open files',32),('Max core file size',0),('Max file size',0)]:
            pair=re.search('^'+label+r'\s+(\S+)\s+(\S+)',limits,re.M)
            got=list(pair.groups()) if pair else []
            row('runtime.'+label,got==[str(value)]*2,got)
        group=(proc/'cgroup').read_text().strip().split('0::')[-1]
        cg=Path('/sys/fs/cgroup')/group.lstrip('/')
        for name,value in [('pids.max','64'),('memory.max',str(192*1024*1024))]:
            got=(cg/name).read_text().strip()
            row('unit.'+name,got==value,got)
        out,err=child.communicate(plan['stdin'].encode(),timeout=3)
        row('runtime.normal-completion',child.returncode==0 and not err and out==(base/'expected').read_bytes(),
            {'exit':child.returncode,'stdout_bytes':len(out),'stderr_bytes':len(err)})
    finally:
        if child.poll() is None:child.kill();child.communicate(timeout=3)

    # Test administrative revocation for NEW authentication only. No key contents read or logged.
    backup=key.with_name('review-disabled-key')
    if backup.exists():raise RuntimeError('unexpected fixture state')
    key.rename(backup)
    try:
        r=subprocess.run(args,input=plan['stdin'].encode(),capture_output=True,timeout=4)
        row('revocation.new-connection',r.returncode==255 and not r.stdout and b'Permission denied' in r.stderr,
            {'exit':r.returncode,'stdout_bytes':len(r.stdout)})
    finally:backup.rename(key)
    r=subprocess.run(args,input=plan['stdin'].encode(),capture_output=True,timeout=4)
    row('revocation.restored-control',r.returncode==0 and not r.stderr and r.stdout==(base/'expected').read_bytes(),
        {'exit':r.returncode})


observe()
