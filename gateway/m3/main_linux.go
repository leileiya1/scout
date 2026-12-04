// Local isolated helper, NOT an SSH login program. Exactly one request on stdin.
package main

import (
	"encoding/json"
	"io"
	"os"
	"syscall"
	"time"
)

// M4 shares this entry but never installs a journal callback and retains zero FSIZE.
var endAudit func([]byte) bool

func deny(code string) {
	if endAudit != nil && !endAudit(nil) {
		code = "AUDIT_UNAVAILABLE"
	}
	os.Stderr.WriteString(code + "\n")
	os.Exit(1)
}
func main() {
	start := time.Now()
	timer := time.AfterFunc(5*time.Second, func() { os.Exit(124) })
	defer timer.Stop()
	if len(os.Args) != 1 || os.Getuid() != 24042 || os.Geteuid() != 24042 || os.Getgid() != 24042 || os.Getegid() != 24042 {
		deny("IDENTITY_DENIED")
	}
	groups, e := os.Getgroups()
	if e != nil {
		deny("IDENTITY_DENIED")
	}
	for _, g := range groups {
		if g != 24042 {
			deny("IDENTITY_DENIED")
		}
	}
	os.Clearenv()
	if os.Chdir("/") != nil {
		deny("UNSUPPORTED")
	}
	for res, n := range map[int]uint64{syscall.RLIMIT_CPU: 2, syscall.RLIMIT_NOFILE: 32, syscall.RLIMIT_CORE: 0, syscall.RLIMIT_FSIZE: 0} {
		if syscall.Setrlimit(res, &syscall.Rlimit{Cur: n, Max: n}) != nil {
			deny("UNSUPPORTED")
		}
	}
	if _, _, errno := syscall.AllThreadsSyscall6(syscall.SYS_PRCTL, 38, 1, 0, 0, 0, 0); errno != 0 {
		deny("UNSUPPORTED")
	}
	lock, e := os.Open("/etc/aiops-m3/slot")
	if e != nil {
		deny("UNSUPPORTED")
	}
	defer lock.Close()
	if syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
		deny("RESOURCE_LIMIT")
	}
	raw, e := io.ReadAll(io.LimitReader(os.Stdin, 4097))
	if e != nil {
		deny("INVALID_REQUEST")
	}
	r, code := parse(raw)
	if code != "" {
		deny(code)
	}
	deadline := start.Add(time.Duration(r.timeout) * time.Millisecond)
	if !time.Now().Before(deadline) {
		deny("TIMEOUT")
	}
	data, code := collect(r)
	if code != "" {
		deny(code)
	}
	// Only finite, allowlisted integers; no raw source bytes or exception strings.
	for _, v := range data {
		if v > 9007199254740991 {
			deny("DATA_BLOCKED")
		}
	}
	out, e := json.Marshal(struct {
		Version string  `json:"protocol_version"`
		ID      string  `json:"request_id"`
		Action  string  `json:"action_id"`
		Status  string  `json:"status"`
		Data    metrics `json:"data"`
	}{"1", r.id, r.action, "success", data})
	if e != nil {
		deny("DATA_BLOCKED")
	}
	out = append(out, '\n')
	if len(out) > r.limit {
		deny("OUTPUT_LIMIT")
	}
	if !time.Now().Before(deadline) {
		deny("TIMEOUT")
	}
	if endAudit != nil && !endAudit(out) {
		os.Stderr.WriteString("AUDIT_UNAVAILABLE\n")
		os.Exit(1)
	}
	if _, e = os.Stdout.Write(out); e != nil {
		os.Exit(1)
	}
}
