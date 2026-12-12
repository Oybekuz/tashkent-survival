package worldgen

import (
	"math"
	"testing"
)

// Stage 1 against Python: relief8.npy within a few millimetres.
func TestReliefAgainstPython(t *testing.T) {
	ref, err := ReadNpy("../../data/worldref/build/relief8.npy")
	if err != nil {
		t.Skip("no reference")
	}
	w, err := NewWorld("../..")
	must(err)
	w.Build = t.TempDir()
	g, err := w.Relief()
	must(err)
	if g.NX != ref.NX || g.NY != ref.NY {
		t.Fatalf("size %dx%d want %dx%d", g.NX, g.NY, ref.NX, ref.NY)
	}
	mx, n := 0.0, 0
	for i := range g.V {
		d := math.Abs(g.V[i] - ref.V[i])
		mx = math.Max(mx, d)
		if d > 1e-4 {
			n++
		}
	}
	t.Logf("relief: max difference %.6f m, %d of %d samples over 0.1 mm", mx, n, len(g.V))
	if mx > 0.005 {
		t.Fatal("relief differs")
	}
}
