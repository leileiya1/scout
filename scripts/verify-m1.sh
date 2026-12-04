#!/bin/sh
# Developer-only runner; not loaded by the Mod. No package resolution over the network.
set -eu
cd "$(dirname "$0")/.."
bun_bin=$(command -v bun)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
trap 'exit 130' HUP INT TERM
offline() {
  env -i HOME="$tmp" TMPDIR="$tmp" PATH=/usr/bin:/bin LANG=C \
    /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$@"
}
if [ -n "${TSC_JS:-}" ]; then
  compiler=$TSC_JS
else
  compiler="$HOME/.bun/install/cache/typescript@5.9.3@@@1/bin/tsc"
fi
[ -f "$compiler" ] || { echo 'Set TSC_JS to an existing TypeScript 5.9.3 bin/tsc; not downloading.' >&2; exit 1; }
ver=$(offline "$bun_bin" "$compiler" --version)
[ "$ver" = 'Version 5.9.3' ] || { echo "Unexpected TypeScript: $ver" >&2; exit 1; }
echo "Bun $(offline "$bun_bin" --version); TypeScript $ver"
echo 'strict tsc -p core/m1 (no emit)'
offline "$bun_bin" "$compiler" -p core/m1
echo 'tsc EXIT 0; bun test ./tests/m1 --coverage'
offline "$bun_bin" test ./tests/m1 --coverage
# A module-lifetime latch cannot be reset for another test. Exercise it in a fresh host.
echo 'host emergency-stop suite (separate process)'
offline "$bun_bin" test ./tests/m1-host
echo 'M1 suite EXIT 0'
