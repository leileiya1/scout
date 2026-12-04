// Client of a bounded, independently provisioned VM audit witness. Neither the gateway nor
// the collector writes files, listens on a socket, starts a helper, or selects an endpoint.
package labstate

import (
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"syscall"
)

var keyRX = regexp.MustCompile("^[0-9a-f]{64}$")
var idRX = regexp.MustCompile("^[0-9a-f]{32}$")

type Journal struct{ fd int }

func Digest(b []byte) string { s := sha256.Sum256(b); return hex.EncodeToString(s[:]) }
func Open(scope int) (*Journal, error) {
	var path string
	switch scope {
	case 2:
		path = "/run/aiops-audit-m2/port"
	case 3:
		path = "/run/aiops-audit-m3/port"
	default:
		return nil, syscall.EINVAL
	}
	fd, e := syscall.Socket(syscall.AF_UNIX, syscall.SOCK_SEQPACKET|syscall.SOCK_CLOEXEC, 0)
	if e != nil {
		return nil, e
	}
	fail := func() (*Journal, error) { syscall.Close(fd); return nil, syscall.EACCES }
	tv := syscall.Timeval{Usec: 400000}
	if syscall.SetsockoptTimeval(fd, syscall.SOL_SOCKET, syscall.SO_SNDTIMEO, &tv) != nil || syscall.SetsockoptTimeval(fd, syscall.SOL_SOCKET, syscall.SO_RCVTIMEO, &tv) != nil {
		return fail()
	}
	if syscall.Connect(fd, &syscall.SockaddrUnix{Name: path}) != nil {
		return fail()
	}
	peer, e := syscall.GetsockoptUcred(fd, syscall.SOL_SOCKET, syscall.SO_PEERCRED)
	if e != nil || peer.Uid != 24043 || peer.Gid != 24043 {
		return fail()
	}
	return &Journal{fd}, nil
}
func (j *Journal) Close() { syscall.Close(j.fd) }
func (j *Journal) send(s string) bool {
	n, e := syscall.Write(j.fd, []byte(s))
	if e != nil || n != len(s) {
		return false
	}
	var b [2]byte
	n, e = syscall.Read(j.fd, b[:])
	return e == nil && n == 1 && b[0] == '1'
}
func (j *Journal) Claim(k, id string) bool {
	return keyRX.MatchString(k) && (id == "-" || idRX.MatchString(id)) && j.send("CLAIM "+k+" "+id)
}
func (j *Journal) Begin(id string) bool  { return idRX.MatchString(id) && j.send("BEGIN "+id) }
func (j *Journal) Ready(out []byte) bool { return j.send("READY " + Digest(out)) }
func (j *Journal) Deny() bool            { return j.send("DENY") }
