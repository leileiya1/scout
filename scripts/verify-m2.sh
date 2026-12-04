#!/bin/sh
# Offline build and protocol checks. Does not create a VM or open an SSH session.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
export GOENV=off GOWORK=off GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local CGO_ENABLED=0
(cd gateway/m2 && go version && go test -v ./... && go vet ./... && go test -fuzz=FuzzProtocol -fuzztime=2s -parallel=2 &&
 for n in 1 2; do GOOS=linux GOARCH=arm64 go build -mod=readonly -buildvcs=false -trimpath -ldflags='-s -w -buildid=' -o "$tmp/gw$n" .; done)
cmp "$tmp/gw1" "$tmp/gw2"
cmp "$tmp/gw1" docs/m7/remediation/aiops-gateway-linux-arm64
file "$tmp/gw1"
shasum -a 256 "$tmp/gw1"
bun "${TSC_JS:-$HOME/.bun/install/cache/typescript@5.9.3@@@1/bin/tsc}" --strict --noEmit --target es2022 core/m2/wire.ts core/m2/ssh.ts
bun run tests/m2/frames.ts
