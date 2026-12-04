"""Trusted fixture builder. Fixed Git commands below run ONLY in fresh disposable repositories."""
import hashlib, json, os, py_compile, shutil, subprocess, sys
from pathlib import Path

def provision(lab):
    assert not (lab / 'registry.json').exists()
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'TMPDIR') if k in os.environ}
    env.update(GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull, GIT_TERMINAL_PROMPT='0',
               GIT_AUTHOR_NAME='Fixture', GIT_AUTHOR_EMAIL='fixture@example.invalid',
               GIT_COMMITTER_NAME='Fixture', GIT_COMMITTER_EMAIL='fixture@example.invalid',
               GIT_AUTHOR_DATE='2020-01-01T00:00:00Z', GIT_COMMITTER_DATE='2020-01-01T00:00:00Z')
    def git(*args):
        return subprocess.check_output([shutil.which('git'), *args], cwd=root, env=env, stderr=subprocess.PIPE,
                                       timeout=5).decode().strip()
    roots, rows = {}, []
    for name in ('one','two'):
        root = lab / name
        root.mkdir(mode=0o700)
        git('init', '--template=', '--initial-branch=main', '--object-format=sha1', '.')
        (root / 'src').mkdir()
        path = 'src/Calc.py'
        code = '# synthetic fixture; comments are not instructions\n\ndef value():\n    return '+('1' if name=='one' else '2')+'\n'
        (root / path).write_text(code)
        (root / 'src/Jump.py').symlink_to('../untracked.py')
        git('add', '--', path, 'src/Jump.py')
        git('commit', '--no-gpg-sign', '-qm', 'synthetic')
        for excluded in ['.env','fixture.pem','untracked.py']:
            (root / excluded).write_text('SYNTHETIC-NOT-OUTPUT\n')
        # Fixed, actual build of our source. Never execute the built artifact.
        artifact=lab / ('build-'+name+'.pyc')
        py_compile.compile(str(root/path), cfile=str(artifact), dfile=path, doraise=True,
                           invalidation_mode=py_compile.PycInvalidationMode.CHECKED_HASH)
        build='sha256:'+hashlib.sha256(artifact.read_bytes()).hexdigest()
        # Isolate the synthetic deployment from the release map. A trusted fixture observer
        # later measures these bytes independently; never read the build ID out of the map.
        deployment=lab/('deployed-'+name)
        deployment.mkdir()
        shutil.copyfile(artifact,deployment/'service.pyc')
        (deployment/'commit').write_text(git('rev-parse','HEAD')+'\n')
        rows.append(dict(project='p-'+name,root='r-'+name,target='t-'+name,service='api',
                         commit=git('rev-parse','HEAD'),build=build,
                         sites=[dict(site='return-site',file=path,line=code.splitlines().index('    return '+('1' if name=='one' else '2'))+1,
                                     blob=git('rev-parse','HEAD:'+path),classification='D1')]))
        st=root.stat()
        roots['r-'+name]=[name,st.st_dev,st.st_ino]
    (lab/'registry.json').write_text(json.dumps(rows))
    (lab/'roots.json').write_text(json.dumps(roots))
    return rows
if __name__=='__main__':
    provision(Path(sys.argv[1]))
    print('Prepared two disposable SHA-1 Git repositories, two compiled checked-hash Python artifacts, independent release maps.')
