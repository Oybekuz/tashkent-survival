package game

import (
	"math/rand"
	"strconv"
	"testing"
)

// TestSegNumbers: segments keep their numbers in millimetres; what they give back must be exactly the float64 the browser
// parses from the tile file (at most three decimals), and numbers that are not whole millimetres must come back unchanged.
func TestSegNumbers(t *testing.T) {
	rng := rand.New(rand.NewSource(1))
	for i := 0; i < 200000; i++ {
		var v [7]float64
		for k := range v {
			mm := rng.Int63n(30_000_000) - 15_000_000 // ±15 km
			if k >= 4 {
				mm = rng.Int63n(400_000) - 100_000
			}
			if k == 6 {
				mm = rng.Int63n(3000)
			}
			v[k], _ = strconv.ParseFloat(strconv.FormatFloat(float64(mm)/1000, 'f', 3, 64), 64) // as JSON gives it
		}
		s := NewSeg(v[0], v[1], v[2], v[3], v[4], v[5], v[6], SegWall, 7)
		x0, z0, x1, z1, r := s.ends()
		y0, y1 := s.ys()
		if s.fl || x0 != v[0] || z0 != v[1] || x1 != v[2] || z1 != v[3] || y0 != v[4] || y1 != v[5] || r != v[6] || s.X0() != v[0] || s.Y1() != v[5] || s.R() != v[6] {
			t.Fatalf("%v came back as %v %v %v %v %v %v %v (float kept: %v)", v, x0, z0, x1, z1, y0, y1, r, s.fl)
		}
	}
	s := NewSeg(1.0/3, 2, 3, 4, 5, 6.0001, 0.13, SegDoor, 7).With("x", "")
	if !s.fl || s.X0() != 1.0/3 || s.Y1() != 6.0001 || s.R() != 0.13 || s.Owner() != "x" {
		t.Fatal("numbers that are not whole millimetres changed")
	}
}
