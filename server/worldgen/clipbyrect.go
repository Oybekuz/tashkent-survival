package worldgen

import "math"

// ClipByRect: shapely.clip_by_rect of polygons, following GEOS's RectangleIntersection step by step so the result has the
// same rings, vertex order and part order: a polygon wholly inside comes back unchanged; otherwise the shell is cut into the
// pieces inside the rectangle, joined clockwise along the rectangle's edges and each new shell starts at its lowest x (then
// y); holes wholly inside keep their own rings. Parts follow the input's parts.
func ClipByRect(m MPoly, x0, y0, x1, y1 float64) MPoly {
	r := rectClip{x0, y0, x1, y1}
	var out MPoly
	for _, p := range m {
		if len(p) == 0 || len(p[0]) == 0 {
			continue
		}
		out = append(out, r.polygon(p)...)
	}
	return out
}

type rectClip struct{ xmin, ymin, xmax, ymax float64 }

const (
	rIn  = 1
	rOut = 2
	rL   = 4
	rT   = 8 // y = ymax
	rR   = 16
	rB   = 32 // y = ymin
)

func (r *rectClip) pos(x, y float64) int {
	if x > r.xmin && x < r.xmax && y > r.ymin && y < r.ymax {
		return rIn
	}
	if x < r.xmin || x > r.xmax || y < r.ymin || y > r.ymax {
		return rOut
	}
	p := 0
	if x == r.xmin {
		p |= rL
	} else if x == r.xmax {
		p |= rR
	}
	if y == r.ymin {
		p |= rB
	} else if y == r.ymax {
		p |= rT
	}
	return p
}
func onEdge(p int) bool        { return p > rOut }
func onSameEdge(a, b int) bool { return onEdge(a & b) }
func nextEdge(p int) int {
	switch p {
	case rB | rL, rL:
		return rT
	case rT | rL, rT:
		return rR
	case rT | rR, rR:
		return rB
	case rB | rR, rB:
		return rL
	}
	return p
}

func clipOneEdge(x1, y1 *float64, x2, y2, limit float64) {
	if x2 == limit {
		*y1 = y2
		*x1 = x2
	}
	if *x1 != x2 {
		f := (limit - *x1) / (x2 - *x1)
		*y1 += (y2 - *y1) * f
		*x1 = limit
	}
}
func (r *rectClip) clipToEdges(x1, y1 *float64, x2, y2 float64) {
	if *x1 < r.xmin {
		clipOneEdge(x1, y1, x2, y2, r.xmin)
	} else if *x1 > r.xmax {
		clipOneEdge(x1, y1, x2, y2, r.xmax)
	}
	if *y1 < r.ymin {
		clipOneEdge(y1, x1, y2, x2, r.ymin)
	} else if *y1 > r.ymax {
		clipOneEdge(y1, x1, y2, x2, r.ymax)
	}
}

// lineParts: GEOS clip_linestring_parts on a closed coordinate sequence; all = true when every point is inside or on the
// edge (then no parts).
func (r *rectClip) lineParts(cs []Pt) (parts [][]Pt, all bool) {
	n := len(cs)
	if n < 1 {
		return nil, false
	}
	var x0, y0 float64
	addStart := false
	i := 0
	for i < n {
		x, y := cs[i].X, cs[i].Y
		pos := r.pos(x, y)
		if pos == rOut {
			i++
			switch {
			case x < r.xmin:
				for i < n && cs[i].X < r.xmin {
					i++
				}
			case x > r.xmax:
				for i < n && cs[i].X > r.xmax {
					i++
				}
			case y < r.ymin:
				for i < n && cs[i].Y < r.ymin {
					i++
				}
			case y > r.ymax:
				for i < n && cs[i].Y > r.ymax {
					i++
				}
			}
			if i >= n {
				return parts, false
			}
			x, y = cs[i].X, cs[i].Y
			pos = r.pos(x, y)
			x0, y0 = cs[i-1].X, cs[i-1].Y
			r.clipToEdges(&x0, &y0, x, y)
			if pos == rIn {
				addStart = true
			} else if pos == rOut {
				r.clipToEdges(&x, &y, x0, y0)
				prev := r.pos(x0, y0)
				pos = r.pos(x, y)
				if (x0 != x || y0 != y) && onEdge(prev) && onEdge(pos) && !onSameEdge(prev, pos) {
					parts = append(parts, []Pt{{x0, y0}, {x, y}})
				}
			} else {
				if !onSameEdge(pos, r.pos(x0, y0)) {
					addStart = true
				}
			}
			continue
		}
		start := i
		goOut := false
		for !goOut {
			i++
			if i >= n {
				break
			}
			x, y = cs[i].X, cs[i].Y
			prev := pos
			pos = r.pos(x, y)
			if pos == rIn {
				continue
			}
			if pos == rOut {
				goOut = true
				r.clipToEdges(&x, &y, cs[i-1].X, cs[i-1].Y)
				pos = r.pos(x, y)
				through := (x != cs[i].X || y != cs[i].Y) && !onSameEdge(prev, pos)
				if start < i-1 || addStart || through {
					var c []Pt
					if addStart {
						c = append(c, Pt{x0, y0})
						addStart = false
					}
					c = append(c, cs[start:i]...)
					if through {
						c = append(c, Pt{x, y})
					}
					parts = append(parts, c)
				}
			} else if onSameEdge(prev, pos) {
				if start < i-1 || addStart {
					var c []Pt
					if addStart {
						c = append(c, Pt{x0, y0})
						addStart = false
					}
					c = append(c, cs[start:i]...)
					parts = append(parts, c)
				}
				start = i
			}
		}
		if start == 0 && i >= n {
			return nil, true
		}
		if !goOut && (start < i-1 || addStart) {
			var c []Pt
			if addStart {
				c = append(c, Pt{x0, y0})
				addStart = false
			}
			c = append(c, cs[start:i]...)
			parts = append(parts, c)
		}
	}
	return parts, false
}

func reverseLines(ls [][]Pt) [][]Pt {
	out := make([][]Pt, len(ls))
	for i, l := range ls {
		c := make([]Pt, len(l))
		for k := range l {
			c[k] = l[len(l)-1-k]
		}
		out[len(ls)-1-i] = c
	}
	return out
}

// reconnect: the last piece joined to the first when the ring started inside the rectangle.
func reconnect(ls [][]Pt) [][]Pt {
	if len(ls) < 2 {
		return ls
	}
	a, b := ls[0], ls[len(ls)-1]
	if len(a) == 0 || len(b) == 0 || a[0] != b[len(b)-1] {
		return ls
	}
	var c []Pt
	for _, p := range b {
		if len(c) == 0 || c[len(c)-1] != p {
			c = append(c, p)
		}
	}
	for k, p := range a {
		if k == 0 && c[len(c)-1] == p {
			continue
		}
		c = append(c, p)
	}
	out := [][]Pt{c}
	return append(out, ls[1:len(ls)-1]...)
}

func (r *rectClip) cwDone(pos, endpos int, x1, y1, x2, y2 float64) bool {
	return pos&endpos != 0 && ((x1 == r.xmin && y2 >= y1) || (y1 == r.ymax && x2 >= x1) || (x1 == r.xmax && y2 <= y1) ||
		(y1 == r.ymin && x2 <= x1))
}

// dist: the clockwise distance along the rectangle's edges from (x1, y1) to (x2, y2).
func (r *rectClip) dist(x1, y1, x2, y2 float64) float64 {
	d := 0.0
	pos, endpos := r.pos(x1, y1), r.pos(x2, y2)
	for k := 0; k < 8; k++ {
		if r.cwDone(pos, endpos, x1, y1, x2, y2) {
			return d + math.Abs(x2-x1) + math.Abs(y2-y1)
		}
		pos = nextEdge(pos)
		switch {
		case pos&rL != 0:
			d += x1 - r.xmin
			x1 = r.xmin
		case pos&rT != 0:
			d += r.ymax - y1
			y1 = r.ymax
		case pos&rR != 0:
			d += r.xmax - x1
			x1 = r.xmax
		default:
			d += y1 - r.ymin
			y1 = r.ymin
		}
	}
	return d // not on the boundary (GEOS would refuse)
}

func (r *rectClip) closeBoundary(ring []Pt, x1, y1, x2, y2 float64) []Pt {
	endpos, pos := r.pos(x2, y2), r.pos(x1, y1)
	for k := 0; k < 8; k++ {
		if r.cwDone(pos, endpos, x1, y1, x2, y2) {
			if x1 != x2 || y1 != y2 {
				ring = append(ring, Pt{x2, y2})
			}
			return ring
		}
		pos = nextEdge(pos)
		switch {
		case pos&rL != 0:
			x1 = r.xmin
		case pos&rT != 0:
			y1 = r.ymax
		case pos&rR != 0:
			x1 = r.xmax
		default:
			y1 = r.ymin
		}
		ring = append(ring, Pt{x1, y1})
	}
	return append(ring, Pt{x2, y2})
}

// normalizeRing: a closed ring rotated to start at its lowest x (then y).
func normalizeRing(c []Pt) []Pt {
	b := 0
	for k, p := range c {
		if p.X < c[b].X || (p.X == c[b].X && p.Y < c[b].Y) {
			b = k
		}
	}
	if b == 0 {
		return c
	}
	n := len(c)
	out := make([]Pt, 0, n)
	out = append(out, c[b:n-1]...)
	out = append(out, c[:b]...)
	return append(out, out[0])
}

func closedRing(r Ring) []Pt {
	c := make([]Pt, 0, len(r)+1)
	c = append(c, r...)
	return append(c, r[0])
}

// ringLocate: 1 inside, 0 on the boundary, -1 outside (of a closed ring).
func ringLocate(p Pt, c []Pt) int {
	in := false
	for k := 0; k+1 < len(c); k++ {
		a, b := c[k], c[k+1]
		if (a.Y < p.Y && b.Y < p.Y) || (a.Y > p.Y && b.Y > p.Y) {
			continue
		}
		if onSeg(a, b, p) && orient(a, b, p) == 0 {
			return 0
		}
		if (a.Y > p.Y) != (b.Y > p.Y) && p.X < a.X+(p.Y-a.Y)*(b.X-a.X)/(b.Y-a.Y) {
			in = !in
		}
	}
	if in {
		return 1
	}
	return -1
}

func ccw(c []Pt) bool {
	s := 0.0
	for k := 0; k+1 < len(c); k++ {
		s += c[k].X*c[k+1].Y - c[k+1].X*c[k].Y
	}
	return s > 0
}

func (r *rectClip) polygon(p Poly) MPoly {
	shell := closedRing(p[0])
	lines, all := r.lineParts(shell)
	if all {
		return MPoly{p}
	}
	centre := Pt{r.xmin + (r.xmax-r.xmin)/2, r.ymin + (r.ymax-r.ymin)/2}
	if len(lines) == 0 {
		if ringLocate(centre, shell) != 1 {
			return nil
		}
	} else if ccw(shell) {
		lines = reverseLines(lines)
	}
	lines = reconnect(lines)
	var holes []Ring
	for _, h := range p[1:] {
		if len(h) == 0 {
			continue
		}
		hc := closedRing(h)
		hl, in := r.lineParts(hc)
		if in {
			holes = append(holes, h)
		} else if len(hl) > 0 {
			if !ccw(hc) {
				hl = reverseLines(hl)
			}
			lines = append(lines, reconnect(hl)...)
		} else if ringLocate(centre, hc) >= 0 {
			return nil
		}
	}
	// reconnectPolygons
	type sh struct {
		ring  []Pt
		holes []Ring
	}
	var ext []sh
	if len(lines) == 0 {
		ext = append(ext, sh{ring: []Pt{{r.xmin, r.ymin}, {r.xmin, r.ymax}, {r.xmax, r.ymax}, {r.xmax, r.ymin}, {r.xmin, r.ymin}}})
	} else {
		var ring []Pt
		for len(lines) > 0 || ring != nil {
			if ring == nil {
				ring = append([]Pt(nil), lines[0]...)
				lines = lines[1:]
			}
			e, s := ring[len(ring)-1], ring[0]
			own := r.dist(e.X, e.Y, s.X, s.Y)
			best, bd := -1, -1.0
			for k, l := range lines {
				d := r.dist(e.X, e.Y, l[0].X, l[0].Y)
				if bd < 0 || d < bd {
					bd, best = d, k
				}
			}
			if bd < 0 || own < bd {
				ring = r.closeBoundary(ring, e.X, e.Y, s.X, s.Y)
				ring = normalizeRing(ring)
				if len(ring) >= 4 {
					ext = append(ext, sh{ring: ring})
				}
				ring = nil
			} else {
				l := lines[best]
				ring = r.closeBoundary(ring, e.X, e.Y, l[0].X, l[0].Y)
				ring = append(ring, l[1:]...)
				lines = append(lines[:best:best], lines[best+1:]...)
			}
		}
	}
	for _, h := range holes {
		if len(ext) == 1 {
			ext[0].holes = append(ext[0].holes, h)
			continue
		}
		for k := range ext {
			if ringLocate(h[0], ext[k].ring) >= 0 {
				ext[k].holes = append(ext[k].holes, h)
				break
			}
		}
	}
	out := make(MPoly, 0, len(ext))
	for _, e := range ext {
		q := Poly{Ring(e.ring[:len(e.ring)-1])}
		out = append(out, append(q, e.holes...))
	}
	return out
}

// SegmentizeRing: shapely.segmentize (GEOS Densifier) of a ring: every edge longer than tol split into equal parts, repeated
// consecutive points dropped.
func SegmentizeRing(r Ring, tol float64) Ring {
	if len(r) == 0 {
		return r
	}
	c := closedRing(r)
	out := make([]Pt, 0, len(c))
	add := func(p Pt) {
		if len(out) == 0 || out[len(out)-1] != p {
			out = append(out, p)
		}
	}
	for k := 0; k+1 < len(c); k++ {
		p0, p1 := c[k], c[k+1]
		add(p0)
		dx, dy := p1.X-p0.X, p1.Y-p0.Y
		l := math.Sqrt(dx*dx + dy*dy)
		n := int(math.Ceil(l / tol))
		if n > 1 {
			sl := l / float64(n)
			for j := 1; j < n; j++ {
				f := (float64(j) * sl) / l
				add(Pt{p0.X + f*(p1.X-p0.X), p0.Y + f*(p1.Y-p0.Y)})
			}
		} else {
			add(p1)
		}
	}
	add(c[len(c)-1])
	if len(out) > 1 && out[len(out)-1] == out[0] {
		out = out[:len(out)-1]
	}
	return Ring(out)
}
