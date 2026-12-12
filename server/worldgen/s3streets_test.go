package worldgen

import (
	"fmt"
	"math"
	"sort"
	"testing"
	"time"
)

func ringsArea(v any, stride int) (float64, int) {
	s, n := 0.0, 0
	for _, p := range v.([]any) {
		n++
		for k, r := range p.([]any) {
			var ring Ring
			f := r.([]any)
			for i := 0; i+1 < len(f); i += stride {
				ring = append(ring, Pt{num(f[i]), num(f[i+1])})
			}
			a := ring.Area() / 100
			if k == 0 {
				s += a
			} else {
				s -= a
			}
		}
	}
	return s, n
}
func num(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case int:
		return float64(x)
	}
	return math.NaN()
}

// Stage 3b against Python: polygon areas per kind and tile, the line records exactly.
func TestStreetsAgainstPython(t *testing.T) {
	var R Roads
	if err := ReadJSON("../../data/worldref/json/roads.json.gz", &R); err != nil {
		t.Skip("no reference")
	}
	var ref KV[[2]int, map[string]any]
	must(ReadJSON("../../data/worldref/json/s3_roads_tiles.json.gz", &ref))
	var refCover KV[[2]int, *Geom]
	must(ReadJSON("../../data/worldref/json/streets_cover.json.gz", &refCover))
	var refCuts RoadCuts
	must(ReadJSON("../../data/worldref/json/roadcuts.json.gz", &refCuts))
	w, err := NewWorld("../..")
	must(err)
	w.Build = "../../data/worldref/build"
	t0 := time.Now()
	S := w.Streets(&R)
	t.Logf("stage %.1fs", time.Since(t0).Seconds())
	// through JSON, as the consumers see it
	p := t.TempDir() + "/s.json.gz"
	must(WriteJSON(p, S.Tiles))
	var got KV[[2]int, map[string]any]
	must(ReadJSON(p, &got))
	if len(got.KV) != len(ref.KV) {
		t.Fatalf("tiles %d against %d", len(got.KV), len(ref.KV))
	}
	area := map[string][2]float64{}
	cnt := map[string][2]int{}
	tilesOff := map[string]int{}
	exact := map[string][2]int{} // records equal, records in Python
	for i, e := range got.KV {
		r := ref.KV[i]
		if e.K != r.K {
			t.Fatalf("tile order differs at %d", i)
		}
		for _, k := range []string{"sa", "sb", "sd", "sk", "sq", "sw", "sv", "rs"} {
			stride := 2
			if k == "rs" {
				stride = 3
			}
			var a, b float64
			var na, nb int
			if v, ok := e.V[k]; ok {
				a, na = ringsArea(v, stride)
			}
			if v, ok := r.V[k]; ok {
				b, nb = ringsArea(v, stride)
			}
			x := area[k]
			area[k] = [2]float64{x[0] + a, x[1] + b}
			c := cnt[k]
			cnt[k] = [2]int{c[0] + na, c[1] + nb}
			if math.Abs(a-b) > math.Max(1, 0.02*b) {
				tilesOff[k]++
			}
		}
		for _, k := range []string{"r", "br", "rt", "rh", "rf"} {
			ga, _ := e.V[k].([]any)
			ra, _ := r.V[k].([]any)
			seen := map[string]int{}
			for _, x := range ra {
				seen[fmt.Sprint(x)]++
			}
			eq := 0
			for _, x := range ga {
				if s := fmt.Sprint(x); seen[s] > 0 {
					seen[s]--
					eq++
				}
			}
			c := exact[k]
			exact[k] = [2]int{c[0] + eq, c[1] + len(ra)}
			if len(ga) != len(ra) {
				tilesOff[k+" count"]++
			}
		}
	}
	keys := make([]string, 0, len(area))
	for k := range area {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		t.Logf("%s: area go %.0f python %.0f (%.3f %%), polygons %d / %d, tiles off by >2 %%: %d", k, area[k][0], area[k][1],
			100*(area[k][0]-area[k][1])/math.Max(1, area[k][1]), cnt[k][0], cnt[k][1], tilesOff[k])
	}
	for _, k := range []string{"r", "br", "rt", "rh", "rf"} {
		t.Logf("%s: %d of %d records identical; tiles with another count %d", k, exact[k][0], exact[k][1], tilesOff[k+" count"])
	}
	ca, cb := 0.0, 0.0
	for _, e := range S.Cover.KV {
		ca += e.V.MPoly().Area()
	}
	for _, e := range refCover.KV {
		cb += e.V.MPoly().Area()
	}
	t.Logf("cover tiles %d / %d, area %.0f / %.0f", len(S.Cover.KV), len(refCover.KV), ca, cb)
	ta, tb := 0.0, 0.0
	for _, m := range S.Cuts.Trench {
		ta += m.Area()
	}
	for _, m := range refCuts.Trench {
		tb += m.Area()
	}
	t.Logf("trenches %d / %d, area %.0f / %.0f; runs %d / %d", len(S.Cuts.Trench), len(refCuts.Trench), ta, tb, len(S.Cuts.Runs), len(refCuts.Runs))
	for _, k := range keys {
		// within 1 %: Clipper's arcs differ from GEOS's, and GEOS's single-sided buffers leave a few round blobs (ariq)
		if math.Abs(area[k][0]-area[k][1]) > 0.01*area[k][1]+10 {
			t.Errorf("%s area off", k)
		}
	}
	if math.Abs(ca-cb) > 0.005*cb {
		t.Errorf("cover area off")
	}
}
