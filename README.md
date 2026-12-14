# Scout

Scout watches your Linux servers over SSH from a panel in Claude, and when a service throws an error, has Claude fix the code: a failing test first, then the fix, your tests, a second Claude's review, and a pull request you decide on. Nothing is installed on the servers, and Scout never changes them, except for a container restart you press yourself.

中文说明：[mods/watch/README.zh-CN.md](mods/watch/README.zh-CN.md)

![An error appears on two servers, Claude fixes it, the fix is checked, you press Merge, and Scout watches the release](mods/watch/docs/demo.gif)

Install it in Claude Code:

```
/plugin install scout --marketplace leileiya1/scout
```

What it needs, how to start, and what it keeps and never sends to Claude: [mods/watch/README.md](mods/watch/README.md).

<sub>The research behind it (the read-only ops Mod's milestones and its security baseline) is kept in [docs/](docs/README.md).</sub>
