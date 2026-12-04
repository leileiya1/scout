"""Exercise reversal of M7 additions only on a disposable copy of the M6 frozen subject."""
import hashlib, shutil, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
MANIFEST = Path('docs/m6/files.sha256')
ADDED = ('docs/m7', 'tests/m7', 'docs/adr/008-local-isolation.md', 'docs/adr/013-release-gates.md')

def copy(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.is_dir():
        shutil.copytree(src, dst)
    else:
        shutil.copy2(src, dst)

with tempfile.TemporaryDirectory(prefix='aiops-m7-recovery-') as tmp:
    saved = Path(tmp) / 'saved'
    work = Path(tmp) / 'copy'
    copy(ROOT / MANIFEST, work / MANIFEST)
    entries = {}
    for row in (work / MANIFEST).read_text().splitlines():
        digest, name = row.split('  ', 1)
        entries[Path(name)] = digest
        copy(ROOT / name, work / name)
    for name in ADDED:
        copy(ROOT / name, work / name)
    for name in ADDED:
        dst = saved / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        (work / name).rename(dst)
    actual = {p.relative_to(work) for p in work.rglob('*') if p.is_file()}
    if actual != set(entries) | {MANIFEST}:
        raise ValueError('Unexpected remaining paths')
    for path, expected in entries.items():
        if hashlib.sha256((work / path).read_bytes()).hexdigest() != expected:
            raise ValueError(f'Original mismatch: {path}')
    print(f'PASS {len(entries)}/{len(entries)} M6 frozen files, original bytes after removing only the M7 additions on an extra copy.')
    print('PASS no extra files, original workspace untouched; this does not test a Marketplace version downgrade.')
