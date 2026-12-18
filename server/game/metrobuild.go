package game

import (
	"encoding/json"
	"math"
	"strings"
)

// Building in the metro (owner, 2026-12-16: "like in the game Rust: players can build walls anywhere in tunnels and metros").
//
// The metro's rooms come with the tile's gameplay data as `spaces` (public/src/kit/fam_metro.js Phys.space): every 3 m segment
// of a tunnel or an open cut, every station hall with its vestibules, every leg of a transfer passage. A room has its own
// construction grid (grid id "mt:t<alignment piece>.<sample>", "mt:s<station id>", "mt:x<passage id>.<leg>"): a tunnel segment's
// grid starts on the centreline at its first sample and runs along the segment, so pieces follow the curve of the tunnel from one
// segment to the next; a station's grid runs along the platform from the station centre. The browser snaps to the room under the
// crosshair (public/src/build.js) and the server checks everything again here and in CheckPlace (build.go):
//   - the piece's middle is in a room of that grid (a tunnel segment's grid only reaches to the next sample, so one place has one
//     grid and pieces cannot be stacked through two grids);
//   - walls: the middle stands on the floor in the open; towards its ends the piece may go into the tunnel lining, a platform
//     edge or the rock (the grid never lines up with a curved tunnel: the ends clip, as in Rust), but not through a wall, a column,
//     a parked train or a built piece into open room beyond it; the top may reach 0.6 m into the vault, no more;
//   - floors / roofs: every cell under the ceiling and not inside the structure;
//   - stairs: head room under the ceiling.
// Support (support.go): underground the earth over the room does not count as "the ground"; walls and stairs stand on the room's
// floor (sloped track beds too), and a floor / roof cell is held by the room itself when it rests on the floor, is wedged under
// the vault, or one of its edges reaches into the lining or a station wall (bolted to it); otherwise by walls under its edges
// and its neighbours as on the surface.

// Space is one room of the metro (tile gameplay data, world metres).
type Space struct {
	ID string    `json:"id"`
	X  float64   `json:"x"` // grid origin (corner of cell 0, 0)
	Z  float64   `json:"z"`
	UX float64   `json:"ux"` // grid u axis; v = (-UZ, UX)
	UZ float64   `json:"uz"`
	A0 float64   `json:"a0"` // extent along u (metres from the origin)
	A1 float64   `json:"a1"`
	L0 float64   `json:"l0"` // extent along v
	L1 float64   `json:"l1"`
	Y0 float64   `json:"y0"`  // lowest floor at a = 0
	GY float64   `json:"gy"`  // rise per metre along u (floor and ceiling)
	C  []float64 `json:"c"`   // ceiling at a = 0, evenly spaced from L0 to L1
	Fl int       `json:"fl"`  // 1: a stair flight (walls only, across it; it wins over the hall or vestibule round it)
	E  int       `json:"e"`   // 1: above the ground (an elevated station)
	Ou int       `json:"out"` // 1: under a roof but in the outside air (an elevated platform): dry, not sheltered
}

// NoBuild: a box nothing may be built in (a parked train car), world metres
type NoBuild struct {
	X, Z, UX, UZ, HX, HZ, Y0, Y1 float64
}

func (n *NoBuild) UnmarshalJSON(b []byte) error {
	var v struct{ X, Z, Ux, Uz, Hx, Hz, Y0, Y1 float64 }
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	*n = NoBuild{v.X, v.Z, v.Ux, v.Uz, v.Hx, v.Hz, v.Y0, v.Y1}
	return nil
}

// Sheltered: in a metro room whose air is not the outside air (tunnels, underground stations, the vestibules and stair
// towers of elevated stations); an elevated platform is dry under its roof but open to the wind (Covered)
func (m *Map) Sheltered(x, z, y float64) bool {
	sp := m.SpaceAt(x, z, y+0.3)
	return sp != nil && !sp.Open() && sp.Ou == 0
}

// Open: a room without a ceiling (an open cut: its "ceiling" is 40 m up)
func (sp *Space) Open() bool { return len(sp.C) > 0 && sp.C[0]-sp.Y0 > 20 }

// local: (along, across) of a point in the room's grid, metres
func (sp *Space) local(x, z float64) (float64, float64) {
	dx, dz := x-sp.X, z-sp.Z
	return dx*sp.UX + dz*sp.UZ, -dx*sp.UZ + dz*sp.UX
}

// Ceil: the ceiling at (along, across)
func (sp *Space) Ceil(a, l float64) float64 {
	n := len(sp.C)
	if n == 0 {
		return 1e9
	}
	c := sp.C[0]
	if n > 1 && sp.L1 > sp.L0 {
		f := clamp((l-sp.L0)/(sp.L1-sp.L0)*float64(n-1), 0, float64(n-1))
		i := int(f)
		if i > n-2 {
			i = n - 2
		}
		t := f - float64(i)
		c = sp.C[i]*(1-t) + sp.C[i+1]*t
	}
	return c + sp.GY*a
}

// in: (x, z) in the room's plan and y between its lowest floor and its ceiling. Along u the room reaches from 5 cm before its
// start to 5 cm before its end (half open): a tunnel segment's grid line on the next sample belongs to the next segment's grid,
// also where the samples are a little more than 3 m apart
func (sp *Space) in(x, z, y float64) bool {
	a, l := sp.local(x, z)
	if a < sp.A0-0.05 || a >= sp.A1-0.05 || l < sp.L0 || l > sp.L1 {
		return false
	}
	return y >= sp.Y0+sp.GY*a-0.6 && y <= sp.Ceil(a, l)+0.3
}

// IsRoomGrid: the grid id of a metro room
func IsRoomGrid(g string) bool { return strings.HasPrefix(g, "mt:") }

// rooms: the metro rooms of the loaded tiles around (x, z)
func (m *Map) rooms(x, z float64, f func(*Space) bool) {
	tx, tz := int(math.Floor(x/TileSize)), int(math.Floor(z/TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			if t := m.Tiles[TileKey(tx+dx, tz+dz)]; t != nil {
				for _, sp := range t.Spaces {
					if !f(sp) {
						return
					}
				}
			}
		}
	}
}

// SpaceAt: the metro room around a point (feet height y), nil if none. A stair flight wins over the hall round it.
func (m *Map) SpaceAt(x, z, y float64) *Space {
	return m.roomWhere(x, z, func(sp *Space) bool { return sp.in(x, z, y) })
}

// roomOf: the room of grid g holding (x, z, y); any room of that grid when y is NaN (its frame)
func (m *Map) roomOf(g string, x, z, y float64) *Space {
	return m.roomWhere(x, z, func(sp *Space) bool { return sp.ID == g && (math.IsNaN(y) || sp.in(x, z, y)) })
}

// roomWhere: the first room near (x, z) that f accepts, a stair flight before any other
func (m *Map) roomWhere(x, z float64, f func(*Space) bool) *Space {
	var out *Space
	m.rooms(x, z, func(sp *Space) bool {
		if !f(sp) {
			return true
		}
		if out == nil || sp.Fl != 0 {
			out = sp
		}
		return sp.Fl == 0
	})
	return out
}

// trainAt: "" unless piece b (wall height h) would be in, on or under a parked train car (the tile's no-build boxes): it is
// tested at points over its footprint (a wall along its edge, a deck or a flight over its cells) and through its height.
func (m *Map) trainAt(b *Built, h float64) string {
	type pt struct{ x, z, y0, y1 float64 }
	var pts []pt
	if d := PieceDefs[b.K]; d != nil && d.Wall {
		for k := 0; k < 9; k++ {
			u := 0.22 + 1.06*float64(k)/8
			pts = append(pts, pt{b.X + b.UX*u, b.Z + b.UZ*u, b.Y + 0.1, b.Y + h - 0.1})
		}
	} else {
		y1 := b.Y + 0.1
		if b.K == "stairs" {
			y1 = b.Y + BStorey
		} else if b.K == "slope" {
			y1 = b.Y + SlopeRise
		}
		vx, vz := -b.UZ, b.UX
		cells := [][2]float64{{0, 0}}
		if b.K == "stairs" {
			cells = [][2]float64{{-1, 0}, {0, 0}, {1, 0}}
		} else if n := b.Size(); n > 1 {
			cells = nil
			for dj := 0; dj < n; dj++ {
				for di := 0; di < n; di++ {
					cells = append(cells, [2]float64{float64(di) - float64(n-1)/2, float64(dj) - float64(n-1)/2})
				}
			}
		}
		for _, c := range cells {
			for _, o := range [5][2]float64{{0, 0}, {0.6, 0.6}, {-0.6, 0.6}, {0.6, -0.6}, {-0.6, -0.6}} {
				a, l := (c[0]+o[0]/BCell)*BCell, (c[1]+o[1]/BCell)*BCell
				pts = append(pts, pt{b.X + b.UX*a + vx*l, b.Z + b.UZ*a + vz*l, b.Y - 0.1, y1})
			}
		}
	}
	tx, tz := int(math.Floor(b.X/TileSize)), int(math.Floor(b.Z/TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			t := m.Tiles[TileKey(tx+dx, tz+dz)]
			if t == nil {
				continue
			}
			for i := range t.Nobuild {
				n := &t.Nobuild[i]
				for _, p := range pts {
					ex, ez := p.x-n.X, p.z-n.Z
					if math.Abs(ex*n.UX+ez*n.UZ) <= n.HX && math.Abs(-ex*n.UZ+ez*n.UX) <= n.HZ && p.y1 > n.Y0 && p.y0 < n.Y1 {
						return "There is a train in the way."
					}
				}
			}
		}
	}
	return ""
}

// roomFrame: the construction grid of a metro room near (x, z)
func (m *Map) roomFrame(g string, x, z float64) (GridFrame, bool) {
	sp := m.roomOf(g, x, z, math.NaN())
	if sp == nil {
		return GridFrame{}, false
	}
	return GridFrame{sp.X, sp.Z, sp.UX, sp.UZ}, true
}

// structural: part of the city or the metro itself (tunnel lining, platform edges, columns, parked trains), not something
// players built or can move
func structural(s *Seg) bool { return s.Owner() == nil && s.Type == SegWall }

// floorNear: a floor, a stair flight or a sloped track bed within tol of y at (x, z)
func (m *Map) floorNear(x, z, y, tol float64) bool {
	h := m.top(x, z, y+tol, 0)
	return h > -1e8 && h >= y-tol
}

// roomFloor: a floor of the city or the metro itself (not one players built) at (x, z) between heights y0 and y1
func (m *Map) roomFloor(x, z, y0, y1 float64) bool {
	for _, s := range m.surf[skey(int(math.Floor(x/16)), int(math.Floor(z/16)))] {
		if s.built {
			continue
		}
		dx, dz := x-s.Cx, z-s.Cz
		if math.Abs(dx*s.Ux+dz*s.Uz) > s.Hx || math.Abs(-dx*s.Uz+dz*s.Ux) > s.Hz || !s.inCut(dx, dz) {
			continue
		}
		if h := s.Y + dx*s.Gx + dz*s.Gz; h >= y0 && h <= y1 {
			return true
		}
	}
	return false
}

// roomWallClear: "" when a wall-type piece (height h) in a metro room may stand there. Samples along the piece: its middle must
// stand on the floor (or a wall top) in the open; from there towards each end it may run into the structure or the rock (no
// floor at its level), but never through anything into open room again, and nothing players built or brought may be in the
// way. Where it stands in the open no floor may cut through it (a stair flight, a platform, the floor of a parked train).
func (m *Map) roomWallClear(sp *Space, b *Built, h float64, skip *BuiltRT) string {
	const n = 9
	var open [n]bool
	var hit [n]*Seg
	for k := 0; k < n; k++ {
		u := 0.22 + 1.06*float64(k)/(n-1)
		x, z := b.X+b.UX*u, b.Z+b.UZ*u
		f := m.FloorAt(x, z, b.Y+0.3)
		open[k] = (f >= b.Y-0.6 && f <= b.Y+0.3) || m.wallTopAt(x, z, b.Y)
		hit[k] = m.blockedAt(x, z, 0.06, b.Y+0.3, b.Y+h-0.2, skip)
		if sp.Fl != 0 && hit[k] != nil && structural(hit[k]) { // on a flight its own handrails and balustrades do not count
			if _, l := sp.local(x, z); l > sp.L0+0.05 && l < sp.L1-0.05 {
				hit[k] = nil
			}
		}
		if open[k] && hit[k] == nil && m.top(x, z, b.Y+h-0.2, 0) > b.Y+0.3 {
			return "Something is in the way."
		}
	}
	mid := n / 2
	if !open[mid] {
		if f := m.FloorAt(b.X+b.UX*0.75, b.Z+b.UZ*0.75, b.Y+0.3); f < b.Y && f > b.Y-4 {
			return "It needs a floor or the ground under it."
		}
		return "That would be inside the rock."
	}
	if hit[mid] != nil {
		return "Something is in the way."
	}
	for _, dir := range []int{-1, 1} {
		k := mid + dir
		for k >= 0 && k < n && open[k] && hit[k] == nil {
			k += dir
		}
		for ; k >= 0 && k < n; k += dir { // into the structure: nothing but the structure and rock beyond
			if (hit[k] != nil && !structural(hit[k])) || (open[k] && hit[k] == nil) {
				return "Something is in the way."
			}
		}
	}
	return ""
}

// roomHolds: does the room itself hold cell (i, j) of grid f at height y? It rests on the floor, is wedged under the vault, or
// one of its edges reaches into the lining or a station wall.
func (m *Map) roomHolds(sp *Space, f GridFrame, i, j int, y float64) bool {
	x, z := f.at(float64(i)+0.5, float64(j)+0.5)
	if m.roomFloor(x, z, y-0.8, y+0.05) {
		return true
	}
	if a, l := sp.local(x, z); y >= sp.Ceil(a, l)-0.6 {
		return true
	}
	for _, e := range [4][2]float64{{0, 0.5}, {1, 0.5}, {0.5, 0}, {0.5, 1}} {
		ex, ez := f.at(float64(i)+e[0], float64(j)+e[1])
		if _, l := sp.local(ex, ez); l < sp.L0 || l > sp.L1 {
			return true
		}
		for _, s := range m.Col.query(ex-0.6, ez-0.6, ex+0.6, ez+0.6) {
			if structural(s) && s.Block&BlockMove != 0 && s.Y0() < y-0.05 && s.Y1() > y+0.05 && segDist(ex, ez, s) < 0.35+s.R() {
				return true
			}
		}
	}
	return false
}

// roomCheck: the metro-room rules of CheckPlace for a piece on grid b.G (geometry placed); h: wall height.
func (s *Sim) roomCheck(sp *Space, b *Built, d *PieceDef, h float64, replace *BuiltRT) string {
	m := s.Map
	mx, mz := b.Mid()
	if sp.Fl != 0 { // a stair flight: walls across it only (on one step, its ends in the well's side walls)
		if !d.Wall || b.K == "gable" {
			return "Only walls go on stairs, across them."
		}
		if math.Abs(b.UX*sp.UX+b.UZ*sp.UZ) > 0.5 {
			return "Walls on stairs go across them."
		}
	}
	switch {
	case d.Wall:
		if why := m.roomWallClear(sp, b, h, replace); why != "" {
			return why
		}
		if a, l := sp.local(mx, mz); b.Y+h > sp.Ceil(a, l)+0.6 {
			return "The ceiling is in the way."
		}
	case b.K == "stairs":
		for k := -1; k <= 1; k++ {
			x, z := b.X+b.UX*float64(k)*BCell, b.Z+b.UZ*float64(k)*BCell
			if a, l := sp.local(x, z); b.Y+BStorey*(float64(k)+1.5)/3+1.8 > sp.Ceil(a, l) {
				return "There is no headroom for stairs here."
			}
		}
	default: // floors and roofs: every cell under the ceiling, not inside the structure
		f := GridFrame{sp.X, sp.Z, sp.UX, sp.UZ}
		for _, c := range b.cells() {
			x, z := f.at(float64(c[0])+0.5, float64(c[1])+0.5)
			a, l := sp.local(x, z)
			if l < sp.L0 || l > sp.L1 {
				return "That would be inside the rock."
			}
			if sg := m.blockedAt(x, z, 0.05, b.Y-0.1, b.Y+0.1, nil); sg != nil && structural(sg) {
				return "That would be inside the rock."
			}
			if b.Y > sp.Ceil(a, l)+0.1 {
				return "The ceiling is in the way."
			}
		}
	}
	return ""
}
