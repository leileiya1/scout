// An owned self-reporting test service; never imported by or invoked from an adapter.
package main

import (
	"encoding/json"
	"os"
	"runtime"
	"strings"
)

func main() {
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	json.NewEncoder(os.Stdout).Encode(map[string]any{"runtime": "go", "version": strings.TrimPrefix(runtime.Version(), "go"), "metrics": map[string]uint64{"goroutines": uint64(runtime.NumGoroutine()), "heapAllocBytes": m.HeapAlloc}})
}
