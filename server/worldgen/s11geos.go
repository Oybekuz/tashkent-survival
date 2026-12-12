package worldgen

import (
	"math"

	clipper "github.com/ctessum/go.clipper"
)

// Buffers and simplification as shapely (GEOS 3.14) makes them, for the aprons (s11) and the overview (s10), whose output
// keeps the vertices of these shapes (rounded to decimetres or metres):
//   - buffers: GEOS's raw offset curves vertex for vertex (OffsetCurveBuilder / OffsetSegmentGenerator: round joins and caps
//     divide each turn into equal steps of at most 90° / quadSegs, inside turns meet at the offset lines' crossing, input
//     vertices in shallow concavities dropped first), then the area where the curves wind positively (Clipper's union with
//     the positive fill rule; GEOS labels the curves' sides and keeps depth > 0, which is the same area);
//   - topology preserving simplification: GEOS's TaggedLineStringSimplifier on the rings of one polygon (rings never shrink
//     below a triangle, a flattened section may not cross or touch another segment nor jump over another ring, and a
//     ring's start point may go last, the ring then starting at the vertex before it).

const (
	s11SnapFactor   = 1e-6 // OffsetSegmentGenerator: points closer than d * this to the last one are not added
	s11SepFactor    = 1e-3 // offset ends closer than d * this make one corner point
	s11SimplifyFac  = 0.01 // BufferInputLineSimplifier tolerance: d * this
	s11MaxInvRing   = 9    // rings with fewer points may give an inverted curve (dropped)
	s11InvCurveFac  = 4
	s11NearnessFac  = 0.99
	s11MaxClosingFc = 80
)

// s11Orient: -1 clockwise, 0 collinear, 1 counter-clockwise (x right, y up).
func s11Orient(a, b, c Pt) int {
	o := orient(a, b, c)
	if o > 0 {
		return 1
	} else if o < 0 {
		return -1
	}
	return 0
}

func s11Dist(a, b Pt) float64 { return math.Hypot(a.X-b.X, a.Y-b.Y) }

// ------------------------------------------------------------------------------------------------ offset segment generator
type s11Gen struct {
	d, quant, minDist, closeFac float64
	mitre                       bool
	pts                         []Pt
	s0, s1, s2                  Pt
	o0a, o0b, o1a, o1b          Pt
	side                        float64 // +1 left, -1 right
}

func s11NewGen(d float64, quadSegs int, mitre bool) *s11Gen {
	if quadSegs <= 0 {
		quadSegs = QuadSegs
	}
	g := &s11Gen{d: d, quant: math.Pi / 2 / float64(quadSegs), minDist: d * s11SnapFactor, mitre: mitre, closeFac: 1}
	if quadSegs >= 8 && !mitre {
		g.closeFac = s11MaxClosingFc
	}
	return g
}

func (g *s11Gen) add(p Pt) {
	if n := len(g.pts); n > 0 && s11Dist(p, g.pts[n-1]) < g.minDist {
		return
	}
	g.pts = append(g.pts, p)
}

func (g *s11Gen) closeRing() {
	if n := len(g.pts); n > 0 && g.pts[0] != g.pts[n-1] {
		g.pts = append(g.pts, g.pts[0])
	}
}

func (g *s11Gen) offset(a, b Pt, side float64) (Pt, Pt) {
	dx, dy := b.X-a.X, b.Y-a.Y
	l := math.Sqrt(dx*dx + dy*dy)
	ux, uy := side*g.d*dx/l, side*g.d*dy/l
	return Pt{a.X - uy, a.Y + ux}, Pt{b.X - uy, b.Y + ux}
}

func (g *s11Gen) init(a, b Pt, side float64) {
	g.s1, g.s2, g.side = a, b, side
	g.o1a, g.o1b = g.offset(a, b, side)
}

func (g *s11Gen) next(p Pt, addStart bool) {
	g.s0, g.s1, g.s2 = g.s1, g.s2, p
	g.o0a, g.o0b = g.offset(g.s0, g.s1, g.side)
	g.o1a, g.o1b = g.offset(g.s1, g.s2, g.side)
	if g.s1 == g.s2 {
		return
	}
	o := s11Orient(g.s0, g.s1, g.s2)
	outside := (o == -1 && g.side > 0) || (o == 1 && g.side < 0)
	switch {
	case o == 0:
		// collinear: nothing unless the line turns back on itself (then a half circle round the end)
		if (g.s1.X-g.s0.X)*(g.s2.X-g.s1.X)+(g.s1.Y-g.s0.Y)*(g.s2.Y-g.s1.Y) < 0 {
			if g.mitre {
				if addStart {
					g.add(g.o0b)
				}
				g.add(g.o1a)
			} else {
				g.cornerFillet(g.s1, g.o0b, g.o1a, -1, g.d)
			}
		}
	case outside:
		if s11Dist(g.o0b, g.o1a) < g.d*s11SepFactor {
			g.add(g.o0b)
			return
		}
		if g.mitre {
			g.mitreJoin()
			return
		}
		if addStart {
			g.add(g.o0b)
		}
		g.cornerFillet(g.s1, g.o0b, g.o1a, o, g.d)
		g.add(g.o1a)
	default: // inside turn: the offset segments' crossing
		if ip, ok := s11SegInter(g.o0a, g.o0b, g.o1a, g.o1b); ok {
			g.add(ip)
			return
		}
		g.add(g.o0b)
		if s11Dist(g.o0b, g.o1a) >= g.d*s11SepFactor {
			f := g.closeFac
			g.add(Pt{(f*g.o0b.X + g.s1.X) / (f + 1), (f*g.o0b.Y + g.s1.Y) / (f + 1)})
			g.add(Pt{(f*g.o1a.X + g.s1.X) / (f + 1), (f*g.o1a.Y + g.s1.Y) / (f + 1)})
			g.add(g.o1a)
		}
	}
}

func (g *s11Gen) mitreJoin() {
	lim := 5.0 * g.d
	if ip, ok := s11LineInter(g.o0a, g.o0b, g.o1a, g.o1b); ok && s11Dist(ip, g.s1) <= lim {
		g.add(ip)
		return
	}
	g.add(g.o0b) // bevel (the limited mitre is not needed by the shapes buffered here)
	g.add(g.o1a)
}

func (g *s11Gen) cornerFillet(p, p0, p1 Pt, dir int, r float64) {
	a0 := math.Atan2(p0.Y-p.Y, p0.X-p.X)
	a1 := math.Atan2(p1.Y-p.Y, p1.X-p.X)
	if dir == -1 {
		if a0 <= a1 {
			a0 += 2 * math.Pi
		}
	} else if a0 >= a1 {
		a0 -= 2 * math.Pi
	}
	g.add(p0)
	g.fillet(p, a0, a1, dir, r)
	g.add(p1)
}

func (g *s11Gen) fillet(p Pt, a0, a1 float64, dir int, r float64) {
	total := math.Abs(a0 - a1)
	n := int(total/g.quant + 0.5)
	if n < 1 {
		return
	}
	inc := total / float64(n)
	for i := 0; i < n; i++ {
		a := a0 + float64(dir*i)*inc
		g.add(Pt{p.X + r*math.Cos(a), p.Y + r*math.Sin(a)})
	}
}

func (g *s11Gen) last() { g.add(g.o1b) }

func (g *s11Gen) cap(p0, p1 Pt) {
	_, lb := g.offset(p0, p1, 1)
	_, rb := g.offset(p0, p1, -1)
	a := math.Atan2(p1.Y-p0.Y, p1.X-p0.X)
	g.add(lb)
	g.fillet(p1, a+math.Pi/2, a-math.Pi/2, -1, g.d)
	g.add(rb)
}

func (g *s11Gen) circle(p Pt) {
	g.add(Pt{p.X + g.d, p.Y})
	g.fillet(p, 0, 2*math.Pi, -1, g.d)
	g.closeRing()
}

// s11SegInter: where two segments meet (GEOS LineIntersector: a touching end point, else the crossing).
func s11SegInter(p1, p2, q1, q2 Pt) (Pt, bool) {
	if !s11BoxesMeet(p1, p2, q1, q2) {
		return Pt{}, false
	}
	pq1, pq2 := s11Orient(p1, p2, q1), s11Orient(p1, p2, q2)
	if (pq1 > 0 && pq2 > 0) || (pq1 < 0 && pq2 < 0) {
		return Pt{}, false
	}
	qp1, qp2 := s11Orient(q1, q2, p1), s11Orient(q1, q2, p2)
	if (qp1 > 0 && qp2 > 0) || (qp1 < 0 && qp2 < 0) {
		return Pt{}, false
	}
	if pq1 == 0 && pq2 == 0 && qp1 == 0 && qp2 == 0 { // collinear
		for _, c := range []Pt{q1, q2, p1, p2} {
			if onSeg(p1, p2, c) && onSeg(q1, q2, c) {
				return c, true
			}
		}
		return Pt{}, false
	}
	if pq1 == 0 || pq2 == 0 || qp1 == 0 || qp2 == 0 {
		switch {
		case p1 == q1 || p1 == q2:
			return p1, true
		case p2 == q1 || p2 == q2:
			return p2, true
		case pq1 == 0:
			return q1, true
		case pq2 == 0:
			return q2, true
		case qp1 == 0:
			return p1, true
		}
		return p2, true
	}
	ip, _ := s11LineInter(p1, p2, q1, q2)
	return ip, true
}

func s11BoxesMeet(p1, p2, q1, q2 Pt) bool {
	return math.Max(p1.X, p2.X) >= math.Min(q1.X, q2.X) && math.Max(q1.X, q2.X) >= math.Min(p1.X, p2.X) &&
		math.Max(p1.Y, p2.Y) >= math.Min(q1.Y, q2.Y) && math.Max(q1.Y, q2.Y) >= math.Min(p1.Y, p2.Y)
}

// s11LineInter: the crossing of the two lines (GEOS Intersection::intersection: homogeneous coordinates about the middle of
// the overlap of the segments' boxes); false when parallel.
func s11LineInter(p1, p2, q1, q2 Pt) (Pt, bool) {
	minX0, maxX0 := math.Min(p1.X, p2.X), math.Max(p1.X, p2.X)
	minY0, maxY0 := math.Min(p1.Y, p2.Y), math.Max(p1.Y, p2.Y)
	minX1, maxX1 := math.Min(q1.X, q2.X), math.Max(q1.X, q2.X)
	minY1, maxY1 := math.Min(q1.Y, q2.Y), math.Max(q1.Y, q2.Y)
	midx := (math.Max(minX0, minX1) + math.Min(maxX0, maxX1)) / 2
	midy := (math.Max(minY0, minY1) + math.Min(maxY0, maxY1)) / 2
	p1x, p1y, p2x, p2y := p1.X-midx, p1.Y-midy, p2.X-midx, p2.Y-midy
	q1x, q1y, q2x, q2y := q1.X-midx, q1.Y-midy, q2.X-midx, q2.Y-midy
	px, py, pw := p1y-p2y, p2x-p1x, p1x*p2y-p2x*p1y
	qx, qy, qw := q1y-q2y, q2x-q1x, q1x*q2y-q2x*q1y
	x, y, w := py*qw-qy*pw, qx*pw-px*qw, px*qy-qx*py
	xi, yi := x/w, y/w
	if math.IsNaN(xi) || math.IsInf(xi, 0) || math.IsNaN(yi) || math.IsInf(yi, 0) {
		return Pt{}, false
	}
	return Pt{xi + midx, yi + midy}, true
}

// ------------------------------------------------------------------------------------------------ buffer input simplifier
// s11InputSimplify: GEOS BufferInputLineSimplifier: vertices in shallow concavities on the offset side go (tol > 0: the
// counter-clockwise side, tol < 0: the clockwise side).
func s11InputSimplify(in []Pt, tol float64) []Pt {
	dt := math.Abs(tol)
	want := 1
	if tol < 0 {
		want = -1
	}
	del := make([]bool, len(in))
	nextOf := func(i int) int {
		j := i + 1
		for j < len(in) && del[j] {
			j++
		}
		return j
	}
	shallow := func(p0, p1, p2 Pt) bool { return SegDist(p1, p0, p2) < dt }
	for {
		changed := false
		i := 1
		mid := nextOf(i)
		last := nextOf(mid)
		for last < len(in) {
			p0, p1, p2 := in[i], in[mid], in[last]
			ok := s11Orient(p0, p1, p2) == want && shallow(p0, p1, p2)
			if ok {
				inc := (last - i) / 10
				if inc <= 0 {
					inc = 1
				}
				for k := i; k < last; k += inc {
					if !shallow(p0, p1, in[k]) {
						ok = false
						break
					}
				}
			}
			if ok {
				del[mid] = true
				changed = true
				i = last
			} else {
				i = mid
			}
			mid = nextOf(i)
			last = nextOf(mid)
		}
		if !changed {
			break
		}
	}
	out := make([]Pt, 0, len(in))
	for i, p := range in {
		if !del[i] {
			out = append(out, p)
		}
	}
	return out
}

// ------------------------------------------------------------------------------------------------ curves
// s11Clean: without consecutive repeated points.
func s11Clean(ps []Pt) []Pt {
	out := make([]Pt, 0, len(ps))
	for _, p := range ps {
		if len(out) == 0 || out[len(out)-1] != p {
			out = append(out, p)
		}
	}
	return out
}

func s11Closed(r []Pt) []Pt {
	if len(r) > 0 && r[0] != r[len(r)-1] {
		return append(append(make([]Pt, 0, len(r)+1), r...), r[0])
	}
	return r
}

// s11Bufr: the raw curves of one buffer, each turned so the buffered area lies on its left.
type s11Bufr struct {
	d        float64
	quadSegs int
	mitre    bool
	paths    clipper.Paths
	curves   MPoly
	snap     *s11Snap
}

func (b *s11Bufr) addCurve(c []Pt, interiorLeft bool) {
	if len(c) < 2 {
		return
	}
	if b.snap == nil {
		b.snap = newS11Snap()
	}
	b.snap.addRing(c, true)
	if len(c) > 1 && c[0] == c[len(c)-1] {
		b.curves = append(b.curves, Poly{Ring(c[:len(c)-1])})
	} else {
		b.curves = append(b.curves, Poly{Ring(c)})
	}
	p := toPath(c)
	if len(p) > 1 && *p[0] == *p[len(p)-1] {
		p = p[:len(p)-1]
	}
	if !interiorLeft {
		for i, j := 0, len(p)-1; i < j; i, j = i+1, j-1 {
			p[i], p[j] = p[j], p[i]
		}
	}
	b.paths = append(b.paths, p)
}

func (b *s11Bufr) lineCurve(pts []Pt) []Pt {
	g := s11NewGen(b.d, b.quadSegs, b.mitre)
	if len(pts) <= 1 {
		g.circle(pts[0])
		return g.pts
	}
	tol := b.d * s11SimplifyFac
	s1 := s11InputSimplify(pts, tol)
	n1 := len(s1) - 1
	g.init(s1[0], s1[1], 1)
	for i := 2; i <= n1; i++ {
		g.next(s1[i], true)
	}
	g.last()
	g.cap(s1[n1-1], s1[n1])
	s2 := s11InputSimplify(pts, -tol)
	n2 := len(s2) - 1
	g.init(s2[n2], s2[n2-1], 1)
	for i := n2 - 1; i > 0; i-- {
		g.next(s2[i-1], true)
	}
	g.last()
	g.cap(s2[1], s2[0])
	g.closeRing()
	return g.pts
}

func (b *s11Bufr) ringCurve(pts []Pt, side float64) []Pt {
	if len(pts) <= 2 {
		return b.lineCurve(pts)
	}
	if b.d == 0 {
		return append([]Pt(nil), pts...)
	}
	tol := b.d * s11SimplifyFac
	if side < 0 {
		tol = -tol
	}
	s := s11InputSimplify(pts, tol)
	n := len(s) - 1
	g := s11NewGen(b.d, b.quadSegs, b.mitre)
	g.init(s[n-1], s[0], side)
	for i := 1; i <= n; i++ {
		g.next(s[i], i != 1)
	}
	g.closeRing()
	return g.pts
}

// addRingSide: shell (interior on the right of a clockwise ring) or hole.
func (b *s11Bufr) addRingSide(pts []Pt, side float64, hole bool) {
	if b.d == 0 && len(pts) < 4 {
		return
	}
	leftInterior := hole // clockwise shell: the left of the curve is outside; clockwise hole: inside
	if len(pts) >= 4 && Ring(pts[:len(pts)-1]).SignedArea() > 0 {
		leftInterior = !leftInterior
		side = -side
	}
	c := b.ringCurve(pts, side)
	if b.ringInverted(pts, c) {
		return
	}
	b.addCurve(c, leftInterior)
}

func (b *s11Bufr) ringInverted(in, c []Pt) bool {
	if b.d == 0 || len(in) <= 3 || len(in) >= s11MaxInvRing || len(c) > s11InvCurveFac*len(in) {
		return false
	}
	tol := s11NearnessFac * b.d
	dist := func(p Pt) float64 { return Line(in).DistPt(p) }
	for i := 0; i+1 < len(c); i++ {
		if dist(c[i]) > tol || dist(Pt{(c[i].X + c[i+1].X) / 2, (c[i].Y + c[i+1].Y) / 2}) > tol {
			return false
		}
	}
	return true
}

func (b *s11Bufr) addPoly(p Poly) {
	if len(p) == 0 {
		return
	}
	shell := s11Clean(s11Closed(p[0]))
	if b.d <= 0 && len(shell) < 3 {
		return
	}
	b.addRingSide(shell, 1, false)
	for _, h := range p[1:] {
		hc := s11Clean(s11Closed(h))
		if b.d > 0 && s11Eroded(hc, -b.d) {
			continue
		}
		b.addRingSide(hc, -1, true)
	}
}

func (b *s11Bufr) addLine(l Line) {
	if b.d <= 0 || len(l) == 0 {
		return
	}
	c := s11Clean(l)
	if len(c) >= 4 && c[0] == c[len(c)-1] { // a closed line: both sides of the ring, no caps
		b.addRingSide(c, 1, false)
		b.addRingSide(c, -1, true)
		return
	}
	b.addCurve(b.lineCurve(c), false)
}

func (b *s11Bufr) addPt(p Pt) {
	if b.d <= 0 {
		return
	}
	b.addCurve(b.lineCurve([]Pt{p}), false)
}

// result: the area the curves wind round positively.
func (b *s11Bufr) result() MPoly {
	if len(b.paths) == 0 {
		return nil
	}
	c := clipper.NewClipper(clipper.IoNone)
	c.AddPaths(b.paths, clipper.PtSubject, true)
	sol, ok := c.Execute1(clipper.CtUnion, clipper.PftPositive, clipper.PftPositive)
	if !ok {
		return nil
	}
	return s11Expand(b.snap.fix(pathsMPoly(sol)), b.curves)
}

// s11Snap: the input of a Clipper operation in floats, to put the output vertices back off Clipper's grid: input vertices
// where they were (a vertex on a half decimetre, as circles have them, then rounds the way GEOS rounds it), crossings
// computed again from the two input segments that make them, as GEOS computes them.
type s11Snap struct {
	pts  map[[2]int64]Pt
	segs []Seg
}

func s11Key(p Pt) [2]int64 {
	return [2]int64{int64(math.Round(p.X * Scale)), int64(math.Round(p.Y * Scale))}
}

func newS11Snap() *s11Snap { return &s11Snap{pts: map[[2]int64]Pt{}} }

// addRing: a ring (closed: the last point joins the first) or an open line.
func (s *s11Snap) addRing(ps []Pt, closed bool) {
	for i, p := range ps {
		k := s11Key(p)
		if _, ok := s.pts[k]; !ok {
			s.pts[k] = p
		}
		if i > 0 {
			s.segs = append(s.segs, Seg{ps[i-1], p})
		}
	}
	if closed && len(ps) > 2 && ps[0] != ps[len(ps)-1] {
		s.segs = append(s.segs, Seg{ps[len(ps)-1], ps[0]})
	}
}
func (s *s11Snap) addM(m MPoly) {
	for _, p := range m {
		for _, r := range p {
			s.addRing(r, true)
		}
	}
}

const s11SnapTol = 3.0 / Scale

func (s *s11Snap) fix(m MPoly) MPoly {
	type miss struct {
		p    *Pt
		segs []int
	}
	var ms []*miss
	cells := map[[2]int64][]*miss{}
	const cell = 1.0
	ck := func(x, y float64) [2]int64 { return [2]int64{int64(math.Floor(x / cell)), int64(math.Floor(y / cell))} }
	for _, p := range m {
		for _, r := range p {
			for i, q := range r {
				if o, ok := s.pts[s11Key(q)]; ok {
					r[i] = o
				} else {
					x := &miss{p: &r[i]}
					ms = append(ms, x)
					k := ck(q.X, q.Y)
					cells[k] = append(cells[k], x)
				}
			}
		}
	}
	if len(ms) == 0 {
		return m
	}
	for si, sg := range s.segs {
		b := PtsBox([]Pt{sg.A, sg.B}).Grow(s11SnapTol)
		k0, k1 := ck(b.X0, b.Y0), ck(b.X1, b.Y1)
		if (k1[0]-k0[0]+1)*(k1[1]-k0[1]+1) > int64(4*len(cells)+16) {
			for _, x := range ms {
				if b.Contains(*x.p) && SegDist(*x.p, sg.A, sg.B) <= s11SnapTol {
					x.segs = append(x.segs, si)
				}
			}
			continue
		}
		for kx := k0[0]; kx <= k1[0]; kx++ {
			for ky := k0[1]; ky <= k1[1]; ky++ {
				for _, x := range cells[[2]int64{kx, ky}] {
					if b.Contains(*x.p) && SegDist(*x.p, sg.A, sg.B) <= s11SnapTol {
						x.segs = append(x.segs, si)
					}
				}
			}
		}
	}
	for _, x := range ms {
		best, bd := Pt{}, s11SnapTol
		for i, a := range x.segs {
			for _, b := range x.segs[i+1:] {
				p, q := s.segs[a], s.segs[b]
				if s11Orient(p.A, p.B, q.A) == 0 && s11Orient(p.A, p.B, q.B) == 0 {
					continue
				}
				if ip, ok := s11LineInter(p.A, p.B, q.A, q.B); ok {
					if d := s11Dist(ip, *x.p); d <= bd {
						best, bd = ip, d
					}
				}
			}
		}
		if bd < s11SnapTol {
			*x.p = best
		}
	}
	return m
}

// s11Run: a Clipper operation with the input vertices kept exactly. (GEOS's overlay also keeps vertices in the middle of
// straight stretches, Clipper drops them; keeping them with Clipper's PreserveCollinear keeps too many.)
func s11Run(op clipper.ClipType, subj, clip MPoly) MPoly {
	s := newS11Snap()
	s.addM(subj)
	s.addM(clip)
	c := clipper.NewClipper(clipper.IoNone)
	if ps := mpPaths(subj); len(ps) > 0 {
		c.AddPaths(ps, clipper.PtSubject, true)
	}
	if ps := mpPaths(clip); len(ps) > 0 {
		c.AddPaths(ps, clipper.PtClip, true)
	}
	sol, ok := c.Execute1(op, clipper.PftNonZero, clipper.PftNonZero)
	if !ok {
		return nil
	}
	return s.fix(pathsMPoly(sol))
}

// s11Union, s11Inter, s11Diff: Union, Intersection, Difference so.
func s11Union(ms ...MPoly) MPoly {
	var all MPoly
	for _, m := range ms {
		all = append(all, m...)
	}
	if len(all) == 0 {
		return nil
	}
	return s11Run(clipper.CtUnion, all, nil)
}
func s11Inter(a, b MPoly) MPoly {
	if len(a) == 0 || len(b) == 0 || !a.Box().Intersects(b.Box()) {
		return nil
	}
	return s11Run(clipper.CtIntersection, a, b)
}
func s11Diff(a, b MPoly) MPoly {
	if len(a) == 0 {
		return nil
	}
	if len(b) == 0 || !a.Box().Intersects(b.Box()) {
		return s11Union(a)
	}
	return s11Run(clipper.CtDifference, a, b)
}

// s11Eroded: GEOS isErodedCompletely for a ring and a negative distance.
func s11Eroded(r []Pt, d float64) bool {
	if len(r) < 4 {
		return d < 0
	}
	if len(r) == 4 {
		p0, p1, p2 := r[0], r[1], r[2]
		l0, l1, l2 := s11Dist(p1, p2), s11Dist(p0, p2), s11Dist(p0, p1)
		c := l0 + l1 + l2
		ic := Pt{(l0*p0.X + l1*p1.X + l2*p2.X) / c, (l0*p0.Y + l1*p1.Y + l2*p2.Y) / c}
		return SegDist(ic, p0, p1) < math.Abs(d)
	}
	bx := PtsBox(r)
	return d < 0 && 2*math.Abs(d) > math.Min(bx.X1-bx.X0, bx.Y1-bx.Y0)
}

// s11BufPolys: shapely buffer of polygons (d >= 0; d = 0 is buffer(0): the positively wound area of the rings).
func s11BufPolys(m MPoly, d float64, quadSegs int, mitre bool) MPoly {
	b := &s11Bufr{d: d, quadSegs: quadSegs, mitre: mitre}
	for _, p := range m {
		b.addPoly(p)
	}
	return b.result()
}

// s11BufLines: shapely buffer of lines with round caps and joins.
func s11BufLines(ls []Line, d float64, quadSegs int) MPoly {
	b := &s11Bufr{d: d, quadSegs: quadSegs}
	for _, l := range ls {
		b.addLine(l)
	}
	return b.result()
}

// s11Circle: shapely Point.buffer: 4 * quadSegs sides from angle 0, clockwise (as the polygon GEOS returns, shell clockwise).
func s11Circle(c Pt, r float64, quadSegs int) Ring {
	g := s11NewGen(r, quadSegs, false)
	g.circle(c)
	return Ring(g.pts[:len(g.pts)-1])
}

// ------------------------------------------------------------------------------------------------ validity
// s11Valid: a polygon GEOS would call valid (rings simple, no ring crossing another, holes inside the shell and not inside
// each other); touching rings are let through.
func s11Valid(p Poly) bool {
	if len(p) == 0 {
		return false
	}
	for _, r := range p {
		if !r.IsSimple() {
			return false
		}
	}
	if len(p) == 1 {
		return true
	}
	boxes := make([]Box, len(p))
	for i, r := range p {
		boxes[i] = r.Box()
	}
	for i := 0; i < len(p); i++ {
		for j := i + 1; j < len(p); j++ {
			if !boxes[i].Intersects(boxes[j]) {
				if i == 0 {
					return false // a hole outside the shell
				}
				continue
			}
			if s11RingsCross(p[i], p[j]) {
				return false
			}
			if i == 0 {
				if !s11InsideRing(p[j], p[0]) {
					return false
				}
			} else if s11InsideRing(p[j], p[i]) || s11InsideRing(p[i], p[j]) {
				return false
			}
		}
	}
	return true
}

// s11RingsCross: two rings cross properly somewhere, or share a stretch of edge.
func s11RingsCross(a, b Ring) bool {
	for i := range a {
		p1, p2 := a[i], a[(i+1)%len(a)]
		for j := range b {
			q1, q2 := b[j], b[(j+1)%len(b)]
			if !s11BoxesMeet(p1, p2, q1, q2) {
				continue
			}
			d1, d2, d3, d4 := s11Orient(q1, q2, p1), s11Orient(q1, q2, p2), s11Orient(p1, p2, q1), s11Orient(p1, p2, q2)
			if d1*d2 < 0 && d3*d4 < 0 {
				return true
			}
			if d1 == 0 && d2 == 0 && d3 == 0 && d4 == 0 { // overlapping edges
				if (onSeg(q1, q2, p1) && onSeg(q1, q2, p2)) || (onSeg(p1, p2, q1) && onSeg(p1, p2, q2)) {
					return true
				}
			}
		}
	}
	return false
}

// s11InsideRing: the ring's first vertex not on the other ring's boundary lies inside it.
func s11InsideRing(r, o Ring) bool {
	for _, q := range r {
		if o.DistPt(q) > 0 {
			return inRing(o, q)
		}
	}
	return true
}

// s11Fix: a tile polygon as shapely reads it: as is when valid, else buffer(0).
func s11Fix(p Poly) MPoly {
	if s11Valid(p) {
		return MPoly{p}
	}
	return s11BufPolys(MPoly{p}, 0, 0, false)
}

// s11RingArea: a ring's area as GEOS computes it (Area::ofRing: the shoelace sum about the first vertex's x), so that
// thresholds on areas cut where shapely cuts.
func s11RingArea(r Ring) float64 {
	n := len(r)
	if n < 3 {
		return 0
	}
	x0 := r[0].X
	sum := 0.0
	for i := 1; i < n; i++ {
		x := r[i].X - x0
		sum += x * (r[i-1].Y - r[(i+1)%n].Y)
	}
	return math.Abs(sum / 2)
}

// s11PolyArea: a polygon's area (shell less holes), as GEOS.
func s11PolyArea(p Poly) float64 {
	if len(p) == 0 {
		return 0
	}
	a := s11RingArea(p[0])
	for _, h := range p[1:] {
		a -= s11RingArea(h)
	}
	return a
}

// s11MArea: a multipolygon's area, as GEOS (polygons summed in order).
func s11MArea(m MPoly) float64 {
	a := 0.0
	for _, p := range m {
		a += s11PolyArea(p)
	}
	return a
}
