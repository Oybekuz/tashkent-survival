package game

import "math"

// Climbing over a wall: the browser's player.js tryVault picks the landing and checks it with gworld.climbRoom; the server
// repeats both here for the moves it accepts over a wall (Sim.Accept), so they agree.

const (
	climbHead = 0.9 // room a climber needs over a wall top
	climbBody = 1.8 // room to stand up where they land
)

// ClimbRoom: room to climb from feet at (x0, z0, y) over a wall whose top is at `top`, crossed at (hx, hz), onto the floor fy
// at (x1, z1)? The body needs room to stand where it lands and about a crouched body's height over the wall top: no wall
// going on above it (the storey above, a taller pier), no floor slab over the wall or the landing, and no room on either side
// whose ceiling (the slab or the roof resting on the wall) is that low (gworld.climbRoom).
func (m *Map) ClimbRoom(x0, z0, y, hx, hz, top, x1, z1, fy float64) bool {
	if !m.Col.Free(x1, z1, 0.28, fy) {
		return false
	}
	hi := top + climbHead
	for _, s := range m.Col.query(hx-0.8, hz-0.8, hx+0.8, hz+0.8) {
		if s.Block&1 == 0 || s.Type == SegFurn || s.Type == SegCar || s.Y1() <= top+0.15 || s.Y0() >= hi {
			continue
		}
		ex, ez := s.X1()-s.X0(), s.Z1()-s.Z0()
		l2, t := ex*ex+ez*ez, 0.0
		if l2 > 0 {
			t = math.Max(0, math.Min(1, ((hx-s.X0())*ex+(hz-s.Z0())*ez)/l2))
		}
		if math.Hypot(hx-s.X0()-ex*t, hz-s.Z0()-ez*t) < 0.1+s.R() {
			return false
		}
	}
	if m.top(hx, hz, hi, 0) > top-0.05 || m.top(x1, z1, math.Max(fy+climbBody, hi), 0) > fy+0.1 {
		return false
	}
	if m.ceilingAt(x1, z1, fy) < math.Max(fy+climbBody, hi) {
		return false
	}
	return m.ceilingAt(x0, z0, m.FloorAt(x0, z0, y)) >= hi
}

// ceilingAt: the ceiling over a building's floor at height f (its storey's top: the next slab or the roof); +Inf off a
// building's floor and on an open roof (a top level lower than a room: parapets and railings round a flat roof).
func (m *Map) ceilingAt(x, z, f float64) float64 {
	b := m.BuildingAt(x, z)
	if b == nil || math.Abs(m.top(x, z, f+0.05, 0)-f) > 0.06 {
		return math.Inf(1)
	}
	for _, l := range b.Levels {
		if math.Abs(l[0]-f) < 0.06 {
			if l[1] < 2 {
				return math.Inf(1)
			}
			return l[0] + l[1]
		}
	}
	return math.Inf(1)
}

// overWall: may a body with feet at y climb over the wall segment s where a move from (x0, z0) crosses it at (hx, hz)? The
// landing is the browser's (tryVault): just past the wall on the far side, on the floor found from the wall top down, no higher
// than 0.2 m under the top and at most 2 m below the feet.
func (m *Map) overWall(s *Seg, x0, z0, y, hx, hz float64) bool {
	ex, ez := s.X1()-s.X0(), s.Z1()-s.Z0()
	l := math.Hypot(ex, ez)
	if l == 0 {
		l = 1
	}
	nx, nz := -ez/l, ex/l
	if (x0-s.X0())*nx+(z0-s.Z0())*nz > 0 { // the normal away from where the body comes from
		nx, nz = -nx, -nz
	}
	r := s.R()
	if r == 0 {
		r = 0.13
	}
	top := math.Max(s.Y0(), s.Y1())
	x1, z1 := hx+nx*(0.62+r), hz+nz*(0.62+r)
	fy := m.FloorAt(x1, z1, top+0.1)
	if fy > top-0.15 || fy < y-2.05 {
		return false
	}
	return m.ClimbRoom(x0, z0, y, hx, hz, top, x1, z1, fy)
}
