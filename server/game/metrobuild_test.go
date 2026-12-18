package game

import (
	"fmt"
	"math"
	"testing"
)

// A piece of the metro as public/src/kit/fam_metro.js builds its gameplay records: a twin-cell tunnel along +x (centreline
// z = 128, rail top at -20 at x = 40, rising 4 mm per metre; track centres 5.4 m apart) under flat ground at 0, a station hall
// (island platform, track pits, a column) at x 100..160, and a parked train in the tunnel's north cell at x 50..69.
const (
	mtZ    = 128.0
	mtRail = -20.0
	mtGr   = 0.004
	mtSep  = 5.4
)

func mtR(x float64) float64 { return mtRail + (x-40)*mtGr }

// the tunnel ceiling of fam_metro.js cellCeil
func mtCeil(l float64) float64 {
	u, a, c, h := math.Abs(l)-mtSep/2, 2.6, 0.15, 5.3-3.9
	r := (a*a + h*h) / (2 * h)
	if math.Abs(u-c) >= a {
		return 3.9
	}
	return 5.3 - r + math.Sqrt(r*r-(u-c)*(u-c))
}

func metroSim(t *testing.T) (*Sim, *Tile) {
	s := &Sim{Map: NewMap(), Players: map[int64]*Player{}, States: map[string]*TileState{"0_0": {}}, Dirty: map[string]bool{}, grid: map[int64][]*Zombie{}}
	tile := &Tile{Key: "0_0", Terr: &Terrain{H: make([]float32, terrNA*terrNA)}}
	m := s.Map
	m.Tiles["0_0"] = tile
	m.byXZ[skey(0, 0)] = tile
	wall := func(x0, z0, x1, z1, y0, y1 float64, block uint8) {
		sg := NewSeg(x0, z0, x1, z1, y0, y1, 0.13, SegWall, block)
		sg.Tile = tile
		m.Col.Add(sg)
		tile.segs = append(tile.segs, sg)
	}
	ramp := func(x0, x1, z0, z1, dy float64) { // a strip along x at rail + dy, rising with the line
		cx := (x0 + x1) / 2
		m.addSurf(tile, &Surf{Cx: cx, Cz: (z0 + z1) / 2, Ux: 1, Hx: (x1 - x0) / 2, Hz: (z1 - z0) / 2, Y: mtR(cx) + dy, Gx: mtGr})
	}
	// tunnel x 10..70: per cell the outer and inner walls, the walkway's edge, the bed and the walkway
	for _, sd := range []float64{-1, 1} {
		at := func(u float64) float64 { return mtZ + sd*(mtSep/2+u) }
		wall(10, at(2.75), 70, at(2.75), mtR(10)-0.68, mtR(70)+5.3, 7)
		wall(10, at(-2.45), 70, at(-2.45), mtR(10)+0.9, mtR(70)+5.3, 7)
		wall(10, at(-1.6), 70, at(-1.6), mtR(10)-0.48, mtR(70)+1.1, 1)
		ramp(10, 70, math.Min(at(-1.6), at(2.75)), math.Max(at(-1.6), at(2.75)), -0.18)
		ramp(10, 70, math.Min(at(-2.45), at(-1.6)), math.Max(at(-2.45), at(-1.6)), 1.1)
	}
	for k := 0; k < 20; k++ {
		x := 10 + 3*float64(k)
		c := make([]float64, 17)
		for i := range c {
			c[i] = mtR(x) + mtCeil(-5.45+10.9*float64(i)/16)
		}
		tile.Spaces = append(tile.Spaces, &Space{ID: fmt.Sprintf("mt:t7.%d", 100+k), X: x, Z: mtZ, UX: 1, A0: 0, A1: 3, L0: -5.45, L1: 5.45, Y0: mtR(x) - 0.23, GY: mtGr, C: c})
	}
	// a parked train in the north cell: floor, sides, the body under the floor
	fy := mtR(60) + 1.1
	m.addSurf(tile, &Surf{Cx: 59.5, Cz: mtZ + 2.7, Ux: 1, Hx: 9.5, Hz: 1.25, Y: fy})
	for _, sd := range []float64{-1, 1} {
		wall(50, mtZ+2.7+sd*1.3, 69, mtZ+2.7+sd*1.3, fy-0.5, fy+2.4, 7)
		wall(50, mtZ+2.7+sd*1.35, 69, mtZ+2.7+sd*1.35, fy-1.6, fy-0.1, 7)
	}
	// the station hall: x 100..160, rail top -20, platform -5..5 (top -18.9), pits to the track walls at +-9.2, flat ceiling -15.5
	yb, yp := -20.18, -18.9
	m.addSurf(tile, &Surf{Cx: 130, Cz: mtZ, Ux: 1, Hx: 30, Hz: 5.13, Y: yp})
	for _, sd := range []float64{-1, 1} {
		m.addSurf(tile, &Surf{Cx: 130, Cz: mtZ + sd*7.1, Ux: 1, Hx: 30, Hz: 2.1, Y: yb})
		wall(100, mtZ+sd*9.2, 160, mtZ+sd*9.2, yb-0.5, -15.5, 7)
		wall(100, mtZ+sd*5, 160, mtZ+sd*5, yb-0.2, yp, 1)
	}
	wall(129.7, mtZ+2.2, 130.3, mtZ+2.2, yp, -15.5, 7) // a column
	wall(130, mtZ+1.9, 130, mtZ+2.5, yp, -15.5, 7)
	c := make([]float64, 17)
	for i := range c {
		c[i] = -15.5
	}
	tile.Spaces = append(tile.Spaces, &Space{ID: "mt:sm99", X: 130, Z: mtZ, UX: 1, A0: -30, A1: 30, L0: -9.2, L1: 9.2, Y0: yb - 0.05, C: c})
	return s, tile
}

// try puts a piece of kind k on grid g at (i, j, a), height y, for a player standing at (px, py, pz); "" when built
func try(s *Sim, tile *Tile, id, k, g string, i, j, a int, y, px, py, pz float64) (string, *Built) {
	p := &Player{ID: 1, X: px, Y: py, Z: pz}
	s.Players[1] = p
	defer delete(s.Players, 1)
	b := &Built{K: k, G: g, I: i, J: j, A: a, Y: y, HP: PieceDefs[k].HP}
	f, ok := s.Map.Frame(g, px, pz)
	if !ok {
		return "no grid", nil
	}
	f.Place(b)
	why, replace := s.CheckPlace(b, p)
	if why == "" {
		s.AddBuilt(id, b, replace)
	}
	return why, b
}

// a tunnel cell closed by four walls: three on the track bed and one on the walkway, their ends in the lining; a fifth one
// would be in the rock; the next segment's grid takes over at the next sample
func TestMetroWallAcrossTunnel(t *testing.T) {
	s, tile := metroSim(t)
	g := "mt:t7.105" // x 25..28
	bed, walk := mtR(26.5)-0.18, mtR(26.5)+1.1
	bed, walk = math.Round(bed*100)/100, math.Round(walk*100)/100
	px, pz := 25.0, mtZ+2.2
	for _, c := range []struct {
		id   string
		j    int
		y    float64
		want string
	}{
		{"pb1", 1, bed, ""}, {"pb2", 2, bed, ""}, {"pb3", 0, walk, ""},
		{"pb4", 3, bed, ""},
	} {
		if why, _ := try(s, tile, c.id, "wall", g, 1, c.j, 1, c.y, px, bed, pz); why != "Build a wall frame there first." && c.want == "" {
			t.Fatalf("%s: wall without a frame: %q", c.id, why)
		}
		why, _ := try(s, tile, c.id, "frame", g, 1, c.j, 1, c.y, px, bed, pz)
		if why != c.want {
			t.Fatalf("%s (j %d): %q, want %q", c.id, c.j, why, c.want)
		}
		if why == "" {
			if why, _ := try(s, tile, c.id+"w", "wall", g, 1, c.j, 1, c.y, px, bed, pz); why != "" {
				t.Fatalf("%s: wall on the frame: %q", c.id, why)
			}
		}
	}
	if why, _ := try(s, tile, "pb5", "frame", g, 1, 4, 1, bed, px, bed, mtZ+4.5); why != "That would be inside the rock." {
		t.Fatalf("a fifth wall beyond the lining: %q", why)
	}
	if why, _ := try(s, tile, "pb9", "frame", g, 3, 1, 1, bed, 27.5, bed, pz); why != "That would be inside the rock." {
		t.Fatalf("a piece past the segment's end on its grid: %q", why)
	}
	if why, _ := try(s, tile, "pb9", "frame", "", 18, 87, 1, bed, px, bed, pz); why != "The ground is in the way." {
		t.Fatalf("a piece on the world grid underground: %q", why)
	}
	// every built piece stands (the sloped bed and the walkway hold them)
	for id, rt := range tile.built {
		if !s.builtHeld(rt.P, false) {
			t.Errorf("%s is not held", id)
		}
	}
	// nobody walks through: along the bed, along the walkway
	for _, c := range [][3]float64{{mtZ + 3.5, mtR(24) - 0.18, 1}, {mtZ + 2.1, mtR(24) - 0.18, 1}, {mtZ + 4.7, mtR(24) - 0.18, 0}, {mtZ + 0.7, mtR(24) + 1.1, 1}} {
		body := &Body{X: 24, Y: c[1], Z: c[0]}
		var hit *Seg
		for step := 0; step < 50; step++ { // a zombie pushing on for five seconds
			hit = s.Map.Col.Move(body, 0.3, 0.1, 0, nil)
		}
		if c[2] == 1 && (hit == nil || !ThumpsBuilt(hit)) {
			t.Errorf("from z %.1f: at x %.2f not stopped by a built piece it may batter", c[0], body.X)
		}
		if body.X > 26.5 {
			t.Errorf("from z %.1f: got through to x %.2f", c[0], body.X)
		}
	}
	// a shot along the tunnel stops at the wall
	if h := s.Map.Col.Ray(24, mtZ+3.5, 30, mtZ+3.5, BlockShot, nil, bed+1.5); h == nil || !ThumpsBuilt(h.Seg) {
		t.Error("a shot passes the wall")
	}
}

// refused: in the rock, through the vault, through a parked train, through a piece already built, under nothing
func TestMetroWallRefused(t *testing.T) {
	s, tile := metroSim(t)
	bed := math.Round((mtR(26.5)-0.18)*100) / 100
	g := "mt:t7.105"
	px, pz := 25.0, mtZ+2.2
	if why, _ := try(s, tile, "pb1", "frame", g, 0, 0, 0, bed, px, bed, pz); why != "That would be inside the rock." {
		t.Errorf("along the central wall: %q", why)
	}
	if why, _ := try(s, tile, "pb2", "frame", g, 0, 4, 0, bed, px, bed, mtZ+4); why != "That would be inside the rock." {
		t.Errorf("behind the outer lining: %q", why)
	}
	// a wall on a wall fits under the crown (5.3 m over the rail), not under the side of the vault
	if why, _ := try(s, tile, "pb3", "frame", g, 1, 1, 1, bed, px, bed, pz); why != "" {
		t.Fatalf("frame: %q", why)
	}
	if why, _ := try(s, tile, "pb4", "frame", g, 1, 1, 1, bed+3, px, bed+1.5, pz); why != "" {
		t.Errorf("a wall on a wall in the tunnel: %q", why)
	}
	if why, _ := try(s, tile, "pb3s", "frame", g, 1, 3, 1, bed, px, bed, pz); why != "" {
		t.Fatalf("frame by the lining: %q", why)
	}
	if why, _ := try(s, tile, "pb4s", "frame", g, 1, 3, 1, bed+3, px, bed+1.5, pz); why == "" {
		t.Errorf("a wall on a wall under the side of the vault: %q", why)
	}
	// through a piece already there (one of a neighbouring segment's grid, at an angle on a curve)
	other := &Built{K: "frame", G: "mt:t7.106", HP: 60, Y: bed}
	GridFrame{31.8, mtZ + 2.25, 1, 0}.Place(other)
	s.Map.addBuilt(tile, "pbx", other)
	if why, _ := try(s, tile, "pb5", "frame", "mt:t7.107", 1, 1, 1, bed, 31.5, bed, mtZ+4); why != "Something is in the way." {
		t.Errorf("through a built frame: %q", why)
	}
	// across the track under the parked train (x 50..69) and along its side
	gt := "mt:t7.115" // x 55..58
	bt := math.Round((mtR(56.5)-0.18)*100) / 100
	if why, _ := try(s, tile, "pb6", "frame", gt, 1, 1, 1, bt, 55.5, bt, mtZ+4.5); why != "Something is in the way." {
		t.Errorf("under the train: %q", why)
	}
	if why, _ := try(s, tile, "pb7", "frame", gt, 1, 2, 1, bt, 55.5, bt, mtZ+4.5); why != "Something is in the way." {
		t.Errorf("through the side of the train: %q", why)
	}
	// someone in the way
	if why, _ := try(s, tile, "pb8", "frame", g, 0, 2, 1, bed, 25.1, bed, mtZ+3.5); why != "You are standing in the way." {
		t.Errorf("on myself: %q", why)
	}
	if len(tile.built) != 4 {
		t.Errorf("%d pieces built, want 4", len(tile.built))
	}
}

// a barricaded platform: a row of walls along the platform edge and across it, a floor over the track pit, a column in the way
func TestMetroPlatform(t *testing.T) {
	s, tile := metroSim(t)
	g, yp, yb := "mt:sm99", -18.9, -20.18
	n := 0
	put := func(k string, i, j, a int, y, px, pz float64) string {
		n++
		why, _ := try(s, tile, fmt.Sprintf("pb%d", n), k, g, i, j, a, y, px, yp, pz)
		return why
	}
	for i := -4; i < 4; i++ { // along the north edge, 0.5 m in from it (grid line 4.5)
		if why := put("barrier", i, 3, 0, yp, float64(i)*1.5+130.75, mtZ+3.5); why != "" {
			t.Fatalf("barricade %d along the edge: %q", i, why)
		}
	}
	for j := -3; j < 3; j++ { // across the platform at x 124
		if why := put("frame", -4, j, 1, yp, 124.8, float64(j)*1.5+mtZ+0.75); why != "" {
			t.Fatalf("frame %d across the platform: %q", j, why)
		}
	}
	if why := put("frame", -4, 4, 1, yp, 124.8, mtZ+4.5); why != "It needs a floor or the ground under it." { // over the pit
		t.Errorf("a frame over the track pit: %q", why)
	}
	if why := put("frame", 0, 1, 1, yp, 131, mtZ+1.5); why != "Something is in the way." { // through the column at x 130
		t.Errorf("through the column: %q", why)
	}
	// a floor over the south pit at platform level, reaching over the edge: held by the platform
	if why := put("floor", 2, -4, 0, yp, 133.5, mtZ-4); why != "" {
		t.Errorf("floor over the pit: %q", why)
	}
	if why := put("floor", 2, -5, 0, yb, 133.5, mtZ-4.5); why != "There is a floor here already." {
		t.Errorf("floor on the track bed: %q", why)
	}
	for id, rt := range tile.built {
		if !s.builtHeld(rt.P, false) {
			t.Errorf("%s is not held", id)
		}
	}
}

// underground the earth above holds nothing: a roof on two walls in the tunnel falls when the walls go; one against the lining
// is held by the tunnel
func TestMetroSupport(t *testing.T) {
	s, tile := metroSim(t)
	g := "mt:t7.105"
	bed := math.Round((mtR(26.5)-0.18)*100) / 100
	px, pz := 25.75, mtZ+2.0
	for _, c := range [][3]int{{0, 1, 1}, {1, 1, 1}} {
		if why, _ := try(s, tile, fmt.Sprintf("pbw%d", c[0]), "frame", g, c[0], c[1], c[2], bed, px, bed, pz); why != "" {
			t.Fatalf("frame %v: %q", c, why)
		}
	}
	if why, _ := try(s, tile, "pbr", "roof", g, 0, 1, 0, bed+3, px, bed, pz); why != "" { // on the two frames, cell (0, 1)
		t.Fatalf("roof: %q", why)
	}
	if why, _ := try(s, tile, "pbr2", "roof", g, 1, 3, 0, bed+3, px, bed, pz); why != "" { // its edge in the outer lining
		t.Fatalf("roof against the lining: %q", why)
	}
	s.RemoveBuilt(tile.built["pbw0"], false)
	s.RemoveBuilt(tile.built["pbw1"], false)
	settle(s)
	if tile.built["pbr"] != nil {
		t.Error("a roof with no walls under it stays up in the tunnel")
	}
	if tile.built["pbr2"] == nil {
		t.Error("a roof against the tunnel lining fell")
	}
}

// an entrance corridor is a building (fam_metroentry.js): pieces go on its grid as in any basement
func TestMetroEntranceCorridor(t *testing.T) {
	s, tile := metroSim(t)
	b := &Building{ID: "mentry7", Cx: 200, Cz: 200, Ux: 1, Nx: 8, Nz: 3, Mask: make([]bool, 24), Levels: [][2]float64{{-6, 6}}, Tile: tile}
	for i := range b.Mask {
		b.Mask[i] = true
	}
	b.MinX, b.MaxX, b.MinZ, b.MaxZ = 194, 206, 197.75, 202.25
	tile.Buildings = append(tile.Buildings, b)
	s.Map.addSurf(tile, &Surf{Cx: 200, Cz: 200, Ux: 1, Hx: 6.13, Hz: 2.38, Y: -6})
	for j := 0; j < 3; j++ { // across the corridor
		if why, _ := try(s, tile, fmt.Sprintf("pb%d", j), "frame", "0_0/mentry7", 4, j, 1, -6, 199, -6, 197.9+float64(j)*1.5+0.6); why != "" {
			t.Fatalf("frame %d across the corridor: %q", j, why)
		}
	}
	body := &Body{X: 198, Y: -6, Z: 200}
	if s.Map.Col.Move(body, 0.3, 4, 0, nil); body.X > 200 {
		t.Error("walked through the corridor's barricade")
	}
}

// the station hall of metroSim gets a stair flight up to a vestibule (fam_metro.js drawVestibule): from the platform (-18.9) at
// x 140 to the vestibule floor (-13.9) at x 150, steps 3 m either side of the axis, the well's side walls at 3.3 m, a handrail
// along the middle (as between escalators); the flight is a room of its own (Fl), the vestibule a room over x 140..165
func flightSim(t *testing.T) (*Sim, *Tile) {
	s, tile := metroSim(t)
	m := s.Map
	yp, yv := -18.9, -13.9
	wall := func(x0, z0, x1, z1, y0, y1 float64) {
		sg := NewSeg(x0, z0, x1, z1, y0, y1, 0.13, SegWall, 1)
		sg.Tile = tile
		m.Col.Add(sg)
		tile.segs = append(tile.segs, sg)
	}
	m.addSurf(tile, &Surf{Cx: 145, Cz: mtZ, Ux: 1, Hx: 5, Hz: 3, Y: (yp + yv) / 2, Gx: 0.5})
	for _, sd := range []float64{-1, 1} {
		wall(140, mtZ+sd*3.3, 150, mtZ+sd*3.3, yp-0.2, yv+1.2)                              // the well's side walls
		m.addSurf(tile, &Surf{Cx: 145, Cz: mtZ + sd*6.3, Ux: 1, Hx: 5.13, Hz: 2.83, Y: yv}) // the vestibule floor beside the well
	}
	m.addSurf(tile, &Surf{Cx: 157.5, Cz: mtZ, Ux: 1, Hx: 7.63, Hz: 9.13, Y: yv}) // beyond the stair head
	wall(140, mtZ+0.6, 150, mtZ+0.6, yp-0.2, yv+1.1)                             // a handrail along the flight
	tile.Spaces = append([]*Space{{ID: "mt:sm99", X: 130, Z: mtZ, UX: 1, A0: 10.1, A1: 19.9, L0: -3, L1: 3, Y0: yp - 5 - 0.05, GY: 0.5, C: []float64{yp - 5 + 2.6}, Fl: 1}}, tile.Spaces...)
	tile.Spaces = append(tile.Spaces, &Space{ID: "mt:sm99", X: 130, Z: mtZ, UX: 1, A0: 10, A1: 35, L0: -9, L1: 9, Y0: yv - 0.05, C: []float64{yv + 3.5}})
	return s, tile
}

// a station barricaded at its stairs: a row of walls across the flight on every grid line from the foot to the head, standing on
// the steps with their ends in the well's walls (across the handrail); none along the steps, no floor over them, nothing hanging
// out of the well; the rows stop a walker
func TestMetroStairFlight(t *testing.T) {
	s, tile := flightSim(t)
	g := "mt:sm99"
	n := 0
	put := func(k string, i, j, a int, y float64) string {
		n++
		x := 130 + float64(i)*BCell
		why, _ := try(s, tile, fmt.Sprintf("pf%d", n), k, g, i, j, a, y, x-0.9, y, mtZ+float64(j)*BCell+0.75)
		return why
	}
	step := func(x float64) float64 { return math.Round((-18.9+0.5*(x-140))*100) / 100 }
	for i := 7; i <= 13; i++ { // x 140.5 .. 149.5
		y := step(130 + float64(i)*BCell)
		for j := -2; j < 2; j++ {
			k := "frame"
			if i == 7 {
				k = "barrier"
			}
			if why := put(k, i, j, 1, y); why != "" {
				t.Fatalf("%s across the flight at x %.1f, row %d: %q", k, 130+float64(i)*BCell, j, why)
			}
		}
	}
	if why := put("frame", 9, -1, 0, step(143.5)); why != "Walls on stairs go across them." {
		t.Errorf("a wall along the steps: %q", why)
	}
	if why := put("floor", 9, -1, 0, step(144.25)); why != "Only walls go on stairs, across them." {
		t.Errorf("a floor on the steps: %q", why)
	}
	if why := put("frame", 11, 2, 1, step(146.5)); why == "" {
		t.Errorf("a wall from a step out over the well's side")
	}
	// the top landing (x 151, on the vestibule's floor) and the platform at the foot (x 139) are their rooms' own
	for j := -2; j < 2; j++ {
		if why := put("frame", 14, j, 1, -13.9); why != "" {
			t.Errorf("across the top landing, row %d: %q", j, why)
		}
		if why := put("frame", 6, j, 1, -18.9); why != "" {
			t.Errorf("across the foot, row %d: %q", j, why)
		}
	}
	for id, rt := range tile.built {
		if !s.builtHeld(rt.P, false) {
			t.Errorf("%s is not held", id)
		}
	}
	// nobody gets past a row: up the middle and along the side walls
	for _, z := range []float64{mtZ + 0.2, mtZ + 2.9, mtZ - 2.9} {
		b := &Body{X: 141.8, Y: step(141.8), Z: z}
		s.Map.Col.Move(b, 0.3, 2, 0, nil)
		if b.X > 142.9 {
			t.Errorf("walked up the steps through the row at x 142 (z %.1f): at %.2f", z-mtZ, b.X)
		}
	}
}

// parked trains are no place to build: in the car, on its floor, across it, on its roof and under it on the track bed every
// piece is refused, on both sides of the tunnel's grid lines; the other cell stays free
func TestMetroTrainNoBuild(t *testing.T) {
	s, tile := metroSim(t)
	tile.Nobuild = []NoBuild{{X: 59.5, Z: mtZ + 2.7, UX: 1, HX: 9.7, HZ: 1.45, Y0: mtR(59.5) - 0.1, Y1: mtR(59.5) + 3.65}}
	fy := mtR(60) + 1.1
	n, in, free := 0, 0, 0
	for k := 13; k <= 19; k++ { // the segments x 49 .. 70
		g := fmt.Sprintf("mt:t7.%d", 100+k)
		x0 := 10 + 3*float64(k)
		for _, kind := range []string{"frame", "barrier", "floor", "roof"} {
			for i := 0; i < 2; i++ {
				for j := -4; j <= 3; j++ {
					for a := 0; a < 2; a++ {
						for _, y := range []float64{math.Round((mtR(x0)-0.18)*100) / 100, math.Round(fy*100) / 100, math.Round((fy+2.6)*100) / 100} {
							n++
							b := &Built{K: kind, G: g, I: i, J: j, A: a, Y: y}
							GridFrame{x0, mtZ, 1, 0}.Place(b)
							if s.Map.trainAt(b, 3) == "" {
								continue
							}
							in++
							why, _ := try(s, tile, fmt.Sprintf("pt%d", n), kind, g, i, j, a, y, x0+1.5, y, mtZ+1.0)
							if why == "" {
								t.Errorf("%s on %s %d %d %d at %.2f: built in the train", kind, g, i, j, a, y)
							} else if why == "There is a train in the way." {
								free++
							}
						}
					}
				}
			}
		}
	}
	if in < 100 || free < in/2 {
		t.Errorf("%d pieces tried in the train, %d refused for it", in, free)
	}
	// the south cell beside it is free
	bed := math.Round((mtR(56.5)-0.18)*100) / 100
	if why, _ := try(s, tile, "ps1", "frame", "mt:t7.115", 1, -2, 1, bed, 55.5, bed, mtZ-3); why != "" {
		t.Errorf("a frame in the other cell: %q", why)
	}
}

// an elevated station: its platform room is covered (rain, fires) but in the outside air, its stair tower sheltered; the tunnel
// is both; an open cut neither; walls, a floor over the track and a roof go on the platform on the station's grid
func TestMetroElevatedCover(t *testing.T) {
	s, tile := metroSim(t)
	m := s.Map
	yd, yp := 8.0, 9.1
	m.addSurf(tile, &Surf{Cx: 230, Cz: 60, Ux: 1, Hx: 30, Hz: 2.9, Y: yd}) // the tracks
	for _, sd := range []float64{-1, 1} {
		m.addSurf(tile, &Surf{Cx: 230, Cz: 60 + sd*6, Ux: 1, Hx: 30, Hz: 3.1, Y: yp}) // side platforms 2.9 .. 9.1
		sg := NewSeg(200, 60+sd*2.9, 260, 60+sd*2.9, yd-0.2, yp, 0.13, SegWall, 1)
		sg.Tile = tile
		m.Col.Add(sg)
		sg2 := NewSeg(200, 60+sd*9.25, 260, 60+sd*9.25, yd-0.3, yp+2.5, 0.13, SegWall, 7) // parapet and glazing
		sg2.Tile = tile
		m.Col.Add(sg2)
	}
	c := make([]float64, 17)
	for i := range c {
		c[i] = yp + 4.5
	}
	tile.Spaces = append(tile.Spaces,
		&Space{ID: "mt:sm98", X: 230, Z: 60, UX: 1, A0: -30, A1: 30, L0: -9.4, L1: 9.4, Y0: yd - 0.05, C: c, E: 1, Ou: 1},
		&Space{ID: "mt:sm98.t1", X: 220, Z: 69.4, UX: 1, A0: 0, A1: 9, L0: 0, L1: 3, Y0: -0.05, C: []float64{yp + 4.6}, E: 1})
	for _, c := range []struct {
		what            string
		x, z, y         float64
		covered, shelte bool
	}{
		{"platform", 235, 66, yp, true, false},
		{"tracks", 235, 60, yd, true, false},
		{"stair tower", 225, 70.5, 3, true, true},
		{"beside the station", 235, 75, 0, false, false},
		{"tunnel", 26, mtZ + 2.2, mtR(26) - 0.18, true, true},
	} {
		if cv, sh := m.Covered(c.x, c.z, c.y), m.Sheltered(c.x, c.z, c.y); cv != c.covered || sh != c.shelte {
			t.Errorf("%s: covered %v sheltered %v, want %v %v", c.what, cv, sh, c.covered, c.shelte)
		}
	}
	g, n := "mt:sm98", 0
	put := func(k string, i, j, a int, y, pz float64) string {
		n++
		why, _ := try(s, tile, fmt.Sprintf("pe%d", n), k, g, i, j, a, y, 230+float64(i)*BCell+0.75, y, pz)
		return why
	}
	for j := 2; j < 6; j++ { // across the north platform (l 3 .. 9): the last one's end in the parapet
		if why := put("frame", 2, j, 1, yp, 60+float64(j)*BCell+0.75); why != "" {
			t.Fatalf("frame %d across the platform: %q", j, why)
		}
	}
	if why := put("frame", 1, 2, 0, yp, 62.5); why != "" { // along the platform edge
		t.Errorf("frame along the edge: %q", why)
	}
	if why := put("roof", 1, 2, 0, yp+3, 63.6); why != "" { // on the two frames
		t.Errorf("roof on the frames: %q", why)
	}
	if why := put("floor", 3, 1, 0, yp, 62); why != "" { // over the track, its edge on the platform
		t.Errorf("floor over the track: %q", why)
	}
	for id, rt := range tile.built {
		if !s.builtHeld(rt.P, false) {
			t.Errorf("%s is not held", id)
		}
	}
	// rain does not soak anyone under the roof; the air there is the outside air
	ch := blankChar()
	for i := 0; i < 10; i++ {
		ch.Heat(0.1, HeatEnv{Air: 2, Precip: "rain", Roof: true})
	}
	if ch.Wet > 0 {
		t.Errorf("wet %.0f under the station roof", ch.Wet)
	}
}
