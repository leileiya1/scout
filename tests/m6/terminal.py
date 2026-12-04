"""Local acceptance: pretrusted EMPTY temporary workspace created by verify-m6, no prompts or model."""
from pathlib import Path
import os,sys,pty,fcntl,termios,struct,signal,select,time,re,gzip
cli,mod,log=sys.argv[1:]
cwd=Path.cwd().resolve()
assert cwd.parent==Path(mod).resolve().parent and cwd.name=='work' and not any(cwd.iterdir())
pid,fd=pty.fork()
if pid==0:
    os.environ.update(TERM='xterm-256color',LANG='en_US.UTF-8',CLAUDE_CODE_NO_FLICKER='1')
    os.execv(cli,[cli,'--strict-mcp-config','--restricted','--setting-sources','','--tools','Read','--permission-mode','dontAsk','--plugin-dir',mod,'--plugin-dir',str(Path(mod).parent/'peer')])
fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack('HHHH',40,180,0,0))
raw=bytearray()
def pump(seconds):
    end=time.monotonic()+seconds
    while time.monotonic()<end and select.select([fd],[],[],min(.12,max(0,end-time.monotonic())))[0]:
        try:b=os.read(fd,65536)
        except OSError:return
        raw.extend(b)
        if not b:return
def clean(start=0):
    s=re.sub(rb'\x1b\][^\x07]*\x07|\x1b\[[0-?]*[ -/]*[@-~]',b'',bytes(raw[start:]))
    return re.sub(r'\s+','',s.decode(errors='replace'))
def expect(token,start,timeout):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        pump(.2)
        if token in clean(start):return
        time.sleep(.025)
    raise RuntimeError('missing terminal marker: '+token)
def command(arg):
    start=len(raw);os.write(fd,('/aiops-m6'+(' '+arg if arg else '')).encode());time.sleep(.15);os.write(fd,b'\r');return start
try:
    expect('shift+tabtocycle',0,12)
    a=command('run');expect('STARTED',a,4)
    a=command('cancel');expect('CANCELLED',a,4)
    time.sleep(2.7)
    a=command('status');expect('M6CANCELLED',a,4)
    if not re.search(r'samples=[01]',clean(a)):raise RuntimeError('unexpected dispatched sample count')
    print('PASS terminal cancellation persists past both real host timer deadlines',flush=True)
    a=command('run');expect('STARTED',a,4);time.sleep(3.1)
    a=command('report');expect('R2-E1',a,5);expect('R2-E2',a,3)
    print('PASS verified report cites R2-E1 and R2-E2',flush=True)
    a=command('');expect('M6-LABdock',a,5);expect('Overview',a,3)
    # Two independent plugin owners reuse exactly the same requestId.
    os.write(fd,b'\x1b');time.sleep(.35);pump(.1)
    start=len(raw);os.write(fd,b'/aiops-peer');time.sleep(.18);os.write(fd,b'\r')
    expect('PEER-ONLYdock',start,5)
    print('PASS physical foreign owner rendered its own same-id pane',flush=True)
    print('PASS actual 180x40 terminal drew M6-LAB dock, no model request',flush=True)
    os.write(fd,b'\x1b');time.sleep(.35)
    fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack('HHHH',32,78,0,0))
    time.sleep(.35);pump(.2)
    a=command('');expect('M6-CLIOverview',a,5)
    print('PASS actual 78-column terminal fell back to M6-CLI',flush=True)
finally:
    with gzip.open(log,'wb') as f:f.write(raw)
    try:os.killpg(pid,signal.SIGTERM)
    except ProcessLookupError:pass
    os.close(fd)
    for _ in range(20):
        if os.waitpid(pid,os.WNOHANG)[0]:break
        time.sleep(.05)
    else:
        try:os.killpg(pid,signal.SIGKILL)
        except ProcessLookupError:pass
        os.waitpid(pid,0)
