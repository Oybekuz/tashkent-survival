package worldgen

import (
	"encoding/json"
	"fmt"
	"math"
	"testing"
)

// Classify gives what classify.py gave (data/worldref/json/classify.json.gz).
func TestClassifyAgainstPython(t *testing.T) {
	var ref struct {
		B []struct {
			P                               *Geom
			SID                             string `json:"sid"`
			A                               float64
			K, S, L                         int
			N, Tag, Brand, Cuisine, Sub, LM string
			PP                              []json.RawMessage
			TN, CH                          int
		}
		BOUND *Geom
	}
	if err := ReadJSON("../../data/worldref/json/classify.json.gz", &ref); err != nil {
		t.Skip("no reference:", err)
	}
	m, err := LoadMap("../..")
	if err != nil {
		t.Fatal(err)
	}
	C := Classify(m, func(a ...any) { t.Log(a...) })
	rb := ref.BOUND.Poly()
	t.Logf("bound: go %.0f m2 %d pts, python %.0f m2 %d pts; xor %.0f m2", C.Bound.Area(), len(C.Bound[0]), rb.Area(), len(rb[0]),
		Difference(MPoly{C.Bound}, MPoly{rb}).Area()+Difference(MPoly{rb}, MPoly{C.Bound}).Area())
	idx := map[string]int{}
	for i, b := range ref.B {
		idx[b.SID] = i
	}
	t.Logf("buildings: go %d python %d", len(C.B), len(ref.B))
	bad := map[string]int{}
	ex := map[string]string{}
	miss := 0
	for _, b := range C.B {
		i, ok := idx[b.SID]
		if !ok {
			miss++
			continue
		}
		r := ref.B[i]
		chk := func(f string, eq bool, s string) {
			if !eq {
				bad[f]++
				if ex[f] == "" {
					ex[f] = b.SID + " " + s
				}
			}
		}
		chk("area", math.Abs(b.A-r.A) < 0.01*math.Max(1, r.A), fmt.Sprint(b.A, r.A))
		chk("k", b.K == r.K, fmt.Sprint(b.K, r.K))
		chk("s", b.S == r.S, fmt.Sprint(b.S, r.S))
		chk("l", b.L == r.L, fmt.Sprint(b.L, r.L))
		chk("n", b.Name == r.N, b.Name+" | "+r.N)
		chk("tag", b.Tag == r.Tag, b.Tag+" | "+r.Tag)
		chk("brand", b.Brand == r.Brand, "")
		chk("cuisine", b.Cuisine == r.Cuisine, "")
		chk("sub", b.Sub == r.Sub, b.Sub+" | "+r.Sub)
		chk("lm", b.LM == r.LM, b.LM+" | "+r.LM)
		chk("pp", len(b.PP) == len(r.PP), fmt.Sprint(len(b.PP), len(r.PP)))
		chk("tn", b.TN == (r.TN == 1), "")
		chk("ch", b.CH == (r.CH == 1), "")
	}
	t.Logf("not in python: %d; differences: %v", miss, bad)
	for f, e := range ex {
		t.Logf("  %s: %s", f, e)
	}
	if miss > len(ref.B)/1000 || len(C.B) < len(ref.B)*999/1000 {
		t.Fatal("building sets differ")
	}
	for f, n := range bad {
		if n > len(ref.B)/500 {
			t.Errorf("%s differs for %d buildings", f, n)
		}
	}
}
