package main

import (
	"aiops.local/labstate"
	"bufio"
	"bytes"
	"io"
	"os"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type metrics map[string]uint64

const unit = "/sys/fs/cgroup/system.slice/aiops-m3-fixture.service/cgroup.procs"
const status = "/etc/aiops-m3/service.snapshot"

// All callers supply compile-time paths. Reject links, nonregular files and oversized sources.
func readFixed(path string, n int) (string, bool) {
	fd, e := syscall.Open(path, syscall.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0)
	if e != nil {
		return "", false
	}
	f := os.NewFile(uintptr(fd), "metric")
	defer f.Close()
	st, e := f.Stat()
	if e != nil || !st.Mode().IsRegular() {
		return "", false
	}
	if path == status && (st.Sys().(*syscall.Stat_t).Uid != 0 || st.Mode().Perm()&022 != 0) {
		return "", false
	}
	b, e := io.ReadAll(io.LimitReader(f, int64(n+1)))
	return string(b), e == nil && len(b) <= n
}
func number(s string) (uint64, bool) { n, e := strconv.ParseUint(s, 10, 53); return n, e == nil }
func toMiB(blocks, size uint64) (uint64, bool) {
	if size == 0 || blocks > ^uint64(0)/size {
		return 0, false
	}
	return blocks * size / (1 << 20), true
}
func collect(r request) (metrics, string) {
	bad := "UNSUPPORTED"
	switch r.action {
	case "system.cpu.snapshot":
		// Linux runtime affinity-visible logical CPU count, not CPU utilization.
		n := runtime.NumCPU()
		if n < 1 || n > 1<<20 {
			return nil, bad
		}
		f, e := os.Open("/proc/stat")
		if e != nil {
			return nil, bad
		}
		defer f.Close()
		line, e := bufio.NewReaderSize(f, 512).ReadSlice('\n')
		if e != nil {
			return nil, bad
		}
		counters := strings.Fields(string(line))
		if len(counters) < 5 || counters[0] != "cpu" {
			return nil, bad
		}
		user, ok := number(counters[1])
		system, ok2 := number(counters[3])
		idle, ok3 := number(counters[4])
		if !ok || !ok2 || !ok3 {
			return nil, bad
		}
		return metrics{"logicalCpus": uint64(n), "userTicks": user, "systemTicks": system, "idleTicks": idle}, ""
	case "system.memory.snapshot", "system.load.snapshot":
		var s syscall.Sysinfo_t
		if syscall.Sysinfo(&s) != nil {
			return nil, bad
		}
		if r.action == "system.memory.snapshot" {
			total, ok := toMiB(s.Totalram, uint64(s.Unit))
			free, ok2 := toMiB(s.Freeram, uint64(s.Unit))
			if !ok || !ok2 || total == 0 || free > total {
				return nil, bad
			}
			return metrics{"totalMiB": total, "freeMiB": free}, ""
		}
		m := metrics{}
		for i, k := range []string{"oneMilli", "fiveMilli", "fifteenMilli"} {
			v := s.Loads[i]
			if v > 1<<40 {
				return nil, bad
			}
			m[k] = v * 1000 / 65536
		}
		return m, ""
	case "system.disk.snapshot":
		var s syscall.Statfs_t
		if syscall.Statfs("/", &s) != nil || s.Bsize <= 0 {
			return nil, bad
		}
		total, ok := toMiB(s.Blocks, uint64(s.Bsize))
		avail, ok2 := toMiB(s.Bavail, uint64(s.Bsize))
		if !ok || !ok2 || total == 0 || avail > total {
			return nil, bad
		}
		return metrics{"totalMiB": total, "availableMiB": avail}, ""
	case "process.list.safe":
		raw, ok := readFixed(unit, 8192)
		if !ok {
			return nil, bad
		}
		pids := map[uint64]bool{}
		for _, p := range strings.Fields(raw) {
			n, ok := number(p)
			if !ok || n == 0 {
				return nil, bad
			}
			pids[n] = true
		}
		return metrics{"unitProcessCount": uint64(len(pids))}, ""
	case "network.connections.summary":
		raw, ok := readFixed("/proc/net/sockstat", 2048)
		if !ok {
			return nil, bad
		}
		m := metrics{}
		for _, l := range strings.Split(raw, "\n") {
			f := strings.Fields(l)
			if len(f) < 3 || f[1] != "inuse" {
				continue
			}
			var key string
			switch f[0] {
			case "TCP:":
				key = "tcpInUse"
			case "UDP:":
				key = "udpInUse"
			default:
				continue
			}
			n, ok := number(f[2])
			if _, dup := m[key]; !ok || dup {
				return nil, bad
			}
			m[key] = n
		}
		if len(m) != 2 {
			return nil, bad
		}
		return m, ""
	case "service.status":
		raw, ok := readFixed(status, 96)
		if !ok {
			return nil, bad
		}
		f := strings.Fields(raw)
		if len(f) != 2 {
			return nil, bad
		}
		now := time.Now().Unix()
		at, e := strconv.ParseInt(f[0], 10, 64)
		if e != nil || at > now || at < now-30 {
			return nil, bad
		}
		states := map[string]uint64{"inactive": 0, "active": 1, "failed": 2, "activating": 3, "deactivating": 4, "reloading": 5}
		state, ok := states[f[1]]
		if !ok {
			return nil, bad
		}
		return metrics{"activeState": state}, ""
	case "service.logs.filtered":
		return logs(r)
	case "docker.status":
		return nil, bad // no read-only mapped provider
	default:
		return nil, "UNKNOWN_ACTION"
	}
}

// fd 3: optional one-run offline grant + restricted slice granted by the trusted fixture
// supervisor after identity binding. The witness has a fixed local endpoint; no log path or network target is selectable.

func logs(r request) (metrics, string) {
	var st syscall.Stat_t
	if syscall.Fstat(3, &st) != nil || st.Mode&syscall.S_IFMT != syscall.S_IFREG || st.Uid != 0 || st.Mode&0777 != 0400 || st.Nlink != 0 {
		return nil, "APPROVAL_REQUIRED"
	}
	flags, _, err := syscall.Syscall(syscall.SYS_FCNTL, 3, syscall.F_GETFL, 0)
	if err != 0 || flags&syscall.O_ACCMODE != syscall.O_RDONLY {
		return nil, "APPROVAL_REQUIRED"
	}
	f := os.NewFile(3, "approved-slice")
	defer f.Close()
	// Read the bounded binding header only; do not fetch rows before durable consumption.
	var h []byte
	var one [1]byte
	for len(h) < 512 {
		if _, e := io.ReadFull(f, one[:]); e != nil {
			return nil, "APPROVAL_REQUIRED"
		}
		if one[0] == '\n' {
			break
		}
		h = append(h, one[0])
	}
	head := strings.Split(string(h), " ")
	now := time.Now().Unix()
	if len(h) == 512 || len(head) != 14 || head[0] != "grant-v2" || !requestID.MatchString(head[1]) ||
		head[2] != "fixture-m3" || head[3] != "fixture-service" || head[4] != "fixture-m3-pin-v1" ||
		head[5] != r.action || head[6] != r.id || head[7] != labstate.Digest([]byte("{}")) || head[8] != "2" ||
		head[9] != strconv.Itoa(r.timeout) || head[10] != strconv.Itoa(r.limit) || head[11] != "fixture-admin" {
		return nil, "APPROVAL_REQUIRED"
	}
	issued, e := strconv.ParseInt(head[12], 10, 64)
	until, e2 := strconv.ParseInt(head[13], 10, 64)
	if e != nil || e2 != nil || issued <= 0 || issued > now || issued < now-30 || until <= now || until > issued+30 {
		return nil, "APPROVAL_REQUIRED"
	}
	j, e := labstate.Open(3)
	if e != nil {
		return nil, "AUDIT_UNAVAILABLE"
	}
	if !j.Claim(labstate.Digest([]byte("m3/grant/"+head[1])), r.id) {
		j.Close()
		return nil, "APPROVAL_REQUIRED"
	}
	endAudit = func(out []byte) bool {
		defer j.Close()
		if out == nil {
			return j.Deny()
		}
		return j.Ready(out)
	}
	b, e := io.ReadAll(io.LimitReader(f, 4097))
	if e != nil || len(b)+len(h)+1 > 4096 {
		return nil, "DATA_BLOCKED"
	}
	lines := bytes.Split(bytes.TrimSuffix(b, []byte("\n")), []byte("\n"))
	if len(b) == 0 {
		lines = nil
	}
	if len(lines) > 32 {
		return nil, "DATA_BLOCKED"
	}
	m := metrics{"info": 0, "warn": 0, "error": 0}
	for _, line := range lines {
		p := strings.Fields(string(line))
		if len(p) != 2 {
			return nil, "DATA_BLOCKED"
		}
		ts, e := strconv.ParseInt(p[0], 10, 64)
		if e != nil || ts > now || ts < now-60 {
			return nil, "DATA_BLOCKED"
		}
		if _, ok := m[p[1]]; !ok {
			return nil, "DATA_BLOCKED"
		}
		m[p[1]]++
	}
	return m, ""
}
