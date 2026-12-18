package game

import (
	"fmt"
	"math"
	"testing"
)

// frameCells: a room of wall frames round a set of cells on a ground slab
func frameCells(t *testing.T, cells [][2]int) (*Sim, *Tile) {
	s, tile := supSim()
	s.Map.addSurf(tile, &Surf{Cx: 15, Cz: 15, Ux: 1, Hx: 15, Hz: 15, Y: 0})
	in := map[[2]int]bool{}
	for _, c := range cells {
		in[c] = true
	}
	n := 0
	for _, c := range cells {
		i, j := c[0], c[1]
		for _, e := range [][5]int{{0, -1, i, j, 0}, {0, 1, i, j + 1, 0}, {-1, 0, i, j, 1}, {1, 0, i + 1, j, 1}} {
			if in[[2]int{i + e[0], j + e[1]}] {
				continue
			}
			n++
			put(s, tile, fmt.Sprintf("pbw%d", n), &Built{K: "frame", I: e[2], J: e[3], A: e[4], Y: 0, HP: 60})
		}
	}
	return s, tile
}

type roofCell struct {
	k       string
	i, j, a int
	y       float64
}

// roofUp: place the cells in order, each checked like a player's placement (support included)
func roofUp(t *testing.T, s *Sim, tile *Tile, cells []roofCell) {
	F := GridFrame{0, 0, 1, 0}
	for n, c := range cells {
		b := &Built{K: c.k, I: c.i, J: c.j, A: c.a, Y: c.y, HP: 130}
		F.Place(b)
		if why := s.checkSlope(b); why != "" {
			t.Fatalf("%s at %d,%d (A %d, y %.2f): %s", c.k, c.i, c.j, c.a, c.y, why)
		}
		put(s, tile, fmt.Sprintf("pbr%d", n), b)
	}
}

// roofMatches: the walkable height over the roof follows h(x, z) (metres above the wall tops at 3 m), everywhere inside x0..x1, z0..z1
func roofMatches(t *testing.T, s *Sim, name string, x0, z0, x1, z1 float64, h func(x, z float64) float64) {
	bad := 0
	for x := x0 + 0.05; x < x1; x += 0.13 {
		for z := z0 + 0.05; z < z1; z += 0.13 {
			hz := h(x, z)
			if hz < 0 {
				continue
			}
			want := 3 + hz*SlopeRise/BCell
			if got := s.Map.FloorAt(x, z, want+0.1); math.Abs(got-want) > 0.03 {
				if bad++; bad < 5 {
					t.Errorf("%s: at %.2f, %.2f the roof is at %.3f, want %.3f", name, x, z, got, want)
				}
			}
		}
	}
	if bad > 0 {
		t.Fatalf("%s: %d points off the roof's shape", name, bad)
	}
}

func rectCells(i0, j0, i1, j1 int) [][2]int {
	var out [][2]int
	for i := i0; i <= i1; i++ {
		for j := j0; j <= j1; j++ {
			out = append(out, [2]int{i, j})
		}
	}
	return out
}

// Hip roofs: a 4 x 4 room roofed as a pyramid (hips at the corners, two rows), a 3 x 5 room with a ridge row and hip ends, an L
// with a valley at its inner corner. Every cell is placed by the placement check (held by the walls or the cells next to it); the
// walkable surface is the straight hip roof over the plan; with the walls gone every cell falls.
func TestHipRoof(t *testing.T) {
	min := func(v ...float64) float64 {
		m := v[0]
		for _, x := range v[1:] {
			m = math.Min(m, x)
		}
		return m
	}
	// 4 x 4 (cells 2..5: x, z 3..9): a pyramid
	s, tile := frameCells(t, rectCells(2, 2, 5, 5))
	var cells []roofCell
	for i := 2; i <= 5; i++ {
		for j := 2; j <= 5; j++ {
			ring, y := 0, 3.0
			if i >= 3 && i <= 4 && j >= 3 && j <= 4 {
				ring, y = 1, 3+SlopeRise
			}
			lo, hi := 2+ring, 5-ring
			c := roofCell{"slope", i, j, 0, y}
			switch {
			case i == lo && j == lo:
				c.k, c.a = "hip", 0 // up +u and +v
			case i == hi && j == lo:
				c.k, c.a = "hip", 1 // up +v and -u
			case i == hi && j == hi:
				c.k, c.a = "hip", 2
			case i == lo && j == hi:
				c.k, c.a = "hip", 3
			case j == lo:
				c.a = 1
			case j == hi:
				c.a = 3
			case i == lo:
				c.a = 0
			case i == hi:
				c.a = 2
			}
			cells = append(cells, c)
		}
	}
	// the outer ring first, then the top
	var order []roofCell
	for _, c := range cells {
		if c.y == 3 {
			order = append(order, c)
		}
	}
	for _, c := range cells {
		if c.y > 3 {
			order = append(order, c)
		}
	}
	roofUp(t, s, tile, order)
	roofMatches(t, s, "pyramid", 3, 3, 9, 9, func(x, z float64) float64 { return min(x-3, 9-x, z-3, 9-z) })
	if !s.Map.Covered(6, 6, 0) || !s.Map.Covered(3.2, 3.2, 0) {
		t.Fatal("not covered under the hip roof")
	}
	// a hip cell in the air is refused
	b := &Built{K: "hip", I: 14, J: 14, A: 0, Y: 3, HP: 130}
	GridFrame{0, 0, 1, 0}.Place(b)
	if why := s.checkSlope(b); why == "" {
		t.Fatal("a hip corner in the air was accepted")
	}
	for id, rt := range tile.built {
		if rt.P.K == "frame" {
			s.RemoveBuilt(tile.built[id], false)
		}
	}
	settle(s)
	for _, rt := range tile.built {
		if rt.P.IsSlope() {
			t.Fatalf("%s %s still stands without walls", rt.P.K, rt.ID)
		}
	}

	// 3 x 5 (cells 2..4 x 2..6: x 3..7.5, z 3..10.5): eaves all round, then a ridge row with a hip end at each end
	s, tile = frameCells(t, rectCells(2, 2, 4, 6))
	order = []roofCell{{"hip", 2, 2, 0, 3}, {"hip", 4, 2, 1, 3}, {"hip", 4, 6, 2, 3}, {"hip", 2, 6, 3, 3}, {"slope", 3, 2, 1, 3}, {"slope", 3, 6, 3, 3}}
	for j := 3; j <= 5; j++ {
		order = append(order, roofCell{"slope", 2, j, 0, 3}, roofCell{"slope", 4, j, 2, 3})
	}
	order = append(order, roofCell{"hipend", 3, 3, 1, 3 + SlopeRise}, roofCell{"ridge", 3, 4, 1, 3 + SlopeRise}, roofCell{"hipend", 3, 5, 3, 3 + SlopeRise})
	roofUp(t, s, tile, order)
	roofMatches(t, s, "ridge", 3, 3, 7.5, 10.5, func(x, z float64) float64 { return min(x-3, 7.5-x, z-3, 10.5-z) })

	// an L: x 3..9 by z 3..6, and x 3..6 by z 6..9; the inner corner at (6, 6)
	L := append(rectCells(2, 2, 5, 3), rectCells(2, 4, 3, 5)...)
	s, tile = frameCells(t, L)
	order = []roofCell{
		{"hip", 2, 2, 0, 3}, {"slope", 3, 2, 1, 3}, {"slope", 4, 2, 1, 3}, {"hip", 5, 2, 1, 3},
		{"slope", 2, 3, 0, 3}, {"slope", 4, 3, 3, 3}, {"hip", 5, 3, 2, 3},
		{"slope", 2, 4, 0, 3}, {"slope", 3, 4, 2, 3}, {"hip", 2, 5, 3, 3}, {"hip", 3, 5, 2, 3},
		{"valley", 3, 3, 2, 3},
	}
	roofUp(t, s, tile, order)
	roofMatches(t, s, "L", 3, 3, 9, 9, func(x, z float64) float64 {
		if x > 6 && z > 6 {
			return -1 // outside the L
		}
		return min(x-3, z-3, 9-x, 9-z, math.Max(6-x, 6-z))
	})
	// the valley is the lowest line across its cell: lower than both sides of it
	hv := s.Map.FloorAt(5.25, 5.25, 4)
	if hl, hr := s.Map.FloorAt(5.0, 5.5, 4), s.Map.FloorAt(5.5, 5.0, 4); hv >= hl || hv >= hr {
		t.Fatalf("valley %.3f not below its sides %.3f %.3f", hv, hl, hr)
	}
}
