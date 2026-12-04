package main

import (
	"bytes"
	"encoding/json"
	"io"
	"regexp"
	"strconv"
	"unicode/utf8"
)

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

type request struct {
	id, action     string
	timeout, limit int
}

func parse(raw []byte) (request, string) {
	var r request
	if len(raw) > 4096 {
		return r, "RESOURCE_LIMIT"
	}
	if !utf8.Valid(raw) {
		return r, "INVALID_REQUEST"
	}
	m, ok := fields(raw, "protocol_version", "request_id", "target_id", "service_id", "action_id", "params", "deadline_ms", "max_output_bytes")
	if !ok {
		return r, "INVALID_REQUEST"
	}
	if str(m["protocol_version"]) != "1" {
		return r, "INVALID_PROTOCOL"
	}
	if str(m["target_id"]) != "fixture-m3" {
		return r, "TARGET_DENIED"
	}
	if str(m["service_id"]) != "fixture-service" {
		return r, "SERVICE_DENIED"
	}
	r.id = str(m["request_id"])
	if !requestID.MatchString(r.id) {
		return r, "INVALID_REQUEST"
	}
	if _, ok = fields(m["params"]); !ok {
		return r, "INVALID_PARAMS"
	}
	r.timeout = positive(m["deadline_ms"], 5000)
	r.limit = positive(m["max_output_bytes"], 1024)
	if r.timeout == 0 || r.limit == 0 {
		return r, "RESOURCE_LIMIT"
	}
	r.action = str(m["action_id"])
	return r, ""
}
