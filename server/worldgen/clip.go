package worldgen

import (
	"math"

	clipper "github.com/ctessum/go.clipper"
)

// Boolean operations and buffers on Clipper's integer grid (Scale units per metre). Results come back as MPoly with outer
// rings counter-clockwise and holes clockwise, in Clipper's deterministic order.

const Scale = 1e4 // 0.1 mm

func toPath(r []Pt) clipper.Path {
	p := make(clipper.Path, 0, len(r))
	for _, q := range r {
		p = append(p, &clipper.IntPoint{X: clipper.CInt(math.Round(q.X * Scale)), Y: clipper.CInt(math.Round(q.Y * Scale))})
	}
	return p
}
func fromPath(p clipper.Path) Ring {
	r := make(Ring, len(p))
	for i, q := range p {
		r[i] = Pt{float64(q.X) / Scale, float64(q.Y) / Scale}
	}
	return r
}
func mpPaths(m MPoly) clipper.Paths {
	var ps clipper.Paths
	for _, p := range m {
		for k, r := range p {
			if len(r) < 3 {
				continue
			}
			// one winding for all: outer rings counter-clockwise, holes clockwise (the non-zero fill adds them up)
			q := toPath(r)
			if (clipper.Orientation(q)) != (k == 0) {
				for i, j := 0, len(q)-1; i < j; i, j = i+1, j-1 {
					q[i], q[j] = q[j], q[i]
				}
			}
			ps = append(ps, q)
		}
	}
	return ps
}

// treeMPoly: outer rings with their holes (islands inside holes become polygons of their own).
func treeMPoly(t *clipper.PolyTree) MPoly {
	var out MPoly
	var walk func(n *clipper.PolyNode)
	walk = func(n *clipper.PolyNode) {
		for _, c := range n.Childs() {
			if c.IsOpen {
				continue
			}
			ext := fromPath(c.Contour())
			if ext.SignedArea() < 0 {
				reverse(ext)
			}
			p := Poly{ext}
			for _, h := range c.Childs() {
				if h.IsOpen {
					continue
				}
				hr := fromPath(h.Contour())
				if hr.SignedArea() > 0 {
					reverse(hr)
				}
				p = append(p, hr)
				walk(h)
			}
			out = append(out, p)
		}
	}
	walk(&t.PolyNode)
	return out
}
func reverse(r []Pt) {
	for i, j := 0, len(r)-1; i < j; i, j = i+1, j-1 {
		r[i], r[j] = r[j], r[i]
	}
}

func run(op clipper.ClipType, subj, clip MPoly) MPoly {
	c := clipper.NewClipper(clipper.IoNone)
	if ps := mpPaths(subj); len(ps) > 0 {
		c.AddPaths(ps, clipper.PtSubject, true)
	}
	if ps := mpPaths(clip); len(ps) > 0 {
		c.AddPaths(ps, clipper.PtClip, true)
	}
	t, ok := c.Execute2(op, clipper.PftNonZero, clipper.PftNonZero)
	if !ok || t == nil || t.Total() == 0 {
		return nil
	}
	return treeMPoly(t)
}

// Union of everything given (overlaps merged; also cleans self-intersections).
func Union(ms ...MPoly) MPoly {
	var all MPoly
	for _, m := range ms {
		all = append(all, m...)
	}
	if len(all) == 0 {
		return nil
	}
	return run(clipper.CtUnion, all, nil)
}
func Intersection(a, b MPoly) MPoly {
	if len(a) == 0 || len(b) == 0 || !a.Box().Intersects(b.Box()) {
		return nil
	}
	return run(clipper.CtIntersection, a, b)
}
func Difference(a, b MPoly) MPoly {
	if len(a) == 0 {
		return nil
	}
	if len(b) == 0 || !a.Box().Intersects(b.Box()) {
		return Union(a)
	}
	return run(clipper.CtDifference, a, b)
}

// MakeValid: a self-intersecting polygon as the area it encloses (non-zero rule; shapely's make_valid keeps every piece of an
// even-odd reading, which differs only for bow ties).
func MakeValid(m MPoly) MPoly { return Union(m) }

// Join styles and cap styles as shapely names them.
type Join int
type Cap int

const (
	JoinRound Join = iota
	JoinMitre
	JoinBevel
)
const (
	CapRound Cap = iota
	CapFlat
	CapSquare
)

// QuadSegs: segments per quarter circle of round joins and caps (shapely's default).
const QuadSegs = 16

func offsetter(d float64, join Join, quadSegs int, mitre float64) *clipper.ClipperOffset {
	co := clipper.NewClipperOffset()
	if quadSegs <= 0 {
		quadSegs = QuadSegs
	}
	co.ArcTolerance = math.Max(0.25, math.Abs(d)*Scale*(1-math.Cos(math.Pi/float64(4*quadSegs))))
	if mitre <= 0 {
		mitre = 5
	}
	co.MiterLimit = mitre
	return co
}
func jt(j Join) clipper.JoinType {
	switch j {
	case JoinMitre:
		return clipper.JtMiter
	case JoinBevel:
		return clipper.JtSquare
	}
	return clipper.JtRound
}

// BufferOpt: shapely buffer options (zero values: round joins, 16 segments per quarter circle, mitre limit 5, round caps).
type BufferOpt struct {
	Join     Join
	Cap      Cap
	QuadSegs int
	Mitre    float64
}

// Buffer grows (d > 0) or shrinks (d < 0) an areal geometry.
func (m MPoly) Buffer(d float64, o BufferOpt) MPoly {
	if len(m) == 0 {
		return nil
	}
	if d == 0 {
		return Union(m)
	}
	co := offsetter(d, o.Join, o.QuadSegs, o.Mitre)
	co.AddPaths(mpPaths(Union(m)), jt(o.Join), clipper.EtClosedPolygon)
	t := co.Execute2(d * Scale)
	if t == nil || t.Total() == 0 {
		return nil
	}
	return treeMPoly(t)
}
func (p Poly) Buffer(d float64, o BufferOpt) MPoly { return MPoly{p}.Buffer(d, o) }

// BufferLines: the area within d of the lines (d > 0).
func BufferLines(ls []Line, d float64, o BufferOpt) MPoly {
	if d <= 0 || len(ls) == 0 {
		return nil
	}
	co := offsetter(d, o.Join, o.QuadSegs, o.Mitre)
	et := clipper.EtOpenRound
	switch o.Cap {
	case CapFlat:
		et = clipper.EtOpenButt
	case CapSquare:
		et = clipper.EtOpenSquare
	}
	for _, l := range ls {
		if len(l) == 1 {
			l = Line{l[0], l[0]}
		}
		co.AddPath(toPath(l), jt(o.Join), et)
	}
	t := co.Execute2(d * Scale)
	if t == nil || t.Total() == 0 {
		return nil
	}
	return treeMPoly(t)
}
func (l Line) Buffer(d float64, o BufferOpt) MPoly { return BufferLines([]Line{l}, d, o) }

// BufferPt: a circle polygon (shapely Point.buffer).
func BufferPt(c Pt, r float64, quadSegs int) MPoly {
	if quadSegs <= 0 {
		quadSegs = QuadSegs
	}
	return MPoly{Poly{Circle(c, r, quadSegs)}}
}

// ClipLines: the parts of the lines inside (or, inside=false, outside) the area.
func ClipLines(ls []Line, m MPoly, inside bool) []Line {
	if len(ls) == 0 {
		return nil
	}
	if len(m) == 0 {
		if inside {
			return nil
		}
		return ls
	}
	c := clipper.NewClipper(clipper.IoNone)
	for _, l := range ls {
		if len(l) >= 2 {
			c.AddPath(toPath(l), clipper.PtSubject, false)
		}
	}
	c.AddPaths(mpPaths(m), clipper.PtClip, true)
	op := clipper.CtIntersection
	if !inside {
		op = clipper.CtDifference
	}
	t, ok := c.Execute2(op, clipper.PftNonZero, clipper.PftNonZero)
	if !ok || t == nil {
		return nil
	}
	var out []Line
	var walk func(n *clipper.PolyNode)
	walk = func(n *clipper.PolyNode) {
		for _, ch := range n.Childs() {
			if ch.IsOpen {
				out = append(out, Line(fromPath(ch.Contour())))
			}
			walk(ch)
		}
	}
	walk(&t.PolyNode)
	return out
}
