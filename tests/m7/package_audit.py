"""Frozen ZIP audit plus a disposable offline Marketplace lifecycle; no real profile writes."""
import hashlib,json,os,shutil,stat,subprocess as sp,tempfile,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
ZIP=ROOT/'docs/m6/aiops-m6-local.zip'
PIN='cb90403e7de45912123a562dc3e1abedb1cc9e67c755a9e5137d4dc73cc444db'
def require(v,msg):
    if not v:raise RuntimeError(msg)
def verify(data):
    require(hashlib.sha256(data).hexdigest()==PIN,'artifact integrity')
def main():
    data=ZIP.read_bytes();verify(data)
    try:verify(data+b'fixture')
    except RuntimeError:print('PASS changed copy rejected before staging')
    else:raise RuntimeError('integrity check missing')
    with tempfile.TemporaryDirectory(prefix='m7-release-') as tmp:
        d=Path(tmp);catalog=d/'catalog';plug=catalog/'plugins/aiops-m6'
        for n in ['home','tmp','config','project-a','project-b','catalog/.claude-plugin']: (d/n).mkdir(parents=True)
        expected={'.claude-plugin/plugin.json','README.md','hooks/hooks.json','hooks/register.ts','tests/pane.test.ts',
                  'core/m1/registry.ts','core/m1/validation.ts','core/m6/workflow.ts','core/m6/policy.ts','core/m6/display.ts'}
        with zipfile.ZipFile(ZIP) as z:
            require(sorted(z.namelist())==sorted('aiops-m6/'+n for n in expected),'member inventory')
            for m in z.infolist():
                n=m.filename.removeprefix('aiops-m6/')
                require(stat.S_ISREG(m.external_attr>>16) and m.file_size<=65536,'member bounds or type')
                b=z.read(m);src=ROOT/n if n.startswith('core/') else ROOT/'mods/m6'/n
                require(b==src.read_bytes(),'source mismatch')
                p=plug/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b)
                print('member',n,hashlib.sha256(b).hexdigest())
        print('PASS exact ZIP members, source bytes and member types')
        product='aiops-m6';market='m7-local-audit';pid=product+'@'+market
        (catalog/'.claude-plugin/marketplace.json').write_text(json.dumps(dict(name=market,owner={'name':'Local Audit'},
               description='Temporary offline test only',plugins=[dict(name=product,source='./plugins/aiops-m6',description='Sealed fixture')])))
        cli=shutil.which('claude');env=dict(PATH='/usr/bin:/bin',HOME=str(d/'home'),TMPDIR=str(d/'tmp')+'/',CLAUDE_CONFIG_DIR=str(d/'config'),
             CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1',DISABLE_AUTOUPDATER='1',AWS_EC2_METADATA_DISABLED='true',CLAUDE_CODE_USE_BEDROCK='1',AWS_REGION='us-east-1')
        def call(*args,accept=(0,),cwd='project-a'):
            r=sp.run(['/usr/bin/sandbox-exec','-p','(version 1)(allow default)(deny network*)',cli,'plugin',*args],
                     cwd=d/cwd,env=env,capture_output=True,text=True,timeout=45)
            print('$ claude plugin',*args,'[cwd='+cwd+']','exit',r.returncode,flush=True)
            print(r.stdout,r.stderr,flush=True)
            require(r.returncode in accept,'unexpected CLI outcome')
            return r
        def check(enabled):
            result=json.loads(call('list','--json',cwd='project-b').stdout)
            rows=[r for r in result if r['id']==pid]
            if enabled is None:require(not rows,'still installed')
            else:require(len(rows)==1 and rows[0]['enabled'] is enabled and rows[0]['scope']=='user','wrong state')
        call('validate',str(plug),'--strict')
        rc=call('validate',str(plug),'--strict','--profile','directory',accept=(0,1)).returncode
        print('PUBLIC_DIRECTORY_EXIT',rc)
        call('test',str(plug))
        check(None);call('marketplace','add',str(catalog))
        call('install',pid,'--scope','user');check(True)
        call('disable',pid,'--scope','user');check(False)
        call('enable',pid,'--scope','user');check(True)
        call('uninstall',pid,'--scope','user');check(None)
        call('install',pid,'--scope','user');check(True)
        call('uninstall',pid,'--scope','user');call('marketplace','remove',market);check(None)
    print('PASS pinned package clean local install, visibility in second project, disable/enable, removal, same-version reinstall and cleanup')
if __name__=='__main__':main()
