"""Development-only. Download a public Go advisory snapshot/tool, then scan local binaries offline."""
import hashlib,io,json,os,re,shutil,subprocess as sp,tempfile,urllib.request as ur,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp);go=shutil.which('go')
    env=dict(PATH=os.environ['PATH'],HOME=tmp,GOBIN=str(d/'bin'),GOMODCACHE=str(d/'modules'),
             GOCACHE=str(d/'cache'),GOWORK='off',GOENV='off',GOTOOLCHAIN='local',GOTELEMETRY='off',
             GOPROXY='https://proxy.golang.org',GOSUMDB='sum.golang.org')
    with ur.urlopen('https://vuln.go.dev/vulndb.zip',timeout=30) as r: archive=r.read(64<<20)
    print('public DB SHA256',hashlib.sha256(archive).hexdigest(),flush=True)
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        members=[x for x in z.infolist() if re.fullmatch(r'(index|ID)/[A-Za-z0-9_.-]+\.json',x.filename)]
        assert sum(x.file_size for x in members)<256<<20
        for x in members:z.extract(x,d/'db')
    print('database',json.loads((d/'db/index/db.json').read_bytes()),flush=True)
    sp.run([go,'install','golang.org/x/vuln/cmd/govulncheck@v1.8.0'],env=env,cwd=d,timeout=180,check=True)
    rc=0
    for f in ['docs/m7/remediation/aiops-gateway-linux-arm64','docs/m7/remediation/linux-collector-arm64','docs/m7/remediation/runtime-inspect-arm64']:
        p=ROOT/f
        print(f,hashlib.sha256(p.read_bytes()).hexdigest(),flush=True)
        r=sp.run(['/usr/bin/sandbox-exec','-p','(version 1)(allow default)(deny network*)',d/'bin/govulncheck',
                  '-db',(d/'db').as_uri(),'-mode=binary',p],env=env,cwd=d,timeout=45)
        print('scanner exit',r.returncode,flush=True);rc=rc or r.returncode
    raise SystemExit(rc)
