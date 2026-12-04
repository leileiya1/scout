#!/bin/sh
# macOS arm64: creates and destroys its own Lima home; never adopts an existing VM.
set -eu
cd "$(dirname "$0")/.."
img=${M4_LAB_IMAGE:?set M4_LAB_IMAGE to the cached, pinned Ubuntu minimal arm64 image}
pin=7e938df669e3b1923595eeda97aa28569350c5283e05a835cc912a2486a54934
test -f "$img" && test "$(shasum -a 256 "$img" | cut -d' ' -f1)" = "$pin" || exit 2
p=$(mktemp -d /tmp/aiops-m4.XXXXXX)
export LIMA_HOME="$p/lima"
cleanup(){
  if [ -d "$LIMA_HOME/m4lab" ]; then
    limactl stop -f m4lab >/dev/null 2>&1 || true
    limactl delete m4lab >/dev/null 2>&1 || { echo 'Failed to remove temporary VM' >&2; exit 1; }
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
    touch /run/aiops-m4-disposable
YAML
limactl --version
if ! limactl start -y --name=m4lab --timeout=3m "$p/lab.yaml" >"$p/start" 2>&1; then tail -8 "$p/start" >&2; exit 1; fi
echo "Booted disposable private VM; image sha256=$pin"


cp docs/m7/remediation/runtime-inspect-arm64 "$p/data/inspector"
cp docs/m7/remediation/linux-collector-arm64 "$p/data/linux"
cp tests/m4/guest.py tests/m4/emit-python.py "$p/data/"
GOENV=off GOWORK=off GOPROXY=off GOTOOLCHAIN=local CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -o "$p/data/go-export" tests/m4/emit-go.go
(cd "$p/data" && COPYFILE_DISABLE=1 tar --format ustar -czf "$p/bundle" .)
limactl shell m4lab -- sh -c 'test -f /run/aiops-m4-disposable && sudo -n mkdir -m700 /opt/m4-lab && sudo -n tar mxzf - -C /opt/m4-lab' < "$p/bundle"
limactl shell m4lab -- sh -c 'uname -sm; sudo -n sha256sum /opt/m4-lab/inspector /opt/m4-lab/linux'
for phase in setup matrix; do
 limactl shell m4lab -- sudo -n systemd-run --quiet --pipe --wait --collect -p PrivateNetwork=yes -p MemoryMax=192M -p TasksMax=64 /usr/bin/python3 /opt/m4-lab/guest.py "$phase"
done
bun tests/m4/live.ts
