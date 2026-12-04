#!/bin/sh
# Guest administrator setup ONLY. Never call on a real host; refuse non-fresh state.
set -eu
test "$(id -u)" = 0 && test -f /run/aiops-disposable-lab && test -d /run/systemd/system || exit 2
test "$(readlink /proc/self/ns/net)" != "$(readlink /proc/1/ns/net)" || exit 2
test ! -e /etc/aiops-m2 && test ! -e /usr/local/libexec/aiops-gateway-m2 || exit 2
if getent passwd aiops_ro || getent passwd 24042 || getent group 24042; then exit 2; fi
ip link set lo up
test "$(ls /sys/class/net)" = lo
umask 077
groupadd -g 24042 aiops_ro
install -d -m755 /etc/aiops-m2 /usr/local/libexec /run/sshd
install -d -m700 /run/aiops-m2
install -m0555 ./gateway /usr/local/libexec/aiops-gateway-m2
useradd -M -d /etc/aiops-m2 -s /usr/local/libexec/aiops-gateway-m2 -u 24042 -g 24042 -p '*' aiops_ro
install -m0444 /dev/null /etc/aiops-m2/slot
install -m0444 sshd_config.lab /etc/aiops-m2/sshd_config
for name in host client other; do ssh-keygen -q -t ed25519 -N '' -C lab -f "/run/aiops-m2/$name"; done
python3 /opt/m2-lab/witness.py provision m2
python3 /opt/m2-lab/witness.py serve m2 &
witness=$!
for i in $(seq 1 100); do test -S /run/aiops-audit-m2/port && break; sleep 0.02; done
cd /run/aiops-m2
{ printf 'restrict '; cat client.pub; } > /etc/aiops-m2/authorized_keys
chmod 0444 /etc/aiops-m2/authorized_keys
# Get trusted public host key directly from the disposable admin (never ssh-keyscan/TOFU).
for pair in 'known host' 'wrong other'; do set -- $pair
 { printf '[127.0.0.1]:22022 '; cat "$2.pub"; } > "$1"
done
touch empty
cfg=/etc/aiops-m2/sshd_config
/usr/sbin/sshd -t -f "$cfg"
/usr/sbin/sshd -T -f "$cfg" -C user=aiops_ro,host=localhost,addr=127.0.0.1 | grep -E '^(forcecommand|permittty|disableforwarding|allowagentforwarding|x11forwarding|permituserenvironment|permituserrc|permittunnel|allowtcpforwarding|allowstreamlocalforwarding|authenticationmethods|permitrootlogin|loglevel) '
/usr/sbin/sshd -D -f "$cfg" -E /run/aiops-m2/daemon.log &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
python3 /opt/m2-lab/transport.py

kill "$witness" 2>/dev/null || true
wait "$witness" 2>/dev/null || true
