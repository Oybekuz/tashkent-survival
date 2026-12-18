package game

import (
	"math"
	"strconv"
	"strings"
)

// Structural support (owner, 2026-11-25): "roofs and anything must have support elements beneath. Nothing must float by
// itself. When something breaks, it gives a tick to the elements it held; each checks whether something else still holds it,
// or falls, and a fall wakes the elements it held" — so collapses spread wave by wave.
//
// What holds what (the same rules for the city and for player-built pieces):
//   wall (city piece, built wall / frame / window / door / barricade): the ground at its foot, a floor at its foot on either
//       side, or a wall below it (its top at this wall's foot). City walls of a building's lowest level always stand.
//   floor cell (city floor cell, built floor or roof): "anchored" when a wall runs under one of its edges, the ground is just
//       under it, or it is the lowest floor of a building; otherwise it hangs from anchored cells of the same level next to
//       it, at most `span` cells away. Built cells reach builtSpan cells; city slabs reach as far as they did when the city
//       was generated plus citySlack (so a hole in a big hall does not bring the whole floor down), at least citySpan.
//       A built roof / floor of several cells falls as one piece when any of its cells is out of reach.
//   stairs: a floor or the ground at the foot, or a floor at the top landing.
//   city roof: any wall of the top level still standing.
// A removal (knocked down, dismantled, broken by zombies, or fallen) wakes everything structural around it; each is checked
// supWave seconds later and falls if nothing holds it, waking what it held in turn. Falling pieces hurt whoever is under them.

const (
	supWave     = 0.35 // seconds from a fall to the check of what it held
	builtSpan   = 2    // cells a built floor / roof may reach from an anchored cell
	citySpan    = 4    // the least a city slab reaches
	citySlack   = 3    // extra reach of a city slab over its reach when generated
	supPerStep  = 40   // checks per simulation step (a big collapse spreads over a few seconds)
	supBFSLimit = 3000 // cells one reach search may visit (beyond that: held)
)

type supRef struct{ tile, id string }
type supWake struct {
	ref supRef
	at  float64
}

// ------------------------------------------------------------------------------------------------ geometry helpers
// flatAt: a flat surface (floor, built floor or roof; not a ramp) covering (x, z) at height y within tol
func (m *Map) flatAt(x, z, y, tol float64) bool {
	for _, s := range m.surf[skey(int(math.Floor(x/16)), int(math.Floor(z/16)))] {
		if s.Gx != 0 || s.Gz != 0 || math.Abs(s.Y-y) > tol {
			continue
		}
		dx, dz := x-s.Cx, z-s.Cz
		if math.Abs(dx*s.Ux+dz*s.Uz) <= s.Hx && math.Abs(-dx*s.Uz+dz*s.Ux) <= s.Hz {
			return true
		}
	}
	return false
}

// a wall (city or built, blocking) under the point with its top at y
func wallUnder(segs []*Seg, x, z, y float64) bool {
	for _, s := range segs {
		if s.Type == SegWall && s.Block&BlockMove != 0 && math.Abs(s.Y1()-y) < 0.3 && segDist(x, z, s) < 0.3 {
			return true
		}
	}
	return false
}

// wallHeld: a wall along (x0, z0) -> (x1, z1) whose foot is at y
func (m *Map) wallHeld(x0, z0, x1, z1, y float64) bool {
	l := math.Hypot(x1-x0, z1-z0)
	if l < 1e-6 {
		return true
	}
	nx, nz := -(z1-z0)/l, (x1-x0)/l
	room := m.SpaceAt((x0+x1)/2, (z0+z1)/2, y+0.3) != nil // in the metro (metrobuild.go): the earth above is not the ground
	segs := m.Col.query(math.Min(x0, x1)-0.6, math.Min(z0, z1)-0.6, math.Max(x0, x1)+0.6, math.Max(z0, z1)+0.6)
	for _, t := range []float64{0.15, 0.5, 0.85} {
		px, pz := x0+(x1-x0)*t, z0+(z1-z0)*t
		if room {
			if m.floorNear(px, pz, y, 0.15) || m.floorNear(px+nx*0.4, pz+nz*0.4, y, 0.15) || m.floorNear(px-nx*0.4, pz-nz*0.4, y, 0.15) {
				return true // the room's floor (a sloped track bed too)
			}
		} else if g, ok := m.Ground(px, pz); ok && g >= y-0.6 {
			return true
		}
		if m.flatAt(px, pz, y, 0.1) || m.flatAt(px+nx*0.4, pz+nz*0.4, y, 0.1) || m.flatAt(px-nx*0.4, pz-nz*0.4, y, 0.1) {
			return true
		}
		if wallUnder(segs, px, pz, y) {
			return true
		}
	}
	return false
}

func frameOfBuilding(b *Building) GridFrame {
	hx, hz := float64(b.Nx)*0.75, float64(b.Nz)*0.75
	return GridFrame{b.Cx - b.Ux*hx + b.Uz*hz, b.Cz - b.Uz*hx - b.Ux*hz, b.Ux, b.Uz}
}

// ------------------------------------------------------------------------------------------------ floor cells
// supGrid: the cells of one grid at one height, for reach searches.
type supGrid struct {
	s     *Sim
	f     GridFrame
	b     *Building // the city building whose grid this is (nil: the world grid)
	t     *Tile
	y     float64
	k     int // the building's level at y (-1: none)
	extra map[[2]int]bool
	anch  map[[2]int]bool
	ex    map[[2]int]bool
}

func (s *Sim) gridAt(g string, x, z, y float64) *supGrid {
	q := &supGrid{s: s, y: y, k: -1, anch: map[[2]int]bool{}, ex: map[[2]int]bool{}}
	if IsRoomGrid(g) { // a metro room (metrobuild.go)
		f, ok := s.Map.roomFrame(g, x, z)
		if !ok {
			return nil
		}
		q.f = f
	} else if g != "" {
		b := s.Map.findBuilding(g, x, z)
		if b == nil {
			return nil
		}
		q.b, q.t, q.f, q.k = b, b.Tile, frameOfBuilding(b), b.level(y)
	} else {
		q.f = GridFrame{0, 0, 1, 0}
	}
	return q
}

func (q *supGrid) exists(i, j int) bool {
	c := [2]int{i, j}
	if q.extra[c] {
		return true
	}
	if v, ok := q.ex[c]; ok {
		return v
	}
	x, z := q.f.at(float64(i)+0.5, float64(j)+0.5)
	v := q.s.Map.flatAt(x, z, q.y, 0.07)
	q.ex[c] = v
	return v
}

func (q *supGrid) anchored(i, j int) bool {
	c := [2]int{i, j}
	if v, ok := q.anch[c]; ok {
		return v
	}
	m := q.s.Map
	x, z := q.f.at(float64(i)+0.5, float64(j)+0.5)
	v := false
	sp := m.SpaceAt(x, z, q.y+0.3)
	if q.k == 0 && q.b.contains(x, z) {
		v = true // the lowest floor of a building
	} else if sp != nil && m.roomHolds(sp, q.f, i, j, q.y) {
		v = true // in the metro: the room itself (metrobuild.go)
	} else if g, ok := m.Ground(x, z); ok && g >= q.y-0.8 && sp == nil {
		v = true
	} else {
		segs := m.Col.query(x-1, z-1, x+1, z+1)
		corner := [5][2]float64{{0, 0}, {1, 0}, {1, 1}, {0, 1}, {0, 0}}
	edges:
		for e := 0; e < 4; e++ {
			ax, az := q.f.at(float64(i)+corner[e][0], float64(j)+corner[e][1])
			bx, bz := q.f.at(float64(i)+corner[e+1][0], float64(j)+corner[e+1][1])
			for _, t := range []float64{0.2, 0.5, 0.8} {
				if wallUnder(segs, ax+(bx-ax)*t, az+(bz-az)*t, q.y) {
					v = true
					break edges
				}
			}
		}
	}
	q.anch[c] = v
	return v
}

// reachOf: how far cell (i, j) of this grid may be from an anchored cell
func (q *supGrid) reachOf(i, j int) int {
	if q.b == nil || q.k < 1 || i < 0 || j < 0 || i >= q.b.Nx || j >= q.b.Nz || !q.b.Mask[i+j*q.b.Nx] {
		return builtSpan
	}
	d := q.s.pristineDist(q.b, q.k)
	if d == nil {
		return citySpan
	}
	d0 := int(d[i+j*q.b.Nx])
	if d0 < 0 {
		return 1 << 20 // it was never held when generated: leave it be
	}
	if d0+citySlack > citySpan {
		return d0 + citySlack
	}
	return citySpan
}

// reaches: is there an anchored cell within `max` steps of (i, j), through existing cells of this level?
func (q *supGrid) reaches(i, j, max int) bool {
	if q.anchored(i, j) {
		return true
	}
	type n struct{ i, j, d int }
	seen := map[[2]int]bool{{i, j}: true}
	queue := []n{{i, j, 0}}
	for len(queue) > 0 {
		c := queue[0]
		queue = queue[1:]
		if c.d >= max {
			continue
		}
		for _, o := range [4][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
			ni, nj := c.i+o[0], c.j+o[1]
			k := [2]int{ni, nj}
			if seen[k] || !q.exists(ni, nj) {
				continue
			}
			if q.anchored(ni, nj) {
				return true
			}
			seen[k] = true
			if len(seen) > supBFSLimit {
				return true
			}
			queue = append(queue, n{ni, nj, c.d + 1})
		}
	}
	return false
}

// pristineDist: for every cell of level k of building b, steps to the nearest anchored cell as generated (-1: none).
// Computed from the tile file (before any removal) on first use.
func (s *Sim) pristineDist(b *Building, k int) []int16 {
	t := b.Tile
	if t == nil || k < 0 || k >= len(b.Levels) {
		return nil
	}
	key := b.ID + "|" + strconv.Itoa(k)
	if d, ok := t.pdist[key]; ok {
		return d
	}
	if t.pdist == nil {
		t.pdist = map[string][]int16{}
	}
	y := b.Levels[k][0]
	type rect struct{ cx, cz, ux, uz, hx, hz float64 }
	var floors []rect
	for _, u := range t.floors0 {
		if math.Abs(u.Y-y) > 0.06 || u.Cx < b.MinX-30 || u.Cx > b.MaxX+30 || u.Cz < b.MinZ-30 || u.Cz > b.MaxZ+30 {
			continue
		}
		floors = append(floors, rect{u.Cx, u.Cz, u.Ux, u.Uz, u.Hx, u.Hz})
	}
	var walls []*Seg
	pre := b.ID + ":w"
	for _, w := range t.walls0 {
		if strings.HasPrefix(w.Pid(), pre) && math.Abs(w.Y1()-y) <= 0.3 {
			walls = append(walls, w)
		}
	}
	nx, nz := b.Nx, b.Nz
	fr := frameOfBuilding(b)
	has := make([]bool, nx*nz)
	anch := make([]bool, nx*nz)
	d := make([]int16, nx*nz)
	var queue []int
	for j := 0; j < nz; j++ {
		for i := 0; i < nx; i++ {
			c := i + j*nx
			d[c] = -1
			if !b.Mask[c] {
				continue
			}
			x, z := fr.at(float64(i)+0.5, float64(j)+0.5)
			for _, r := range floors {
				dx, dz := x-r.cx, z-r.cz
				if math.Abs(dx*r.ux+dz*r.uz) <= r.hx && math.Abs(-dx*r.uz+dz*r.ux) <= r.hz {
					has[c] = true
					break
				}
			}
			if !has[c] {
				continue
			}
			if k == 0 {
				anch[c] = true
			} else {
				corner := [5][2]float64{{0, 0}, {1, 0}, {1, 1}, {0, 1}, {0, 0}}
			edges:
				for e := 0; e < 4; e++ {
					ax, az := fr.at(float64(i)+corner[e][0], float64(j)+corner[e][1])
					bx, bz := fr.at(float64(i)+corner[e+1][0], float64(j)+corner[e+1][1])
					for _, tt := range []float64{0.2, 0.5, 0.8} {
						if wallUnder(walls, ax+(bx-ax)*tt, az+(bz-az)*tt, y) {
							anch[c] = true
							break edges
						}
					}
				}
			}
			if anch[c] {
				d[c] = 0
				queue = append(queue, c)
			}
		}
	}
	for len(queue) > 0 {
		c := queue[0]
		queue = queue[1:]
		i, j := c%nx, c/nx
		for _, o := range [4][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
			ni, nj := i+o[0], j+o[1]
			if ni < 0 || nj < 0 || ni >= nx || nj >= nz {
				continue
			}
			n := ni + nj*nx
			if has[n] && d[n] < 0 {
				d[n] = d[c] + 1
				queue = append(queue, n)
			}
		}
	}
	t.pdist[key] = d
	return d
}

// ------------------------------------------------------------------------------------------------ built pieces
// cells of a floor / roof piece on its grid
func (b *Built) cells() [][2]int {
	n := b.Size()
	out := make([][2]int, 0, n*n)
	for dj := 0; dj < n; dj++ {
		for di := 0; di < n; di++ {
			out = append(out, [2]int{b.I + di, b.J + dj})
		}
	}
	return out
}

// builtHeld: does something hold piece b (geometry placed)? extra: b is not in the world yet (placement check).
func (s *Sim) builtHeld(b *Built, extra bool) bool {
	m := s.Map
	d := PieceDefs[b.K]
	switch {
	case d == nil:
		return true
	case d.Wall:
		return m.wallHeld(b.X, b.Z, b.X+b.UX*BCell, b.Z+b.UZ*BCell, b.Y)
	case b.IsSlope():
		return s.slopeHeld(b)
	case b.K == "stairs":
		fx, fz := b.X-b.UX*(1.5*BCell+0.3), b.Z-b.UZ*(1.5*BCell+0.3) // just before the first step
		cx, cz := b.X-b.UX*BCell, b.Z-b.UZ*BCell                     // under the first cell
		tx, tz := b.X+b.UX*(1.5*BCell+0.3), b.Z+b.UZ*(1.5*BCell+0.3) // the top landing
		if m.SpaceAt(cx, cz, b.Y+0.3) != nil {                       // in the metro: on the room's floor (metrobuild.go)
			if m.floorNear(fx, fz, b.Y, 0.12) || m.floorNear(cx, cz, b.Y, 0.12) {
				return true
			}
		} else if g, ok := m.Ground(cx, cz); ok && g >= b.Y-0.6 {
			return true
		}
		return m.flatAt(fx, fz, b.Y, 0.12) || m.flatAt(cx, cz, b.Y, 0.12) || m.flatAt(tx, tz, b.Y+BStorey, 0.15)
	case b.IsDeck():
		mx, mz := b.Mid()
		q := s.gridAt(b.G, mx, mz, b.Y)
		if q == nil {
			return true
		}
		if extra {
			q.extra = map[[2]int]bool{}
			for _, c := range b.cells() {
				q.extra[c] = true
			}
		}
		for _, c := range b.cells() {
			if !q.reaches(c[0], c[1], q.reachOf(c[0], c[1])) {
				return false
			}
		}
		return true
	}
	return true
}

// bounds of a built piece (for waking what is around it): x0, z0, x1, z1, y0, y1
func (b *Built) bounds() (float64, float64, float64, float64, float64, float64) {
	d := PieceDefs[b.K]
	switch {
	case d != nil && d.Wall:
		h := BStorey
		if b.K == "barrier" {
			h = 1.2
		} else if b.K == "gable" {
			h = b.gableTop()
		}
		x1, z1 := b.X+b.UX*BCell, b.Z+b.UZ*BCell
		return math.Min(b.X, x1), math.Min(b.Z, z1), math.Max(b.X, x1), math.Max(b.Z, z1), b.Y, b.Y + h
	case b.K == "stairs":
		r := 1.5*BCell + 0.75
		return b.X - r, b.Z - r, b.X + r, b.Z + r, b.Y, b.Y + BStorey
	}
	r := float64(b.Size()) * BCell * 0.71
	if b.IsSlope() {
		return b.X - r, b.Z - r, b.X + r, b.Z + r, b.Y, b.Y + SlopeRise
	}
	return b.X - r, b.Z - r, b.X + r, b.Z + r, b.Y, b.Y
}

// ------------------------------------------------------------------------------------------------ city things
func cityLevel(id string, tag byte) (int, []int) {
	i := strings.IndexByte(id, ':')
	if i < 0 || len(id) < i+3 || id[i+1] != tag {
		return -1, nil
	}
	v := ints(id[i+2:])
	if len(v) == 0 {
		return -1, nil
	}
	return v[0], v[1:]
}

// cityHeld: does something hold the city thing `id` of tile t? (true when it is gone already)
func (s *Sim) cityHeld(t *Tile, id string) bool {
	m := s.Map
	b := t.building(id)
	if b == nil {
		return true
	}
	switch DemoKind(id) {
	case "wall":
		segs := t.Pieces(id)
		k, _ := cityLevel(id, 'w')
		if len(segs) == 0 || k <= 0 {
			return true
		}
		for _, sg := range segs {
			if m.wallHeld(sg.X0(), sg.Z0(), sg.X1(), sg.Z1(), sg.Y0()) {
				return true
			}
		}
		return false
	case "floor":
		k, c := cityLevel(id, 'f')
		if k <= 0 || k >= len(b.Levels) || len(c) != 2 {
			return true
		}
		y := b.Levels[k][0]
		x, z := b.cellCentre(c[0], c[1])
		if !m.flatAt(x, z, y, 0.07) {
			return true
		}
		q := &supGrid{s: s, f: frameOfBuilding(b), b: b, t: t, y: y, k: k, anch: map[[2]int]bool{}, ex: map[[2]int]bool{}}
		return q.reaches(c[0], c[1], q.reachOf(c[0], c[1]))
	case "stair":
		sf := t.stairSurf(b, id[strings.IndexByte(id, ':')+1:])
		if sf == nil {
			return true
		}
		gl := math.Hypot(sf.Gx, sf.Gz)
		gx, gz := sf.Gx/gl, sf.Gz/gl
		run := sf.Hx
		if math.Abs(gx*sf.Ux+gz*sf.Uz) < 0.5 {
			run = sf.Hz
		}
		y0, y1 := sf.Y-gl*run, sf.Y+gl*run
		bx, bz, tx, tz := sf.Cx-gx*run, sf.Cz-gz*run, sf.Cx+gx*run, sf.Cz+gz*run
		if g, ok := m.Ground(bx, bz); ok && g >= y0-0.6 {
			return true
		}
		return m.flatAt(bx-gx*0.3, bz-gz*0.3, y0, 0.12) || m.flatAt(bx+gx*0.5, bz+gz*0.5, y0, 0.12) || m.flatAt(tx+gx*0.3, tz+gz*0.3, y1, 0.15)
	case "roof":
		if t.roofless[b.ID] || len(b.Levels) == 0 {
			return true
		}
		pre := b.ID + ":w" + strconv.Itoa(len(b.Levels)-1) + ":"
		found := false
		t.eachPiece(pre, func(string) bool { found = true; return false })
		return found
	}
	return true
}

// cityBounds: where a city thing is (x0, z0, x1, z1, y0, y1)
func (s *Sim) cityBounds(t *Tile, id string) (x0, z0, x1, z1, y0, y1 float64, ok bool) {
	b := t.building(id)
	switch DemoKind(id) {
	case "wall", "furn":
		segs := t.Pieces(id)
		if len(segs) == 0 {
			return
		}
		x0, z0, x1, z1, y0, y1 = 1e18, 1e18, -1e18, -1e18, 1e18, -1e18
		for _, sg := range segs {
			x0, z0 = math.Min(x0, math.Min(sg.X0(), sg.X1())), math.Min(z0, math.Min(sg.Z0(), sg.Z1()))
			x1, z1 = math.Max(x1, math.Max(sg.X0(), sg.X1())), math.Max(z1, math.Max(sg.Z0(), sg.Z1()))
			y0, y1 = math.Min(y0, sg.Y0()), math.Max(y1, sg.Y1())
		}
		return x0, z0, x1, z1, y0, y1, true
	case "floor":
		k, c := cityLevel(id, 'f')
		if b == nil || k < 0 || k >= len(b.Levels) || len(c) != 2 {
			return
		}
		x, z := b.cellCentre(c[0], c[1])
		y := b.Levels[k][0]
		return x - 1.07, z - 1.07, x + 1.07, z + 1.07, y, y, true
	case "stair":
		if b == nil {
			return
		}
		sf := t.stairSurf(b, id[strings.IndexByte(id, ':')+1:])
		if sf == nil {
			return
		}
		r := math.Hypot(sf.Hx, sf.Hz)
		gl := math.Hypot(sf.Gx, sf.Gz)
		return sf.Cx - r, sf.Cz - r, sf.Cx + r, sf.Cz + r, sf.Y - gl*r, sf.Y + gl*r, true
	case "roof":
		if b == nil || len(b.Levels) == 0 {
			return
		}
		y := b.Levels[len(b.Levels)-1][0] + b.Levels[len(b.Levels)-1][1]
		return b.MinX, b.MinZ, b.MaxX, b.MaxZ, y, y, true
	}
	return
}

// ------------------------------------------------------------------------------------------------ waking and falling
// wakeAround: everything structural that may have rested on what was in this box gets checked in a moment.
func (s *Sim) wakeAround(x0, z0, x1, z1, y0, y1 float64) {
	m := s.Map
	x0, z0, x1, z1 = x0-1.6, z0-1.6, x1+1.6, z1+1.6
	inY := func(y float64) bool { return y >= y0-0.3 && y <= y1+0.3 }
	add := func(t *Tile, id string) {
		r := supRef{t.Key, id}
		if s.wakeSet == nil {
			s.wakeSet = map[supRef]bool{}
		}
		if !s.wakeSet[r] {
			s.wakeSet[r] = true
			s.wakeQ = append(s.wakeQ, supWake{r, s.clock + supWave})
		}
	}
	// walls standing on it (city pieces and built wall-type pieces)
	for _, sg := range m.Col.query(x0, z0, x1, z1) {
		if sg.Type != SegWall || sg.Tile == nil || !inY(sg.Y0()) {
			continue
		}
		if rt, ok := sg.Owner().(*BuiltRT); ok {
			add(rt.Tile, rt.ID)
		} else if sg.Pid() != "" && DemoKind(sg.Pid()) == "wall" {
			add(sg.Tile, sg.Pid())
			if k, _ := cityLevel(sg.Pid(), 'w'); k >= 0 {
				if b := sg.Tile.building(sg.Pid()); b != nil && k == len(b.Levels)-1 {
					add(sg.Tile, b.ID+":roof")
				}
			}
		}
	}
	tx0, tz0, tx1, tz1 := int(math.Floor(x0/TileSize)), int(math.Floor(z0/TileSize)), int(math.Floor(x1/TileSize)), int(math.Floor(z1/TileSize))
	for tz := tz0; tz <= tz1; tz++ {
		for tx := tx0; tx <= tx1; tx++ {
			t := m.Tiles[TileKey(tx, tz)]
			if t == nil {
				continue
			}
			// built floors, roofs, stairs
			for _, rt := range t.built {
				if PieceDefs[rt.P.K] == nil || PieceDefs[rt.P.K].Wall {
					continue
				}
				bx0, bz0, bx1, bz1, by0, by1 := rt.P.bounds()
				if bx1 < x0 || bx0 > x1 || bz1 < z0 || bz0 > z1 || !(inY(by0) || inY(by1) || (by0 < y0 && by1 > y1)) {
					continue
				}
				add(t, rt.ID)
			}
			// city floor cells and stairs
			for _, b := range t.Buildings {
				if b.MaxX < x0 || b.MinX > x1 || b.MaxZ < z0 || b.MinZ > z1 {
					continue
				}
				for k := 1; k < len(b.Levels); k++ {
					y := b.Levels[k][0]
					if !inY(y) {
						continue
					}
					u0, v0, u1, v1 := 1e9, 1e9, -1e9, -1e9
					for _, p := range [4][2]float64{{x0, z0}, {x1, z0}, {x0, z1}, {x1, z1}} {
						u, v := b.toCell(p[0], p[1])
						u0, v0, u1, v1 = math.Min(u0, u), math.Min(v0, v), math.Max(u1, u), math.Max(v1, v)
					}
					for j := int(math.Max(0, math.Floor(v0))); j < b.Nz && float64(j) <= v1; j++ {
						for i := int(math.Max(0, math.Floor(u0))); i < b.Nx && float64(i) <= u1; i++ {
							if !b.Mask[i+j*b.Nx] {
								continue
							}
							cx, cz := b.cellCentre(i, j)
							if cx < x0 || cx > x1 || cz < z0 || cz > z1 || !m.flatAt(cx, cz, y, 0.07) {
								continue
							}
							add(t, b.ID+":f"+strconv.Itoa(k)+":"+strconv.Itoa(i)+":"+strconv.Itoa(j))
						}
					}
				}
			}
			for _, sf := range t.surfs {
				if (sf.Gx == 0 && sf.Gz == 0) || sf.built {
					continue
				}
				if sf.Cx < x0-2 || sf.Cx > x1+2 || sf.Cz < z0-2 || sf.Cz > z1+2 {
					continue
				}
				gl := math.Hypot(sf.Gx, sf.Gz)
				r := math.Max(sf.Hx, sf.Hz)
				if !(inY(sf.Y-gl*r) || inY(sf.Y+gl*r)) {
					continue
				}
				for _, b := range t.Buildings {
					if b.contains(sf.Cx, sf.Cz) {
						if key := b.StairKey(sf); key != "" {
							add(t, b.ID+":"+key)
						}
						break
					}
				}
			}
		}
	}
}

// supportStep: check what was woken and is due; what nothing holds falls.
func (s *Sim) supportStep() {
	n := 0
	for len(s.wakeQ) > 0 && n < supPerStep && s.wakeQ[0].at <= s.clock {
		w := s.wakeQ[0]
		s.wakeQ = s.wakeQ[1:]
		delete(s.wakeSet, w.ref)
		t := s.Map.Tiles[w.ref.tile]
		if t == nil {
			continue
		}
		n++
		if strings.HasPrefix(w.ref.id, "pb") {
			rt := t.built[w.ref.id]
			if rt != nil && !s.builtHeld(rt.P, false) {
				s.fallBuilt(rt)
			}
			continue
		}
		if !s.cityHeld(t, w.ref.id) {
			s.fallCity(t, w.ref.id)
		}
	}
}

func (s *Sim) fallBuilt(rt *BuiltRT) {
	x0, z0, x1, z1, y0, y1 := rt.P.bounds()
	s.RemoveBuilt(rt, true)
	s.crush(x0, z0, x1, z1, y0, y1, PieceDefs[rt.P.K].Wall)
}

func (s *Sim) fallCity(t *Tile, id string) {
	x0, z0, x1, z1, y0, y1, ok := s.cityBounds(t, id)
	if !ok {
		return
	}
	kind := DemoKind(id)
	if kind == "floor" { // furniture on the cell goes down with it
		var take []string
		t.eachPiece("", func(pid string) bool {
			segs := t.Pieces(pid)
			if DemoKind(pid) != "furn" || len(segs) == 0 {
				return true
			}
			sg := segs[0]
			mx, mz := (sg.X0()+sg.X1())/2, (sg.Z0()+sg.Z1())/2
			if math.Abs(sg.Y0()-y0) < 0.3 && mx > x0+0.3 && mx < x1-0.3 && mz > z0+0.3 && mz < z1-0.3 {
				take = append(take, pid)
			}
			return true
		})
		for _, pid := range take {
			s.takeCity(t, pid)
		}
	}
	cx, cz := (x0+x1)/2, (z0+z1)/2
	s.takeCity(t, id)
	s.crashSound(cx, (y0+y1)/2, cz)
	s.emit(Event{T: "fall", X: cx, Y: y0, Z: cz, V: math.Min(8, math.Max(x1-x0, z1-z0))})
	if kind == "roof" {
		b := t.building(id)
		if b != nil && len(b.Levels) > 0 {
			top := b.Levels[len(b.Levels)-1][0]
			s.crush(b.MinX, b.MinZ, b.MaxX, b.MaxZ, top+3.4, top+3.4, false)
		}
	} else {
		s.crush(x0, z0, x1, z1, y0, y1, kind == "wall")
	}
	s.wakeAround(x0, z0, x1, z1, y0, y1)
}

// crashSound: one crash per place and moment (a collapse does not stack a hundred sounds)
func (s *Sim) crashSound(x, y, z float64) {
	for _, c := range s.crashes {
		if s.clock-c[3] < 0.3 && math.Hypot(c[0]-x, c[2]-z) < 8 {
			return
		}
	}
	keep := s.crashes[:0]
	for _, c := range s.crashes {
		if s.clock-c[3] < 0.3 {
			keep = append(keep, c)
		}
	}
	s.crashes = append(keep, [4]float64{x, y, z, s.clock})
	s.emit(Event{T: "sound", S: "crash", X: x, Y: y + 1, Z: z, V: 1})
	s.Noise(x, z, 45, "crash", math.NaN())
}

// crush: who is under (or, for a wall, beside) a falling piece gets hurt
func (s *Sim) crush(x0, z0, x1, z1, y0, y1 float64, wall bool) {
	in := func(x, y, z float64) bool {
		if wall {
			return x > x0-0.8 && x < x1+0.8 && z > z0-0.8 && z < z1+0.8 && y > y0-0.5 && y < y0+2
		}
		return x > x0+0.15 && x < x1-0.15 && z > z0+0.15 && z < z1-0.15 && y < y0-0.2 && y > y0-3.4
	}
	dmg := 18.0
	if wall {
		dmg = 12
	}
	for _, p := range s.Players {
		if !p.Dead && !p.Ghost && !p.InCar && in(p.X, p.Y, p.Z) {
			p.Crush += dmg
		}
	}
	for _, z := range s.Zombies {
		if !z.Dead && in(z.X, z.Y, z.Z) {
			s.DamageZombie(z, dmg*2.5, HitOpts{Push: 0.2})
		}
	}
}

// ------------------------------------------------------------------------------------------------ city removals
// takeCity: a city thing goes (state, world, players near); Demolish adds the sound and the waking.
func (s *Sim) takeCity(t *Tile, id string) {
	kind := DemoKind(id)
	x, y, z, _ := t.DemoPos(id)
	s.Map.applyGone(t, id)
	st := s.State(t.Key)
	if st.P == nil {
		st.P = map[string]int{}
	}
	st.P[id] = 0
	if kind == "wall" { // its door / window state too
		for _, d := range t.Doors {
			if d.Broken && strings.HasPrefix(d.ID, strings.Replace(id, ":w", ":", 1)) {
				s.saveDoor(d)
				s.emit(DoorEvent(d))
			}
		}
		for _, w := range t.Wins {
			if w.ID == strings.Replace(id, ":w", ":", 1) {
				s.saveWin(w)
				s.emit(WinEvent(w))
			}
		}
	}
	s.dirty(t.Key)
	s.emit(Event{T: "bk", X: x, Y: y, Z: z, Tile: t.Key, S: id})
}

// isGone: was this city id removed (state p) — kept on the tile by applyGone through the tile's state.
func (t *Tile) isGone(id string) bool { return t.gone[id] }
