# Scout

Scout watches your Linux servers over SSH and, when a service throws an error, has Claude fix the code: a failing test first, then the fix, your tests, a second Claude's review, and a pull request. You decide what gets merged. Nothing is installed on the servers, and Scout never changes them, except for a container restart you press yourself.

![An error appears on two servers, Claude fixes it, the fix is checked, you press Merge, and Scout watches the release](docs/demo.gif)

<sub>All pictures here are drawn from the panel's own code with made-up servers and data; the animation is sped up.</sub>

中文说明：[README.zh-CN.md](README.zh-CN.md). The panel is in English by default; switch to Chinese in Settings or on the welcome page.

## What you need

- macOS with Claude Code (the desktop app shows the panel; the terminal shows a text version).
- Servers in your `~/.ssh/config` that you can reach with your key, no password. Linux; Docker or Podman for containers.
- For fixes: a local clone of each service's code with an `origin` remote you can push to. For pull requests: a GitHub repository and the `gh` CLI, logged in.

## Install

```
/plugin install scout --marketplace leileiya1/scout
```

Then open the panel with `/scout panel`, or it opens by itself in the desktop app.

## Getting started

1. The welcome page lists the servers in your SSH config. Press **Connect** on one. Scout reconnects by itself from then on.
2. Scout looks at what the server runs and lists the containers and services built from GitHub projects you can push to. It finds their code on your Mac (or downloads it with `gh repo clone`). Press **Turn on**, and their errors get fixed.
3. You can also open any container, type its code folder, and optionally ` -- <test command>`.

When a connection fails, Scout says why in plain words: host key not trusted yet, host key changed, key refused, unknown host, refused, or timed out.

## What it does

**Watching.** CPU, memory and disk of each server, every container's state and use, systemd services and log files you add. Disk use is forecast ("full in about 9 days"). CPU is compared with each server's own usual level, so a busy server is not an alarm.

**Searching logs.** At the top of the Servers page, type an order number, a request ID or a phrase and pick 15 minutes, 1 hour or 24 hours, and all servers or one. Each server is searched over one SSH connection, every container on it plus the services and log files you added (log files have no common time format, so their last 20,000 lines). Results are newest first, at most 100; press one to see the two lines before and after. The words are matched literally, never as a pattern or a command, and are 2 to 100 characters on one line. Each server stops starting new sources after 20 seconds and each source after 15. Passwords, tokens, keys and cookies are blanked out before anything is shown. What you searched for stays visible where it stands alone, so a 32-character trace ID is not hidden as a secret. Results live only in memory: never written to disk, never sent to Claude.

Below the server cards, “Top containers” lists the 10 busiest running containers across all connected servers, by CPU or by memory, each with the server it runs on. Press one to open that server and that container. It uses the same 15-second sample as the cards, with no extra connection. Small wobbles do not reorder the list (within 5 CPU points or 10% memory), so rows do not jump every 15 seconds. It stays in the panel and is never sent to Claude.

**Finding errors.** Stack traces from Python, Node.js, Java (and Kotlin, Scala) and Go, at the first frame in your own code, and for Java in the root cause; crashes and out-of-memory exits. The same error is one problem however often or wherever it happens, with its count and hourly trend. If it began right after a container was redeployed, Scout says so: "Began 3 minutes after web was redeployed at 14:02 (version abc1234)".

**Fixing.** A background Claude works on a temporary clone in a sandbox, with no network and no access to your credentials. It can write only in that clone, in a cache folder beside it, and in new folders made by `mktemp`. It writes a test that fails, fixes the code, and Scout runs your tests again. A second Claude reviews the change. Scout pushes a `fix/` branch and opens a PR; it never pushes to `main` and never force-pushes. At most 15 minutes and $2 per fix, and 5 fixes an hour by default.

**When the server runs older code.** The fix is always made on the latest `main`. When the server runs an earlier commit and the failing file changed since, Claude also gets that commit's code around the failing line and what changed in the file since, so a line that moved is not misread. If the latest code already fixed it, nothing is changed and the error says "fixed in newer code; release it". The running commit comes from the image's `org.opencontainers.image.revision` label, or for a systemd service from the `.git` of its working folder (only `HEAD` and the branch file are read; git is not run there). When it is unknown, the error says so, as its line may not match the latest code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/fixes-dark.png">
  <img src="docs/fixes.png" alt="The list of problems with a fix opened: what it changes, why it counts as small, and where the error was seen">
</picture>

**Deciding.** Each fix is judged small or big by fixed rules: few lines, no login, payment, schema, dependency or deployment files, a test that proves it, a clean review, green CI. The panel shows why, with a confidence label. Merge, send back with a note, drop or undo, with five seconds to change your mind.

**Auto-merge, earned.** Per project, off by default. Once on, a project is first on trial: a week of watching and three of your own merges that held. A fix merged by itself that is later undone, comes back, or is followed by a new error stops auto-merging until you turn it on again.

**After the release.** Scout follows a merged fix to the server (by the image's `org.opencontainers.image.revision` label) and watches for an hour. If the same error comes back it fixes once more. If a new error starts where the fix went out, it points at the fix and offers **Roll back** in one press.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/servers-dark.png">
  <img src="docs/servers.png" alt="A server with its CPU, memory, disk and containers, and Claude's answer to why checkout is slow">
</picture>

**Asking.** "Ask Claude" about a container's log, or ask a whole server a question ("why is it slow?"). For a server, Claude can only pick from twelve fixed read-only checks (top processes, memory, disk wait, ports, restarts, OOM kills, failed units and the like); you press to run them, see the results with secrets blanked out, and press again to send.

**Less noise.** Notifications only for what needs you, at most every 10 minutes per thing, one notification for the same thing on several servers, and "recovered" when it mends. Before a planned restart or move, put a server under maintenance from its card for 30 minutes to 2 hours: no notifications, containers stopping are not errors, code errors are still fixed, and if it is still down when maintenance ends you are told. Each server's card also shows its history: CPU and memory over the last 6 hours, 24 hours or 7 days, one point every 5 minutes (CPU's mean, with its peak dashed), kept for 7 days in `~/.scout/metrics.json`. Times when Claude was closed or the Mac slept are left blank. Releases are blue lines and problems red ones (from Activity, which keeps three days), so you can see whether a spike came right after a release. Add a health check to a server from its card (an address such as `http://127.0.0.1:8080/health`) or with `/scout health web-1 http://127.0.0.1:8080/health name=api`: Scout asks it with `curl` on that server every 30 seconds, over the same ssh connection, so a port open only on the server works too. Two failures in a row (refused, timed out, 4xx/5xx) is "not answering", three answers over 2 seconds is "slow"; each is notified once, and so is the recovery. Only on a connected server, up to 10 each, http and https only; the server needs `curl`. Addresses and results stay in the panel and never go to Claude. The servers page lists which version of each container runs where, by its commit label or image tag, and an error says when it is only on one version. Mute a container from the Activity page, leave an error alone, and get a daily summary at 9 in the morning for what was not worth a notification.

A server's card can also watch certificates: enter a domain (with a port, or paste an https address), or run `/scout cert web-1 shop.example.com`. Scout reads the certificate from that server with an `openssl s_client` handshake, taking only the expiry date and the issuer and sending no request. It reads again every 6 hours, or after 10 minutes when it could not read. Each domain shows the days left, the date and the issuer: orange within two weeks, red within three days or once expired, and the server joins those that need a look. You are notified at 14 days, at 3 days and on expiry, once each; a stage said in the last three days is not said again after Claude restarts. A renewal goes on the timeline. Let's Encrypt renews at 30 days left, so 14 days left usually means renewal is broken. It reads the certificate that server itself presents, so for a domain behind a CDN that may be the CDN's. The server needs openssl. Domains stay in the panel and are never sent to Claude.

**Anywhere.** A row above the prompt in any Claude session while something waits ("Scout · 2 waiting for you · 1 ready to merge"). On the Claude mobile app, a compact panel with the same buttons.

**On record.** Every change, by you, by Scout or by Claude, is kept for 90 days in Settings → Activity record.

## What leaves your Mac

| Goes to | What |
|---|---|
| Claude, for a fix | The error's class, file and line, counts, and how the running version relates to the code. Never log text, error messages, server names or numbers. |
| Claude, when you press Ask | Container name, image, state and the last log lines, or a server's numbers and check results, with anything that looks like a password, key, token, email or IP blanked out. Never the server's name. You see it before it goes. |
| GitHub | The branch and the PR: Claude's explanation of the fix and the review, with `@` mentions defused. Commits use your git identity. |
| Your servers | Read-only commands over your own SSH, plus `docker restart` when you press Restart. |

Everything Scout keeps is in `~/.scout/`: `config.json` (settings), `state.json` (errors and read positions), `events.json` (the last three days), `audit.json` (the record), `disk.json` (disk history), `metrics.json` (CPU and memory history). Log text is never written to disk. Earlier versions kept them in `~/.aiops-watch/`; the first start of this one moves those files over.

## Commands

| Command | Does |
|---|---|
| `/scout panel` | Open the panel |
| `/scout` | Status in words |
| `/scout add <server> <container \| service:unit \| file:/path> <code folder> [root=/app] [-- test command]` | Watch and fix one more thing |
| `/scout remove <server> <container>` | Stop fixing it |
| `/scout check` | Check every server and code folder again |
| `/scout pause` / `resume` | Stop and resume watching and new fixes |
| `/scout retry <number>` | Fix an error again |

Merging, closing, undoing and restarting have no command: only a press in the panel does them.

## Limits

- The tests have no network beyond your Mac talking to itself, which is enough for a test that starts its own server, but not for one that needs a remote database or API.
- A service that slows down or returns errors without printing a stack trace is not caught as a code error: add a health check for it.
- With your Mac asleep or Claude closed, nothing happens; errors from the time away are read on the next start (up to a day back).
- Dependencies come from your Mac, not from the network. Node.js projects, workspaces included, get a copy of the `node_modules` in your code folder, so install there first and keep it in step with `main`; Go and Maven (3.9 or later) use their caches. Yarn Plug'n'Play and Python virtual environments inside the project are not brought along.
- The test command runs with Claude's own `PATH`. If `npm` or `node` is not on it, name it in the command: `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test`.
- Errors are read from a trace on lines of its own. A trace inside one line of JSON, or in a format of a framework's own (Gin's recovery log, for one), is not recognised.

## Uninstall

```
/plugin uninstall scout
```

Your settings and records stay in `~/.scout/` until you delete that folder.

## Development

```
claude plugin test .
claude plugin validate .
```
