package worldgen

import "math"

// Fast overlap areas: a convex polygon (a plot rectangle) against any polygon by Sutherland-Hodgman clipping, which gives the
// exact area of the overlap (the clipped ring may run back along the clip edges, which adds no area).

// IsConvex: the ring turns one way only.
func (r Ring) IsConvex() bool {
	n := len(r)
	if n < 3 {
		return false
	}
	sg := 0.0
	for i := range r {
		o := orient(r[i], r[(i+1)%n], r[(i+2)%n])
		if o == 0 {
			continue
		}
		if sg == 0 {
			sg = o
		} else if (o > 0) != (sg > 0) {
			return false
		}
	}
	return sg != 0
}

// clipConvex: the part of ring s inside the convex ring c (counter-clockwise or not).
func clipConvex(c Ring, s Ring) Ring {
	ccw := c.SignedArea() > 0
	out := append(Ring(nil), s...)
	n := len(c)
	for i := 0; i < n && len(out) > 0; i++ {
		a, b := c[i], c[(i+1)%n]
		side := func(p Pt) float64 {
			o := orient(a, b, p)
			if !ccw {
				o = -o
			}
			return o
		}
		in := out
		out = out[:0:0]
		for k := range in {
			p, q := in[k], in[(k+1)%len(in)]
			sp, sq := side(p), side(q)
			if sp >= 0 {
				out = append(out, p)
			}
			if (sp >= 0) != (sq >= 0) {
				t := sp / (sp - sq)
				out = append(out, Pt{p.X + (q.X-p.X)*t, p.Y + (q.Y-p.Y)*t})
			}
		}
	}
	return out
}

// ConvexInterArea: the area of convex ring c inside m.
func ConvexInterArea(c Ring, m MPoly) float64 {
	cb := c.Box()
	a := 0.0
	for _, p := range m {
		if len(p) == 0 || !p[0].Box().Intersects(cb) {
			continue
		}
		a += math.Abs(clipConvex(c, p[0]).SignedArea())
		for _, h := range p[1:] {
			if h.Box().Intersects(cb) {
				a -= math.Abs(clipConvex(c, h).SignedArea())
			}
		}
	}
	return math.Max(a, 0)
}

// InterArea: the area of a inside b; convex single rings go the fast way.
func InterArea(a, b MPoly) float64 {
	if !a.Box().Intersects(b.Box()) {
		return 0
	}
	if len(a) == 1 && len(a[0]) == 1 && a[0][0].IsConvex() {
		return ConvexInterArea(a[0][0], b)
	}
	if len(b) == 1 && len(b[0]) == 1 && b[0][0].IsConvex() {
		return ConvexInterArea(b[0][0], a)
	}
	return Intersection(a, b).Area()
}
