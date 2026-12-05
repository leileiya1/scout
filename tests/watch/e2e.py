"""The whole loop with a live Claude: two servers, one error on both, a second window, and an error while everything is closed.
Uses the model, budget capped. The mod keeps its files in <new-dir>, not in ~/.aiops-watch.
Usage: e2e.py <new-dir>                      servers are stand-ins on this machine
       e2e.py <new-dir> <ssh-name> <ssh-name>  throwaway containers on real servers
       e2e.py <new-dir> --github <owner/repo>  stand-in servers, but a real GitHub repository used for nothing else:
                                               opens two pull requests there and leaves them open"""
import json, os, subprocess, sys, threading, time
from pathlib import Path
from labs import FakeLab, RealLab, here


class Demo:
    """The demo project, with work in progress in it, and its local bare remote."""

    def __init__(self, root, slug=None):
        self.root = Path(root)
        self.shop = Path(subprocess.check_output(["sh", str(here / "demo.sh"), str(root)], text=True).strip())
        self.remote = str(self.root / "remote.git")
        if slug:
            self.remote = f"https://github.com/{slug}.git"
            subprocess.check_call(["git", "remote", "set-url", "origin", self.remote], cwd=self.shop)
            if "refs/heads/main" in subprocess.check_output(["git", "ls-remote", self.remote], text=True):
                subprocess.check_call(["git", "fetch", "-q", "origin"], cwd=self.shop)
                subprocess.check_call(["git", "reset", "-q", "--hard", "origin/main"], cwd=self.shop)
            else:
                subprocess.check_call(["git", "push", "-q", "-u", "origin", "main"], cwd=self.shop)
        self.main = subprocess.check_output(["git", "rev-parse", "main"], cwd=self.shop, text=True).strip()
        (self.shop / "shop/cart.py").write_text((self.shop / "shop/cart.py").read_text() + "\n# half-finished thought\n")
        (self.shop / "notes.txt").write_text("mine")

    def git(self, *a):
        return subprocess.check_output(["git", "-C", str(self.root / "remote.git"), *a], text=True).strip()

    def checkout(self):
        run = lambda *a: subprocess.check_output(a, cwd=self.shop, text=True)
        return run("git", "status", "-sb"), run("git", "diff"), run("git", "for-each-ref"), (self.shop / "notes.txt").read_text()

    def check_fix(self, branch, call, want):
        check = self.root / branch.replace("/", "-")
        subprocess.check_call(["git", "clone", "-q", "-b", branch, str(self.root / "remote.git"), str(check)])
        print(subprocess.check_output(["git", "show", "--stat", "--format=%an: %s%n%n%b", "HEAD"], cwd=check, text=True))
        assert subprocess.check_output(["git", "rev-parse", "HEAD~1"], cwd=check, text=True).strip() == self.main
        subprocess.check_call([sys.executable, "-m", "unittest", "-q"], cwd=check)
        got = subprocess.check_output([sys.executable, "-c", f"from shop.service import *; print({call})"], cwd=check, text=True).strip()
        assert got == want, got
        print("PASS", branch, call, "->", got, flush=True)


class Window:
    """One Claude session with the mod loaded, in a folder that has nothing to do with the project."""

    def __init__(self, demo, env, name):
        self.results, cwd = [], demo.root / name
        cwd.mkdir()
        self.cli = subprocess.Popen(
            ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--plugin-dir", str(here.parents[1] / "mods/watch"),
             "--setting-sources", "project", "--strict-mcp-config", "--permission-mode", "dontAsk", "--max-budget-usd", "1"],
            cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(demo.root / f"{name}.err", "w"), text=True,
            env={**os.environ, "AIOPS_WATCH_HOME": str(demo.root.resolve() / "aiops"), **env})
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.cli.stdout:
            m = json.loads(line)
            if m["type"] == "result": self.results.append(m)

    def ask(self, command, seconds=60):
        n = len(self.results)
        self.cli.stdin.write(json.dumps({"type": "user", "message": {"role": "user", "content": f"/scout {command}".strip()}}) + "\n"); self.cli.stdin.flush()
        until(command, lambda: len(self.results) > n, seconds)
        return str(self.results[-1]["result"])

    def close(self):
        self.cli.stdin.close(); self.cli.terminate(); self.cli.wait(20)


def until(what, ok, seconds):
    end = time.time() + seconds
    while not ok():
        assert time.time() < end, f"gave up waiting: {what}"
        time.sleep(0.5)


slug = sys.argv[3] if sys.argv[2:3] == ["--github"] else None
demo = Demo(sys.argv[1], slug)
lab = RealLab(demo, sys.argv[2:4]) if len(sys.argv) > 2 and not slug else FakeLab(demo)
if slug:  # commits there may be public: no private address
    login, number = subprocess.check_output(["gh", "api", "user", "--jq", '"\\(.login) \\(.id)"'], text=True).split()
    for who in ("AUTHOR", "COMMITTER"):
        lab.env |= {f"GIT_{who}_NAME": login, f"GIT_{who}_EMAIL": f"{number}+{login}@users.noreply.github.com"}
windows = []
# The words checked below are the Chinese ones; English is the default.
(demo.root / "aiops").mkdir(exist_ok=True)
(demo.root / "aiops/config.json").write_text(json.dumps({"lang": "zh", "targets": []}))
state = lambda: json.loads((demo.root / "aiops/state.json").read_text())
done = lambda n: len(state()["incidents"]) >= n and state()["incidents"][n - 1]["status"] in ("pushed", "analysed", "failed")
try:
    mine = demo.checkout()
    a = Window(demo, lab.env, "window-a"); windows.append(a)
    for host, name in lab.servers:
        print(a.ask(f'add {host} {name} "{demo.shop}" -- python3 -m unittest'))
    assert "找不到容器" in a.ask(f'add {lab.servers[0][0]} no-such-thing "{demo.shop}"')
    until("both followed", lambda: len(lab.followers()) == 2, 60)
    until("both up", lambda: a.ask("").count("已连接，运行中") == 2, 60)

    if slug:
        lab.crash(lab.servers[0], "empty-cart"); lab.crash(lab.servers[1], "empty-cart"); time.sleep(1); lab.crash(lab.servers[1], "refund")
        began = time.time()
        until("both judged", lambda: (demo.root / "aiops/state.json").exists() and len(state()["incidents"]) == 2 and all(i["verdict"] or i["status"] in ("failed", "analysed") for i in state()["incidents"]), 900)
        print(f"judged after {time.time() - began:.0f}s\n" + a.ask(""), flush=True)
        for i in state()["incidents"]:
            print(json.dumps({k: i[k] for k in ("name", "proof", "review", "changes", "pr", "verdict")}, ensure_ascii=False, indent=1), flush=True)
        cart, refund = sorted(state()["incidents"], key=lambda i: i["finding"]["file"])
        assert cart["verdict"]["size"] == "small" and cart["proof"] == refund["proof"] == "proven" and cart["count"] == 2
        assert refund["verdict"]["size"] == "big" and any("shop/payment.py" in r for r in refund["verdict"]["reasons"])
        assert demo.checkout() == mine
        assert subprocess.check_output(["git", "ls-remote", demo.remote, "refs/heads/main"], text=True).split()[0] == demo.main, "main moved"
        print("PASS one small, one big, nothing merged")
        raise SystemExit

    b = Window(demo, lab.env, "window-b"); windows.append(b)
    until("second window stands by", lambda: "由另一个 Claude 窗口负责监听" in b.ask(""), 30)

    for server in lab.servers: lab.crash(server, "empty-cart")
    began = time.time()
    until("first incident", lambda: (demo.root / "aiops/state.json").exists() and len(state()["incidents"]) == 1 and state()["incidents"][0]["count"] == 2, 60)
    until("first fix", lambda: done(1), 420)
    one = state()["incidents"][0]
    print(f"fixed in {time.time() - began:.0f}s:", one["status"], one["places"], one["note"], flush=True)
    assert one["proof"] == "proven" and one["review"] and one["pr"] is None
    assert one["status"] == "pushed" and len(one["places"]) == 2 and len(state()["incidents"]) == 1
    assert len(lab.followers()) == 2, "the second window follows too"
    print(a.ask(""), flush=True)
    assert demo.checkout() == mine, "the person's own checkout was touched"
    assert all(r.get("total_cost_usd", 0) == 0 for w in windows for r in w.results), "the conversation itself ran a turn"
    print("PASS one fix for two servers; own checkout and conversation untouched", flush=True)

    for w in windows: w.close()
    windows.clear()
    until("nothing left running on the servers", lambda: lab.followers() == [], 60)
    print("PASS closed: nothing left on the servers", flush=True)
    lab.crash(lab.servers[1], "coupon"); time.sleep(3)
    c = Window(demo, lab.env, "window-c"); windows.append(c)
    until("caught up and fixed", lambda: done(2), 480)
    two = state()["incidents"][1]
    print("after the break:", two["name"], two["status"], two["note"], flush=True)
    assert two["status"] == "pushed" and two["places"] == ["/".join(lab.servers[1])]
    assert state()["incidents"][0]["count"] == 2 and len(state()["incidents"]) == 2, "old errors were reported again"
    assert demo.checkout() == mine
    assert list((demo.root / "aiops/work").iterdir()) == [] and list((demo.root / "aiops/git").iterdir()) == []
finally:
    for w in windows: w.close()
    lab.close()
assert demo.git("rev-parse", "main") == demo.main, "main moved"
assert sorted(demo.git("for-each-ref", "--format=%(refname:short)", "refs/heads").split()) == sorted(["main", one["branch"], two["branch"]])
demo.check_fix(one["branch"], "cart_page([])", "{'items': 0, 'average': 0}")
demo.check_fix(two["branch"], "apply_coupon(100, 'SPRING')", "100")
