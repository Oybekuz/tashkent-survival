package worldgen

import (
	"encoding/json"
	"math"
	"os"
	"strconv"
	"testing"
)

// The numpy generator emulation against numpy's own draws (testdata/s5_numpy_rng.json, made with numpy 2).
func TestS5NumpyRng(t *testing.T) {
	b, err := os.ReadFile("testdata/s5_numpy_rng.json")
	if err != nil {
		t.Skip(err)
	}
	var f struct {
		Rng []struct {
			Seed string
			Raw  []string
			Seq  []float64
		}
		Hypot [][4]float64
	}
	must(json.Unmarshal(b, &f))
	for _, c := range f.Rng {
		seed, _ := strconv.ParseUint(c.Seed, 10, 64)
		r := newS5Rng(seed)
		for i, s := range c.Raw {
			if got := strconv.FormatUint(r.next64(), 10); got != s {
				t.Fatalf("seed %s raw %d: %s against %s", c.Seed, i, got, s)
			}
		}
		r = newS5Rng(seed)
		var seq []float64
		for i := 0; i < 3; i++ {
			seq = append(seq, r.Random())
		}
		seq = append(seq, r.Uniform(0, 6.5), r.Uniform(0, 6.5))
		for i := 0; i < 5; i++ {
			seq = append(seq, float64(r.Choice([]int{1, 2, 2, 6, 3})))
		}
		seq = append(seq, r.Random(), float64(r.Choice([]int{3, 3, 2, 1})), r.Uniform(0, 6))
		for i := 0; i < 3; i++ {
			seq = append(seq, float64(r.Choice([]int{2, 2, 1, 3, 4, 7})))
		}
		seq = append(seq, r.Random(), r.Random())
		for i := 0; i < 4; i++ {
			seq = append(seq, float64(r.Below(1000)))
		}
		for i := range seq {
			if seq[i] != c.Seq[i] {
				t.Fatalf("seed %s draw %d: %v against %v", c.Seed, i, seq[i], c.Seq[i])
			}
		}
	}
	bad, badG, badP := 0, 0, 0
	for _, h := range f.Hypot {
		if s5Hypot(h[0], h[1]) != h[2] {
			bad++
		}
		if math.Hypot(h[0], h[1]) != h[2] {
			badG++
		}
		if s5PyHypot(h[0], h[1]) != h[3] {
			badP++
		}
	}
	t.Logf("hypot: %d of %d differ from numpy (Go's math.Hypot: %d), %d from Python's math.hypot", bad, len(f.Hypot), badG, badP)
	if bad > 0 || badP > 0 {
		t.Error("hypot differs")
	}
}
