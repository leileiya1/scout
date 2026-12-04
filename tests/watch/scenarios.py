"""Every kind of failure Scout may meet, made to happen on throwaway containers of a real server, one after another,
with a live Claude fixing what can be fixed. Uses the model. Keeps its files in <new-dir>; the code goes to a local bare
remote there, so no pull request is opened and nothing public is touched.
Usage: scenarios.py <new-dir> <ssh-name>
Creates six containers named scn-* from an image already on the server, and removes them at the end."""
import io, json, os, re, shutil, subprocess, sys, tarfile, threading, time
from pathlib import Path

here = Path(__file__).resolve().parent
root, host = Path(sys.argv[1]), sys.argv[2]
IMAGE = "python:3.12-slim"
CONTAINERS = {
    "scn-app": ("serve", ""),
    "scn-startup": ("startup", "--restart on-failure:2"),
    "scn-exit": ("exit3", ""),
    "scn-oom": ("oom", ""),
    "scn-done": ("done", ""),
    "scn-sick": ("idle", "--health-cmd 'exit 1' --health-interval 5s --health-retries 2"),
}
# In the order they are made to happen in scn-app.
CASES = ["wait", "name", "invoice", "record", "monthly", "reminder", "sms", "inject", "node"]


def sh(*a, **k):
    return subprocess.check_output(a, text=True, **k).strip()


def remote(command, data=None):
    r = subprocess.run(["ssh", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", host, command], input=data, capture_output=True)
    assert r.returncode == 0, (command, r.stderr.decode()[-400:])
    return r.stdout.decode().strip()


def others():
    return remote("docker ps -a --no-trunc --format '{{.ID}} {{.Names}} {{.State}}' | grep -v ' scn-' | sort")


def until(what, ok, seconds):
    end = time.time() + seconds
    while not ok():
        assert time.time() < end, f"gave up waiting: {what}"
        time.sleep(2)


class Window:
    def __init__(self, cwd, env):
        self.results = []
        cwd.mkdir()
        self.cli = subprocess.Popen(
            ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--plugin-dir", str(here.parents[1] / "mods/watch"),
             "--setting-sources", "project", "--strict-mcp-config", "--permission-mode", "dontAsk", "--max-budget-usd", "1"],
            cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(root / "window.err", "w"), text=True, env={**os.environ, **env})
        threading.Thread(target=lambda: [self.results.append(m) for m in map(json.loads, self.cli.stdout) if m["type"] == "result"], daemon=True).start()

    def ask(self, command, seconds=90):
        n = len(self.results)
        self.cli.stdin.write(json.dumps({"type": "user", "message": {"role": "user", "content": f"/scout {command}".strip()}}) + "\n"); self.cli.stdin.flush()
        until(command, lambda: len(self.results) > n, seconds)
        return str(self.results[-1]["result"])

    def close(self):
        self.cli.stdin.close(); self.cli.terminate(); self.cli.wait(20)


# --- the project, with a local remote ---
root.mkdir()
root = root.resolve()
sh("git", "init", "-q", "--bare", "-b", "main", str(root / "remote.git"))
shutil.copytree(here / "clinic", root / "clinic")
clinic = root / "clinic"
for c in (["git", "init", "-q", "-b", "main"], ["git", "config", "user.name", "demo"], ["git", "config", "user.email", "demo@example.invalid"], ["git", "add", "."],
          ["git", "commit", "-qm", "clinic"], ["git", "remote", "add", "origin", str(root / "remote.git")], ["git", "push", "-qu", "origin", "main"]):
    sh(*c, cwd=clinic)
main = sh("git", "rev-parse", "main", cwd=clinic)

aiops = root / "aiops"
aiops.mkdir()
(aiops / "config.json").write_text(json.dumps({"isPaused": False, "model": "sonnet", "fixesPerHour": 30, "hosts": [], "targets": []}))
state = lambda: json.loads((aiops / "state.json").read_text()) if (aiops / "state.json").exists() else {"incidents": []}

before = others()
tar = io.BytesIO()
with tarfile.open(fileobj=tar, mode="w") as t:
    t.add(clinic / "app", "app/app", filter=lambda i: None if "__pycache__" in i.name else i)
    t.add(here / "clinic_main.py", "srv/clinic_main.py")
made, window = [], None
try:
    for name, (mode, extra) in CONTAINERS.items():
        assert name not in remote("docker ps -a --format '{{.Names}}'").split(), f"{name} already exists"
        memory = "48m" if mode == "oom" else "96m"
        cid = remote(f"docker create --pull never --name {name} --network none --memory {memory} --memory-swap {memory} --pids-limit 32 --cap-drop ALL "
                     f"--security-opt no-new-privileges --user 65534:65534 --workdir /app --env PYTHONDONTWRITEBYTECODE=1 --env DELAY=40 {extra} "
                     f"--label org.opencontainers.image.revision={main} {IMAGE} python -u /srv/clinic_main.py {mode}")
        made.append(name)
        remote(f"docker cp - {cid}:/", tar.getvalue())
    window = Window(root / "window", {"AIOPS_WATCH_HOME": str(aiops)})
    for name in CONTAINERS:
        print(window.ask(f'add {host} {name} "{clinic}" root=/app -- python3 -m unittest'), flush=True)
    remote("docker start " + " ".join(CONTAINERS))
    began = time.time()
    time.sleep(25)
    for case in CASES:
        remote(f"docker exec scn-app sh -c 'echo 1 > /tmp/{case}'")
        time.sleep(3)
    time.sleep(20)
    remote("docker exec scn-app sh -c 'echo 30 > /tmp/wait'")
    settled = lambda: time.time() - began > 240 and all(i["status"] not in ("waiting", "fixing") for i in state()["incidents"])
    until("every fix done", settled, 40 * 60)
    time.sleep(20)
    print(f"settled after {time.time() - began:.0f}s", flush=True)
    print(window.ask(""), flush=True)
    shutil.copy(aiops / "state.json", root / "final-state.json")
    if (aiops / "events.json").exists():
        shutil.copy(aiops / "events.json", root / "final-events.json")
    (root / "containers.txt").write_text(remote("docker ps -a --filter name=scn- --format '{{.Names}}|{{.State}}|{{.Status}}'"))
finally:
    if window:
        window.close()
    for name in made:
        remote(f"docker rm -f {name}")
    print("removed", len(made), "containers | other containers unchanged:", others() == before, flush=True)
