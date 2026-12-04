#!/bin/sh
# Developer-only, macOS; does not write to reports or start a Claude session.
set -eu
cd "$(dirname "$0")/../../.."
bin=$(command -v bun)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 130' HUP INT TERM
compiler=${TS_API_JS:-"$HOME/.bun/install/cache/typescript@5.9.3@@@1/lib/typescript.js"}
[ -f "$compiler" ] || { echo 'Set TS_API_JS to an installed TypeScript 5.9.3 lib/typescript.js' >&2; exit 2; }
offline() {
  env -i HOME="$work" TMPDIR="$work" LANG=C PATH=/usr/bin:/bin \
  /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' \
  "$bin" run --no-install "$@"
}
offline ./docs/security/m1-permission-review/surface.mjs "$compiler"
offline ./docs/security/m1-permission-review/review.ts
