package worldgen

import "math"

// Shape: a polygon set prepared for many overlap questions against small convex rectangles: large polygons (streets,
// canals) are cut into pieces of at most ~64 corners (or 16 m), each with its box, so a question only looks at the pieces
// near it. The pieces partition the shape.
type Shape struct {
	M     MPoly
	B     Box
	parts []shapePart
}

type shapePart struct {
	p  Poly
	b  Box
	hb []Box // hole boxes
}

func polyVerts(p Poly) int {
	n := 0
	for _, r := range p {
		n += len(r)
	}
	return n
}

func NewShape(m MPoly) *Shape {
	s := &Shape{M: m, B: m.Box()}
	for _, p := range m {
		s.split(p, p.Box())
	}
	return s
}

func (s *Shape) split(p Poly, b Box) {
	if polyVerts(p) <= 64 || math.Max(b.X1-b.X0, b.Y1-b.Y0) < 16 {
		sp := shapePart{p: p, b: b}
		for _, h := range p[1:] {
			sp.hb = append(sp.hb, h.Box())
		}
		s.parts = append(s.parts, sp)
		return
	}
	var halves [2]Box
	if b.X1-b.X0 >= b.Y1-b.Y0 {
		mx := (b.X0 + b.X1) / 2
		halves = [2]Box{{b.X0 - 1, b.Y0 - 1, mx, b.Y1 + 1}, {mx, b.Y0 - 1, b.X1 + 1, b.Y1 + 1}}
	} else {
		my := (b.Y0 + b.Y1) / 2
		halves = [2]Box{{b.X0 - 1, b.Y0 - 1, b.X1 + 1, my}, {b.X0 - 1, my, b.X1 + 1, b.Y1 + 1}}
	}
	for _, hb := range halves {
		for _, q := range Intersection(MPoly{p}, mp(hb.Ring())) {
			s.split(q, q.Box())
		}
	}
}

func (s *Shape) Box() Box { return s.B }

// ConvexArea: the area of the convex ring c inside the shape.
func (s *Shape) ConvexArea(c Ring) float64 {
	cb := c.Box()
	if !cb.Intersects(s.B) {
		return 0
	}
	a := 0.0
	for i := range s.parts {
		sp := &s.parts[i]
		if !sp.b.Intersects(cb) {
			continue
		}
		a += math.Abs(clipConvex(c, sp.p[0]).SignedArea())
		for k, h := range sp.p[1:] {
			if sp.hb[k].Intersects(cb) {
				a -= math.Abs(clipConvex(c, h).SignedArea())
			}
		}
	}
	return math.Max(a, 0)
}

// Near: the pieces whose boxes meet b.
func (s *Shape) Near(b Box) MPoly {
	var m MPoly
	for i := range s.parts {
		if s.parts[i].b.Intersects(b) {
			m = append(m, s.parts[i].p)
		}
	}
	return m
}

// Area of a inside the shape (a convex single ring goes the fast way).
func (s *Shape) InterArea(a MPoly) float64 {
	if len(a) == 1 && len(a[0]) == 1 && a[0][0].IsConvex() {
		return s.ConvexArea(a[0][0])
	}
	near := s.Near(a.Box())
	if len(near) == 0 {
		return 0
	}
	return Intersection(a, near).Area()
}

// Clip: the part of the convex ring c inside the shape, as polygons.
func (s *Shape) Clip(c Ring) MPoly {
	near := s.Near(c.Box())
	if len(near) == 0 {
		return nil
	}
	return Intersection(mp(c), near)
}

// RingLenInside: the length of the outline of ring r that runs inside the shape.
func (s *Shape) RingLenInside(r Ring) float64 {
	rb := r.Box()
	L := 0.0
	n := len(r)
	for i := 0; i < n; i++ {
		a, b := r[i], r[(i+1)%n]
		sb := Box{math.Min(a.X, b.X), math.Min(a.Y, b.Y), math.Max(a.X, b.X), math.Max(a.Y, b.Y)}
		for k := range s.parts {
			sp := &s.parts[k]
			if !sp.b.Intersects(rb) || !sp.b.Intersects(sb) {
				continue
			}
			L += segLenInside(a, b, sp.p)
		}
	}
	return L
}

// segLenInside: the length of segment a-b inside polygon p.
func segLenInside(a, b Pt, p Poly) float64 {
	ts := []float64{0, 1}
	dx, dy := b.X-a.X, b.Y-a.Y
	for _, r := range p {
		ringEdges(r, func(c, d Pt) {
			ex, ey := d.X-c.X, d.Y-c.Y
			den := dx*ey - dy*ex
			if den == 0 {
				return
			}
			t := ((c.X-a.X)*ey - (c.Y-a.Y)*ex) / den
			u := ((c.X-a.X)*dy - (c.Y-a.Y)*dx) / den
			if t > 0 && t < 1 && u >= 0 && u <= 1 {
				ts = append(ts, t)
			}
		})
	}
	sortFloats(ts)
	l := math.Hypot(dx, dy)
	L := 0.0
	for i := 0; i+1 < len(ts); i++ {
		if ts[i+1] <= ts[i] {
			continue
		}
		m := (ts[i] + ts[i+1]) / 2
		if p.Contains(Pt{a.X + dx*m, a.Y + dy*m}) {
			L += (ts[i+1] - ts[i]) * l
		}
	}
	return L
}
