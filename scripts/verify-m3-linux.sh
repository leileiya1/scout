#!/bin/sh
# macOS arm64: creates and destroys its own Lima home; never adopts an existing VM.
set -eu
cd "$(dirname "$0")/.."
img=${M3_LAB_IMAGE:?set M3_LAB_IMAGE to the cached, pinned Ubuntu minimal arm64 image}
pin=7e938df669e3b1923595eeda97aa28569350c5283e05a835cc912a2486a54934
test -f "$img" && test "$(shasum -a 256 "$img" | cut -d' ' -f1)" = "$pin" || exit 2
p=$(mktemp -d /tmp/aiops-m3.XXXXXX)
export LIMA_HOME="$p/lima"
cleanup(){
  if [ -d "$LIMA_HOME/m3lab" ]; then
    limactl stop -f m3lab >/dev/null 2>&1 || true
    limactl delete m3lab >/dev/null 2>&1 || { echo 'Failed to remove temporary VM' >&2; exit 1; }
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
    touch /run/aiops-m3-disposable
YAML
limactl --version
if ! limactl start -y --name=m3lab --timeout=3m "$p/lab.yaml" >"$p/start" 2>&1; then tail -8 "$p/start" >&2; exit 1; fi
echo "Booted disposable private VM; image sha256=$pin"

cp tests/m7-fix/witness.py "$p/data/"
cp docs/m7/remediation/linux-collector-arm64 "$p/data/collector"
cp tests/m3/guest.py "$p/data/"
bun tests/m3/frames.ts plan > "$p/data/plan.json"
(cd "$p/data" && COPYFILE_DISABLE=1 tar --format ustar -czf "$p/bundle" .)
limactl shell m3lab -- sh -c 'test -f /run/aiops-m3-disposable && sudo -n mkdir -m700 /opt/m3-lab && sudo -n tar mxzf - -C /opt/m3-lab' < "$p/bundle"
limactl shell m3lab -- sh -c 'uname -sm; sudo -n sha256sum /opt/m3-lab/collector'
limactl shell m3lab -- sudo -n systemd-run --quiet --pipe --wait --collect -p PrivateNetwork=yes -p MemoryMax=192M -p TasksMax=64 -p WorkingDirectory=/opt/m3-lab /usr/bin/python3 /opt/m3-lab/guest.py
limactl shell m3lab -- sudo -n cat /opt/m3-lab/result > "$p/result"
bun tests/m3/frames.ts verify < "$p/result"
