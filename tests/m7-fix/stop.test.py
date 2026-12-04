"""Exercise the real staged register callback (not a reimplementation); no network or real timers."""
import sys,tempfile,pathlib,subprocess as sp,shutil
root=pathlib.Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory() as tmp:
 p=pathlib.Path(tmp);m=p/'mod'
 sp.run([sys.executable,'-IB',root/'scripts/stage-m6.py',m],check=True)
 shutil.copy(root/'tests/m7-fix/stop.ts',m/'stop.ts')
 sp.run(['/usr/bin/sandbox-exec','-p','(version 1)(allow default)(deny network*)',shutil.which('bun'),m/'stop.ts'],check=True,env={'HOME':tmp,'PATH':'/usr/bin:/bin'})
