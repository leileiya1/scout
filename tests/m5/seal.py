"""Development-only packaging: write a synthetic, reviewed metadata fixture, never source/code from the repo."""
from pathlib import Path
import hashlib,json,sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from fixture import provision
from bridge import run
lab=Path(sys.argv[1])
row=provision(lab)[0]
site=row['sites'][0]
v=run(lab,{'root':row['root'],'commit':row['commit'],'file':site['file']})
assert v=={'head':row['commit'],'blob':site['blob']}
obs=dict(project='p-one',target='t-one',service='api',site='return-site',evidence='ev-one',
         commit=(lab/'deployed-one/commit').read_text().strip(),
         build='sha256:'+hashlib.sha256((lab/'deployed-one/service.pyc').read_bytes()).hexdigest())
assert obs['build']==row['build'] and obs['commit']==row['commit']
Path(sys.argv[2]).write_text(''.join('export const '+key+'='+json.dumps(data)+'\n'
                                    for key,data in [('row',row),('observation',obs),('verified',v)]))
