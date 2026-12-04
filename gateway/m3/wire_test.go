package main

import (
	"strings"
	"testing"
)

func TestBoundary(t *testing.T) {
	const good = `{"protocol_version":"1","request_id":"0123456789abcdef0123456789abcdef","target_id":"fixture-m3","service_id":"fixture-service","action_id":"system.cpu.snapshot","params":{},"deadline_ms":5000,"max_output_bytes":1024}`
	for _, c := range []struct{ from, to, reason string }{
		{"", "", ""}, {good, good + good, "INVALID_REQUEST"}, {"5000", "5001", "RESOURCE_LIMIT"}, {"1024", "0", "RESOURCE_LIMIT"},
		{"fixture-m3", "other", "TARGET_DENIED"}, {"fixture-service", "other", "SERVICE_DENIED"},
		{`"params":{}`, `"params":{},"params":{}`, "INVALID_REQUEST"}, {"{}", `{"path":"anything"}`, "INVALID_PARAMS"},
	} {
		_, got := parse([]byte(strings.Replace(good, c.from, c.to, 1)))
		if got != c.reason {
			t.Fatalf("wanted %s got %s", c.reason, got)
		}
	}
}
