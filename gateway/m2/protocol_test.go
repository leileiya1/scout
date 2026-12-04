package main

import (
	"strings"
	"testing"
	"time"
)

const good = `{"protocol_version":"1","request_id":"0123456789abcdef0123456789abcdef","target_id":"fixture-m2","service_id":"fixture-gateway","action_id":"gateway.protocol.check","params":{},"deadline_ms":200,"max_output_bytes":512}`

func TestProtocol(t *testing.T) {
	for _, c := range []struct{ a, b, want string }{
		{"", "", ""}, {good, good + good, "INVALID_REQUEST"}, {good, good[:20], "INVALID_REQUEST"},
		{`"params":{}`, `"params":{},"par\u006ds":{}`, "INVALID_REQUEST"},
		{`"params":{}`, `"Params":{}`, "INVALID_REQUEST"}, {`"params":{}`, `"env":{}`, "INVALID_REQUEST"},
		{"{}", `{"value":"private fixture"}`, "INVALID_PARAMS"}, {"fixture-m2", "else", "TARGET_DENIED"},
		{"fixture-gateway", "else", "SERVICE_DENIED"}, {action, "runtime.profile", "UNKNOWN_ACTION"},
		{`"1"`, `"2"`, "INVALID_PROTOCOL"}, {"200", "0", "RESOURCE_LIMIT"}, {"512", "1", "OUTPUT_LIMIT"},
		{good, strings.Repeat("x", 4097), "RESOURCE_LIMIT"},
	} {
		out, s := serve([]byte(strings.Replace(good, c.a, c.b, 1)), func() time.Duration { return 0 })
		if s != c.want || (s == "") != (len(out) > 0) {
			t.Fatalf("expected %q got %q", c.want, s)
		}
	}
	if out, s := serve([]byte(good), func() time.Duration { return 200 * time.Millisecond }); s != "TIMEOUT" || out != nil {
		t.Fatal(s)
	}
}
func FuzzProtocol(f *testing.F) {
	f.Add([]byte(good))
	f.Add([]byte("{}"))
	f.Fuzz(func(t *testing.T, b []byte) {
		out, s := serve(b, func() time.Duration { return 0 })
		if len(out) > wireLimit || s != "" && len(out) != 0 {
			t.Fatal("unsafe response")
		}
	})
}
