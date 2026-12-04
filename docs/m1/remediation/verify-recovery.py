"""Verify the pre-fix M1 rollback in a disposable copy. Never writes to the project."""
from hashlib import sha256
from pathlib import Path
from shutil import copy2
from subprocess import run
from tempfile import TemporaryDirectory
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MANIFESTS = ("docs/m1/files.sha256", "docs/security/m1-permission-review/files.sha256")


def fingerprint(data):
    return sha256(data).hexdigest()


def manifest(name):
    entries = {}
    for line in (ROOT / name).read_text().splitlines():
        digest, path = line.split("  ", 1)
        if Path(path).is_absolute() or ".." in Path(path).parts or path in entries:
            raise ValueError("invalid manifest path")
        entries[path] = digest
    return entries


def main():
    original, review = (manifest(name) for name in MANIFESTS)
    with TemporaryDirectory() as tmp, ZipFile(HERE / "pre-fix.zip") as archive:
        dest = Path(tmp)
        for name in [*original, *review, *MANIFESTS]:
            (dest / name).parent.mkdir(parents=True, exist_ok=True)
            copy2(ROOT / name, dest / name)
        changed = {p for p, h in original.items() if fingerprint((dest / p).read_bytes()) != h}
        if set(archive.namelist()) != changed or len(archive.namelist()) != len(changed):
            raise ValueError("archive does not exactly cover changed baseline files")
        for name in sorted(changed):
            data = archive.read(name)
            if fingerprint(data) != original[name]:
                raise ValueError("original hash mismatch: " + name)
            (dest / name).write_bytes(data)
        for name in MANIFESTS:
            run(["shasum", "-a", "256", "-c", name], cwd=dest, check=True)
        print(f"Verified rollback of {len(changed)} files in temporary copy: "
              f"{len(original)} M1 and {len(review)} original review entries OK.")


if __name__ == "__main__":
    main()
