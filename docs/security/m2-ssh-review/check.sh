#!/bin/sh
# 0 clean measurements, 1 measured policy failure, 2 setup/incomplete run.
set -eu
cd "$(dirname "$0")/../../.."
d=docs/security/m2-ssh-review
[ "$(shasum -a 256 docs/m2/files.sha256 | cut -d' ' -f1)" = eb6d0190d169f9526dff3f6f1252bc2c557bab1146c9705a45b69738cd6742a9 ] || exit 2
shasum -a 256 -c docs/m2/files.sha256 >/dev/null || exit 2
p=$(mktemp -d)
trap 'rm -rf "$p"' EXIT
trap 'exit 2' HUP INT TERM
for f in scripts/verify-m2-linux.sh docs/m2/aiops-gateway-linux-arm64 core/m2/*.ts tests/m2/frames.ts tests/m2/linux-lab.sh tests/m2/transport.py gateway/m2/deploy/sshd_config.lab; do
 mkdir -p "$p/$(dirname "$f")"; cp -p "$f" "$p/$f"
done
# No edits to the worktree or executable. Append observations only to the disposable test driver.
printf '\n' >> "$p/tests/m2/transport.py"; cat "$d/observe.py" >> "$p/tests/m2/transport.py"
if ! "$p/scripts/verify-m2-linux.sh" >"$p/log" 2>&1; then tail -20 "$p/log" >&2; exit 2; fi
python3 - "$p/log" <<'PY'
import json,sys
from pathlib import Path
log=Path(sys.argv[1]).read_text().splitlines()
rows=[json.loads(line.removeprefix('M2REVIEW ')) for line in log if line.startswith('M2REVIEW ')]
if not rows or len({r['id'] for r in rows})!=len(rows) or rows[-1]['id']!='revocation.restored-control' or not any('temporary test keys removed.' in x for x in log):
    sys.exit(2)
for r in rows:print(json.dumps(r,sort_keys=True))
n=sum(r['status']=='FAIL' for r in rows)
print(json.dumps(dict(checks=len(rows),passes=len(rows)-n,failures=n,vm_cleanup=True)))
sys.exit(1 if n else 0)
PY
