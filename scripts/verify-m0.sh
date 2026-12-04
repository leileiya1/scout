#!/bin/sh
# macOS development harness; never included inside the plugin.
set -eu
mode=${1:-test}
case "$mode" in test|terminal|marketplace) ;; *) echo 'expected: test | terminal | marketplace' >&2; exit 2;; esac
root=$(cd "$(dirname "$0")/.." && pwd -P)
cli=$(command -v claude)
umask 077
work=$(mktemp -d /tmp/aiops-m0-check.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT TERM HUP
mkdir "$work/home" "$work/config" "$work/work" "$work/other"
# Do not copy generated declarations, Finder metadata or unexpected files into a catalog.
for f in .claude-plugin/plugin.json hooks/hooks.json hooks/register.ts tests/probe.test.ts types/index.d.ts marker.txt README.md; do
  mkdir -p "$work/mod/$(dirname "$f")"
  cp "$root/probes/m0/$f" "$work/mod/$f"
done
cd "$work/work"
deny='(version 1)(allow default)(deny network*)'
# Tool registration on the terminal host needs loopback; never allow non-loopback IP.
policy=$deny
host_cli() {
  env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin TERM=xterm-256color LANG=en_US.UTF-8 \
    HOME="$work/home" TMPDIR="$work/" CLAUDE_CONFIG_DIR="$work/config" \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_USE_BEDROCK=1 AWS_REGION=us-east-1 AWS_EC2_METADATA_DISABLED=true \
    CLAUDE_CODE_NO_FLICKER=1 /usr/bin/sandbox-exec -p "$policy" "$cli" "$@"
}
v=$(host_cli --version); echo "$v"
[ "$v" = '2.1.332 (Claude Code)' ] || { echo 'Unverified build: repeat M0 before accepting.' >&2; exit 1; }
case "$mode" in
  test)
    host_cli plugin validate "$work/mod" --strict
    host_cli plugin test "$work/mod" ;;
  terminal)
    [ -t 0 ] || { echo 'Requires a real interactive terminal.' >&2; exit 1; }
    policy="$deny(allow network-inbound network-bind (local ip \"localhost:*\"))(allow network-outbound (remote ip \"localhost:*\"))"
    host_cli --strict-mcp-config --restricted --setting-sources "" --tools Read --permission-mode dontAsk --plugin-dir "$work/mod"
    if command -v tsc >/dev/null && [ -f "$work/mod/tsconfig.json" ]; then
      tsc -p "$work/mod" --noEmit
    else
      echo 'Optional tsc recheck not run: needs tsc on PATH and generated declarations.'
    fi ;;
  marketplace)
    mkdir -p "$work/catalog/.claude-plugin" "$work/catalog/plugins"
    cp "$root/docs/m0/evidence/marketplace.fixture.json" "$work/catalog/.claude-plugin/marketplace.json"
    mv "$work/mod" "$work/catalog/plugins/aiops-m0"
    host_cli plugin validate "$work/catalog" --strict
    host_cli plugin marketplace add "$work/catalog"
    host_cli plugin install aiops-m0@aiops-m0-fixture --scope user
    cd "$work/other"
    host_cli plugin list
    host_cli plugin uninstall aiops-m0@aiops-m0-fixture --scope user
    host_cli plugin marketplace remove aiops-m0-fixture
    host_cli plugin list ;;
esac
