#!/bin/sh
# Developer-only verification; no user repo discovery or plugin registration.
set -eu
cd "$(dirname "$0")/.."
umask 077
p=$(mktemp -d /tmp/aiops-m5.XXXXXXXX)
trap 'rm -rf "$p"' EXIT
trap 'exit 130' HUP INT TERM
mkdir "$p/home" "$p/tmp" "$p/lab"
tsc=${TSC_JS:-"$HOME/.bun/install/cache/typescript@5.9.3@@@1/bin/tsc"}
bun_bin=$(command -v bun); python=$(command -v python3); git_bin=$(command -v git)
offline(){
 env -i HOME="$p/home" TMPDIR="$p/tmp/" PATH="$(dirname "$git_bin"):/usr/bin:/bin" LC_ALL=C \
   /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$@"
}
ver=$(offline "$bun_bin" "$tsc" --version); test "$ver" = 'Version 5.9.3'
echo "TypeScript $ver"; offline "$bun_bin" --version; offline "$python" -V; offline "$git_bin" --version
echo 'strict / noEmit (offline)'
offline "$bun_bin" "$tsc" --strict --noEmit --target es2022 --module esnext --moduleResolution bundler core/m5/*.ts
offline "$bun_bin" tests/m5/surface.mjs "$(dirname "$tsc")/../lib/typescript.js"
offline "$bun_bin" test tests/m5/resolver.test.ts
offline "$python" -I -B tests/m5/reader_test.py
offline "$python" -I -B tests/m5/fixture.py "$p/lab"
offline "$bun_bin" tests/m5/live.ts "$p/lab" "$python"
echo 'M5 verification EXIT 0'
