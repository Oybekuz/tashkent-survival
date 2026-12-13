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

// Seg is a capsule segment with a vertical range [Y0, Y1].
type Seg struct {
	X0, Z0, X1, Z1, Y0, Y1 float64
	R                      float64
	Pid                    string // wall piece id ('' = not a piece)
	Tile                   *Tile
	Owner                  any
	Ref                    int32
	q                      uint32
	Type, Block            uint8
	in                     bool // in the collision grid (its cells follow from its ends, which never change)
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
	pad := s.R + 0.05
	cx0, cx1 = int(math.Floor((math.Min(s.X0, s.X1)-pad)/cellSize)), int(math.Floor((math.Max(s.X0, s.X1)+pad)/cellSize))
	cz0, cz1 = int(math.Floor((math.Min(s.Z0, s.Z1)-pad)/cellSize)), int(math.Floor((math.Max(s.Z0, s.Z1)+pad)/cellSize))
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
				if s.Block&1 == 0 || (ignore != nil && (s == ignore || s.Owner == ignore)) || s.Y1 <= ylo || s.Y0 >= yhi {
					continue
				}
				ex, ez := s.X1-s.X0, s.Z1-s.Z0
				l2 := ex*ex + ez*ez
				t := 0.0
				if l2 > 0 {
					t = ((nx-s.X0)*ex + (nz-s.Z0)*ez) / l2
				}
				t = math.Max(0, math.Min(1, t))
				ox, oz := nx-(s.X0+ex*t), nz-(s.Z0+ez*t)
				d, rr := math.Hypot(ox, oz), r+s.R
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
		if s.Block&1 == 0 || s.Y1 <= ylo || s.Y0 >= yhi {
			continue
		}
		ex, ez := s.X1-s.X0, s.Z1-s.Z0
		l2 := ex*ex + ez*ez
		t := 0.0
		if l2 > 0 {
			t = ((x-s.X0)*ex + (z-s.Z0)*ez) / l2
		}
		t = math.Max(0, math.Min(1, t))
		if math.Hypot(x-s.X0-ex*t, z-s.Z0-ez*t) < r+s.R {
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
			if int(s.Block)&mask == 0 || (ignore != nil && (s == ignore || s.Owner == ignore)) || (!math.IsNaN(y) && (y < s.Y0 || y > s.Y1)) {
				continue
			}
			t := -1.0
			if s.Type == SegRound || (s.X0 == s.X1 && s.Z0 == s.Z1) {
				t = circleT(x0, z0, dx, dz, s.X0, s.Z0, s.R)
			} else {
				rx, rz := s.X1-s.X0, s.Z1-s.Z0
				den := dx*rz - dz*rx
				if math.Abs(den) > 1e-9 {
					u := ((s.X0-x0)*dz - (s.Z0-z0)*dx) / den
					tt := ((s.X0-x0)*rz - (s.Z0-z0)*rx) / den
					pad := 0.02
					if s.R > 0.3 {
						l := math.Hypot(rx, rz)
						if l == 0 {
							l = 1
						}
						pad = s.R / l
					}
					if u >= -pad && u <= 1+pad {
						t = tt
					}
				}
				if t < 0 && s.R > 0.3 {
					for _, p := range [2][2]float64{{s.X0, s.Z0}, {s.X1, s.Z1}} {
						if tc := circleT(x0, z0, dx, dz, p[0], p[1], s.R); tc >= 0 && (t < 0 || tc < t) {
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
