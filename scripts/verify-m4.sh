#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
p=$(mktemp -d); trap 'rm -rf "$p"' EXIT
export GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off CGO_ENABLED=0
# Reuse the frozen M3 entry/parser (same identity, target, lock, and limits).
cp gateway/m3/main_linux.go gateway/m3/wire.go gateway/m4/*.go "$p/"
printf 'module aiops.local/passive-runtime\n\ngo 1.23\n' > "$p/go.mod"
(cd "$p" && GOOS=linux GOARCH=arm64 go vet ./... && GOOS=linux GOARCH=arm64 go build -mod=readonly -buildvcs=false -trimpath -ldflags='-s -w -buildid=' -o collector .)
case "${1:-check}" in
 build) cp "$p/collector" docs/m7/remediation/runtime-inspect-arm64;;
 check) cmp "$p/collector" docs/m7/remediation/runtime-inspect-arm64;;
 *) exit 2;;
esac
file "$p/collector"; shasum -a 256 "$p/collector"
bun "${TSC_JS:-$HOME/.bun/install/cache/typescript@5.9.3@@@1/bin/tsc}" --strict --noEmit --target es2022 core/m4/*.ts
/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$(command -v bun)" test ./tests/m4
tsc_js=${TSC_JS:-$HOME/.bun/install/cache/typescript@5.9.3@@@1/bin/tsc}
bun tests/m4/surface.mjs "$(dirname "$tsc_js")/../lib/typescript.js"
