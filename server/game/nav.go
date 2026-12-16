package game

import "math"

// Paths inside a building over its 1.5 m cells on one floor (port of GameWorld.navPath in public/src/gworld.js). Walls block a cell
// edge when they cover most of it (door stubs do not, so doorways stay open; zombies thump closed doors on the way).

type navGrid struct {
	nx, nz int
	walk   []bool
	v, h   []bool // blocked edges: v[i + j*(nx+1)] on x = i, h[i + j*nx] on z = j
}

func (b *Building) toCell(x, z float64) (float64, float64) {
	dx, dz := x-b.Cx, z-b.Cz
	return (dx*b.Ux+dz*b.Uz)/1.5 + float64(b.Nx)/2, (-dx*b.Uz+dz*b.Ux)/1.5 + float64(b.Nz)/2
}
func (b *Building) fromCell(u, v float64) (float64, float64) {
	lx, lz := (u-float64(b.Nx)/2)*1.5, (v-float64(b.Nz)/2)*1.5
	return b.Cx + b.Ux*lx - b.Uz*lz, b.Cz + b.Uz*lx + b.Ux*lz
}

func (m *Map) navGrid(b *Building, y float64) *navGrid {
	key := int(math.Round(y * 4))
	if b.nav == nil {
		b.nav = map[int]*navGrid{}
	}
	if g := b.nav[key]; g != nil {
		return g
	}
	nx, nz, mid := b.Nx, b.Nz, y+1.0
	V, H := make([]float64, (nx+1)*nz), make([]float64, nx*(nz+1))
	for _, s := range b.Tile.segs {
		if s.Type != SegWall || s.Block&1 == 0 || s.Y0() > mid || s.Y1() < mid || !s.in {
			continue
		}
		if math.Max(s.X0(), s.X1()) < b.MinX-0.5 || math.Min(s.X0(), s.X1()) > b.MaxX+0.5 || math.Max(s.Z0(), s.Z1()) < b.MinZ-0.5 || math.Min(s.Z0(), s.Z1()) > b.MaxZ+0.5 {
			continue
		}
		u0, v0 := b.toCell(s.X0(), s.Z0())
		u1, v1 := b.toCell(s.X1(), s.Z1())
		if math.Abs(u0-u1) < 0.05 && math.Abs(u0-math.Round(u0)) < 0.12 {
			i := int(math.Round(u0))
			if i < 0 || i > nx {
				continue
			}
			a, c := math.Min(v0, v1), math.Max(v0, v1)
			for j := int(math.Max(0, math.Floor(a))); j < int(math.Min(float64(nz), math.Ceil(c))); j++ {
				V[i+j*(nx+1)] += math.Max(0, math.Min(c, float64(j+1))-math.Max(a, float64(j)))
			}
		} else if math.Abs(v0-v1) < 0.05 && math.Abs(v0-math.Round(v0)) < 0.12 {
			j := int(math.Round(v0))
			if j < 0 || j > nz {
				continue
			}
			a, c := math.Min(u0, u1), math.Max(u0, u1)
			for i := int(math.Max(0, math.Floor(a))); i < int(math.Min(float64(nx), math.Ceil(c))); i++ {
				H[i+j*nx] += math.Max(0, math.Min(c, float64(i+1))-math.Max(a, float64(i)))
			}
		}
	}
	g := &navGrid{nx: nx, nz: nz, walk: make([]bool, nx*nz), v: make([]bool, len(V)), h: make([]bool, len(H))}
	for k, c := range V {
		g.v[k] = c > 0.8
	}
	for k, c := range H {
		g.h[k] = c > 0.8
	}
	for j := 0; j < nz; j++ {
		for i := 0; i < nx; i++ {
			if !b.Mask[i+j*nx] {
				continue
			}
			x, z := b.fromCell(float64(i)+0.5, float64(j)+0.5)
			if h := m.top(x, z, y+0.3, stepUp); h > y-0.6 && h < y+0.6 {
				g.walk[i+j*nx] = true
			}
		}
	}
	b.nav[key] = g
	return g
}

// NavPath returns corner points to walk through (the last is the goal), or nil when the goal cannot be reached.
func (m *Map) NavPath(b *Building, y, x0, z0, x1, z1 float64) [][2]float64 {
	g := m.navGrid(b, y)
	nx, nz := g.nx, g.nz
	cellOf := func(x, z float64) int {
		u, v := b.toCell(x, z)
		i, j := int(math.Floor(u)), int(math.Floor(v))
		if u < 0 || v < 0 || i >= nx || j >= nz {
			return -1
		}
		return i + j*nx
	}
	s, e := cellOf(x0, z0), cellOf(x1, z1)
	if s < 0 || e < 0 {
		return nil
	}
	if s == e {
		return [][2]float64{{x1, z1}}
	}
	prev := make([]int32, nx*nz)
	for i := range prev {
		prev[i] = -1
	}
	prev[s] = int32(s)
	q := []int{s}
	for h := 0; h < len(q) && prev[e] < 0; h++ {
		c := q[h]
		i, j := c%nx, c/nx
		step := func(n int, open bool) {
			if open && prev[n] < 0 && (g.walk[n] || n == e) {
				prev[n] = int32(c)
				q = append(q, n)
			}
		}
		if i+1 < nx {
			step(c+1, !g.v[i+1+j*(nx+1)])
		}
		if i > 0 {
			step(c-1, !g.v[i+j*(nx+1)])
		}
		if j+1 < nz {
			step(c+nx, !g.h[i+(j+1)*nx])
		}
		if j > 0 {
			step(c-nx, !g.h[i+j*nx])
		}
	}
	if prev[e] < 0 {
		return nil
	}
	var cells []int
	for c := e; c != s; c = int(prev[c]) {
		cells = append(cells, c)
	}
	for i, j := 0, len(cells)-1; i < j; i, j = i+1, j-1 {
		cells[i], cells[j] = cells[j], cells[i]
	}
	cells = cells[:len(cells)-1]
	var pts [][2]float64
	last := s
	for k, c := range cells {
		n := e
		if k+1 < len(cells) {
			n = cells[k+1]
		}
		if n-c != c-last {
			x, z := b.fromCell(float64(c%nx)+0.5, float64(c/nx)+0.5)
			pts = append(pts, [2]float64{x, z})
		}
		last = c
	}
	return append(pts, [2]float64{x1, z1})
}
