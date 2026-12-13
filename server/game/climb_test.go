package game

import "testing"

// a flat tile with a few hand-made pieces: buildings (footprint, levels, floors, walls) and a free-standing yard wall
func climbMap() *Map {
	m := NewMap()
	t := &Tile{Key: TileKey(0, 0), Terr: &Terrain{H: make([]float32, terrNA*terrNA)}}
	m.Tiles[t.Key], m.byXZ[skey(0, 0)] = t, t
	wall := func(x0, z0, x1, z1, y0, y1 float64) {
		m.Col.Add(&Seg{X0: x0, Z0: z0, X1: x1, Z1: z1, Y0: y0, Y1: y1, R: 0.13, Type: SegWall, Block: 7, Tile: t})
	}
	// a 6 x 6 m building centred at (cx, 100); levels [y, h]: a floor on each, its west wall per level
	house := func(id string, cx float64, levels [][2]float64) {
		mask := make([]bool, 16)
		for i := range mask {
			mask[i] = true
		}
		t.Buildings = append(t.Buildings, &Building{ID: id, Cx: cx, Cz: 100, Ux: 1, Nx: 4, Nz: 4, Mask: mask, Levels: levels, MinX: cx - 3, MaxX: cx + 3, MinZ: 97, MaxZ: 103, Tile: t})
		for _, l := range levels {
			m.addSurf(t, &Surf{Cx: cx, Cz: 100, Ux: 1, Hx: 3.13, Hz: 3.13, Y: l[0]})
			wall(cx-3, 97, cx-3, 103, l[0], l[0]+l[1])
		}
	}
	house("two", 100, [][2]float64{{0.15, 3}, {3.15, 3}})    // two storeys
	house("one", 120, [][2]float64{{0.15, 3}})               // one storey under its roof
	house("flat", 140, [][2]float64{{0.15, 3}, {3.15, 1.2}}) // a flat roof with a railing round it
	wall(140-1, 98, 140-1, 102, 3.15, 4.25)                  // a railing across the roof
	wall(160, 95, 160, 105, 0, 2.3)                          // a yard wall
	return m
}

// Climbing over a wall needs room over its top and to stand where one lands (climb.go; the browser's gworld.climbRoom)
func TestClimbRoom(t *testing.T) {
	m := climbMap()
	// standing on something 0.9 m high outside a house wall (its top 2.25 m above the feet): over it is the storey above,
	// its floor slab and the room's ceiling, or the roof
	if m.ClimbRoom(96.4, 100, 0.9, 97, 100, 3.15, 97.75, 100, 0.15) {
		t.Error("climbed into the storey above")
	}
	if m.ClimbRoom(116.4, 100, 0.9, 117, 100, 3.15, 117.75, 100, 0.15) {
		t.Error("climbed in under the roof")
	}
	// and out again from inside, standing on a table: the room's own ceiling is on the wall
	if m.ClimbRoom(117.6, 100, 0.95, 117, 100, 3.15, 116.25, 100, 0) {
		t.Error("climbed out through the roof")
	}
	// a yard wall in the open, both ways
	if !m.ClimbRoom(159.4, 100, 0, 160, 100, 2.3, 160.75, 100, 0) || !m.ClimbRoom(160.6, 100, 0, 160, 100, 2.3, 159.25, 100, 0) {
		t.Error("no climb over a yard wall")
	}
	// over a railing on an open flat roof
	if !m.ClimbRoom(138.4, 100, 3.15, 139, 100, 4.25, 139.75, 100, 3.15) {
		t.Error("no climb over a railing on a flat roof")
	}
	// the landing taken: no room to stand
	m.Col.Add(&Seg{X0: 160.7, Z0: 99.8, X1: 160.7, Z1: 100.2, Y0: 0, Y1: 1.8, R: 0.3, Type: SegFurn, Block: 1})
	if m.ClimbRoom(159.4, 100, 0, 160, 100, 2.3, 160.75, 100, 0) {
		t.Error("landed in a cupboard")
	}
	// overWall finds the browser's landing from where the move crosses the wall
	var yard *Seg
	for _, s := range m.Col.query(159, 99, 161, 101) {
		if s.Type == SegWall {
			yard = s
		}
	}
	if yard == nil || !m.overWall(yard, 160.6, 100, 0, 160, 100) || m.overWall(yard, 159.4, 100, 0, 160, 100) {
		t.Error("overWall: the yard wall from the free side, not onto the cupboard")
	}
}
