#!/bin/sh
# A temporary native Mod for test kit only. The host never gets a path or capability for the repositories.
set -eu
cd "$(dirname "$0")/.."
umask 077
p=$(mktemp -d /tmp/aiops-m5host.XXXXXXXX)
trap 'rm -rf "$p"' EXIT
trap 'exit 130' HUP INT TERM
repo=$(pwd -P); bun_bin=$(command -v bun); tsc=${TSC_JS:-"$HOME/.bun/install/cache/typescript@5.9.3@@@1/bin/tsc"}
cli=$(command -v claude); py=$(command -v python3); git_bin=$(command -v git)
m="$p/mod"
mkdir -p "$p/home" "$p/config" "$p/tmp" "$p/work" "$p/lab" "$m/.claude-plugin" "$m/hooks" "$m/tests" "$m/core/m5" "$m/core/m1"
safe(){
 env -i HOME="$p/home" TMPDIR="$p/tmp/" PATH="$(dirname "$git_bin"):/usr/bin:/bin" CLAUDE_CONFIG_DIR="$p/config" \
   CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1 CLAUDE_CODE_USE_BEDROCK=1 AWS_REGION=us-east-1 AWS_EC2_METADATA_DISABLED=true \
   /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$@"
}
v=$(safe "$cli" --version); echo "$v"; test "$v" = '2.1.332 (Claude Code)'
safe "$py" -B -I tests/m5/seal.py "$p/lab" "$m/hooks/sealed.ts"
cp core/m5/*.ts "$m/core/m5/"; cp core/m1/registry.ts core/m1/validation.ts "$m/core/m1/"
cp tests/m5/mod/README.md "$m/README.md"
cp tests/m5/mod/register.ts "$m/hooks/"; cp tests/m5/mod/proof.test.ts "$m/tests/"
printf '%s\n' '{"name":"aiops-m5-proof","version":"0.0.1","author":{"name":"AI Ops Mod project"},"description":"Offline synthetic locator; no target or source access."}' >"$m/.claude-plugin/plugin.json"
printf '%s\n' '{"modules":["./register.ts"]}' >"$m/hooks/hooks.json"
cd "$p/work"
safe "$cli" plugin validate "$m" --strict
safe "$cli" plugin test "$m"
safe "$py" -B -I "$repo/tests/m5/host_types.py" "$cli" "$m"
d="$m/.claude-plugin/types/claude-code/index.d.ts"
head -1 "$d"; shasum -a 256 "$d"
test "$(shasum -a 256 "$d" |cut -d' ' -f1)" = 6b4affdbfe1dac358012190d564fa5c29e996df96c58e658fc9667e293c77343
safe "$bun_bin" "$tsc" --strict --noEmit -p "$m/tsconfig.json"
echo 'native declaration fingerprint + strict typecheck EXIT 0'
