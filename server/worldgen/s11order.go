package worldgen

import (
	"math"
	"sort"
)

// The rings of an overlay result as GEOS's overlay (OverlayNG) writes them. GEOS cuts the input rings into pieces at the
// nodes (each ring also at its start point), geometry 0's rings first (polygon by polygon, shell then holes), then
// geometry 1's; every piece gives a half edge each way, in that order, and keeps all its input vertices. A result ring is
// built from its first half edge in that order and starts at that half edge's second vertex; polygons come in the order of
// their shells' first half edges, holes in the order of theirs; shells run clockwise, holes counter-clockwise. The
// simplification that follows depends on where a ring starts and on the vertices in the middle of straight stretches
// (Clipper drops them), so the aprons rebuild both. Rings made only of pieces of geometry 1 follow the order of its rings
// as given, which for the aprons is not GEOS's (its rings come from a cascade of unions).

type s11Src struct {
	a, b Pt
	ring int
	idx  int
}

type s11Key3 struct {
	ring int
	pos  float64
	sym  int
}

func (k s11Key3) less(o s11Key3) bool {
	if k.ring != o.ring {
		return k.ring < o.ring
	}
	if k.pos != o.pos {
		return k.pos < o.pos
	}
	return k.sym < o.sym
}

var s11NoKey = s11Key3{math.MaxInt, 0, 0}

// s11Edge: where a result edge lies on its input ring (ring -1: nowhere).
type s11Edge struct {
	ring     int
	sym      bool
	from, to float64 // positions on the input ring (segment index + fraction) of the edge's two ends
}

const s11OnTol = 1e-7

type s11Srcs struct {
	rings []Ring
	segs  []s11Src
	// segments by grid cell (compressed rows: cell c holds idx[start[c]:start[c+1]])
	x0, y0, cell float64
	nx, ny       int
	start, idx   []int32
}

const s11SmallSrcs = 96 // fewer segments: no grid, all are tried

// newS11Srcs: the input rings (geometry 0's, then geometry 1's) with their segments in a grid.
func newS11Srcs(inputs ...MPoly) *s11Srcs {
	S := &s11Srcs{}
	b := EmptyBox()
	for _, m := range inputs {
		for _, p := range m {
			for _, r := range p {
				for i := range r {
					S.segs = append(S.segs, s11Src{r[i], r[(i+1)%len(r)], len(S.rings), i})
					b.Add(r[i])
				}
				S.rings = append(S.rings, r)
			}
		}
	}
	n := len(S.segs)
	if n <= s11SmallSrcs {
		return S
	}
	w, h := b.X1-b.X0, b.Y1-b.Y0
	S.cell = math.Max(math.Max(w, h)/math.Sqrt(float64(n)), 0.5)
	S.x0, S.y0 = b.X0, b.Y0
	S.nx, S.ny = int(w/S.cell)+1, int(h/S.cell)+1
	span := func(s s11Src) (int, int, int, int) {
		return S.cellOf(math.Min(s.a.X, s.b.X)-1e-6, math.Min(s.a.Y, s.b.Y)-1e-6),
			S.rowOf(math.Min(s.a.Y, s.b.Y) - 1e-6),
			S.cellOf(math.Max(s.a.X, s.b.X)+1e-6, 0), S.rowOf(math.Max(s.a.Y, s.b.Y) + 1e-6)
	}
	cnt := make([]int32, S.nx*S.ny+1)
	for _, s := range S.segs {
		i0, j0, i1, j1 := span(s)
		for j := j0; j <= j1; j++ {
			for i := i0; i <= i1; i++ {
				cnt[j*S.nx+i+1]++
			}
		}
	}
	for c := 1; c < len(cnt); c++ {
		cnt[c] += cnt[c-1]
	}
	S.start = append([]int32(nil), cnt...)
	S.idx = make([]int32, cnt[len(cnt)-1])
	for si, s := range S.segs {
		i0, j0, i1, j1 := span(s)
		for j := j0; j <= j1; j++ {
			for i := i0; i <= i1; i++ {
				c := j*S.nx + i
				S.idx[cnt[c]] = int32(si)
				cnt[c]++
			}
		}
	}
	return S
}

func (S *s11Srcs) cellOf(x, _ float64) int {
	return max(0, min(S.nx-1, int(math.Floor((x-S.x0)/S.cell))))
}
func (S *s11Srcs) rowOf(y float64) int { return max(0, min(S.ny-1, int(math.Floor((y-S.y0)/S.cell)))) }

// near: the segments that may hold the point.
func (S *s11Srcs) near(p Pt) []int32 {
	if S.start == nil {
		return nil
	}
	c := S.rowOf(p.Y)*S.nx + S.cellOf(p.X, 0)
	return S.idx[S.start[c]:S.start[c+1]]
}

func s11On(r Ring, j int, p Pt) (float64, bool) {
	a, b := r[j], r[(j+1)%len(r)]
	if p == a {
		return float64(j), true
	}
	if p == b {
		return float64(j) + 1, true
	}
	if SegDist(p, a, b) > s11OnTol {
		return 0, false
	}
	sx, sy := b.X-a.X, b.Y-a.Y
	l2 := sx*sx + sy*sy
	if l2 == 0 {
		return float64(j), true
	}
	return float64(j) + math.Max(0, math.Min(1, ((p.X-a.X)*sx+(p.Y-a.Y)*sy)/l2)), true
}

// source: the input piece under the edge u -> w with the lowest rank, and the input vertices strictly between u and w.
func (S *s11Srcs) source(u, w Pt) (s11Edge, []Pt, []float64) {
	rings, segs := S.rings, S.segs
	on := s11On
	m := Pt{(u.X + w.X) / 2, (u.Y + w.Y) / 2}
	dx, dy := w.X-u.X, w.Y-u.Y
	L := math.Hypot(dx, dy)
	best := s11Src{ring: math.MaxInt}
	bsym := false
	try := func(si int32) {
		s := segs[si]
		if s.ring > best.ring || (s.ring == best.ring && s.idx >= best.idx) {
			return
		}
		sx, sy := s.b.X-s.a.X, s.b.Y-s.a.Y
		sl := math.Hypot(sx, sy)
		if sl == 0 || math.Abs(dx*sy-dy*sx) > 1e-6*L*sl || SegDist(m, s.a, s.b) > s11OnTol {
			return
		}
		best, bsym = s, dx*sx+dy*sy < 0
	}
	if L > 0 {
		if S.start == nil {
			for i := range segs {
				try(int32(i))
			}
		} else {
			for _, si := range S.near(m) {
				try(si)
			}
		}
	}
	if best.ring == math.MaxInt {
		return s11Edge{ring: -1}, nil, nil
	}
	r := rings[best.ring]
	n := len(r)
	step := 1
	if bsym {
		step = -1
	}
	// u lies on this segment or one before it (along the way the edge runs), w on this one or one after
	ju, jw := best.idx, best.idx
	pu, pw := 0.0, 0.0
	found := false
	for k := 0; k < n; k++ {
		if p, ok := on(r, ju, u); ok {
			pu, found = p, true
			break
		}
		ju = ((ju-step)%n + n) % n
	}
	if !found {
		return s11Edge{ring: -1}, nil, nil
	}
	found = false
	for k := 0; k < n; k++ {
		if p, ok := on(r, jw, w); ok {
			pw, found = p, true
			break
		}
		jw = ((jw+step)%n + n) % n
	}
	if !found {
		return s11Edge{ring: -1}, nil, nil
	}
	var mid []Pt
	var mpos []float64
	if !bsym {
		for j := ju; j != jw; j = (j + 1) % n {
			v := (j + 1) % n
			if r[v] != u && r[v] != w {
				mid, mpos = append(mid, r[v]), append(mpos, float64(v))
			}
		}
	} else {
		for j := ju; j != jw; j = ((j-1)%n + n) % n {
			if r[j] != u && r[j] != w {
				mid, mpos = append(mid, r[j]), append(mpos, float64(j))
			}
		}
	}
	for _, v := range mid { // the walk went the wrong way round (an edge on a ring touching itself)
		if SegDist(v, u, w) > s11OnTol {
			return s11Edge{ring: -1}, nil, nil
		}
	}
	if pu >= float64(n) {
		pu -= float64(n)
	}
	if pw >= float64(n) {
		pw -= float64(n)
	}
	return s11Edge{ring: best.ring, sym: bsym, from: pu, to: pw}, mid, mpos
}

// expand: the ring with the input vertices its edges pass, and each edge's source.
func (S *s11Srcs) expand(r Ring) (Ring, []s11Edge) {
	var pts Ring
	var es []s11Edge
	for i := range r {
		u, w := r[i], r[(i+1)%len(r)]
		e, mid, mpos := S.source(u, w)
		pts = append(pts, u)
		if e.ring < 0 {
			es = append(es, e)
			continue
		}
		last := e.from
		for k, v := range mid {
			es = append(es, s11Edge{e.ring, e.sym, last, mpos[k]})
			pts = append(pts, v)
			last = mpos[k]
		}
		es = append(es, s11Edge{e.ring, e.sym, last, e.to})
	}
	return pts, es
}

// s11Expand: the result's rings with the input vertices on their edges put back (GEOS keeps them, Clipper drops those in
// the middle of straight stretches).
func s11Expand(res MPoly, inputs ...MPoly) MPoly {
	if len(res) == 0 {
		return res
	}
	S := newS11Srcs(inputs...)
	for _, p := range res {
		for k, r := range p {
			p[k], _ = S.expand(r)
		}
	}
	return res
}

// s11GeosOrder: the overlay result res of the inputs (geometry 0, then geometry 1) as GEOS writes it.
func s11GeosOrder(res MPoly, inputs ...MPoly) MPoly {
	S := newS11Srcs(inputs...)
	type oring struct {
		r   Ring
		key s11Key3
	}
	order := func(r Ring) oring {
		pts, es := S.expand(r)
		n := len(pts)
		// pieces: runs of edges along one input ring, one way, cut at the input ring's start point
		starts := make([]bool, n)
		for i := range es {
			p, e := es[(i-1+n)%n], es[i]
			starts[i] = e.ring < 0 || p.ring != e.ring || p.sym != e.sym || p.to != e.from || e.from == 0
		}
		best, bi := s11NoKey, -1
		for i := 0; i < n; i++ {
			if !starts[i] || es[i].ring < 0 {
				continue
			}
			k := s11Key3{es[i].ring, es[i].from, 0}
			if es[i].sym { // the piece starts (in input order) where the run ends
				j := i
				for !starts[(j+1)%n] && (j+1)%n != i {
					j = (j + 1) % n
				}
				k = s11Key3{es[i].ring, es[j].to, 1}
			}
			if k.less(best) {
				best, bi = k, i
			}
		}
		if bi < 0 {
			return oring{r, s11NoKey}
		}
		s := (bi + 1) % n
		return oring{append(append(Ring{}, pts[s:]...), pts[:s]...), best}
	}
	type poly struct {
		shell oring
		holes []oring
	}
	ps := make([]poly, len(res))
	for i, p := range res {
		ps[i].shell = order(geosOrient(p[0], true))
		for _, h := range p[1:] {
			ps[i].holes = append(ps[i].holes, order(geosOrient(h, false)))
		}
		sort.SliceStable(ps[i].holes, func(a, b int) bool { return ps[i].holes[a].key.less(ps[i].holes[b].key) })
	}
	sort.SliceStable(ps, func(a, b int) bool { return ps[a].shell.key.less(ps[b].shell.key) })
	out := make(MPoly, len(ps))
	for i, p := range ps {
		q := Poly{p.shell.r}
		for _, h := range p.holes {
			q = append(q, h.r)
		}
		out[i] = q
	}
	return out
}
