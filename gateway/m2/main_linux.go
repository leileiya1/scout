// Linux only. Invoked by sshd ForceCommand. Neither argv nor the environment selects an action.
package main

import (
	"aiops.local/labstate"
	"encoding/json"
	"io"
	"os"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	labID           = 24042
	prSetNoNewPrivs = 38 // Linux UAPI: PR_SET_NO_NEW_PRIVS
)

func deny(code string) { os.Stderr.WriteString(code + "\n"); os.Exit(1) }
func main() {
	start := time.Now()
	// Absolute lifetime includes incomplete stdin and blocked stdout. No child processes.
	timer := time.AfterFunc(10*time.Second, func() { os.Exit(124) })
	defer timer.Stop()
	const installed = "/usr/local/libexec/aiops-gateway-m2"
	// sshd invokes the configured login program with -c and the fixed ForceCommand.
	fixedEntry := len(os.Args) == 1 || (len(os.Args) == 3 && os.Args[1] == "-c" && os.Args[2] == installed)
	allowed := fixedEntry && os.Getenv("SSH_ORIGINAL_COMMAND") == "" && os.Getenv("SSH_TTY") == ""
	// OpenSSH supplies this value, not the request. AcceptEnv/user environment/RC disabled.
	peer := strings.Fields(os.Getenv("SSH_CONNECTION"))
	if len(peer) != 4 || peer[0] != "127.0.0.1" || peer[2] != "127.0.0.1" || peer[3] != "22022" {
		deny("IDENTITY_DENIED")
	}
	port, e := strconv.Atoi(peer[1])
	if e != nil || strconv.Itoa(port) != peer[1] || port < 1 || port > 65535 {
		deny("IDENTITY_DENIED")
	}
	conn := labstate.Digest([]byte("m2/connection/" + strings.Join(peer, " ")))
	os.Clearenv()
	if os.Getuid() != labID || os.Geteuid() != labID || os.Getgid() != labID || os.Getegid() != labID {
		deny("IDENTITY_DENIED")
	}
	groups, e := os.Getgroups()
	if e != nil {
		deny("IDENTITY_DENIED")
	}
	for _, g := range groups {
		if g != labID {
			deny("IDENTITY_DENIED")
		}
	}
	if os.Chdir("/") != nil {
		deny("UNSUPPORTED")
	}
	for res, lim := range map[int]uint64{syscall.RLIMIT_CPU: 2, syscall.RLIMIT_NOFILE: 32, syscall.RLIMIT_CORE: 0, syscall.RLIMIT_FSIZE: 0} {
		if syscall.Setrlimit(res, &syscall.Rlimit{Cur: lim, Max: lim}) != nil {
			deny("UNSUPPORTED")
		}
	}
	// no_new_privs is per OS thread. The pure-Go runtime synchronizes this
	// change with thread creation; later threads inherit it. No single-thread
	// fallback, including when built with cgo or on an unsupported kernel.
	if _, _, err := syscall.AllThreadsSyscall6(syscall.SYS_PRCTL, prSetNoNewPrivs, 1, 0, 0, 0, 0); err != 0 {
		deny("UNSUPPORTED")
	}
	// Immutable lock inode provisioned by admin; separate SSH connections share one slot.
	lock, e := os.Open("/etc/aiops-m2/slot")
	if e != nil {
		deny("UNSUPPORTED")
	}
	defer lock.Close()
	if syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
		deny("RESOURCE_LIMIT")
	}
	j, je := labstate.Open(2)
	if je != nil {
		deny("AUDIT_UNAVAILABLE")
	}
	defer j.Close()
	if !j.Claim(conn, "-") {
		deny("ADMISSION_DENIED")
	}
	reject := func(code string) {
		if !j.Deny() {
			deny("AUDIT_UNAVAILABLE")
		}
		deny(code)
	}
	if !allowed {
		reject("ACTION_DENIED")
	}
	raw, e := io.ReadAll(io.LimitReader(os.Stdin, wireLimit+1))
	if e != nil {
		reject("INVALID_REQUEST")
	}
	out, code := serve(raw, func() time.Duration { return time.Since(start) })
	if code != "" {
		reject(code)
	}
	// serve only validates and constructs the fixed readiness frame; no other action exists.
	var ready response
	if json.Unmarshal(out, &ready) != nil || !j.Begin(ready.ID) || !j.Ready(out) {
		deny("AUDIT_UNAVAILABLE")
	}
	if _, e = os.Stdout.Write(out); e != nil {
		os.Exit(1)
	}
}
