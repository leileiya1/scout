// One immutable lab registry. No network, subprocess, adapter, filesystem or host data here.
package main

import (
	"bytes"
	"encoding/json"
	"io"
	"regexp"
	"strconv"
	"time"
	"unicode/utf8"
)

const wireLimit = 4096
const action = "gateway.protocol.check"

var requestID = regexp.MustCompile("^[a-f0-9]{32}$")

// Decode one flat object with an exact key set. Never use struct lookup's
// case folding or map decoding's last-duplicate-wins semantics for request keys.
func fields(raw []byte, keys ...string) (map[string]json.RawMessage, bool) {
	d := json.NewDecoder(bytes.NewReader(raw))
	start, e := d.Token()
	if e != nil || start != json.Delim('{') {
		return nil, false
	}
	result := make(map[string]json.RawMessage, len(keys))
	for d.More() {
		k, e := d.Token()
		if e != nil {
			return nil, false
		}
		name, ok := k.(string)
		if !ok {
			return nil, false
		}
		allowed := false
		for _, s := range keys {
			if name == s {
				allowed = true
			}
		}
		if !allowed || result[name] != nil {
			return nil, false
		}
		var v json.RawMessage
		if d.Decode(&v) != nil {
			return nil, false
		}
		result[name] = v
	}
	end, e := d.Token()
	if e != nil || end != json.Delim('}') || len(result) != len(keys) {
		return nil, false
	}
	if _, e = d.Token(); e != io.EOF {
		return nil, false
	}
	return result, true
}
func str(raw []byte) string {
	var s string
	if json.Unmarshal(raw, &s) != nil {
		return ""
	}
	return s
}
func positive(raw []byte, max int) int {
	n, e := strconv.Atoi(string(raw))
	if e != nil || n < 1 || n > max {
		return 0
	}
	return n
}

type response struct {
	Version string `json:"protocol_version"`
	ID      string `json:"request_id"`
	Action  string `json:"action_id"`
	Status  string `json:"status"`
	Data    struct {
		Ready bool `json:"ready"`
	} `json:"data"`
}

func serve(raw []byte, elapsed func() time.Duration) ([]byte, string) {
	if len(raw) > wireLimit {
		return nil, "RESOURCE_LIMIT"
	}
	if !utf8.Valid(raw) {
		return nil, "INVALID_REQUEST"
	}
	m, ok := fields(raw, "protocol_version", "request_id", "target_id", "service_id", "action_id", "params", "deadline_ms", "max_output_bytes")
	if !ok {
		return nil, "INVALID_REQUEST"
	}
	if str(m["protocol_version"]) != "1" {
		return nil, "INVALID_PROTOCOL"
	}
	id := str(m["request_id"])
	if !requestID.MatchString(id) {
		return nil, "INVALID_REQUEST"
	}
	// Compiled server-side binding: no client-controlled environment, identity, or paths.
	if str(m["target_id"]) != "fixture-m2" {
		return nil, "TARGET_DENIED"
	}
	if str(m["service_id"]) != "fixture-gateway" {
		return nil, "SERVICE_DENIED"
	}
	if str(m["action_id"]) != action {
		return nil, "UNKNOWN_ACTION"
	}
	if _, ok := fields(m["params"]); !ok {
		return nil, "INVALID_PARAMS"
	}
	ms := positive(m["deadline_ms"], 10000)
	max := positive(m["max_output_bytes"], wireLimit)
	if ms == 0 || max == 0 {
		return nil, "RESOURCE_LIMIT"
	}
	if elapsed() >= time.Duration(ms)*time.Millisecond {
		return nil, "TIMEOUT"
	}
	r := response{Version: "1", ID: id, Action: action, Status: "success"}
	r.Data.Ready = true
	out, e := json.Marshal(r)
	if e != nil {
		return nil, "INTERNAL_ERROR"
	}
	out = append(out, '\n')
	if len(out) > max {
		return nil, "OUTPUT_LIMIT"
	}
	if elapsed() >= time.Duration(ms)*time.Millisecond {
		return nil, "TIMEOUT"
	}
	return out, ""
}
