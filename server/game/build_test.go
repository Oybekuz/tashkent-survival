package game

import (
	"math"
	"testing"
)

func testTile() (*Map, *Tile) {
	m := NewMap()
	t := &Tile{Key: "0_0", pieces: map[string][]*Seg{}}
	m.Tiles["0_0"] = t
	return m, t
}

func TestDemoKind(t *testing.T) {
	for id, want := range map[string]string{"p3:w0:5:26:0": "wall", "p3:w-1:2:3:1": "wall", "p3:wardrobe@12,3,4": "furn", "p3:f2:3:4": "floor",
		"p3:s1:3:4": "stair", "p3:roof": "roof", "pb123": "", "p3:x": ""} {
		if got := DemoKind(id); got != want {
			t.Errorf("DemoKind(%q) = %q, want %q", id, got, want)
		}
	}
}

// a built roof (or any floor over the head) keeps the rain off; the open sky does not
func TestBuiltRoofCovers(t *testing.T) {
	m, tile := testTile()
	if m.Covered(10.75, 10.75, 0) {
		t.Fatal("open ground counted as covered")
	}
	b := &Built{K: "roof", Y: 3}
	GridFrame{0, 0, 1, 0}.Place(b)
	b.I, b.J = 7, 7
	GridFrame{0, 0, 1, 0}.Place(b)
	m.addBuilt(tile, "pb1", b)
	if !m.Covered(b.X, b.Z, 0) || m.Covered(b.X+1.5, b.Z, 0) {
		t.Fatalf("roof at %.2f,%.2f: covered under %v, beside %v", b.X, b.Z, m.Covered(b.X, b.Z, 0), m.Covered(b.X+1.5, b.Z, 0))
	}
	if m.Covered(b.X, b.Z, 3) {
		t.Fatal("standing on the roof counted as under it")
	}
}

// cutting a cell out of a 4 x 3 cell floor leaves the rest walkable and a hole at the cell
func TestCutFloor(t *testing.T) {
	m, tile := testTile()
	s := &Surf{Cx: 3, Cz: 2.25, Ux: 1, Uz: 0, Hx: 3 + 0.13, Hz: 2.25 + 0.13, Y: 3}
	m.addSurf(tile, s)
	if !m.cutFloor(tile, 2.25, 2.25, 3) { // cell (1, 1)
		t.Fatal("no floor found")
	}
	if h := m.top(2.25, 2.25, 3.1, 0); h > -1e8 {
		t.Fatalf("the cut cell still has a floor at %.2f", h)
	}
	for _, p := range [][2]float64{{0.5, 0.5}, {5.5, 4}, {2.25, 0.4}, {2.25, 4.1}, {3.3, 2.25}, {1.2, 2.25}} {
		if h := m.top(p[0], p[1], 3.1, 0); math.Abs(h-3) > 1e-9 {
			t.Errorf("floor lost at %v (%.2f)", p, h)
		}
	}
	if m.cutFloor(tile, 2.25, 2.25, 3) {
		t.Error("cut the same cell twice")
	}
}

// a ramp built the way blueprintPhysics + deriveGame build it gives back its flight key
func TestStairKey(t *testing.T) {
	b := &Building{Cx: 100, Cz: 50, Ux: 0.8, Uz: 0.6, Nx: 10, Nz: 8, Levels: [][2]float64{{0, 3}, {3, 3}, {6, 3}}}
	for _, c := range []struct {
		k, si, sj, dir int
		want           string
	}{{0, 2, 1, 1, "s0:2:1"}, {1, 3, 6, 3, "s1:3:6"}, {0, 1, 4, 0, "s0:1:4"}, {1, 7, 2, 2, "s1:7:2"}} {
		// blueprint metres, as in blueprintPhysics
		x, z, ln := float64(c.si)*BCell, float64(c.sj)*BCell, 3*BCell
		var x0, z0, x1, z1 float64
		switch c.dir {
		case 0:
			x0, z0, x1, z1 = x, z, x+ln, z+BCell
		case 2:
			x0, z0, x1, z1 = x+BCell, z, x+BCell-ln, z+BCell
		case 1:
			x0, z0, x1, z1 = x, z, x+BCell, z+ln
		default:
			x0, z0, x1, z1 = x, z+BCell, x+BCell, z+BCell-ln
		}
		cu, cv := (x0+x1)/2/BCell, (z0+z1)/2/BCell
		wx, wz := b.fromCell(cu, cv)
		y0 := b.Levels[c.k][0]
		hx, hz := math.Abs(x1-x0)/2, math.Abs(z1-z0)/2
		gx, gz := 0.0, 0.0
		k := 3.0 / ln
		switch c.dir {
		case 0:
			gx, gz = b.Ux*k, b.Uz*k
		case 2:
			gx, gz = -b.Ux*k, -b.Uz*k
		case 1:
			gx, gz = -b.Uz*k, b.Ux*k
		default:
			gx, gz = b.Uz*k, -b.Ux*k
		}
		s := &Surf{Cx: wx, Cz: wz, Ux: b.Ux, Uz: b.Uz, Hx: hx, Hz: hz, Y: y0 + 1.5, Gx: gx, Gz: gz}
		if got := b.StairKey(s); got != c.want {
			t.Errorf("dir %d: StairKey = %q, want %q", c.dir, got, c.want)
		}
	}
}
