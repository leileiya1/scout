// Separate opt-in binary. Built with M3's exact wire parser and hardened entry.
// The only runtime action reads a short-lived administrator-owned numeric export.
package main

import (
	"encoding/json"
	"io"
	"os"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

type metrics map[string]uint64
type schema struct {
	tag                uint64
	keys               [2]string
	major              []uint64
	minorMin, minorMax uint64
}

var registry = map[string]schema{
	"hotspot": {1, [2]string{"heapUsedBytes", "liveThreads"}, []uint64{17, 21, 25}, 0, 65535},
	"go":      {2, [2]string{"goroutines", "heapAllocBytes"}, []uint64{1}, 22, 27},
	"cpython": {3, [2]string{"allocatedBlocks", "liveThreads"}, []uint64{3}, 11, 14},
	"nodejs":  {4, [2]string{"heapUsedBytes", "rssBytes"}, []uint64{20, 22, 24}, 0, 65535},
	"coreclr": {5, [2]string{"gcHeapBytes", "threadPoolThreads"}, []uint64{8, 9, 10}, 0, 65535},
}
var nameOK = regexp.MustCompile("^[a-z][a-z0-9-]{0,23}$")

func uintField(raw json.RawMessage, bits int) (uint64, bool) {
	v, e := strconv.ParseUint(string(raw), 10, bits)
	return v, e == nil
}
func project(raw []byte, now uint64) (metrics, string) {
	fail := "DATA_BLOCKED"
	if len(raw) > 2048 || !utf8.Valid(raw) {
		return nil, fail
	}
	p, ok := fields(raw, "schema", "target", "service", "at", "runtime", "version", "metrics")
	if !ok || str(p["schema"]) != "passive.v1" {
		return nil, fail
	}
	if str(p["target"]) != "fixture-m3" || str(p["service"]) != "fixture-service" {
		return nil, "IDENTITY_DENIED"
	}
	at, ok := uintField(p["at"], 53)
	if !ok || at > now || now-at >= 30 {
		return nil, "STALE_SNAPSHOT"
	}
	name := str(p["runtime"])
	if !nameOK.MatchString(name) {
		return nil, fail
	}
	parts := strings.Split(str(p["version"]), ".")
	if len(parts) != 3 {
		return nil, fail
	}
	var ver [3]uint64
	for i, q := range parts {
		v, e := strconv.ParseUint(q, 10, 16)
		if e != nil || strconv.FormatUint(v, 10) != q {
			return nil, fail
		}
		ver[i] = v
	}
	a, known := registry[name]
	if !known {
		if _, ok := fields(p["metrics"]); !ok {
			return nil, fail
		}
		return metrics{"supported": 0}, ""
	}
	m, ok := fields(p["metrics"], a.keys[0], a.keys[1])
	if !ok {
		return nil, fail
	}
	out := metrics{"family": a.tag, "major": ver[0], "minor": ver[1], "patch": ver[2]}
	for _, k := range a.keys {
		v, ok := uintField(m[k], 53)
		if !ok {
			return nil, fail
		}
		out[k] = v
	}
	for _, major := range a.major {
		if major == ver[0] && ver[1] >= a.minorMin && ver[1] <= a.minorMax {
			return out, ""
		}
	}
	return metrics{"supported": 0}, ""
}
func collect(r request) (metrics, string) {
	if r.action != "runtime.inspect" {
		return nil, "UNKNOWN_ACTION"
	}
	// Fixed parent is installed root:root 0755, not controlled by the diagnostic identity.
	fd, e := syscall.Open("/etc/aiops-m4/runtime.snapshot", syscall.O_RDONLY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0)
	if e != nil {
		return nil, "SNAPSHOT_UNAVAILABLE"
	}
	f := os.NewFile(uintptr(fd), "snapshot")
	defer f.Close()
	var st syscall.Stat_t
	if syscall.Fstat(fd, &st) != nil || st.Mode&syscall.S_IFMT != syscall.S_IFREG || st.Uid != 0 || st.Mode&022 != 0 || st.Nlink != 1 {
		return nil, "IDENTITY_DENIED"
	}
	raw, e := io.ReadAll(io.LimitReader(f, 2049))
	if e != nil {
		return nil, "DATA_BLOCKED"
	}
	return project(raw, uint64(time.Now().Unix()))
}
