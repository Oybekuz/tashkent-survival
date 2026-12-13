package worldgen

import (
	"math"
	"testing"
)

// Stage 3 against Python (roads.pkl after stage 3b, which adds the cross sections but keeps the profiles).
func TestRoadsAgainstPython(t *testing.T) {
	var ref Roads
	if err := ReadJSON("../../data/worldref/json/roads.json.gz", &ref); err != nil {
		t.Skip("no reference")
	}
	w, err := NewWorld("../..")
	must(err)
	w.Build = "../../data/worldref/build"
	m, err := LoadMap("../..")
	must(err)
	R, err := w.Roads(m)
	must(err)
	t.Logf("ways go %d python %d, rails go %d python %d", len(R.Ways), len(ref.Ways), len(R.Rails), len(ref.Rails))
	if len(R.Ways) != len(ref.Ways) || len(R.Rails) != len(ref.Rails) {
		t.Fatal("counts differ")
	}
	bad := map[string]int{}
	ex := map[string]string{}
	maxdy := 0.0
	for i, a := range R.Ways {
		b := ref.Ways[i]
		chk := func(f string, ok bool) {
			if !ok {
				bad[f]++
				if ex[f] == "" {
					ex[f] = a.ID.String()
				}
			}
		}
		chk("id", a.ID == b.ID)
		chk("cls/w/lanes/layer", a.Cls == b.Cls && math.Abs(a.W-b.W) < 1e-9 && a.Lanes == b.Lanes && a.Layer == b.Layer && a.Name == b.Name)
		chk("D", len(a.D) == len(b.D))
		chk("lift", math.Abs(a.Lift-b.Lift) < 1e-6)
		chk("comp", a.HasComp == b.HasComp && a.Comp == b.Comp)
		chk("tp", (a.Tp == nil) == (b.Tp == nil) && (a.Tp == nil || *a.Tp == *b.Tp))
		if len(a.D) == len(b.D) {
			dy, dd := 0.0, 0.0
			for k := range a.D {
				dy = math.Max(dy, math.Abs(a.Y[k]-b.Y[k]))
				dd = math.Max(dd, math.Abs(a.Dr[k]-b.Dr[k]))
			}
			maxdy = math.Max(maxdy, dy)
			chk("y", dy < 0.01)
			chk("dr", dd < 0.01)
			chk("cov", len(a.Cov) == len(b.Cov))
		}
	}
	t.Logf("differences %v, max |dy| %.4f", bad, maxdy)
	for f, e := range ex {
		t.Logf("  %s: first at way %s", f, e)
	}
	for f, n := range bad {
		if n > 0 {
			t.Errorf("%s differs for %d ways", f, n)
		}
	}
}
