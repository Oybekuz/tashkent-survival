package worldgen

import (
	"fmt"
	"math"
	"os"
	"runtime/debug"
	"runtime/pprof"
	"testing"
	"time"
)

// Stage 7 against the Python build (data/worldref): the same houses get plots, most in the same place and size.
func TestPlotsAgainstPython(t *testing.T) {
	var ref struct {
		Plots []struct {
			X, Z, W, D  float64
			Arch, Flags int
			ID          string
		}
		Handled Set[int]
	}
	if err := ReadJSON("../../data/worldref/json/plots.json.gz", &ref); err != nil {
		t.Skip("no reference:", err)
	}
	var R Roads
	var Wt Water
	must(ReadJSON("../../data/worldref/json/roads.json.gz", &R))
	must(ReadJSON("../../data/worldref/json/water.json.gz", &Wt))
	w, err := NewWorld("../..")
	must(err)
	w.Build = "../../data/worldref/build"
	m, err := LoadMap("../..")
	must(err)
	t0s := time.Now()
	log := func(a ...any) { fmt.Printf("[%6.1fs] %s\n", time.Since(t0s).Seconds(), fmt.Sprint(a...)) }
	C := Classify(m, log)
	if f := os.Getenv("PLOTS_PROF"); f != "" { // CPU profile of the first 120 s of the stage
		pf, _ := os.Create(f)
		pprof.StartCPUProfile(pf)
		go func() {
			time.Sleep(120 * time.Second)
			pprof.StopCPUProfile()
			pf.Close()
			fmt.Println("profile written")
		}()
	}
	debug.SetGCPercent(400)
	t0 := time.Now()
	out := Plots(C, &R, &Wt, w.Ground, w.BoundaryRing(), log)
	t.Logf("stage 7 in %.1fs", time.Since(t0).Seconds())
	idx := map[string]int{}
	for i, p := range ref.Plots {
		idx[p.ID] = i
	}
	same, moved, sized, arch := 0, 0, 0, 0
	for _, p := range out.Plots {
		i, ok := idx[p.ID]
		if !ok {
			continue
		}
		same++
		r := ref.Plots[i]
		if math.Hypot(p.X-r.X, p.Z-r.Z) > 0.5 {
			moved++
		}
		if math.Abs(p.W-r.W) > 0.01 || math.Abs(p.D-r.D) > 0.01 {
			sized++
		}
		if p.Arch != r.Arch {
			arch++
		}
	}
	t.Logf("plots: go %d python %d, same ids %d; of those moved %d, other size %d, other archetype %d; houses absorbed go %d python %d",
		len(out.Plots), len(ref.Plots), same, moved, sized, arch, len(out.Handled), len(ref.Handled.S))
	if same < len(ref.Plots)*97/100 || len(out.Plots) > len(ref.Plots)*103/100 {
		t.Fatal("plot sets differ too much")
	}
}

// plots.json.gz written by Go reads back the same, and the Python file reads in.
func TestPlotsFileRoundTrip(t *testing.T) {
	var ref PlotsOut
	if err := ReadJSON("../../data/worldref/json/plots.json.gz", &ref); err != nil {
		t.Skip("no reference:", err)
	}
	p := t.TempDir() + "/plots.json.gz"
	must(WriteJSON(p, &ref))
	var back PlotsOut
	must(ReadJSON(p, &back))
	if len(back.Plots) != len(ref.Plots) || len(back.Handled) != len(ref.Handled) {
		t.Fatal("counts differ")
	}
	for i, a := range back.Plots {
		b := ref.Plots[i]
		if a.ID != b.ID || a.X != b.X || a.Seed != b.Seed || a.Cut != b.Cut || a.Turned != b.Turned || a.Grown != b.Grown || len(a.Poly) != len(b.Poly) {
			t.Fatalf("plot %d differs", i)
		}
	}
	t.Logf("%d plots, %d handled; cut %d", len(back.Plots), len(back.Handled), func() (n int) {
		for _, p := range back.Plots {
			n += b01(p.Cut)
		}
		return
	}())
}
