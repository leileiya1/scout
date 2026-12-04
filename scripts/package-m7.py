"""Build the explicitly staged, deterministic candidate. Never overwrite a different archive."""
import hashlib,stat,subprocess as sp,sys,tempfile,zipfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
out=root/'docs/m7/remediation/aiops-m6-0.6.1-local.zip'
with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp)
    for n in (1,2):
        m=d/f'm{n}'
        sp.run([sys.executable,'-IB',root/'scripts/stage-m6.py',m],check=True)
        with zipfile.ZipFile(d/f'{n}.zip','w') as z:
            for f in sorted(m.rglob('*')):
                if not f.is_file():continue
                member=zipfile.ZipInfo('aiops-m6/'+f.relative_to(m).as_posix(),(2026,1,1,0,0,0))
                member.create_system=3;member.external_attr=(stat.S_IFREG|0o644)<<16
                z.writestr(member,f.read_bytes(),zipfile.ZIP_DEFLATED,compresslevel=9)
    data=(d/'1.zip').read_bytes()
    if data!=(d/'2.zip').read_bytes():sys.exit('build mismatch')
    if out.exists() and out.read_bytes()!=data:sys.exit('refuse replacing different candidate')
    if not out.exists():out.write_bytes(data)
    print('PASS two clean stages, identical ZIP:',hashlib.sha256(data).hexdigest(),out.name)
