"""Re-run the frozen 58-check review on a specifically re-pinned copy. Needs M2_LAB_IMAGE."""
from hashlib import sha256
from pathlib import Path
from shutil import copy2
from subprocess import run
from tempfile import TemporaryDirectory
import sys

here = Path(__file__).resolve().parent
repo = here.parents[2]
review = Path("docs/security/m2-ssh-review")
manifest = Path("docs/m2/files.sha256")
old = "eb6d0190d169f9526dff3f6f1252bc2c557bab1146c9705a45b69738cd6742a9"
new = "ea9770ba97b778638b95f818966fa6dd9e9c4d311efc8efd0ee6d1ae079716c0"
pinned = {"check.sh": "b2c1907602ba000ef5ca920d70ff953e72111aee548c5ab48ad43f7bf493a93d",
          "observe.py": "4cf4ffd33f9cc6ea15ce8657bba80b82305e5d8149c8312fab852efb7ab8ada8"}


def digest(p):
    return sha256(p.read_bytes()).hexdigest()


def main():
    subject = here / "subject.sha256"
    if digest(repo / manifest) != old or digest(subject) != new:
        return 2
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        for line in subject.read_text().splitlines():
            checksum, name = line.split("  ", 1)
            dst = work / name
            dst.parent.mkdir(parents=True, exist_ok=True)
            copy2(repo / name, dst)
            if digest(dst) != checksum:
                return 2
        copy2(subject, work / manifest)
        (work / review).mkdir(parents=True)
        for name, expected in pinned.items():
            dst = work / review / name
            copy2(repo / review / name, dst)
            if digest(dst) != expected:
                return 2
        check = work / review / "check.sh"
        code = check.read_bytes()
        if code.count(old.encode()) != 1:
            return 2
        check.write_bytes(code.replace(old.encode(), new.encode()))
        return run([check], cwd=work).returncode


if __name__ == "__main__":
    sys.exit(main())
