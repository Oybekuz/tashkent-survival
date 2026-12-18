package game

import "math"

// Pitched roofs per cell (build mode). A "slope" is one cell of plank roof that rises SlopeRise across the cell in direction A
// (0 +u, 1 +v, 2 -u, 3 -v of its grid), from its foot at Y (the wall tops) to Y + SlopeRise at the high edge. Slopes in a row
// climb cell by cell (the next one stands SlopeRise higher), two rows meeting high edge to high edge make a ridge. A "gable" is
// the wall piece that closes the end of such a roof: it stands on the wall top along a cell edge and its top follows the slope
// (A: bit 0 the edge's axis, bit 1 set when the high end is at the edge's start; H: rows of slope under it, so its low corner
// is H x SlopeRise above its foot).
// A slope is a ramp surface like a stair flight (26.6 degrees: walked on like the stairs), counts as a roof over the head
// (Map.Covered sees any surface above), and is held (support.go builtHeld) by a wall top under one of its edges at the height of
// that edge, a floor / flat roof its low edge rests on, or through slopes joined edge to edge with one that is (builtSpan cells).
// public/src/build.js repeats the geometry.

const SlopeRise = 0.75

// Hip roofs (2026-12-18): every roof cell is the lowest (or, for a valley, the highest) of a few planes, each rising SlopeRise
// across the cell from one of its edges toward direction d (0 = A, the piece's u; 1 = A + 90 degrees, its v; 2, 3 the opposite
// ways). Same pitch everywhere, so cells join edge to edge:
//
//	slope   one plane (d 0)
//	hip     the outer corner of a roof sloping on all sides: min of d 0 and 1 (low along the edges at -u and -v, the hip line
//	        running diagonally up to the inner corner)
//	valley  the inner corner of an L: max of d 0 and 1 (low only at the corner -u -v, the valley line running up from it)
//	ridge   a ridge along the middle of the cell (u): min of d 1 and 3 (low along both sides, half a rise at the ridge); rows of
//	        ridge cells roof a building an odd number of cells wide
//	hipend  the end of such a ridge: min of d 0, 1 and 3 (low at the end and both sides)
//
// A roof an even number of cells wide is slopes along the eaves, hips at the corners, rows climbing inwards; an odd one ends in a
// row of ridge cells with a hip end at each end; an L gets a valley at its inner corner.
type roofPlane struct {
	dirs []int
	max  bool
}

var roofPlanes = map[string]roofPlane{
	"slope":  {[]int{0}, false},
	"hip":    {[]int{0, 1}, false},
	"valley": {[]int{0, 1}, true},
	"ridge":  {[]int{1, 3}, false},
	"hipend": {[]int{0, 1, 3}, false},
}

// IsSlope: a pitched roof cell (slope, hip, valley, ridge, hip end).
func (b *Built) IsSlope() bool { _, ok := roofPlanes[b.K]; return ok }

// planeDir: the world direction of plane d of a roof cell
func (b *Built) planeDir(d int) (float64, float64) {
	switch d & 3 {
	case 1:
		return -b.UZ, b.UX
	case 2:
		return -b.UX, -b.UZ
	case 3:
		return b.UZ, -b.UX
	}
	return b.UX, b.UZ
}

// slopeSurfs: one surface per plane, each cut to where it is the roof (where it is lowest; for a valley where it is highest)
func slopeSurfs(b *Built) []*Surf {
	rp := roofPlanes[b.K]
	k := SlopeRise / BCell
	out := make([]*Surf, 0, len(rp.dirs))
	for _, d := range rp.dirs {
		dx, dz := b.planeDir(d)
		s := &Surf{Cx: b.X, Cz: b.Z, Ux: b.UX, Uz: b.UZ, Hx: BCell/2 + 0.01, Hz: BCell/2 + 0.01, Y: b.Y + SlopeRise/2, Gx: dx * k, Gz: dz * k}
		for _, e := range rp.dirs {
			if e == d {
				continue
			}
			ex, ez := b.planeDir(e)
			if rp.max {
				s.Cut = append(s.Cut, ex-dx, ez-dz, 0.002)
			} else {
				s.Cut = append(s.Cut, dx-ex, dz-ez, 0.002)
			}
		}
		out = append(out, s)
	}
	return out
}

// gableTop: the height of a gable's high end above its foot.
func (b *Built) gableTop() float64 { return float64(b.H+1) * SlopeRise }

// gableSegs: the gable as three steps along the edge, each as high as the slope over its middle (and the slope rows under it).
func gableSegs(b *Built) []segSpec {
	out := make([]segSpec, 0, 3)
	for k := 0; k < 3; k++ {
		u0, u1 := float64(k)*BCell/3, float64(k+1)*BCell/3
		t := (u0 + u1) / 2 / BCell // 0 at the start, 1 at the end of the edge
		if b.A&2 != 0 {
			t = 1 - t
		}
		top := float64(b.H)*SlopeRise + t*SlopeRise
		out = append(out, segSpec{u0, u1, 0, math.Max(0.2, top), 7, 0.1, false})
	}
	return out
}

// slopeH: the height of roof cell b over (x, z) (its lowest plane there; a valley's highest)
func (b *Built) slopeH(x, z float64) float64 {
	rp, ok := roofPlanes[b.K]
	if !ok {
		rp = roofPlanes["slope"]
	}
	h := 0.0
	for i, d := range rp.dirs {
		dx, dz := b.planeDir(d)
		w := (x-b.X)*dx + (z-b.Z)*dz + BCell/2
		if i == 0 || (rp.max && w > h) || (!rp.max && w < h) {
			h = w
		}
	}
	return b.Y + h*SlopeRise/BCell
}

// slopeEdges: the four edges of a roof cell as (start, end) points: 0 the edge at -u, 1 at +u, 2 and 3 the sides (-v, +v).
func (b *Built) slopeEdges() [4][4]float64 {
	h := BCell / 2
	ux, uz, vx, vz := b.UX, b.UZ, -b.UZ, b.UX
	p := func(a, c float64) (float64, float64) { return b.X + ux*a + vx*c, b.Z + uz*a + vz*c }
	ax, az := p(-h, -h)
	bx, bz := p(-h, h)
	cx, cz := p(h, -h)
	dx, dz := p(h, h)
	return [4][4]float64{{ax, az, bx, bz}, {cx, cz, dx, dz}, {ax, az, cx, cz}, {bx, bz, dx, dz}}
}

// checkSlope: "" when the slope may go there (reach and slot are checked by CheckPlace).
func (s *Sim) checkSlope(b *Built) string {
	m := s.Map
	ux, uz, vx, vz := b.UX, b.UZ, -b.UZ, b.UX
	for _, o := range [][2]float64{{0, 0}, {0.5, 0.5}, {-0.5, 0.5}, {0.5, -0.5}, {-0.5, -0.5}} {
		x, z := b.X+ux*o[0]+vx*o[1], b.Z+uz*o[0]+vz*o[1]
		if m.surfAt(x, z, b.slopeH(x, z), 0.12) {
			return "There is a roof or a floor here already."
		}
		y := b.slopeH(x, z)
		if m.blockedAt(x, z, 0.05, y-0.05, y+0.05, nil) != nil && o[0] == 0 && o[1] == 0 {
			return "Something is in the way."
		}
	}
	if !s.slopeHeld(b) {
		return "A sloped roof needs a wall under one of its edges (or a roof next to it)."
	}
	return ""
}

// slopeAnchored: is slope b held directly (not through other slopes)?
func (s *Sim) slopeAnchored(b *Built) bool {
	m := s.Map
	E := b.slopeEdges()
	for _, ed := range E {
		// an eave (the whole edge at the foot of the roof) may rest on a floor or a flat roof beside it
		low := math.Abs(b.slopeH(ed[0], ed[1])-b.Y) < 0.02 && math.Abs(b.slopeH(ed[2], ed[3])-b.Y) < 0.02
		ox, oz := (ed[0]+ed[2])/2-b.X, (ed[1]+ed[3])/2-b.Z // outwards from the cell
		ol := math.Hypot(ox, oz)
		for _, t := range []float64{0.2, 0.5, 0.8} {
			x, z := ed[0]+(ed[2]-ed[0])*t, ed[1]+(ed[3]-ed[1])*t
			y := b.slopeH(x, z)
			if m.wallTopAt(x, z, y) {
				return true
			}
			if low && m.flatAt(x+ox/ol*0.3, z+oz/ol*0.3, b.Y, 0.08) {
				return true
			}
		}
	}
	if g, ok := m.Ground(b.X, b.Z); ok && g >= b.Y-0.3 && m.SpaceAt(b.X, b.Z, b.Y+0.3) == nil {
		return true // its foot on the ground (a slope built on a bank)
	}
	return false
}

// slopeNeighbours: the built roof cells joined to b edge to edge (the shared edge at the same height on both).
func (s *Sim) slopeNeighbours(b *Built) []*Built {
	var out []*Built
	tx, tz := int(math.Floor(b.X/TileSize)), int(math.Floor(b.Z/TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			t := s.Map.Tiles[TileKey(tx+dx, tz+dz)]
			if t == nil {
				continue
			}
			for _, rt := range t.built {
				o := rt.P
				if o == b || !o.IsSlope() || o.G != b.G || math.Abs(o.X-b.X) > BCell+0.1 || math.Abs(o.Z-b.Z) > BCell+0.1 {
					continue
				}
				if d := math.Hypot(o.X-b.X, o.Z-b.Z); d < BCell-0.1 || d > BCell+0.1 {
					continue // not a cell beside it (diagonal or the same cell)
				}
				// the shared edge: the midpoint between the cells, along the edge both ways
				mx, mz := (o.X+b.X)/2, (o.Z+b.Z)/2
				ex, ez := -(o.Z-b.Z)/BCell, (o.X-b.X)/BCell
				ok := true
				for _, t := range []float64{-0.6, 0, 0.6} {
					x, z := mx+ex*t, mz+ez*t
					if math.Abs(o.slopeH(x, z)-b.slopeH(x, z)) > 0.06 {
						ok = false
					}
				}
				if ok {
					out = append(out, o)
				}
			}
		}
	}
	return out
}

// slopeHeld: anchored itself, or joined through at most builtSpan slopes to one that is.
func (s *Sim) slopeHeld(b *Built) bool {
	if s.slopeAnchored(b) {
		return true
	}
	seen := map[*Built]bool{b: true}
	front := []*Built{b}
	for d := 0; d < builtSpan && len(front) > 0; d++ {
		var next []*Built
		for _, c := range front {
			for _, n := range s.slopeNeighbours(c) {
				if seen[n] {
					continue
				}
				seen[n] = true
				if s.slopeAnchored(n) {
					return true
				}
				next = append(next, n)
			}
		}
		front = next
	}
	return false
}
