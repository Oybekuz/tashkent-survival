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

// pathsMPoly: polygons from Clipper's flat output (outer rings counter-clockwise, holes clockwise); each hole goes to the
// smallest outer ring that holds it. Clipper's PolyTree is not used: it puts some holes at the top level.
func pathsMPoly(ps clipper.Paths) MPoly {
	type outer struct {
		r Ring
		b Box
		a float64
		p Poly
	}
	var outs []*outer
	var holes []Ring
	for _, q := range ps {
		if len(q) < 3 {
			continue
		}
		r := fromPath(q)
		a := r.SignedArea()
		if a > 0 {
			outs = append(outs, &outer{r, r.Box(), a, Poly{r}})
		} else if a < 0 {
			holes = append(holes, r)
		}
	}
	if len(outs) == 0 {
		return nil
	}
	for _, h := range holes {
		hb := h.Box()
		var best *outer
		for _, o := range outs {
			if (best != nil && o.a >= best.a) || hb.X0 < o.b.X0 || hb.Y0 < o.b.Y0 || hb.X1 > o.b.X1 || hb.Y1 > o.b.Y1 {
				continue
			}
			if holeInside(h, o.r) {
				best = o
			}
		}
		if best != nil {
			best.p = append(best.p, h)
		}
	}
	out := make(MPoly, len(outs))
	for i, o := range outs {
		out[i] = o.p
	}
	return out
}

// holeInside: is the ring inside the outer ring: the winding number (Clipper's rings may touch themselves) at up to 15 of
// its vertices, by majority (vertices on the outer ring's boundary may count either way).
func holeInside(h, o Ring) bool {
	step := max(1, len(h)/15)
	in, out := 0, 0
	for i := 0; i < len(h); i += step {
		if windingNum(o, h[i]) != 0 {
			in++
		} else {
			out++
		}
	}
	return in > out
}

func windingNum(r Ring, p Pt) int {
	wn := 0
	for i := range r {
		a, b := r[i], r[(i+1)%len(r)]
		if a.Y <= p.Y {
			if b.Y > p.Y && orient(a, b, p) > 0 {
				wn++
			}
		} else if b.Y <= p.Y && orient(a, b, p) < 0 {
			wn--
		}
	}
	return wn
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
	sol, ok := c.Execute1(op, clipper.PftNonZero, clipper.PftNonZero)
	if !ok {
		return nil
	}
	return pathsMPoly(sol)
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
	return pathsMPoly(co.Execute(d * Scale))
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
	return pathsMPoly(co.Execute(d * Scale))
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
		if p := dedupePath(toPath(l)); len(p) >= 2 {
			c.AddPath(p, clipper.PtSubject, false) // repeated points hang Clipper's open-path bounds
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

// dedupePath: the path without consecutive repeated points.
func dedupePath(p clipper.Path) clipper.Path {
	out := p[:0]
	for _, q := range p {
		if len(out) > 0 && out[len(out)-1].X == q.X && out[len(out)-1].Y == q.Y {
			continue
		}
		out = append(out, q)
	}
	return out
}
