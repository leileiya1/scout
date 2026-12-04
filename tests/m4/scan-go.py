"""Developer-only Go advisory scan. Reads public DB archive; no workspace file is uploaded."""
import datetime,hashlib,os,sys,subprocess as sp,zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
if len(sys.argv)!=2:raise SystemExit('supply a trusted Go vulndb.zip')
db=Path(sys.argv[1]);exe=Path('docs/m4/runtime-inspect-arm64').resolve()
with TemporaryDirectory() as t:
    tmp=Path(t);env={**os.environ,'GOTOOLCHAIN':'local','GOWORK':'off','GOENV':'off',
                      'GOMODCACHE':str(tmp/'modules'),'GOPROXY':'https://proxy.golang.org',
                      'GOSUMDB':'sum.golang.org','GOBIN':str(tmp/'bin'),'GOTELEMETRY':'off','GOPRIVATE':'','GONOSUMDB':''}
    # Pinned development tool only; no new dependency installed into project or user's bin.
    sp.run(['go','install','golang.org/x/vuln/cmd/govulncheck@v1.8.0'],env=env,cwd=tmp,check=True,timeout=120)
    with zipfile.ZipFile(db) as z:
        for i in z.infolist():
            if i.filename.startswith(('index/','ID/')) and i.filename.endswith('.json') and '..' not in Path(i.filename).parts:
                z.extract(i,tmp/'db')
    print(datetime.datetime.now(datetime.timezone.utc).isoformat(), 'archive sha256',hashlib.sha256(db.read_bytes()).hexdigest(),
          'DB metadata',(tmp/'db/index/db.json').read_text(),flush=True)
    rc=sp.run([tmp/'bin/govulncheck','-db',(tmp/'db').as_uri(),'-mode=binary',exe],env=env,cwd=tmp,timeout=45).returncode
    print('govulncheck exit',rc);sys.exit(rc)
