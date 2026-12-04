"""Development harness: fresh temporary HOME, fixed empty workspace, blocked network, no prompt/model.
Drive only the onboarding choices for the authorized temporary directory. Stop after type generation.
"""
from pathlib import Path
import os,pty,fcntl,struct,termios,select,time,signal,re,sys
cli,mod=sys.argv[1:]
types=Path(mod)/'.claude-plugin/types/claude-code/index.d.ts'
assert not types.exists()
cwd=Path.cwd().resolve();assert cwd.parent==Path(mod).resolve().parent and cwd.name=='work' and not any(cwd.iterdir())
pid,fd=pty.fork()
if pid==0:
    os.environ.update(TERM='xterm-256color',LANG='en_US.UTF-8',CLAUDE_CODE_NO_FLICKER='1')
    os.execv(cli,[cli,'--strict-mcp-config','--restricted','--setting-sources','','--tools','Read','--permission-mode','dontAsk','--plugin-dir',mod])
fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack('HHHH',40,160,0,0))
raw=b''; answered=set(); end=time.monotonic()+22
try:
    while time.monotonic()<end:
        if types.is_file() and (Path(mod)/'.claude-plugin/types/tsconfig.json').is_file():break
        if select.select([fd],[],[],.2)[0]:
            try: part=os.read(fd,16384)
            except OSError: break
            if not part: break
            raw=(raw+part)[-64000:]
            plain=re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]',b'',raw).lower()
            compact=re.sub(rb'\s+',b'',plain)
            if b'yes,itrustthisfolder' in compact and b'no,exit' in compact and b'trust' not in answered:
                # Explicit confirmation solely for our fresh empty workspace; default in this CLI is No.
                answered.add(b'trust');time.sleep(.2)
                if b'\xe2\x9d\xafno,exit' in compact: os.write(fd,b'\x1b[B');time.sleep(.15)
                os.write(fd,b'\r');raw=b'';continue
            for prompt in (b'theme',b'press enter to continue'):
                if prompt in plain and prompt not in answered and b'trust this folder' not in plain:
                    answered.add(prompt);time.sleep(.25);os.write(fd,b'\r');raw=b'';break
    if not types.is_file():
        print('No types; onboarding markers:',sorted(x.decode() for x in answered))
        raise SystemExit(1)
    print('Fresh declarations generated in isolated PTY; no task prompt submitted.')
finally:
    try: os.killpg(pid,signal.SIGTERM)
    except ProcessLookupError: pass
    os.close(fd)
    for i in range(20):
        if os.waitpid(pid,os.WNOHANG)[0]:break
        time.sleep(.05)
    else:
        try: os.killpg(pid,signal.SIGKILL)
        except ProcessLookupError: pass
        os.waitpid(pid,0)
