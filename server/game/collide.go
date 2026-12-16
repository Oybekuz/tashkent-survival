// Package game is the server-side simulation of the shared world: tile data, collision, floors, paths, zombies, players.
// Collision is a port of public/src/collide.js with the same rules, so the server agrees with what players see.
package game

import "math"

// Segment types and block flags (public/src/collide.js).
const (
	SegWall = iota
	SegDoor
	SegWindow
	SegFurn
	SegRound
	SegCar
)
const (
	BlockMove  = 1
	BlockSight = 2
	BlockShot  = 4
)

const cellSize = 8.0

// Seg is a capsule segment with a vertical range [Y0, Y1]. A tile holds tens of thousands of them, so the struct is kept
// small (56 bytes instead of 112):
//   - the ends, heights and radius are kept in millimetres (int32). Tile files hold these numbers with at most three
//     decimals, and float64(mm)/1000 is the same float64 as the decimal number parsed from the file, so the methods X0() ..
//     R() give exactly the numbers the browser has. A segment made at run time whose numbers are not whole millimetres
//     (doors, windows, built pieces, cars) keeps its float64 numbers in ext.
//   - the piece id of a generated segment is an index into its tile's piece table; what only a few segments have (an owner,
//     the id of a piece made at run time) is in ext.
type Seg struct {
	x0, z0, x1, z1, y0, y1 int32 // millimetres
	r                      int32
	pid                    int32 // generated piece: its index in Tile's piece table + 1 (0 = none)
	q                      uint32
	Type, Block            uint8
	in                     bool // in the collision grid (its cells follow from its ends, which never change)
	fl                     bool // the numbers are in ext.f (not whole millimetres)
	Tile                   *Tile
	ext                    *segExt
}

type segExt struct {
	owner any         // *Door, *Window, *BuiltRT, a car id
	pid   string      // piece id of a segment made at run time (built pieces)
	f     *[7]float64 // the numbers, when they are not whole millimetres
}

// NewSeg: a segment from its ends, heights and radius (metres).
func NewSeg(x0, z0, x1, z1, y0, y1, r float64, typ, block uint8) *Seg {
	s := &Seg{Type: typ, Block: block}
	s.set(x0, z0, x1, z1, y0, y1, r)
	return s
}

func (s *Seg) set(x0, z0, x1, z1, y0, y1, r float64) {
	v := [7]float64{x0, z0, x1, z1, y0, y1, r}
	var q [7]int32
	exact := true
	for i, f := range v {
		m := math.Round(f * 1000)
		if m < math.MinInt32 || m > math.MaxInt32 {
			m, exact = 0, false
		}
		q[i] = int32(m)
		if float64(q[i])/1000 != f {
			exact = false
		}
	}
	s.x0, s.z0, s.x1, s.z1, s.y0, s.y1, s.r = q[0], q[1], q[2], q[3], q[4], q[5], q[6]
	if !exact {
		if s.ext == nil {
			s.ext = &segExt{}
		}
		s.ext.f = &v
	}
	s.fl = !exact
}

func (s *Seg) X0() float64 {
	if s.fl {
		return s.ext.f[0]
	}
	return float64(s.x0) / 1000
}
func (s *Seg) Z0() float64 {
	if s.fl {
		return s.ext.f[1]
	}
	return float64(s.z0) / 1000
}
func (s *Seg) X1() float64 {
	if s.fl {
		return s.ext.f[2]
	}
	return float64(s.x1) / 1000
}
func (s *Seg) Z1() float64 {
	if s.fl {
		return s.ext.f[3]
	}
	return float64(s.z1) / 1000
}
func (s *Seg) Y0() float64 {
	if s.fl {
		return s.ext.f[4]
	}
	return float64(s.y0) / 1000
}
func (s *Seg) Y1() float64 {
	if s.fl {
		return s.ext.f[5]
	}
	return float64(s.y1) / 1000
}
func (s *Seg) R() float64 {
	if s.fl {
		return s.ext.f[6]
	}
	return float64(s.r) / 1000
}

// ys: Y0, Y1 at once.
func (s *Seg) ys() (y0, y1 float64) {
	if s.fl {
		return s.ext.f[4], s.ext.f[5]
	}
	return float64(s.y0) / 1000, float64(s.y1) / 1000
}

// ends: X0, Z0, X1, Z1, R at once (the collision loops).
func (s *Seg) ends() (x0, z0, x1, z1, r float64) {
	if s.fl {
		f := s.ext.f
		return f[0], f[1], f[2], f[3], f[6]
	}
	return float64(s.x0) / 1000, float64(s.z0) / 1000, float64(s.x1) / 1000, float64(s.z1) / 1000, float64(s.r) / 1000
}

// Owner: the door, window, built piece or car the segment belongs to (nil for generated walls and furniture).
func (s *Seg) Owner() any {
	if s.ext == nil {
		return nil
	}
	return s.ext.owner
}

// Pid: the piece id (empty: not a piece).
func (s *Seg) Pid() string {
	if s.pid > 0 && s.Tile != nil {
		return s.Tile.pidAt(s.pid - 1)
	}
	if s.ext != nil {
		return s.ext.pid
	}
	return ""
}

// With sets the owner and the piece id of a segment made at run time.
func (s *Seg) With(owner any, pid string) *Seg {
	if s.ext == nil {
		s.ext = &segExt{}
	}
	s.ext.owner, s.ext.pid = owner, pid
	return s
}

// Collision is a 2D spatial hash of segments.
type Collision struct {
	cells map[int64][]*Seg
	stamp uint32
	out   []*Seg
}

func NewCollision() *Collision { return &Collision{cells: map[int64][]*Seg{}} }

func ckey(cx, cz int) int64 { return int64(cx+1<<20)<<32 | int64(cz+1<<20) }

// segCells: the grid cells a segment touches, padded by its radius.
func segCells(s *Seg) (cx0, cz0, cx1, cz1 int) {
	pad := s.R() + 0.05
	X0, Z0, X1, Z1 := s.X0(), s.Z0(), s.X1(), s.Z1()
	cx0, cx1 = int(math.Floor((math.Min(X0, X1)-pad)/cellSize)), int(math.Floor((math.Max(X0, X1)+pad)/cellSize))
	cz0, cz1 = int(math.Floor((math.Min(Z0, Z1)-pad)/cellSize)), int(math.Floor((math.Max(Z0, Z1)+pad)/cellSize))
	return
}

func (c *Collision) Add(s *Seg) {
	if s.in {
		return
	}
	cx0, cz0, cx1, cz1 := segCells(s)
	for cz := cz0; cz <= cz1; cz++ {
		for cx := cx0; cx <= cx1; cx++ {
			k := ckey(cx, cz)
			c.cells[k] = append(c.cells[k], s)
		}
	}
	s.in = true
}

func (c *Collision) Remove(s *Seg) {
	if !s.in {
		return
	}
	cx0, cz0, cx1, cz1 := segCells(s)
	for cz := cz0; cz <= cz1; cz++ {
		for cx := cx0; cx <= cx1; cx++ {
			k := ckey(cx, cz)
			a := c.cells[k]
			for i, o := range a {
				if o == s {
					a[i] = a[len(a)-1]
					a[len(a)-1] = nil
					a = a[:len(a)-1]
					break
				}
			}
			if len(a) == 0 {
				delete(c.cells, k)
			} else {
				c.cells[k] = a
			}
		}
	}
	s.in = false
}

func (c *Collision) query(minx, minz, maxx, maxz float64) []*Seg {
	c.out = c.out[:0]
	c.stamp++
	st := c.stamp
	for cz := int(math.Floor(minz / cellSize)); cz <= int(math.Floor(maxz/cellSize)); cz++ {
		for cx := int(math.Floor(minx / cellSize)); cx <= int(math.Floor(maxx/cellSize)); cx++ {
			for _, s := range c.cells[ckey(cx, cz)] {
				if s.q != st {
					s.q = st
					c.out = append(c.out, s)
				}
			}
		}
	}
	return c.out
}

// Body is anything that moves: feet at Y (NaN = ignore heights).
type Body struct{ X, Y, Z float64 }

func yRange(y float64) (float64, float64) {
	if math.IsNaN(y) {
		return -1e9, 1e9
	}
	return y + 0.25, y + 1.6
}

// Move slides a circle of radius r by (dx, dz); returns the most interesting blocking segment (door / window before wall).
func (c *Collision) Move(p *Body, r, dx, dz float64, ignore any) *Seg {
	dist := math.Hypot(dx, dz)
	ylo, yhi := yRange(p.Y)
	steps := int(math.Max(1, math.Ceil(dist/(r*0.7))))
	var hit *Seg
	for st := 0; st < steps; st++ {
		nx, nz := p.X+dx/float64(steps), p.Z+dz/float64(steps)
		for it := 0; it < 3; it++ {
			any := false
			for _, s := range c.query(nx-r-0.5, nz-r-0.5, nx+r+0.5, nz+r+0.5) {
				if s.Block&1 == 0 || (ignore != nil && (s == ignore || s.Owner() == ignore)) || s.Y1() <= ylo || s.Y0() >= yhi {
					continue
				}
				X0, Z0, X1, Z1, R := s.ends()
				ex, ez := X1-X0, Z1-Z0
				l2 := ex*ex + ez*ez
				t := 0.0
				if l2 > 0 {
					t = ((nx-X0)*ex + (nz-Z0)*ez) / l2
				}
				t = math.Max(0, math.Min(1, t))
				ox, oz := nx-(X0+ex*t), nz-(Z0+ez*t)
				d, rr := math.Hypot(ox, oz), r+R
				if d >= rr {
					continue
				}
				if d > 1e-5 {
					ox /= d
					oz /= d
				} else {
					l := math.Sqrt(l2)
					if l == 0 {
						l = 1
					}
					ox, oz = -ez/l, ex/l
				}
				nx += ox * (rr - d)
				nz += oz * (rr - d)
				any = true
				if hit == nil || (hit.Type == SegWall && s.Type != SegWall) || (hit.Type > SegWindow && s.Type <= SegWindow) {
					hit = s
				}
			}
			if !any {
				break
			}
		}
		p.X, p.Z = nx, nz
	}
	return hit
}

// Free: is a circle free of blocking geometry?
func (c *Collision) Free(x, z, r, y float64) bool {
	ylo, yhi := yRange(y)
	for _, s := range c.query(x-r-0.5, z-r-0.5, x+r+0.5, z+r+0.5) {
		if s.Block&1 == 0 || s.Y1() <= ylo || s.Y0() >= yhi {
			continue
		}
		X0, Z0, X1, Z1, R := s.ends()
		ex, ez := X1-X0, Z1-Z0
		l2 := ex*ex + ez*ez
		t := 0.0
		if l2 > 0 {
			t = ((x-X0)*ex + (z-Z0)*ez) / l2
		}
		t = math.Max(0, math.Min(1, t))
		if math.Hypot(x-X0-ex*t, z-Z0-ez*t) < r+R {
			return false
		}
	}
	return true
}

// Hit is a ray result.
type Hit struct {
	T    float64
	Seg  *Seg
	X, Z float64
}

func circleT(x0, z0, dx, dz, px, pz, r float64) float64 {
	fx, fz := x0-px, z0-pz
	A, B, C := dx*dx+dz*dz, 2*(fx*dx+fz*dz), fx*fx+fz*fz-r*r
	disc := B*B - 4*A*C
	if disc >= 0 && A > 0 {
		return (-B - math.Sqrt(disc)) / (2 * A)
	}
	return -1
}

// Ray returns the first segment with (Block & mask) hit between the points at height y (NaN = any height), or nil.
func (c *Collision) Ray(x0, z0, x1, z1 float64, mask int, ignore any, y float64) *Hit {
	dx, dz := x1-x0, z1-z0
	cx, cz := int(math.Floor(x0/cellSize)), int(math.Floor(z0/cellSize))
	ex, ez := int(math.Floor(x1/cellSize)), int(math.Floor(z1/cellSize))
	sx, sz := 1, 1
	if dx <= 0 {
		sx = -1
	}
	if dz <= 0 {
		sz = -1
	}
	inf := math.Inf(1)
	tdx, tdz, tmx, tmz := inf, inf, inf, inf
	if dx != 0 {
		tdx = math.Abs(cellSize / dx)
		b := float64(cx) * cellSize
		if dx > 0 {
			b = float64(cx+1) * cellSize
		}
		tmx = (b - x0) / dx
	}
	if dz != 0 {
		tdz = math.Abs(cellSize / dz)
		b := float64(cz) * cellSize
		if dz > 0 {
			b = float64(cz+1) * cellSize
		}
		tmz = (b - z0) / dz
	}
	c.stamp++
	st := c.stamp
	best, var_ := 2.0, (*Seg)(nil)
	for guard := 0; guard < 400; guard++ {
		for _, s := range c.cells[ckey(cx, cz)] {
			if s.q == st {
				continue
			}
			s.q = st
			if int(s.Block)&mask == 0 || (ignore != nil && (s == ignore || s.Owner() == ignore)) || (!math.IsNaN(y) && (y < s.Y0() || y > s.Y1())) {
				continue
			}
			t := -1.0
			X0, Z0, X1, Z1, R := s.ends()
			if s.Type == SegRound || (X0 == X1 && Z0 == Z1) {
				t = circleT(x0, z0, dx, dz, X0, Z0, R)
			} else {
				rx, rz := X1-X0, Z1-Z0
				den := dx*rz - dz*rx
				if math.Abs(den) > 1e-9 {
					u := ((X0-x0)*dz - (Z0-z0)*dx) / den
					tt := ((X0-x0)*rz - (Z0-z0)*rx) / den
					pad := 0.02
					if R > 0.3 {
						l := math.Hypot(rx, rz)
						if l == 0 {
							l = 1
						}
						pad = R / l
					}
					if u >= -pad && u <= 1+pad {
						t = tt
					}
				}
				if t < 0 && R > 0.3 {
					for _, p := range [2][2]float64{{X0, Z0}, {X1, Z1}} {
						if tc := circleT(x0, z0, dx, dz, p[0], p[1], R); tc >= 0 && (t < 0 || tc < t) {
							t = tc
						}
					}
				}
			}
			if t >= 0 && t <= 1 && t < best {
				best, var_ = t, s
			}
		}
		tcell := math.Min(tmx, tmz)
		if var_ != nil && best <= tcell {
			break
		}
		if cx == ex && cz == ez {
			break
		}
		if tcell > 1 {
			break
		}
		if tmx < tmz {
			cx += sx
			tmx += tdx
		} else {
			cz += sz
			tmz += tdz
		}
	}
	if var_ == nil {
		return nil
	}
	return &Hit{T: best, Seg: var_, X: x0 + dx*best, Z: z0 + dz*best}
}

// LOS: nothing that blocks sight between the points at height y.
func (c *Collision) LOS(x0, z0, x1, z1, y float64) bool {
	return c.Ray(x0, z0, x1, z1, BlockSight, nil, y) == nil
}
