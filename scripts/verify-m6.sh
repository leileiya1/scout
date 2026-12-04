#!/bin/sh
# macOS arm64 development harness. Native tests and local TypeScript only, no real HOME/Target.
set -eu
cd "$(dirname "$0")/..";repo=$(pwd -P)
umask 077
p=$(mktemp -d /tmp/aiops-m6check.XXXXXXXX)
trap 'rm -rf "$p"' EXIT
trap 'exit 130' HUP INT TERM
m="$p/mod";mkdir "$p/work" "$p/home" "$p/config" "$p/tmp"
cli=$(command -v claude);py=$(command -v python3);bun=$(command -v bun)
tsc=${TSC_JS:-"$HOME/.bun/install/cache/typescript@5.9.3@@@1/bin/tsc"}
safe(){
 env -i HOME="$p/home" TMPDIR="$p/tmp/" PATH=/usr/bin:/bin CLAUDE_CONFIG_DIR="$p/config" \
 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1 CLAUDE_CODE_USE_BEDROCK=1 AWS_REGION=us-east-1 AWS_EC2_METADATA_DISABLED=true \
 /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$@"
}
safe "$py" -I -B scripts/stage-m6.py "$m"
v=$(safe "$cli" --version); echo "$v"; test "$v" = '2.1.335 (Claude Code)'
safe "$bun" tests/m6/surface.mjs "$(dirname "$tsc")/../lib/typescript.js" "$m"
safe "$bun" test tests/m6/flow.test.ts
cd "$p/work"
safe "$py" -B -I "$repo/tests/m5/host_types.py" "$cli" "$m"
d="$m/.claude-plugin/types/claude-code/index.d.ts";shasum -a 256 "$d"
test "$(shasum -a 256 "$d"|cut -d' ' -f1)" = 0473c4145bc63d184095abdbc6a1ab5513095eaa8f621f73a061073bf418e9b7
safe "$bun" "$tsc" -p "$m" --strict --noEmit
safe "$cli" plugin validate "$m" --strict
safe "$cli" plugin test "$m"
# Optional PTY capture path (absolute); default is ephemeral. No real accounts, model or loopback required.
peer="$p/peer";mkdir -p "$peer/hooks" "$peer/.claude-plugin"
cp "$repo/tests/m6/peer/register.ts" "$peer/hooks/"
cp "$m/hooks/hooks.json" "$peer/hooks/hooks.json"
printf '%s\n' '{"name":"aiops-peer","version":"0.0.1","description":"Synthetic ownership test witness"}' >"$peer/.claude-plugin/plugin.json"
safe "$py" -B -I "$repo/tests/m6/terminal.py" "$cli" "$m" "${M6_PTY_CAPTURE:-$p/terminal.ansi.gz}"
echo 'M6 suite EXIT 0'
