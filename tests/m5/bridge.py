"""Test supervisor only, not a plugin entry. Maps opaque IDs via out-of-repository trusted bindings."""
import json, os, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'local/m5'))
from git_metadata import NOFOLLOW, resolve

def run(lab, q):
    if set(q)!={'root','commit','file'}:
        raise ValueError
    roots=json.loads((lab/'roots.json').read_text())
    name,dev,ino=roots[q['root']]
    fd=os.open(lab,NOFOLLOW|os.O_DIRECTORY)
    try:
        root=os.open(name,NOFOLLOW|os.O_DIRECTORY,dir_fd=fd)
        try: return resolve(root,(dev,ino),q['commit'],q['file'])
        finally: os.close(root)
    finally: os.close(fd)
if __name__=='__main__':
    try:
        data=sys.stdin.buffer.read(513)
        if len(data)>512: raise ValueError
        result=run(Path(sys.argv[1]),json.loads(data))
        print(json.dumps(result,separators=(',',':')))
    except Exception:
        sys.exit(2)  # never forward paths, object data, tracebacks or stderr
