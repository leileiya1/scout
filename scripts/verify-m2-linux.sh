#!/bin/sh
# macOS arm64: creates and destroys its own Lima home; never adopts an existing VM.
set -eu
cd "$(dirname "$0")/.."
img=${M2_LAB_IMAGE:?set M2_LAB_IMAGE to the cached, pinned Ubuntu minimal arm64 image}
pin=7e938df669e3b1923595eeda97aa28569350c5283e05a835cc912a2486a54934
test -f "$img" && test "$(shasum -a 256 "$img" | cut -d' ' -f1)" = "$pin" || exit 2
p=$(mktemp -d /tmp/aiops-m2.XXXXXX)
export LIMA_HOME="$p/lima"
cleanup(){
  if [ -d "$LIMA_HOME/m2lab" ]; then
    limactl stop -f m2lab >/dev/null 2>&1 || true
    limactl delete m2lab >/dev/null 2>&1 || { echo 'Failed to remove temporary VM' >&2; exit 1; }
  fi
  rm -rf "$p"
  echo 'Disposable VM, private Lima home and temporary test keys removed.'
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
mkdir -m700 "$LIMA_HOME" "$p/data"
cp "$img" "$p/lab.img"
test "$(shasum -a 256 "$p/lab.img" | cut -d' ' -f1)" = "$pin"
cat > "$p/lab.yaml" <<YAML
vmType: vz
images:
- location: "$p/lab.img"
  arch: aarch64
cpus: 2
memory: 1GiB
disk: 6GiB
plain: true
mounts: []
ssh:
  loadDotSSHPubKeys: false
  forwardAgent: false
containerd:
  system: false
  user: false
upgradePackages: false
provision:
- mode: system
  script: |
    #!/bin/sh
    touch /run/aiops-disposable-lab
YAML
limactl --version
if ! limactl start -y --name=m2lab --timeout=3m "$p/lab.yaml" >"$p/start" 2>&1; then tail -8 "$p/start" >&2; exit 1; fi
echo "Booted disposable private VM; image sha256=$pin"
cp tests/m7-fix/witness.py tests/m7-fix/host_receipt.py "$p/data/"
cp docs/m7/remediation/aiops-gateway-linux-arm64 "$p/data/gateway"
cp gateway/m2/deploy/sshd_config.lab tests/m2/transport.py tests/m2/linux-lab.sh "$p/data/"
bun tests/m2/frames.ts plan > "$p/data/plan"
M2_FIXTURE_ID=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["id"])' "$p/data/plan")
export M2_FIXTURE_ID
python3 -c 'import json,sys;sys.stdout.write(json.load(open(sys.argv[1]))["stdin"])' "$p/data/plan" > "$p/data/request"
bun tests/m2/frames.ts expected > "$p/data/expected"
(cd "$p/data" && COPYFILE_DISABLE=1 tar --format ustar -czf "$p/bundle" .)
# Administrative fixture installation only. The public-key diagnostic user has no sudo grant.
limactl shell m2lab -- sh -c 'test -f /run/aiops-disposable-lab && sudo -n mkdir -m700 /opt/m2-lab && sudo -n tar mxzf - -C /opt/m2-lab' < "$p/bundle"
limactl shell m2lab -- sh -c 'uname -sm; ssh -V; sudo -n sha256sum /opt/m2-lab/gateway'
limactl shell m2lab -- sudo -n systemd-run --quiet --pipe --wait --collect -p PrivateNetwork=yes -p MemoryMax=192M -p TasksMax=64 -p WorkingDirectory=/opt/m2-lab /bin/sh /opt/m2-lab/linux-lab.sh
limactl shell m2lab -- sudo -n cat /run/aiops-m2/result > "$p/result"
bun tests/m2/frames.ts verify < "$p/result"
