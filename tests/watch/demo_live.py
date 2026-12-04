"""A demo on the Scout the person uses: their panel shows it all as it happens. On a real server, throwaway containers
of a small clinic app fail in several ways; its code goes to a GitHub test repository used for nothing else, with
auto-merge on. Small fixes are merged without a press, the app is redeployed with the merged code, and the same line
then fails for another input, so the fix that ran comes back. At the end the containers go, and the config is as it was.
Uses the model. Usage: demo_live.py <ssh-name> <owner/repo>"""
import io, json, os, shutil, subprocess, sys, tarfile, time
from pathlib import Path

here = Path(__file__).resolve().parent
host, slug = sys.argv[1], sys.argv[2]
home = Path.home() / ".aiops-watch"
repo = home / "demo" / "clinic"
IMAGE = "python:3.12-slim"
CONTAINERS = {"scn-app": ("serve", ""), "scn-oom": ("oom", ""), "scn-startup": ("startup", "--restart on-failure:2")}


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def sh(*a, cwd=None):
    return subprocess.check_output(a, text=True, cwd=cwd).strip()


def remote(command, data=None):
    r = subprocess.run(["ssh", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", host, command], input=data, capture_output=True)
    assert r.returncode == 0, (command, r.stderr.decode()[-400:])
    return r.stdout.decode().strip()


def others():
    return remote("docker ps -a --no-trunc --format '{{.ID}} {{.Names}} {{.State}}' | grep -v ' scn-' | sort")


def until(what, ok, seconds, every=5):
    end = time.time() + seconds
    while not ok():
        assert time.time() < end, f"gave up waiting: {what}"
        time.sleep(every)


def config():
    return json.loads((home / "config.json").read_text())


def write_config(c):
    (home / "config.json.new").write_text(json.dumps(c, ensure_ascii=False, indent=2) + "\n")
    os.replace(home / "config.json.new", home / "config.json")


def mine():
    book = json.loads((home / "state.json").read_text())
    return [i for i in book["incidents"] if i["repo"] == str(repo)]


def deploy(name, commit):
    """Replaces the container with one made from `commit` of the code, under the same name, as a release would."""
    tar = io.BytesIO()
    sh("git", "fetch", "-q", "origin", cwd=repo)
    sh("git", "checkout", "-q", commit, cwd=repo)
    with tarfile.open(fileobj=tar, mode="w") as t:
        t.add(repo / "app", "app/app", filter=lambda i: None if "__pycache__" in i.name else i)
        t.add(here / "clinic_main.py", "srv/clinic_main.py")
    sh("git", "checkout", "-q", "main", cwd=repo)
    mode, extra = CONTAINERS[name]
    memory = "48m" if mode == "oom" else "96m"
    remote(f"docker rm -f {name} >/dev/null 2>&1 || true")
    cid = remote(f"docker create --pull never --name {name} --network none --memory {memory} --memory-swap {memory} --pids-limit 32 --cap-drop ALL "
                 f"--security-opt no-new-privileges --user 65534:65534 --workdir /app --env PYTHONDONTWRITEBYTECODE=1 --env DELAY=40 {extra} "
                 f"--label org.opencontainers.image.revision={commit} {IMAGE} python -u /srv/clinic_main.py {mode}")
    remote(f"docker cp - {cid}:/", tar.getvalue())
    return cid


def case(name):
    remote(f"docker exec scn-app sh -c 'echo 1 > /tmp/{name}'")


# --- the repository: the clinic app, with the CI the test repository has ---
if repo.exists():
    shutil.rmtree(repo)
repo.parent.mkdir(parents=True, exist_ok=True)
sh("git", "clone", "-q", f"https://github.com/{slug}.git", str(repo))
login, number = sh("gh", "api", "user", "--jq", '"\\(.login) \\(.id)"').split()
for k, v in (("user.name", login), ("user.email", f"{number}+{login}@users.noreply.github.com")):
    sh("git", "config", k, v, cwd=repo)
for p in repo.iterdir():
    if p.name not in (".git", ".github"):
        shutil.rmtree(p) if p.is_dir() else p.unlink()
shutil.copytree(here / "clinic", repo, dirs_exist_ok=True)
sh("git", "add", "-A", cwd=repo)
if sh("git", "status", "--porcelain", cwd=repo):
    sh("git", "commit", "-qm", "clinic demo app", cwd=repo)
    sh("git", "push", "-q", "origin", "main", cwd=repo)
first = sh("git", "rev-parse", "HEAD", cwd=repo)
log("repository at", first[:12])

before_config = config()
before_others = others()
made = []
try:
    for name in CONTAINERS:
        assert name not in remote("docker ps -a --format '{{.Names}}'").split(), f"{name} already exists"
        deploy(name, first)
        made.append(name)
    c = config()
    targets = [t for t in c["targets"] if not t["container"].startswith("scn-")]
    write_config({**c, "fixesPerHour": max(c.get("fixesPerHour", 5), 10), "autoMerge": sorted({*c.get("autoMerge", []), str(repo)}),
                  "targets": targets + [{"host": host, "container": n, "repo": str(repo), "root": "/app", "test": "python3 -m unittest"} for n in CONTAINERS]})
    log("watching", ", ".join(CONTAINERS), "with auto-merge on")
    time.sleep(20)
    remote("docker start " + " ".join(CONTAINERS))
    time.sleep(20)
    for name in ["wait", "name", "invoice", "sms"]:
        case(name)
        time.sleep(3)
    log("made it fail: zero division, None.strip, missing discount (money), SMS gateway down; and OOM and a startup crash on their own")

    settled = lambda: len(mine()) >= 6 and all(i["status"] in ("analysed", "failed") or (i["status"] == "pushed" and (i.get("verdict") or not i.get("pr"))) for i in mine())
    until("every fix judged", settled, 45 * 60, 10)
    for i in mine():
        log(f"#{i['id']} {i['title'] or i['name']}: {i['status']}", (i.get("verdict") or {}).get("size", ""), "auto at " + time.strftime("%H:%M", time.localtime(i["autoAt"] / 1000)) if i.get("autoAt") else "")

    auto = [i["id"] for i in mine() if i.get("autoAt")]
    assert auto, "nothing was let go to merge by itself"
    until("auto-merged", lambda: all(i["pr"]["state"] == "merged" for i in mine() if i["id"] in auto), 20 * 60, 15)
    log("merged without a press:", auto)

    head = sh("git", "ls-remote", f"https://github.com/{slug}.git", "refs/heads/main").split()[0]
    deploy("scn-app", head)
    remote("docker start scn-app")
    log("redeployed scn-app with", head[:12])
    until("seen running there", lambda: all((i.get("deploy") or {}).get("state") == "deployed" for i in mine() if i["id"] in auto), 5 * 60, 10)
    log("Scout sees the fix running on the server")

    time.sleep(10)
    case("name")
    time.sleep(20)
    assert all(i["count"] == 1 or i["id"] not in auto for i in mine()), "the fixed error came back for the same input"
    log("the fixed case no longer fails")
    case("name-number")
    until("came back and is fixed again", lambda: any((i.get("regressions") or 0) >= 1 and i["status"] in ("pushed", "failed", "analysed") for i in mine()), 15 * 60, 10)
    log("the same line failed again on the fixed code, and Scout fixed it once more")
    time.sleep(20)
    for i in mine():
        print(json.dumps({k: i.get(k) for k in ("id", "title", "status", "count", "regressions", "autoAt", "isAutoMerged", "isManual")} | {
            "verdict": (i.get("verdict") or {}).get("size"), "reasons": (i.get("verdict") or {}).get("reasons"), "pr": i["pr"] and (i["pr"]["number"], i["pr"]["state"]), "deploy": i.get("deploy")}, ensure_ascii=False), flush=True)
finally:
    for name in made:
        remote(f"docker rm -f {name} >/dev/null 2>&1 || true")
    c = config()
    write_config({**c, "fixesPerHour": before_config.get("fixesPerHour", 5), "autoMerge": [r for r in c.get("autoMerge", []) if r != str(repo)],
                  "targets": [t for t in c["targets"] if not t["container"].startswith("scn-")]})
    log("removed", len(made), "containers | other containers unchanged:", others() == before_others, "| config as it was:", {k: v for k, v in config().items() if k != "autoMerge"} == {k: v for k, v in before_config.items() if k != "autoMerge"})
