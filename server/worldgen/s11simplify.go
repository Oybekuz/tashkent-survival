package worldgen

import "math"

// Topology preserving simplification of one polygon, as shapely's Polygon.simplify(tol) (GEOS TopologyPreservingSimplifier:
// TaggedLineStringSimplifier on every ring, shell first, with one index of the input segments and one of the output
// segments for all rings). Rings keep their direction and their start point unless the start point itself goes (then the
// ring starts at the last vertex kept before it).

type s11TSeg struct {
	a, b Pt
	line int // ring; -1 for output segments
	idx  int
	dead bool
}

// s11SegGrid: segments in a uniform grid of buckets.
type s11SegGrid struct {
	x0, y0, cell float64
	nx, ny       int
	cells        [][]int32
	segs         []s11TSeg
	mark         []int32
	stamp        int32
}

func newS11SegGrid(b Box, n int) *s11SegGrid {
	w, h := b.X1-b.X0, b.Y1-b.Y0
	cell := math.Max(math.Max(w, h)/math.Max(1, math.Sqrt(float64(n))), 1e-3)
	g := &s11SegGrid{x0: b.X0, y0: b.Y0, cell: cell, nx: int(w/cell) + 1, ny: int(h/cell) + 1}
	g.cells = make([][]int32, g.nx*g.ny)
	return g
}

func (g *s11SegGrid) span(x0, y0, x1, y1 float64) (int, int, int, int) {
	c := func(v, o float64, n int) int {
		i := int(math.Floor((v - o) / g.cell))
		return max(0, min(n-1, i))
	}
	return c(x0, g.x0, g.nx), c(y0, g.y0, g.ny), c(x1, g.x0, g.nx), c(y1, g.y0, g.ny)
}

func (g *s11SegGrid) add(s s11TSeg) int {
	id := int32(len(g.segs))
	g.segs = append(g.segs, s)
	g.mark = append(g.mark, 0)
	i0, j0, i1, j1 := g.span(math.Min(s.a.X, s.b.X), math.Min(s.a.Y, s.b.Y), math.Max(s.a.X, s.b.X), math.Max(s.a.Y, s.b.Y))
	for j := j0; j <= j1; j++ {
		for i := i0; i <= i1; i++ {
			g.cells[j*g.nx+i] = append(g.cells[j*g.nx+i], id)
		}
	}
	return int(id)
}

// any: whether f holds for a live segment whose box meets the segment ab's box.
func (g *s11SegGrid) any(a, b Pt, f func(s *s11TSeg) bool) bool {
	g.stamp++
	i0, j0, i1, j1 := g.span(math.Min(a.X, b.X), math.Min(a.Y, b.Y), math.Max(a.X, b.X), math.Max(a.Y, b.Y))
	for j := j0; j <= j1; j++ {
		for i := i0; i <= i1; i++ {
			for _, id := range g.cells[j*g.nx+i] {
				if g.mark[id] == g.stamp {
					continue
				}
				g.mark[id] = g.stamp
				s := &g.segs[id]
				if s.dead || !s11BoxesMeet(s.a, s.b, a, b) {
					continue
				}
				if f(s) {
					return true
				}
			}
		}
	}
	return false
}

// s11BadInter: the two segments are equal, or meet somewhere other than at an end point of both (GEOS: equalsTopo or
// LineIntersector.isInteriorIntersection).
func s11BadInter(p1, p2, q1, q2 Pt) bool {
	if (p1 == q1 && p2 == q2) || (p1 == q2 && p2 == q1) {
		return true
	}
	pq1, pq2 := s11Orient(p1, p2, q1), s11Orient(p1, p2, q2)
	if (pq1 > 0 && pq2 > 0) || (pq1 < 0 && pq2 < 0) {
		return false
	}
	qp1, qp2 := s11Orient(q1, q2, p1), s11Orient(q1, q2, p2)
	if (qp1 > 0 && qp2 > 0) || (qp1 < 0 && qp2 < 0) {
		return false
	}
	endOfBoth := func(c Pt) bool { return (c == p1 || c == p2) && (c == q1 || c == q2) }
	if pq1 == 0 && pq2 == 0 && qp1 == 0 && qp2 == 0 { // collinear: the overlap's ends
		n := 0
		for _, c := range []Pt{q1, q2, p1, p2} {
			if onSeg(p1, p2, c) && onSeg(q1, q2, c) {
				n++
				if !endOfBoth(c) {
					return true
				}
			}
		}
		return false
	}
	if pq1 == 0 || pq2 == 0 || qp1 == 0 || qp2 == 0 {
		var c Pt
		switch {
		case p1 == q1 || p1 == q2:
			c = p1
		case p2 == q1 || p2 == q2:
			c = p2
		case pq1 == 0:
			c = q1
		case pq2 == 0:
			c = q2
		case qp1 == 0:
			c = p1
		default:
			c = p2
		}
		return !endOfBoth(c)
	}
	return true // proper crossing
}

// s11Crossings: GEOS RayCrossingCounter for one segment (a ray from p towards +x); on the segment counts nothing.
func s11Crossings(p, p1, p2 Pt) int {
	if p1.X < p.X && p2.X < p.X {
		return 0
	}
	if p == p2 {
		return 0
	}
	if p1.Y == p.Y && p2.Y == p.Y {
		return 0
	}
	if (p1.Y > p.Y && p2.Y <= p.Y) || (p2.Y > p.Y && p1.Y <= p.Y) {
		o := s11Orient(p1, p2, p)
		if o == 0 {
			return 0
		}
		if p2.Y < p1.Y {
			o = -o
		}
		if o == 1 {
			return 1
		}
	}
	return 0
}

type s11TLine struct {
	pts []Pt  // closed
	ids []int // input segment ids
	res []Seg
}

func (l *s11TLine) resSize() int {
	if len(l.res) == 0 {
		return 0
	}
	return len(l.res) + 1
}

type s11TPS struct {
	tol   float64
	lines []*s11TLine
	in    *s11SegGrid
	out   *s11SegGrid
}

const s11RingMin = 4

// s11SimplifyPoly: the polygon's rings simplified (open rings; a ring keeps at least three points).
func s11SimplifyPoly(p Poly, tol float64) Poly { return Poly(s11SimplifyRings([]Ring(p), tol)) }

// s11SimplifyRings: rings simplified together (the rings of a polygon, or of all polygons of a multipolygon in order).
func s11SimplifyRings(p []Ring, tol float64) []Ring {
	s := &s11TPS{tol: tol}
	n := 0
	for _, r := range p {
		n += len(r) + 1
	}
	b := Poly(p).Box()
	s.in, s.out = newS11SegGrid(b, n), newS11SegGrid(b, n)
	for k, r := range p {
		l := &s11TLine{pts: s11Closed(r)}
		for i := 0; i+1 < len(l.pts); i++ {
			l.ids = append(l.ids, s.in.add(s11TSeg{a: l.pts[i], b: l.pts[i+1], line: k, idx: i}))
		}
		s.lines = append(s.lines, l)
	}
	out := make([]Ring, 0, len(p))
	for k, l := range s.lines {
		if len(l.pts) < s11RingMin {
			out = append(out, append(Ring(nil), p[k]...))
			continue
		}
		s.section(k, 0, len(l.pts)-1, 0)
		s.ringEnd(k)
		r := make(Ring, len(l.res))
		for i, sg := range l.res {
			r[i] = sg.A
		}
		out = append(out, r)
	}
	return out
}

func (s *s11TPS) section(k, i, j, depth int) {
	l := s.lines[k]
	depth++
	if i+1 == j {
		l.res = append(l.res, Seg{l.pts[i], l.pts[j]})
		return
	}
	valid := true
	if l.resSize() < s11RingMin && depth+1 < s11RingMin {
		valid = false
	}
	far, fd := i, -1.0
	for m := i + 1; m < j; m++ {
		if d := SegDist(l.pts[m], l.pts[i], l.pts[j]); d > fd {
			far, fd = m, d
		}
	}
	if fd > s.tol {
		valid = false
	}
	if valid {
		valid = s.topoValid(k, i, j, l.pts[i], l.pts[j])
	}
	if valid {
		for m := i; m < j; m++ {
			s.in.segs[l.ids[m]].dead = true
		}
		s.out.add(s11TSeg{a: l.pts[i], b: l.pts[j], line: -1})
		l.res = append(l.res, Seg{l.pts[i], l.pts[j]})
		return
	}
	s.section(k, i, far, depth)
	s.section(k, far, j, depth)
}

func (s *s11TPS) outHit(a, b Pt) bool {
	return s.out.any(a, b, func(q *s11TSeg) bool { return s11BadInter(q.a, q.b, a, b) })
}

func (s *s11TPS) topoValid(k, i, j int, a, b Pt) bool {
	if s.outHit(a, b) {
		return false
	}
	if s.in.any(a, b, func(q *s11TSeg) bool {
		if !s11BadInter(q.a, q.b, a, b) {
			return false
		}
		return !(q.line == k && q.idx >= i && q.idx < j)
	}) {
		return false
	}
	l := s.lines[k]
	env := PtsBox(l.pts[i : j+1])
	return !s.jump(k, env, func(p Pt) int {
		c := 0
		for m := i; m < j; m++ {
			c += s11Crossings(p, l.pts[m], l.pts[m+1])
		}
		return c
	}, a, b)
}

// jump: flattening would move another ring's component point to the other side of this ring.
func (s *s11TPS) jump(k int, env Box, section func(p Pt) int, a, b Pt) bool {
	for c, o := range s.lines {
		if c == k || len(o.pts) < 2 {
			continue
		}
		p := o.pts[1]
		if !env.Contains(p) {
			continue
		}
		if section(p)%2 != s11Crossings(p, a, b)%2 {
			return true
		}
	}
	return false
}

func (s *s11TPS) ringEnd(k int) {
	l := s.lines[k]
	if l.resSize() <= s11RingMin {
		return
	}
	first, last := l.res[0], l.res[len(l.res)-1]
	a, b := last.A, first.B
	if SegDist(first.A, a, b) > s.tol {
		return
	}
	if s11Orient(a, b, first.A) != 0 {
		if s.outHit(a, b) || s.in.any(a, b, func(q *s11TSeg) bool { return s11BadInter(q.a, q.b, a, b) }) {
			return
		}
		env := PtsBox([]Pt{first.A, first.B, last.A, last.B})
		if s.jump(k, env, func(p Pt) int {
			return s11Crossings(p, first.A, first.B) + s11Crossings(p, last.A, last.B)
		}, a, b) {
			return
		}
	}
	l.res[0].A = last.A
	l.res = l.res[:len(l.res)-1]
}
