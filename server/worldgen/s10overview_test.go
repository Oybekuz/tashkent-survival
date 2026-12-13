package worldgen

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"testing"
	"time"
)

// The overview against public/overview.json (made by tools/world/s10_overview.py from the same map data and patches).
func TestOverviewAgainstPython(t *testing.T) {
	want, err := os.ReadFile("../../public/overview.json")
	if err != nil {
		t.Skip("no public/overview.json")
	}
	w, err := NewWorld("../..")
	must(err)
	t0 := time.Now()
	m, err := LoadMap("../..")
	must(err)
	t1 := time.Now()
	got := Overview(m, w.Boundary, func(a ...any) { t.Log(a...) })
	t.Logf("map read in %.1fs, overview in %.2fs", t1.Sub(t0).Seconds(), time.Since(t1).Seconds())
	if bytes.Equal(got, want) {
		t.Logf("overview.json byte-identical (%d bytes)", len(got))
		return
	}
	var G, W map[string][]json.RawMessage
	must(json.Unmarshal(got, &G))
	must(json.Unmarshal(want, &W))
	bad := 0
	for _, k := range []string{"roads", "rails", "water", "green", "labels", "metro", "streets"} {
		g, r := G[k], W[k]
		same := 0
		var ex []string
		for i := 0; i < len(g) && i < len(r); i++ {
			if bytes.Equal(g[i], r[i]) {
				same++
			} else if len(ex) < 3 {
				ex = append(ex, fmt.Sprintf("#%d go %.200s\n        python %.200s", i, g[i], r[i]))
			}
		}
		t.Logf("%s: go %d python %d, identical in place %d", k, len(g), len(r), same)
		for _, e := range ex {
			t.Log("   ", e)
		}
		bad += max(len(g), len(r)) - same
	}
	if bad > 0 {
		t.Errorf("%d entries differ", bad)
	}
}
