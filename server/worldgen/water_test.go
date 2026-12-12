package worldgen

import (
	"fmt"
	"math"
	"testing"
)

// Stage 2 against Python: the water table within millimetres, the same water bodies by kind, class and area.
func TestWaterAgainstPython(t *testing.T) {
	var ref struct {
		Water []struct {
			G     *Geom
			Kind  string
			Cls   any
			Level float64
		}
	}
	if err := ReadJSON("../../data/worldref/json/water.json.gz", &ref); err != nil {
		t.Skip("no reference")
	}
	w, err := NewWorld("../..")
	must(err)
	w.Build = t.TempDir()
	if _, err := w.Relief(); err != nil {
		t.Fatal(err)
	}
	m, err := LoadMap("../..")
	must(err)
	out, table, err := w.Water(m)
	must(err)
	rt, _ := ReadNpy("../../data/worldref/build/water_table8.npy")
	mx := 0.0
	for i := range table.V {
		mx = math.Max(mx, math.Abs(table.V[i]-rt.V[i]))
	}
	t.Logf("water table: max difference %.6f m", mx)
	sum := func(kind string, cls int, area float64, levels *float64) string {
		return fmt.Sprintf("%s/%d", kind, cls)
	}
	ga, ra := map[string]float64{}, map[string]float64{}
	gn, rn := map[string]int{}, map[string]int{}
	gl, rl := map[string]float64{}, map[string]float64{}
	for _, o := range out {
		k := sum(o.Kind, o.Cls, 0, nil)
		ga[k] += o.G.Area()
		gn[k]++
		gl[k] += o.Level
	}
	for _, r := range ref.Water {
		c := 0
		if v, ok := r.Cls.(float64); ok {
			c = int(v)
		}
		k := sum(r.Kind, c, 0, nil)
		ra[k] += r.G.MPoly().Area()
		rn[k]++
		rl[k] += r.Level
	}
	for k := range ra {
		t.Logf("%-10s go %5d bodies %12.1f m2 levels %10.2f | python %5d %12.1f m2 %10.2f", k, gn[k], ga[k], gl[k], rn[k], ra[k], rl[k])
		if math.Abs(ga[k]-ra[k]) > 0.01*ra[k]+10 {
			t.Errorf("%s: area differs", k)
		}
	}
	if mx > 0.005 {
		t.Error("water table differs")
	}
}
