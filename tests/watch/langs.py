"""Node.js, Java and Go services failing for real on a server, for Scout to find and fix: an HTTP service each, in a
throwaway container, and requests that break it. Images already on the server only; nothing is pulled.
Usage: langs.py <new-dir> <ssh-name> --logs   only what each prints and what Scout makes of it (no model)
       langs.py <new-dir> <ssh-name>          the whole way: found, fixed, proven, reviewed (uses the model)
Creates containers named scn-node, scn-java, scn-go, scn-gotrim and removes them at the end. Code goes to local bare remotes."""
import io, json, os, shutil, subprocess, sys, tarfile, threading, time
from pathlib import Path

here = Path(__file__).resolve().parent
root, host, only_logs = Path(sys.argv[1]), sys.argv[2], "--logs" in sys.argv
CATCH = "wget -q -O /dev/null http://127.0.0.1:8080"
SERVICES = {
    # project, image, command, folder of the code in the trace, memory, how to ask it, what breaks it, its tests here
    "scn-node": ("node", "zilliz/attu:latest", "node /app/src/server.js", "/app", "128m", "node -e \"fetch('http://127.0.0.1:8080{0}').catch(() => 0)\"", ["/cheapest", "/receipt", "/later"], "bun test"),
    "scn-java": ("java", "maven:3.9.9-eclipse-temurin-21", "java -Xmx96m -cp /app/classes com.acme.shop.Server", "/app", "320m", "curl -s -o /dev/null http://127.0.0.1:8080{0}", ["/average", "/cheapest", "/thread"], "sh test.sh"),
    "scn-go": ("go", "alpine:3.20", "/app/shop", "/src", "64m", CATCH + "{0}", ["/cheapest", "/destination", "/later"], "go test ./..."),
    # Built as many do, with -trimpath: no absolute path in the trace.
    "scn-gotrim": ("go", "alpine:3.20", "/app/shop", "/src", "64m", CATCH + "{0}", ["/cheapest", "/destination"], "go test ./..."),
}


def sh(*a, **k):
    return subprocess.check_output(a, text=True, **k).strip()


def remote(command, data=None, ok=True):
    r = subprocess.run(["ssh", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", host, command], input=data, capture_output=True)
    assert r.returncode == 0 or not ok, (command, r.stderr.decode()[-400:])
    return r.stdout.decode().strip()


def others():
    return remote("docker ps -a --no-trunc --format '{{.ID}} {{.Names}}' | grep -v ' scn-' | sort")


def until(what, ok, seconds):
    end = time.time() + seconds
    while not ok():
        assert time.time() < end, f"gave up waiting: {what}"
        time.sleep(2)


# --- each project with a local remote, and built ---
root.mkdir()
root = root.resolve()
projects, commits = {}, {}
for lang in ("node", "java", "go"):
    sh("git", "init", "-q", "--bare", "-b", "main", str(root / f"{lang}.git"))
    code = projects[lang] = root / f"shop-{lang}"
    shutil.copytree(here / "langs" / lang, code)
    for c in (["git", "init", "-q", "-b", "main"], ["git", "config", "user.name", "demo"], ["git", "config", "user.email", "demo@example.invalid"], ["git", "add", "."],
              ["git", "commit", "-qm", "shop"], ["git", "remote", "add", "origin", str(root / f"{lang}.git")], ["git", "push", "-qu", "origin", "main"]):
        sh(*c, cwd=code)
    commits[lang] = sh("git", "rev-parse", "main", cwd=code)
built = root / "built"
sh("javac", "--release", "21", "-g", "-d", str(built / "java/app/classes"), *map(str, (projects["java"] / "src/main").rglob("*.java")))
goenv = {**os.environ, "GOOS": "linux", "GOARCH": "amd64", "CGO_ENABLED": "0"}
# As if built in /src of a build stage; and with the paths trimmed.
sh("go", "build", f"-gcflags=all=-trimpath={projects['go']}=>/src", "-o", str(built / "go/app/shop"), ".", cwd=projects["go"], env=goenv)
sh("go", "build", "-trimpath", "-o", str(built / "gotrim/app/shop"), ".", cwd=projects["go"], env=goenv)
(built / "node/app").mkdir(parents=True)
shutil.copytree(projects["node"] / "src", built / "node/app/src")


def ask(name, path):
    remote(f"docker exec {name} " + SERVICES[name][5].format(path), ok=False)


before, made, cli = others(), [], None
try:
    for name, (lang, image, command, _, memory, *_rest) in SERVICES.items():
        assert name not in remote("docker ps -a --format '{{.Names}}'").split(), f"{name} already exists"
        cid = remote(f"docker create --pull never --name {name} --network none --memory {memory} --memory-swap {memory} --cpus 1 --pids-limit 64 --cap-drop ALL "
                     f"--security-opt no-new-privileges --user 65534:65534 --workdir /app --restart on-failure:3 --label org.opencontainers.image.revision={commits[lang]} --entrypoint sh {image} -c 'exec {command}'")
        made.append(name)
        tar = io.BytesIO()
        with tarfile.open(fileobj=tar, mode="w") as t:
            t.add(built / name[4:] / "app", "app")
        remote(f"docker cp - {cid}:/", tar.getvalue())

    if only_logs:
        remote("docker start " + " ".join(SERVICES))
        time.sleep(4)
        for name in SERVICES:
            for path in ["/health", *SERVICES[name][6]]:
                ask(name, path)
                time.sleep(1)
        time.sleep(3)
        for name in SERVICES:
            (root / f"{name}.log").write_text(remote(f"docker logs --timestamps {name} 2>&1") + "\n")
            print(name, remote(f"docker inspect --format '{{{{.State.Status}}}}, restarted {{{{.RestartCount}}}}' {name}"), flush=True)
    else:
        aiops = root / "aiops"
        aiops.mkdir()
        (aiops / "config.json").write_text(json.dumps({"lang": "en", "model": "sonnet", "fixesPerHour": 30, "hosts": [], "targets": []}))
        state = lambda: json.loads((aiops / "state.json").read_text()) if (aiops / "state.json").exists() else {"incidents": []}
        results = []
        (root / "window").mkdir()
        cli = subprocess.Popen(["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--plugin-dir", str(here.parents[1] / "mods/watch"),
                                "--setting-sources", "project", "--strict-mcp-config", "--permission-mode", "dontAsk", "--max-budget-usd", "1"],
                               cwd=root / "window", stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(root / "window.err", "w"), text=True, env={**os.environ, "AIOPS_WATCH_HOME": str(aiops)})
        threading.Thread(target=lambda: [results.append(m) for m in map(json.loads, cli.stdout) if m["type"] == "result"], daemon=True).start()

        def scout(command):
            n = len(results)
            cli.stdin.write(json.dumps({"type": "user", "message": {"role": "user", "content": f"/scout {command}".strip()}}) + "\n"); cli.stdin.flush()
            until(command, lambda: len(results) > n, 90)
            return str(results[-1]["result"])

        remote("docker start " + " ".join(SERVICES))
        for name, (lang, _, _, folder, _, _, _, test) in SERVICES.items():
            print(scout(f'add {host} {name} "{projects[lang]}" root={folder} -- {test}'), flush=True)
        time.sleep(10)
        began = time.time()
        for name in SERVICES:
            for path in SERVICES[name][6]:
                ask(name, path)
                time.sleep(2)
        until("something found", lambda: len(state()["incidents"]) > 0, 60)
        until("every fix done", lambda: time.time() - began > 60 and all(i["status"] not in ("waiting", "fixing") for i in state()["incidents"]), 60 * 60)
        time.sleep(5)
        print(f"settled after {time.time() - began:.0f}s\n" + scout(""), flush=True)
        shutil.copy(aiops / "state.json", root / "final-state.json")
finally:
    if cli:
        cli.stdin.close(); cli.terminate(); cli.wait(20)
    for name in made:
        remote(f"docker rm -f {name}")
    print("removed", len(made), "containers | other containers unchanged:", others() == before, flush=True)
