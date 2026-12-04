"""Regression on immutable 0.6.0 and rebuilt 0.6.1 ZIPs using a private, offline native CLI."""
import hashlib,io,json,os,shutil,stat,subprocess as sp,tempfile,zipfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
old=root/'docs/m6/aiops-m6-local.zip';new=root/'docs/m7/remediation/aiops-m6-0.6.1-local.zip'
pins={old:'cb90403e7de45912123a562dc3e1abedb1cc9e67c755a9e5137d4dc73cc444db',new:'cc0f6613b173ca38c32ada81b3d9cba95e3b4effed32231690ca7d1435b851d6'}
def need(v,msg):
    if not v: raise ValueError(msg)
def members(src,data):
    need(hashlib.sha256(data).hexdigest()==pins[src],'integrity')
    items={}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for m in z.infolist():
            name=m.filename.split('/',1)[1];need(m.filename.startswith('aiops-m6/') and not name.startswith('/') and '..' not in name.split('/') and name not in items and stat.S_ISREG(m.external_attr>>16),'member')
            items[name]=z.read(m)
    return items
cli=shutil.which('claude');market='remediation-local';pid='aiops-m6@'+market
with tempfile.TemporaryDirectory() as tmp:
    base=Path(tmp);cat=base/'catalog';plug=cat/'plugins/aiops-m6';plug.mkdir(parents=True)
    env=dict(PATH='/usr/bin:/bin',HOME=tmp+'/home',TMPDIR=tmp+'/tmp/',CLAUDE_CONFIG_DIR=tmp+'/config',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1',DISABLE_AUTOUPDATER='1',CLAUDE_CODE_USE_BEDROCK='1',AWS_REGION='us-east-1',AWS_EC2_METADATA_DISABLED='true')
    for n in ('home','config','tmp','a','b','catalog/.claude-plugin'):(base/n).mkdir()
    def cmd(*args,cwd='a',rc=0):
        r=sp.run(['/usr/bin/sandbox-exec','-p','(version 1)(allow default)(deny network*)',cli,'plugin',*args],env=env,cwd=base/cwd,timeout=45,capture_output=True,text=True)
        print('claude plugin',*args,'cwd',cwd,'exit',r.returncode,flush=True)
        print(r.stdout,r.stderr,flush=True);need(r.returncode==rc,'CLI failure');return r.stdout
    def check(version,enabled=True):
        rows=[r for r in json.loads(cmd('list','--json',cwd='b')) if r['id']==pid]
        need(not rows if version is None else len(rows)==1 and rows[0]['enabled']==enabled and rows[0]['version']==version and rows[0]['scope']=='user','unexpected installed state')
    def stage(src,data=None):
        files=members(src,src.read_bytes() if data is None else data)
        # Verify before changing catalog. Its immutable old artifact need not match new source.
        if src==new:
            oldnames=set(members(old,old.read_bytes()));need(set(files)==oldnames|{'LICENSE'},'new inventory')
            for n,b in files.items():
                origin=root/n if n=='LICENSE' or n.startswith('core/') else root/'mods/m6'/n
                need(origin.read_bytes()==b,'source mismatch')
        shutil.rmtree(plug);plug.mkdir()
        for n,b in files.items():
            dest=plug/n;dest.parent.mkdir(exist_ok=True,parents=True);dest.write_bytes(b)
        v=json.loads(files['.claude-plugin/plugin.json'])['version']
        (cat/'.claude-plugin/marketplace.json').write_text(json.dumps(dict(name=market,owner={'name':'local lab'},plugins=[dict(name='aiops-m6',source='./plugins/aiops-m6',version=v,description='isolated')])));return v
    stage(old);cmd('marketplace','add',str(cat));cmd('install',pid,'--scope','user');check('0.6.0')
    try:stage(new,new.read_bytes()+b'invalid')
    except ValueError as ex:need(str(ex)=='integrity','unexpected rejection')
    else:raise AssertionError('altered candidate')
    check('0.6.0');print('PASS damaged upgrade rejected before install; existing version still enabled',flush=True)
    stage(new);cmd('validate',str(plug),'--strict');cmd('validate',str(plug),'--strict','--profile','directory');cmd('test',str(plug))
    cmd('marketplace','update',market);cmd('update',pid,'--scope','user');check('0.6.1')
    cmd('disable',pid,'--scope','user');check('0.6.1',False)
    cmd('uninstall',pid,'--scope','user');check(None)
    stage(old);cmd('marketplace','update',market);cmd('install',pid,'--scope','user');check('0.6.0')
    cmd('disable',pid,'--scope','user');check('0.6.0',False);cmd('uninstall',pid,'--scope','user');cmd('marketplace','remove',market);check(None)
    print('PASS two-version lab rollback, valid update, public-directory local precheck, clean removal. No publication.')
