#!/bin/sh
# Installs Scout for every Claude session of this user, or brings an installed one up to date.
# Sessions load the copy made here, never the working copy, so a change half made reaches nobody.
set -eu
from=$(cd "$(dirname "$0")/../mods/watch" && pwd)
to="$HOME/.claude/scout"

claude plugin validate "$from" >/dev/null </dev/null
claude plugin test "$from" </dev/null | tail -3

rm -rf "$to.new"
mkdir -p "$to.new/.claude-plugin" "$to.new/aiops-watch/.claude-plugin"
cp -R "$from/hooks" "$from/README.md" "$from/README.zh-CN.md" "$from/LICENSE" "$to.new/aiops-watch/"
cp "$from/.claude-plugin/plugin.json" "$from/.claude-plugin/icon.svg" "$to.new/aiops-watch/.claude-plugin/"
cat > "$to.new/.claude-plugin/marketplace.json" <<'J'
{ "name": "scout-local", "owner": { "name": "local" }, "plugins": [{ "name": "aiops-watch", "source": "./aiops-watch", "description": "Scout: servers, containers and their fixes" }] }
J
rm -rf "$to.old"
[ ! -e "$to" ] || mv "$to" "$to.old"
mv "$to.new" "$to"
rm -rf "$to.old"

claude plugin marketplace list </dev/null | grep -q scout-local || claude plugin marketplace add "$to" </dev/null
claude plugin list </dev/null | grep -q aiops-watch@scout-local || claude plugin install aiops-watch@scout-local --scope user </dev/null
echo "Installed. New sessions load it; in one that is open, run /reload-plugins."
echo "To remove it: claude plugin uninstall aiops-watch@scout-local && claude plugin marketplace remove scout-local && rm -rf $to"
