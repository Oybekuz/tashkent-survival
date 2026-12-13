// Package worldgen builds the city from the map data (the Go port of tools/world/*.py, design/wip/go-worldgen/PLAN.md).
//
// Geometry: planar, game metres (x east, y = the game's z, south). A ring is a list of points without the closing repeat; a
// polygon is its exterior ring followed by its holes; areal results are always MPoly (a list of polygons, possibly empty).
// Boolean operations and buffers go through Clipper (clip.go) on integer coordinates (0.1 mm), which keeps them exact and the
// same on every machine.
package worldgen

import (
	"math"
	"sort"
)

type Pt struct{ X, Y float64 }
type Ring []Pt
type Line []Pt
type Poly []Ring
type MPoly []Poly

type Box struct{ X0, Y0, X1, Y1 float64 }

func EmptyBox() Box       { return Box{math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)} }
func (b Box) Empty() bool { return b.X0 > b.X1 }
func (b *Box) Add(p Pt) {
	b.X0, b.Y0, b.X1, b.Y1 = math.Min(b.X0, p.X), math.Min(b.Y0, p.Y), math.Max(b.X1, p.X), math.Max(b.Y1, p.Y)
}
func (b Box) Union(o Box) Box {
	return Box{math.Min(b.X0, o.X0), math.Min(b.Y0, o.Y0), math.Max(b.X1, o.X1), math.Max(b.Y1, o.Y1)}
}
func (b Box) Intersects(o Box) bool {
	return b.X0 <= o.X1 && o.X0 <= b.X1 && b.Y0 <= o.Y1 && o.Y0 <= b.Y1
}
func (b Box) Grow(d float64) Box { return Box{b.X0 - d, b.Y0 - d, b.X1 + d, b.Y1 + d} }
func (b Box) Contains(p Pt) bool { return p.X >= b.X0 && p.X <= b.X1 && p.Y >= b.Y0 && p.Y <= b.Y1 }

// dist from p to the box (0 inside)
func (b Box) Dist(p Pt) float64 {
	dx := math.Max(0, math.Max(b.X0-p.X, p.X-b.X1))
	dy := math.Max(0, math.Max(b.Y0-p.Y, p.Y-b.Y1))
	return math.Hypot(dx, dy)
}

// BoxDist: the gap between two boxes (0 when they touch or overlap).
func (b Box) BoxDist(o Box) float64 {
	dx := math.Max(0, math.Max(b.X0-o.X1, o.X0-b.X1))
	dy := math.Max(0, math.Max(b.Y0-o.Y1, o.Y0-b.Y1))
	return math.Hypot(dx, dy)
}

func PtsBox(ps []Pt) Box {
	b := EmptyBox()
	for _, p := range ps {
		b.Add(p)
	}
	return b
}
func (r Ring) Box() Box { return PtsBox(r) }
func (l Line) Box() Box { return PtsBox(l) }
func (p Poly) Box() Box {
	if len(p) == 0 {
		return EmptyBox()
	}
	return PtsBox(p[0])
}
func (m MPoly) Box() Box {
	b := EmptyBox()
	for _, p := range m {
		b = b.Union(p.Box())
	}
	return b
}

// ------------------------------------------------------------------------------------------------ measures
// SignedArea: positive for a counter-clockwise ring (x right, y up).
func (r Ring) SignedArea() float64 {
	a := 0.0
	n := len(r)
	for i := 0; i < n; i++ {
		p, q := r[i], r[(i+1)%n]
		a += p.X*q.Y - q.X*p.Y
	}
	return a / 2
}
func (r Ring) Area() float64 { return math.Abs(r.SignedArea()) }
func (p Poly) Area() float64 {
	if len(p) == 0 {
		return 0
	}
	a := p[0].Area()
	for _, h := range p[1:] {
		a -= h.Area()
	}
	return a
}
func (m MPoly) Area() float64 {
	a := 0.0
	for _, p := range m {
		a += p.Area()
	}
	return a
}
func (r Ring) Perimeter() float64 {
	s := 0.0
	for i := range r {
		q := r[(i+1)%len(r)]
		s += math.Hypot(q.X-r[i].X, q.Y-r[i].Y)
	}
	return s
}
func (p Poly) Length() float64 {
	s := 0.0
	for _, r := range p {
		s += r.Perimeter()
	}
	return s
}
func (l Line) Length() float64 {
	s := 0.0
	for i := 1; i < len(l); i++ {
		s += math.Hypot(l[i].X-l[i-1].X, l[i].Y-l[i-1].Y)
	}
	return s
}

// Centroid of a polygon (area weighted; holes subtract), as shapely.
func (p Poly) Centroid() Pt {
	var cx, cy, a float64
	for k, r := range p {
		s := 1.0
		if k > 0 {
			s = -1
		}
		sa := r.SignedArea()
		if sa < 0 {
			s = -s
		}
		n := len(r)
		for i := 0; i < n; i++ {
			q, w := r[i], r[(i+1)%n]
			c := q.X*w.Y - w.X*q.Y
			cx += s * (q.X + w.X) * c
			cy += s * (q.Y + w.Y) * c
			a += s * c
		}
	}
	if math.Abs(a) < 1e-12 {
		if len(p) > 0 && len(p[0]) > 0 {
			return PtsCentroid(p[0])
		}
		return Pt{}
	}
	return Pt{cx / (3 * a), cy / (3 * a)}
}
func (m MPoly) Centroid() Pt {
	var x, y, a float64
	for _, p := range m {
		c, w := p.Centroid(), p.Area()
		x, y, a = x+c.X*w, y+c.Y*w, a+w
	}
	if a == 0 {
		if len(m) > 0 {
			return m[0].Centroid()
		}
		return Pt{}
	}
	return Pt{x / a, y / a}
}
func PtsCentroid(ps []Pt) Pt {
	var x, y float64
	for _, p := range ps {
		x, y = x+p.X, y+p.Y
	}
	n := float64(len(ps))
	return Pt{x / n, y / n}
}

// Line centroid (length weighted midpoints), as shapely for a LineString.
func (l Line) Centroid() Pt {
	var x, y, s float64
	for i := 1; i < len(l); i++ {
		d := math.Hypot(l[i].X-l[i-1].X, l[i].Y-l[i-1].Y)
		x += (l[i].X + l[i-1].X) / 2 * d
		y += (l[i].Y + l[i-1].Y) / 2 * d
		s += d
	}
	if s == 0 {
		return PtsCentroid(l)
	}
	return Pt{x / s, y / s}
}

// ------------------------------------------------------------------------------------------------ point tests
// inRing: even-odd test (points on the boundary may go either way).
func inRing(r Ring, p Pt) bool {
	in := false
	n := len(r)
	for i, j := 0, n-1; i < n; j, i = i, i+1 {
		a, b := r[i], r[j]
		if (a.Y > p.Y) != (b.Y > p.Y) && p.X < (b.X-a.X)*(p.Y-a.Y)/(b.Y-a.Y)+a.X {
			in = !in
		}
	}
	return in
}
func (p Poly) Contains(q Pt) bool {
	if len(p) == 0 || !inRing(p[0], q) {
		return false
	}
	for _, h := range p[1:] {
		if inRing(h, q) {
			return false
		}
	}
	return true
}
func (m MPoly) Contains(q Pt) bool {
	for _, p := range m {
		if p.Contains(q) {
			return true
		}
	}
	return false
}

// ------------------------------------------------------------------------------------------------ distances
func SegDist(p, a, b Pt) float64 {
	dx, dy := b.X-a.X, b.Y-a.Y
	l2 := dx*dx + dy*dy
	t := 0.0
	if l2 > 0 {
		t = math.Max(0, math.Min(1, ((p.X-a.X)*dx+(p.Y-a.Y)*dy)/l2))
	}
	return math.Hypot(p.X-(a.X+t*dx), p.Y-(a.Y+t*dy))
}
func ringEdges(r Ring, f func(a, b Pt)) {
	for i := range r {
		f(r[i], r[(i+1)%len(r)])
	}
}
func lineEdges(l Line, f func(a, b Pt)) {
	for i := 1; i < len(l); i++ {
		f(l[i-1], l[i])
	}
	if len(l) == 1 {
		f(l[0], l[0])
	}
}
func (l Line) DistPt(p Pt) float64 {
	d := math.Inf(1)
	lineEdges(l, func(a, b Pt) { d = math.Min(d, SegDist(p, a, b)) })
	return d
}
func (r Ring) DistPt(p Pt) float64 {
	d := math.Inf(1)
	ringEdges(r, func(a, b Pt) { d = math.Min(d, SegDist(p, a, b)) })
	return d
}

// BoundaryDist: distance from p to the polygon's rings.
func (p Poly) BoundaryDist(q Pt) float64 {
	d := math.Inf(1)
	for _, r := range p {
		d = math.Min(d, r.DistPt(q))
	}
	return d
}
func (p Poly) DistPt(q Pt) float64 {
	if p.Contains(q) {
		return 0
	}
	return p.BoundaryDist(q)
}
func (m MPoly) DistPt(q Pt) float64 {
	d := math.Inf(1)
	for _, p := range m {
		d = math.Min(d, p.DistPt(q))
	}
	return d
}

func orient(a, b, c Pt) float64 { return (b.X-a.X)*(c.Y-a.Y) - (b.Y-a.Y)*(c.X-a.X) }
func onSeg(a, b, p Pt) bool {
	return math.Min(a.X, b.X) <= p.X && p.X <= math.Max(a.X, b.X) && math.Min(a.Y, b.Y) <= p.Y && p.Y <= math.Max(a.Y, b.Y)
}

// SegsCross: segments ab and cd touch or cross.
func SegsCross(a, b, c, d Pt) bool {
	d1, d2, d3, d4 := orient(c, d, a), orient(c, d, b), orient(a, b, c), orient(a, b, d)
	if ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)) {
		return true
	}
	return (d1 == 0 && onSeg(c, d, a)) || (d2 == 0 && onSeg(c, d, b)) || (d3 == 0 && onSeg(a, b, c)) || (d4 == 0 && onSeg(a, b, d))
}
func SegSegDist(a, b, c, d Pt) float64 {
	if SegsCross(a, b, c, d) {
		return 0
	}
	return math.Min(math.Min(SegDist(a, c, d), SegDist(b, c, d)), math.Min(SegDist(c, a, b), SegDist(d, a, b)))
}

// edges of any geometry as segments
type Seg struct{ A, B Pt }

func (p Poly) Segs() []Seg {
	var s []Seg
	for _, r := range p {
		ringEdges(r, func(a, b Pt) { s = append(s, Seg{a, b}) })
	}
	return s
}
func (m MPoly) Segs() []Seg {
	var s []Seg
	for _, p := range m {
		s = append(s, p.Segs()...)
	}
	return s
}
func (l Line) Segs() []Seg {
	var s []Seg
	lineEdges(l, func(a, b Pt) { s = append(s, Seg{a, b}) })
	return s
}

func segsDist(s1, s2 []Seg, stop float64) float64 {
	d := math.Inf(1)
	for _, x := range s1 {
		bx := Box{math.Min(x.A.X, x.B.X), math.Min(x.A.Y, x.B.Y), math.Max(x.A.X, x.B.X), math.Max(x.A.Y, x.B.Y)}
		for _, y := range s2 {
			by := Box{math.Min(y.A.X, y.B.X), math.Min(y.A.Y, y.B.Y), math.Max(y.A.X, y.B.X), math.Max(y.A.Y, y.B.Y)}
			if bx.BoxDist(by) >= d {
				continue
			}
			if e := SegSegDist(x.A, x.B, y.A, y.B); e < d {
				d = e
				if d <= stop {
					return d
				}
			}
		}
	}
	return d
}

// LineLineDist, LinePolyDist, PolyPolyDist: shortest distances (0 when they touch, cross or one lies inside the other).
func LineLineDist(a, b Line) float64 { return segsDist(a.Segs(), b.Segs(), 0) }
func LinePolyDist(l Line, p Poly) float64 {
	if len(l) > 0 && p.Contains(l[0]) {
		return 0
	}
	return segsDist(l.Segs(), p.Segs(), 0)
}
func LineMPolyDist(l Line, m MPoly) float64 {
	d := math.Inf(1)
	for _, p := range m {
		d = math.Min(d, LinePolyDist(l, p))
	}
	return d
}
func PolyPolyDist(a, b Poly) float64 {
	if len(a) == 0 || len(b) == 0 {
		return math.Inf(1)
	}
	if b.Contains(a[0][0]) || a.Contains(b[0][0]) {
		return 0
	}
	return segsDist(a.Segs(), b.Segs(), 0)
}
func MPolyDist(a, b MPoly) float64 {
	d := math.Inf(1)
	for _, p := range a {
		for _, q := range b {
			d = math.Min(d, PolyPolyDist(p, q))
		}
	}
	return d
}

// Intersects (closed sets: touching counts).
func PolysIntersect(a, b Poly) bool {
	if len(a) == 0 || len(b) == 0 || !a.Box().Intersects(b.Box()) {
		return false
	}
	return PolyPolyDist(a, b) == 0
}
func LinePolyIntersects(l Line, p Poly) bool {
	if len(p) == 0 || !l.Box().Intersects(p.Box()) {
		return false
	}
	return LinePolyDist(l, p) == 0
}
func LinesIntersect(a, b Line) bool {
	return a.Box().Intersects(b.Box()) && LineLineDist(a, b) == 0
}

// ------------------------------------------------------------------------------------------------ linear referencing
// Locate: distance along the line of the point nearest to p (shapely line_locate_point / project).
func (l Line) Locate(p Pt) float64 {
	best, at, run := math.Inf(1), 0.0, 0.0
	for i := 1; i < len(l); i++ {
		a, b := l[i-1], l[i]
		dx, dy := b.X-a.X, b.Y-a.Y
		l2 := dx*dx + dy*dy
		t := 0.0
		if l2 > 0 {
			t = math.Max(0, math.Min(1, ((p.X-a.X)*dx+(p.Y-a.Y)*dy)/l2))
		}
		d := math.Hypot(p.X-(a.X+t*dx), p.Y-(a.Y+t*dy))
		if d < best {
			best, at = d, run+t*math.Sqrt(l2)
		}
		run += math.Sqrt(l2)
	}
	return at
}

// Interpolate: the point at distance s along the line (clamped; negative counts from the end, as shapely).
func (l Line) Interpolate(s float64) Pt {
	if len(l) == 0 {
		return Pt{}
	}
	L := l.Length()
	if s < 0 {
		s += L
	}
	if s <= 0 {
		return l[0]
	}
	run := 0.0
	for i := 1; i < len(l); i++ {
		d := math.Hypot(l[i].X-l[i-1].X, l[i].Y-l[i-1].Y)
		if run+d >= s && d > 0 {
			t := (s - run) / d
			return Pt{l[i-1].X + t*(l[i].X-l[i-1].X), l[i-1].Y + t*(l[i].Y-l[i-1].Y)}
		}
		run += d
	}
	return l[len(l)-1]
}

// Substring: the part of the line between distances s0 and s1 (s0 <= s1, clamped).
func (l Line) Substring(s0, s1 float64) Line {
	L := l.Length()
	s0, s1 = math.Max(0, math.Min(L, s0)), math.Max(0, math.Min(L, s1))
	out := Line{l.Interpolate(s0)}
	run := 0.0
	for i := 1; i < len(l); i++ {
		run += math.Hypot(l[i].X-l[i-1].X, l[i].Y-l[i-1].Y)
		if run > s0 && run < s1 {
			out = append(out, l[i])
		}
	}
	return append(out, l.Interpolate(s1))
}

// ------------------------------------------------------------------------------------------------ simplify (Douglas-Peucker)
func dp(ps []Pt, tol float64, keep []bool, i0, i1 int) {
	if i1 <= i0+1 {
		return
	}
	best, bi := -1.0, -1
	for i := i0 + 1; i < i1; i++ {
		if d := SegDist(ps[i], ps[i0], ps[i1]); d > best {
			best, bi = d, i
		}
	}
	if best > tol || (best >= 0 && shortcutCrosses(ps, i0, i1)) {
		keep[bi] = true
		dp(ps, tol, keep, i0, bi)
		dp(ps, tol, keep, bi, i1)
	}
}

// shortcutCrosses: the segment ps[i0]-ps[i1] would cross a segment of the line outside i0..i1 (topology preserving, as GEOS
// refuses such a shortcut; only checked for lines up to 4000 points).
func shortcutCrosses(ps []Pt, i0, i1 int) bool {
	if len(ps) > 4000 {
		return false
	}
	a, b := ps[i0], ps[i1]
	for k := 1; k < len(ps); k++ {
		if k > i0 && k <= i1 {
			continue
		}
		c, d := ps[k-1], ps[k]
		if c == a || c == b || d == a || d == b {
			continue
		}
		if SegsCross(a, b, c, d) {
			return true
		}
	}
	return false
}

func (l Line) Simplify(tol float64) Line {
	if len(l) < 3 {
		return l
	}
	keep := make([]bool, len(l))
	keep[0], keep[len(l)-1] = true, true
	dp(l, tol, keep, 0, len(l)-1)
	var out Line
	for i, k := range keep {
		if k {
			out = append(out, l[i])
		}
	}
	return out
}

// Simplify a ring: split at the point farthest from the first one, simplify both halves; rings that collapse below a
// triangle are dropped (returned nil).
func (r Ring) Simplify(tol float64) Ring {
	if len(r) < 4 {
		return r
	}
	far, fi := -1.0, 0
	for i, p := range r {
		if d := math.Hypot(p.X-r[0].X, p.Y-r[0].Y); d > far {
			far, fi = d, i
		}
	}
	closed := append(append(Line{}, r...), r[0])
	a := Line(closed[:fi+1]).Simplify(tol)
	b := Line(closed[fi:]).Simplify(tol)
	out := Ring(append(append(Line{}, a...), b[1:len(b)-1]...))
	// the start point goes too when it lies within the tolerance of the line between its neighbours (GEOS 3.11+)
	if len(out) > 3 && SegDist(out[0], out[len(out)-1], out[1]) <= tol {
		out = out[1:]
	}
	if len(out) < 3 || out.Area() == 0 {
		return nil
	}
	return out
}

// Simplify a polygon (rings independently, then made valid); shapely's topology preserving simplify keeps every ring, this
// drops holes that collapse.
func (p Poly) Simplify(tol float64) MPoly {
	var q Poly
	for k, r := range p {
		s := r.Simplify(tol)
		if s == nil {
			if k == 0 {
				return nil
			}
			continue
		}
		q = append(q, s)
	}
	return MakeValid(MPoly{q})
}
func (m MPoly) Simplify(tol float64) MPoly {
	var out MPoly
	for _, p := range m {
		out = append(out, p.Simplify(tol)...)
	}
	return Union(out)
}

// ------------------------------------------------------------------------------------------------ hulls and rectangles
func ConvexHull(ps []Pt) Ring {
	q := append([]Pt(nil), ps...)
	sort.Slice(q, func(i, j int) bool { return q[i].X < q[j].X || (q[i].X == q[j].X && q[i].Y < q[j].Y) })
	if len(q) < 3 {
		return Ring(q)
	}
	h := make([]Pt, 0, 2*len(q))
	for _, p := range q {
		for len(h) >= 2 && orient(h[len(h)-2], h[len(h)-1], p) <= 0 {
			h = h[:len(h)-1]
		}
		h = append(h, p)
	}
	for i, t := len(q)-2, len(h)+1; i >= 0; i-- {
		p := q[i]
		for len(h) >= t && orient(h[len(h)-2], h[len(h)-1], p) <= 0 {
			h = h[:len(h)-1]
		}
		h = append(h, p)
	}
	return Ring(h[:len(h)-1])
}

// MinRotatedRect: the smallest-area rectangle round the points (one side on a hull edge), counter-clockwise.
func MinRotatedRect(ps []Pt) Ring {
	h := ConvexHull(ps)
	if len(h) < 3 {
		b := PtsBox(ps)
		return Ring{{b.X0, b.Y0}, {b.X1, b.Y0}, {b.X1, b.Y1}, {b.X0, b.Y1}}
	}
	best := math.Inf(1)
	var out Ring
	for i := range h {
		a, b := h[i], h[(i+1)%len(h)]
		ux, uy := b.X-a.X, b.Y-a.Y
		l := math.Hypot(ux, uy)
		if l == 0 {
			continue
		}
		ux, uy = ux/l, uy/l
		u0, u1, v0, v1 := math.Inf(1), math.Inf(-1), math.Inf(1), math.Inf(-1)
		for _, p := range h {
			u, v := (p.X-a.X)*ux+(p.Y-a.Y)*uy, -(p.X-a.X)*uy+(p.Y-a.Y)*ux
			u0, u1, v0, v1 = math.Min(u0, u), math.Max(u1, u), math.Min(v0, v), math.Max(v1, v)
		}
		if ar := (u1 - u0) * (v1 - v0); ar < best-1e-9 {
			best = ar
			pt := func(u, v float64) Pt { return Pt{a.X + u*ux - v*uy, a.Y + u*uy + v*ux} }
			out = Ring{pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)}
		}
	}
	return out
}

// Circle: a polygon round c of radius r with 4*quadSegs sides (as shapely Point.buffer).
func Circle(c Pt, r float64, quadSegs int) Ring {
	n := 4 * quadSegs
	out := make(Ring, n)
	for i := range out {
		a := float64(i) / float64(n) * 2 * math.Pi
		out[i] = Pt{c.X + r*math.Cos(a), c.Y + r*math.Sin(a)}
	}
	return out
}

// RectRing: an axis-aligned box as a ring.
func (b Box) Ring() Ring { return Ring{{b.X0, b.Y0}, {b.X1, b.Y0}, {b.X1, b.Y1}, {b.X0, b.Y1}} }

// Exterior rings / outlines of an areal geometry as lines (closed).
func (r Ring) Closed() Line { return append(append(Line{}, r...), r[0]) }

// ---------------------------------------------------------------------------------------------------- validity, interior point
// dedupe: the ring without consecutive repeated points (nor a closing repeat).
func (r Ring) dedupe() Ring {
	out := make(Ring, 0, len(r))
	for _, p := range r {
		if len(out) == 0 || out[len(out)-1] != p {
			out = append(out, p)
		}
	}
	for len(out) > 1 && out[0] == out[len(out)-1] {
		out = out[:len(out)-1]
	}
	return out
}

// IsSimple: the ring has 3+ distinct points, an area, and no edge touches another except its neighbours at their shared
// corner (as GEOS is_valid for a polygon without holes).
func (r Ring) IsSimple() bool {
	r = r.dedupe()
	n := len(r)
	if n < 3 || r.SignedArea() == 0 {
		return false
	}
	type edge struct {
		i      int
		x0, x1 float64
	}
	es := make([]edge, n)
	for i := range r {
		a, b := r[i], r[(i+1)%n]
		es[i] = edge{i, math.Min(a.X, b.X), math.Max(a.X, b.X)}
	}
	sort.Slice(es, func(i, j int) bool { return es[i].x0 < es[j].x0 })
	for k, e := range es {
		a, b := r[e.i], r[(e.i+1)%n]
		for _, f := range es[k+1:] {
			if f.x0 > e.x1 {
				break
			}
			c, d := r[f.i], r[(f.i+1)%n]
			adj := (f.i+1)%n == e.i || (e.i+1)%n == f.i
			if !adj {
				if SegsCross(a, b, c, d) {
					return false
				}
				continue
			}
			// neighbours: only their shared corner; folding back over each other is a self-intersection
			if (e.i+1)%n == f.i { // a-b then b-d
				if orient(a, b, d) == 0 && (b.X-a.X)*(d.X-b.X)+(b.Y-a.Y)*(d.Y-b.Y) < 0 {
					return false
				}
			} else if orient(c, d, b) == 0 && (d.X-c.X)*(b.X-d.X)+(d.Y-c.Y)*(b.Y-d.Y) < 0 { // c-d then d-b (d == a)
				return false
			}
		}
	}
	return true
}

// SimplifyDP: Douglas-Peucker without keeping topology (GEOS DouglasPeuckerSimplifier on a ring: the closed ring from its
// first point round to itself, then the start point dropped when it lies within the tolerance); may self-intersect.
func (r Ring) SimplifyDP(tol float64) Ring {
	r = r.dedupe()
	if len(r) < 3 {
		return nil
	}
	cl := append(append(Line{}, r...), r[0])
	keep := make([]bool, len(cl))
	keep[0], keep[len(cl)-1] = true, true
	dpRaw(cl, tol, keep, 0, len(cl)-1)
	var out Ring
	for i, k := range keep[:len(cl)-1] {
		if k {
			out = append(out, cl[i])
		}
	}
	if len(out) > 3 && SegDist(out[0], out[len(out)-1], out[1]) <= tol {
		out = out[1:]
	}
	if len(out) < 3 {
		return nil
	}
	return out
}
func dpRaw(ps []Pt, tol float64, keep []bool, i0, i1 int) {
	if i1 <= i0+1 {
		return
	}
	best, bi := -1.0, -1
	for i := i0 + 1; i < i1; i++ {
		if d := SegDist(ps[i], ps[i0], ps[i1]); d > best {
			best, bi = d, i
		}
	}
	if best > tol {
		keep[bi] = true
		dpRaw(ps, tol, keep, i0, bi)
		dpRaw(ps, tol, keep, bi, i1)
	}
}

// InteriorPoint: a point inside the polygons (GEOS InteriorPointArea, shapely representative_point): on a horizontal line
// half way between the vertex heights nearest the middle of each polygon's box, the middle of the widest inside stretch.
func (m MPoly) InteriorPoint() Pt {
	best, bw := Pt{math.NaN(), math.NaN()}, -1.0
	for _, p := range m {
		if len(p) == 0 || len(p[0]) == 0 {
			continue
		}
		b := p[0].Box()
		c := (b.Y0 + b.Y1) / 2
		hi, lo := b.Y1, b.Y0
		for _, r := range p {
			for _, q := range r {
				if q.Y <= c {
					if q.Y > lo {
						lo = q.Y
					}
				} else if q.Y < hi {
					hi = q.Y
				}
			}
		}
		y := (hi + lo) / 2
		var xs []float64
		for _, r := range p {
			ringEdges(r, func(a, b Pt) {
				if (a.Y > y && b.Y > y) || (a.Y < y && b.Y < y) || a.Y == b.Y {
					return
				}
				if (a.Y == y && b.Y < y) || (b.Y == y && a.Y < y) {
					return
				}
				x := a.X
				if a.X != b.X {
					x = a.X + (y-a.Y)*(b.X-a.X)/(b.Y-a.Y)
				}
				xs = append(xs, x)
			})
		}
		sort.Float64s(xs)
		for i := 0; i+1 < len(xs); i += 2 {
			if w := xs[i+1] - xs[i]; w > bw {
				bw, best = w, Pt{(xs[i] + xs[i+1]) / 2, y}
			}
		}
		if bw < 0 && math.IsNaN(best.X) {
			best = p[0][0]
		}
	}
	return best
}
