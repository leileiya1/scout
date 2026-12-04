#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off CGO_ENABLED=0
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
(cd gateway/m3 && go test -count=1 ./... && GOOS=linux GOARCH=arm64 go vet ./... &&
 GOOS=linux GOARCH=arm64 go build -buildvcs=false -trimpath -ldflags='-s -w -buildid=' -o "$tmp/collector" .)
cmp "$tmp/collector" docs/m7/remediation/linux-collector-arm64
shasum -a 256 "$tmp/collector"
bun "${TSC_JS:-$HOME/.bun/install/cache/typescript@5.9.3@@@1/bin/tsc}" --strict --noEmit --target es2022 core/m3/wire.ts
bun tests/m3/frames.ts
