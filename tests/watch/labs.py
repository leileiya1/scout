"""Two servers with one shop container each: stand-ins on this machine, or throwaway containers on a real server."""
import io, os, re, subprocess, sys, tarfile, time
from datetime import datetime, timezone
from pathlib import Path

here = Path(__file__).resolve().parent
CALLS = {"empty-cart": "cart_page([])", "coupon": "apply_coupon(100, 'SPRING')", "refund": "refund({'items': [{'price': 100, 'qty': 2}]})"}


class FakeLab:
    servers = [("lab-1", "shop-a"), ("lab-2", "shop-b")]

    def __init__(self, demo):
        self.demo, self.state = demo, demo.root.resolve() / "servers"
        for host, name in self.servers:
            (self.state / host).mkdir(parents=True)
            (self.state / host / name).touch()
            (self.state / host / "commit").write_text(demo.main)
        self.env = {"PATH": f"{here / 'fakebin'}:{os.environ['PATH']}", "FAKE_STATE": str(self.state)}

    def crash(self, server, what):
        shop = self.demo.root / "deployed"
        if not shop.exists():
            subprocess.check_call(["git", "clone", "-q", self.demo.remote, str(shop)])
        code = f"from shop.service import *; {CALLS[what]}"
        lines = subprocess.run([sys.executable, "-B", "-c", code], cwd=shop, capture_output=True, text=True).stderr.splitlines()
        assert lines[0].startswith("Traceback"), lines
        with open(self.state / server[0] / server[1], "a") as f:
            for line in lines:
                ns = time.time_ns()
                stamp = datetime.fromtimestamp(ns // 10**9, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S") + f".{ns % 10**9:09d}Z"
                f.write(f"{stamp} {line.replace(str(shop.resolve()), '/app')}\n"); time.sleep(0.002)

    def followers(self):
        return subprocess.run(["pgrep", "-f", f"docker logs --follow.*shop-[ab]"], capture_output=True, text=True).stdout.split()

    def close(self):
        pass


class RealLab:
    """`aliases` are two ssh names; they may lead to the same machine. Creates and removes exactly two containers,
    from an image already there, without network and with little memory."""
    IMAGE = "python:3.12-slim"

    def __init__(self, demo, aliases):
        self.env, self.ids = {}, {}
        self.servers = list(zip(aliases, ["aiops-demo-a", "aiops-demo-b"]))
        self.before = self.others()
        tar = io.BytesIO()
        with tarfile.open(fileobj=tar, mode="w") as t:
            t.add(demo.shop / "shop", "app/shop", filter=lambda i: None if "__pycache__" in i.name else i)
            t.add(here / "server_main.py", "srv/server_main.py")
        try:
            for host, name in self.servers:
                assert name not in self.ok(host, "docker ps -a --format '{{.Names}}'").split(), f"{name} already exists"
                cid = self.ok(host, f"docker create --pull never --name {name} --network none --memory 64m --memory-swap 64m --pids-limit 32 "
                              f"--cap-drop ALL --security-opt no-new-privileges --user 65534:65534 --workdir /app --env PYTHONPATH=/app "
                              f"--env PYTHONDONTWRITEBYTECODE=1 --label org.opencontainers.image.revision={demo.main} {self.IMAGE} python -u /srv/server_main.py")
                assert re.fullmatch("[0-9a-f]{64}", cid), cid
                self.ids[host] = cid
                self.ok(host, f"docker cp - {cid}:/", tar.getvalue())
                self.ok(host, f"docker start {cid}")
        except BaseException:
            self.close()
            raise

    def ok(self, host, command, data=None):
        r = subprocess.run(["ssh", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", host, command], input=data, capture_output=True)
        assert r.returncode == 0, (command, r.stderr.decode()[-500:])
        return r.stdout.decode().strip()

    def others(self):
        return self.ok(self.servers[0][0], "docker ps -a --no-trunc --format '{{.ID}} {{.Names}} {{.State}}' | grep -v ' aiops-demo-[ab] ' | sort")

    def crash(self, server, what):
        self.ok(server[0], f"docker exec {self.ids[server[0]]} touch /tmp/{what}")

    def followers(self):
        return self.ok(self.servers[0][0], "pgrep -f '^docker logs --follow .* aiops-demo-[ab]$' || true").split()

    def close(self):
        for host, cid in self.ids.items():
            self.ok(host, f"docker rm -f {cid}")
        print("removed", len(self.ids), "containers | other containers unchanged:", self.others() == self.before)
