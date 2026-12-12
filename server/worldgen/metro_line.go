package worldgen

import (
	"fmt"
	"math"
	"sort"
	"strconv"
)

// Metro stage: chaining the mapped tracks, pairing them into centrelines, smoothing, stations, final resampling.

type mWay struct {
	P      []Pt
	k0, k1 string // end node keys (lon, lat rounded to 7 decimals)
	kind   int
}

func metroLLKey(p LL) string {
	return strconv.FormatFloat(p[0], 'f', 7, 64) + "," + strconv.FormatFloat(p[1], 'f', 7, 64)
}

func (m *metro) logf(f string, a ...any) { m.log(fmt.Sprintf(f, a...)) }

func hyp(x, y float64) float64 { return math.Hypot(x, y) }
func ptDist(a, b Pt) float64   { return math.Hypot(b.X-a.X, b.Y-a.Y) }
func norm2(p Pt) float64       { return math.Sqrt(p.X*p.X + p.Y*p.Y) }
func dot2(a, b Pt) float64     { return a.X*b.X + a.Y*b.Y }
func sub2(a, b Pt) Pt          { return Pt{a.X - b.X, a.Y - b.Y} }
func revPts(p []Pt) []Pt {
	q := make([]Pt, len(p))
	for i := range p {
		q[i] = p[len(p)-1-i]
	}
	return q
}
func revInts(p []int) []int {
	q := make([]int, len(p))
	for i := range p {
		q[i] = p[len(p)-1-i]
	}
	return q
}

// chain: join ways end to end through nodes used by exactly two way ends -> (points, kind per segment).
func mChain(ways []*mWay) (outP [][]Pt, outK [][]int) {
	deg := map[string]int{}
	adj := map[string][]int{}
	for i, w := range ways {
		for _, k := range []string{w.k0, w.k1} {
			deg[k]++
			adj[k] = append(adj[k], i)
		}
	}
	used := make([]bool, len(ways))
	type sq struct {
		j   int
		rev bool
	}
	for i := range ways {
		if used[i] {
			continue
		}
		used[i] = true
		seq := []sq{{i, false}}
		for _, fwd := range []bool{true, false} {
			k := ways[i].k0
			if fwd {
				k = ways[i].k1
			}
			for deg[k] == 2 {
				j := -1
				for _, c := range adj[k] {
					if !used[c] {
						j = c
						break
					}
				}
				if j < 0 {
					break
				}
				used[j] = true
				w := ways[j]
				if fwd {
					rev := w.k1 == k
					seq = append(seq, sq{j, rev})
					if rev {
						k = w.k0
					} else {
						k = w.k1
					}
				} else {
					rev := w.k0 == k
					seq = append([]sq{{j, rev}}, seq...)
					if rev {
						k = w.k1
					} else {
						k = w.k0
					}
				}
			}
		}
		var P []Pt
		var K []int
		for _, e := range seq {
			q := ways[e.j].P
			if e.rev {
				q = revPts(q)
			}
			if len(P) > 0 {
				q = q[1:]
			}
			P = append(P, q...)
			for range q {
				K = append(K, ways[e.j].kind)
			}
		}
		outP = append(outP, P)
		outK = append(outK, K[1:])
	}
	return
}

// cumLen: chainage of each point of a polyline.
func cumLen(P []Pt) []float64 {
	s := make([]float64, len(P))
	for i := 1; i < len(P); i++ {
		s[i] = s[i-1] + hyp(P[i].X-P[i-1].X, P[i].Y-P[i-1].Y)
	}
	return s
}

// npInterp: numpy.interp of x on (xp, fp), xp increasing.
func npInterp(xs, xp, fp []float64) []float64 {
	out := make([]float64, len(xs))
	n := len(xp)
	for i, x := range xs {
		// largest j with xp[j] <= x
		j := sort.Search(n, func(k int) bool { return xp[k] > x }) - 1
		switch {
		case j < 0:
			out[i] = fp[0]
		case j >= n-1:
			out[i] = fp[n-1]
		case xp[j] == x:
			out[i] = fp[j]
		default:
			slope := (fp[j+1] - fp[j]) / (xp[j+1] - xp[j])
			out[i] = slope*(x-xp[j]) + fp[j]
		}
	}
	return out
}

// resample: polyline -> points every `step` m (last point kept), their chainage and, with nK > 0, the index of the segment
// each falls on (for per-segment values; clipped to nK - 1).
func resample(P []Pt, step float64, nK int) ([]Pt, []float64, []int) {
	s := cumLen(P)
	L := s[len(s)-1]
	n := max(2, int(math.RoundToEven(L/step))+1)
	ss := make([]float64, n)
	dl := L / float64(n-1)
	for i := range ss {
		ss[i] = float64(i) * dl
	}
	ss[n-1] = L
	xs, zs := make([]float64, len(P)), make([]float64, len(P))
	for i, p := range P {
		xs[i], zs[i] = p.X, p.Y
	}
	x, z := npInterp(ss, s, xs), npInterp(ss, s, zs)
	Q := make([]Pt, n)
	for i := range Q {
		Q[i] = Pt{x[i], z[i]}
	}
	var seg []int
	if nK > 0 {
		seg = make([]int, n)
		for i, v := range ss {
			k := sort.Search(len(s), func(q int) bool { return s[q] > v }) - 1 // searchsorted right - 1
			seg[i] = min(max(k, 0), nK-1)
		}
	}
	return Q, ss, seg
}

// gradient: numpy.gradient along a polyline (central differences, one-sided at the ends).
func gradient(Q []Pt) []Pt {
	n := len(Q)
	t := make([]Pt, n)
	if n < 2 {
		return t
	}
	t[0] = sub2(Q[1], Q[0])
	t[n-1] = sub2(Q[n-1], Q[n-2])
	for i := 1; i < n-1; i++ {
		t[i] = Pt{(Q[i+1].X - Q[i-1].X) / 2.0, (Q[i+1].Y - Q[i-1].Y) / 2.0}
	}
	return t
}

func unitTangents(Q []Pt, floor float64) []Pt {
	t := gradient(Q)
	for i, v := range t {
		l := hyp(v.X, v.Y)
		if floor > 0 {
			l = math.Max(floor, l)
		}
		t[i] = Pt{v.X / l, v.Y / l}
	}
	return t
}

// pairwiseSum: numpy's pairwise summation of a contiguous float64 array.
func pairwiseSum(a []float64) float64 {
	n := len(a)
	if n < 8 {
		s := 0.0
		for _, v := range a {
			s += v
		}
		return s
	}
	if n <= 128 {
		var r [8]float64
		copy(r[:], a[:8])
		i := 8
		for ; i < n-n%8; i += 8 {
			for k := 0; k < 8; k++ {
				r[k] += a[i+k]
			}
		}
		s := ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]))
		for ; i < n; i++ {
			s += a[i]
		}
		return s
	}
	n2 := n / 2
	n2 -= n2 % 8
	return pairwiseSum(a[:n2]) + pairwiseSum(a[n2:])
}

func npMean(a []float64) float64 { return pairwiseSum(a) / float64(len(a)) }

// gaussian1d: scipy.ndimage.gaussian_filter1d(v, sigma, mode='nearest') (truncate 4).
func gaussian1d(v []float64, sigma float64) []float64 {
	lw := int(4.0*sigma + 0.5)
	w := make([]float64, 2*lw+1)
	s2 := sigma * sigma
	for i := range w {
		x := float64(i - lw)
		w[i] = math.Exp(-0.5 / s2 * (x * x))
	}
	sum := pairwiseSum(w)
	for i := range w {
		w[i] /= sum
	}
	n := len(v)
	at := func(i int) float64 { return v[min(max(i, 0), n-1)] }
	out := make([]float64, n)
	for i := 0; i < n; i++ {
		o := v[i] * w[lw]
		for jj := -lw; jj < 0; jj++ {
			o += (at(i+jj) + at(i-jj)) * w[lw+jj]
		}
		out[i] = o
	}
	return out
}

// ------------------------------------------------------------------------------------------ centrelines from the paired tracks
type mSample struct {
	c       int
	s, x, z float64
	dx, dz  float64
	k       int
}

type mRun struct {
	c    int
	P    []Pt
	K    []int
	pair []bool
}

func (m *metro) centrelines() {
	cp, ck := mChain(m.run)
	type ch struct {
		P []Pt
		K []int
		L float64
	}
	var chains []ch
	for i := range cp {
		if L := polyLen(cp[i]); L > 60 {
			chains = append(chains, ch{cp[i], ck[i], L})
		}
	}
	sort.SliceStable(chains, func(i, j int) bool { return -chains[i].L < -chains[j].L })
	// samples every 2 m with their direction
	var S []mSample
	for ci, c := range chains {
		Q, ss, seg := resample(c.P, 2.0, len(c.K))
		dd := unitTangents(Q, 1e-9)
		for i := range Q {
			S = append(S, mSample{ci, ss[i], Q[i].X, Q[i].Y, dd[i].X, dd[i].Y, c.K[seg[i]]})
		}
	}
	grid := newPtGrid(S, 40.0)
	partner := make([]int, len(S))
	for i := range S {
		best, bd := -1, 1e9
		a := &S[i]
		grid.ball(a.x, a.z, 40.0, func(j int) {
			b := &S[j]
			if b.c == a.c && math.Abs(b.s-a.s) < 400 {
				return
			}
			if math.Abs(a.dx*b.dx+a.dz*b.dz) < 0.88 {
				return
			}
			dj := hyp(b.x-a.x, b.z-a.z)
			if dj < bd || (dj == bd && j < best) { // the first nearest in index order
				best, bd = j, dj
			}
		})
		partner[i] = best
	}
	emitted := make([]bool, len(S))
	var runs []*mRun
	var cur *mRun
	for i := range S { // samples are already in (chain, chainage) order
		a := &S[i]
		if cur != nil && a.c != cur.c {
			runs = append(runs, cur)
			cur = nil
		}
		if emitted[i] {
			if cur != nil {
				runs = append(runs, cur)
				cur = nil
			}
			continue
		}
		j := partner[i]
		if cur == nil {
			cur = &mRun{c: a.c}
		}
		var k int
		if j >= 0 {
			b := &S[j]
			cur.P = append(cur.P, Pt{(a.x + b.x) / 2, (a.z + b.z) / 2})
			cur.pair = append(cur.pair, true)
			// the partner track's neighbourhood is covered by this run
			grid.ball(b.x, b.z, 14.0, func(q int) {
				if S[q].c == b.c && math.Abs(S[q].s-b.s) < 14 {
					emitted[q] = true
				}
			})
			switch {
			case a.k == b.k:
				k = a.k
			case a.k == 0 || b.k == 0:
				k = min(a.k, b.k)
			default:
				k = max(a.k, b.k)
			}
		} else {
			cur.P = append(cur.P, Pt{a.x, a.z})
			cur.pair = append(cur.pair, false)
			k = a.k
		}
		cur.K = append(cur.K, k)
		emitted[i] = true
	}
	if cur != nil {
		runs = append(runs, cur)
	}
	// keep paired stretches; unpaired stretches (turn-back loops, single leads) longer than 150 m stay as single-track pieces
	var pieces []*mPiece
	for _, r := range runs {
		if len(r.P) < 30 {
			continue
		}
		// split where pairing switches on/off for long stretches
		start := 0
		for i := 1; i <= len(r.P); i++ {
			if i == len(r.P) || r.pair[i] != r.pair[start] {
				if i-start >= 50 || (r.pair[start] && i-start >= 25) {
					pieces = append(pieces, &mPiece{P: r.P[start:i:i], K: r.K[start:i:i], Pair: r.pair[start]})
				}
				start = i
			}
		}
	}
	remove := func(b *mPiece) {
		out := pieces[:0]
		for _, q := range pieces {
			if q != b {
				out = append(out, q)
			}
		}
		pieces = out
	}
	orient := func(p *mPiece, r bool) ([]Pt, []int) {
		if r {
			return revPts(p.P), revInts(p.K)
		}
		return p.P, p.K
	}
	combos := [3][2]bool{{false, false}, {true, false}, {false, true}}
	// join pieces whose ends meet (a run broken by a short gap)
	for changed := true; changed; {
		changed = false
	outer:
		for _, a := range pieces {
			for _, b := range pieces {
				if a == b {
					continue
				}
				for _, rr := range combos {
					A, KA := orient(a, rr[0])
					B, KB := orient(b, rr[1])
					if ptDist(A[len(A)-1], B[0]) < 16 && a.Pair == b.Pair {
						ta, tb := sub2(A[len(A)-1], A[len(A)-4]), sub2(B[3], B[0])
						if dot2(ta, tb)/(norm2(ta)*norm2(tb)+1e-9) > 0.8 {
							a.P = append(append([]Pt{}, A...), B...)
							a.K = append(append([]int{}, KA...), KB...)
							remove(b)
							changed = true
							break outer
						}
					}
				}
			}
		}
	}
	keep := pieces[:0]
	for _, p := range pieces {
		if p.Pair || len(p.P) > 75 {
			keep = append(keep, p)
		}
	}
	pieces = keep
	has := func(a *mPiece) bool {
		for _, q := range pieces {
			if q == a {
				return true
			}
		}
		return false
	}
	// two single pieces running side by side (tracks far apart, e.g. around a depot fork): average them into one paired piece
	var singles []*mPiece
	for _, p := range pieces {
		if !p.Pair {
			singles = append(singles, p)
		}
	}
	for _, a := range singles {
		if !has(a) {
			continue
		}
		for _, b := range singles {
			if b == a || !has(b) {
				continue
			}
			LB := Line(b.P)
			cnt := 0
			for _, q := range a.P {
				if LB.DistPt(q) < 70 {
					cnt++
				}
			}
			if float64(cnt)/float64(len(a.P)) < 0.85 {
				continue
			}
			M := make([]Pt, len(a.P))
			for i, q := range a.P {
				r := LB.Interpolate(LB.Locate(q))
				M[i] = Pt{(q.X + r.X) / 2, (q.Y + r.Y) / 2}
			}
			a.P = M
			a.Pair = true
			remove(b)
			break
		}
	}
	// assemble lines: join piece ends that continue each other (gaps up to 170 m where the pairing failed)
	for changed := true; changed; {
		changed = false
		var best *struct {
			gl     float64
			a, b   *mPiece
			ra, rb bool
		}
		for _, a := range pieces {
			for _, b := range pieces {
				if a == b {
					continue
				}
				for _, rr := range combos {
					A, _ := orient(a, rr[0])
					B, _ := orient(b, rr[1])
					gap := sub2(B[0], A[len(A)-1])
					gl := norm2(gap)
					if gl > 170 || len(A) < 8 || len(B) < 8 {
						continue
					}
					ta, tb := sub2(A[len(A)-1], A[len(A)-8]), sub2(B[7], B[0])
					la, lb := norm2(ta), norm2(tb)
					ta, tb = Pt{ta.X / la, ta.Y / la}, Pt{tb.X / lb, tb.Y / lb}
					if dot2(ta, tb) < 0.85 {
						continue
					}
					if gl > 5 {
						gu := Pt{gap.X / gl, gap.Y / gl}
						if dot2(gu, ta) < 0.85 || dot2(gu, tb) < 0.85 {
							continue
						}
					}
					if best == nil || gl < best.gl {
						best = &struct {
							gl     float64
							a, b   *mPiece
							ra, rb bool
						}{gl, a, b, rr[0], rr[1]}
					}
				}
			}
		}
		if best != nil {
			a, b := best.a, best.b
			A, KA := orient(a, best.ra)
			B, KB := orient(b, best.rb)
			nfill := int(math.Floor(best.gl / 2))
			P := append([]Pt{}, A...)
			K := append([]int{}, KA...)
			e0, e1 := A[len(A)-1], B[0]
			for k := 0; k < nfill; k++ {
				f := float64(k + 1)
				P = append(P, Pt{e0.X + (e1.X-e0.X)*f/float64(nfill+1), e0.Y + (e1.Y-e0.Y)*f/float64(nfill+1)})
				if float64(k) < float64(nfill)/2 {
					K = append(K, KA[len(KA)-1])
				} else {
					K = append(K, KB[0])
				}
			}
			a.P = append(P, B...)
			a.K = append(K, KB...)
			a.Pair = a.Pair || b.Pair
			remove(b)
			changed = true
		}
	}
	keep = nil
	for _, p := range pieces {
		if len(p.P) > 60 && (p.Pair || len(p.P) > 100) {
			keep = append(keep, p)
		}
	}
	pieces = keep
	s := "["
	for i, p := range pieces {
		if i > 0 {
			s += ", "
		}
		s += fmt.Sprintf("(%d, %s)", int(math.RoundToEven(float64(len(p.P))*2)), pyBool(p.Pair))
	}
	m.logf("centreline pieces %d %s]", len(pieces), s)
	m.pieces = pieces
}

func pyBool(b bool) string {
	if b {
		return "True"
	}
	return "False"
}

func polyLen(P []Pt) float64 {
	s := 0.0
	for i := 1; i < len(P); i++ {
		s += hyp(P[i].X-P[i-1].X, P[i].Y-P[i-1].Y)
	}
	return s
}

// ptGrid: a bucket grid over sample positions for radius queries (cKDTree.query_ball_point; candidates in no set order).
type ptGrid struct {
	cell   float64
	x0, z0 float64
	nx, nz int
	cells  [][]int32
	S      []mSample
}

func newPtGrid(S []mSample, cell float64) *ptGrid {
	b := EmptyBox()
	for _, s := range S {
		b.Add(Pt{s.x, s.z})
	}
	g := &ptGrid{cell: cell, x0: b.X0, z0: b.Y0, S: S}
	g.nx, g.nz = int((b.X1-b.X0)/cell)+1, int((b.Y1-b.Y0)/cell)+1
	g.cells = make([][]int32, g.nx*g.nz)
	for i, s := range S {
		c := int((s.z-g.z0)/cell)*g.nx + int((s.x-g.x0)/cell)
		g.cells[c] = append(g.cells[c], int32(i))
	}
	return g
}

func (g *ptGrid) ball(x, z, r float64, f func(i int)) {
	x0, x1 := max(0, int(math.Floor((x-r-g.x0)/g.cell))), min(g.nx-1, int(math.Floor((x+r-g.x0)/g.cell)))
	z0, z1 := max(0, int(math.Floor((z-r-g.z0)/g.cell))), min(g.nz-1, int(math.Floor((z+r-g.z0)/g.cell)))
	for cz := z0; cz <= z1; cz++ {
		for cx := x0; cx <= x1; cx++ {
			for _, i := range g.cells[cz*g.nx+cx] {
				s := &g.S[i]
				if hyp(s.x-x, s.z-z) <= r {
					f(int(i))
				}
			}
		}
	}
}

// ------------------------------------------------------------------------------------------ stations
func (m *metro) stations() {
	var stn []*mStation
	for _, n := range m.in.Map.Nodes {
		t := n.Tags
		if t["station"] == "subway" || (t["railway"] == "station" && t["subway"] == "yes") {
			p := Proj(n.Lon, n.Lat)
			stn = append(stn, &mStation{Osm: OID{n.N, n.X}, Name: t["name"], NameEn: t["name:en"], X: p.X, Z: p.Y})
		}
	}
	for _, a := range m.in.Map.Areas { // stations mapped only as areas (Sergeli)
		t := a.Tags
		if t["station"] == "subway" && t["railway"] == "station" {
			c := Poly{Ring(ProjAll(a.Rings[0].Outer))}.Centroid()
			near := false
			for _, s := range stn {
				if ptDist(c, Pt{s.X, s.Z}) < 150 {
					near = true
					break
				}
			}
			if !near {
				stn = append(stn, &mStation{Osm: OID{a.N, a.X}, Name: t["name"], NameEn: t["name:en"], X: c.X, Z: c.Y})
			}
		}
	}
	m.logf("stations %d", len(stn))
	m.stn = stn
}

func (m *metro) smoothPiece(p *mPiece) {
	K0 := p.K
	if len(p.K) == len(p.P) {
		K0 = p.K[:len(p.K)-1]
	}
	P, ss, seg := resample(p.P, 2.0, len(K0))
	K := make([]int, len(seg))
	for i, s := range seg {
		K[i] = K0[s]
	}
	// kind per sample: drop flickers shorter than 24 m
	for it := 0; it < 2; it++ {
		for i := 0; i < len(K); {
			j := i
			for j < len(K) && K[j] == K[i] {
				j++
			}
			if j-i < 12 && i > 0 && j < len(K) {
				for q := i; q < j; q++ {
					K[q] = K[i-1]
				}
			}
			i = j
		}
	}
	// cut folds at the ends (a chain that turns back on itself at a buffer or loop)
	fold := func(i int) bool {
		a, b := sub2(P[i], P[i-3]), sub2(P[i+3], P[i])
		return dot2(a, b) < 0.5*norm2(a)*norm2(b)
	}
	e := len(P)
	for i := len(P) - 4; i > max(3, len(P)-150); i-- {
		if fold(i) {
			e = i
		}
	}
	b0 := 0
	for i := 3; i < min(len(P)-4, 150); i++ {
		if fold(i) {
			b0 = i + 1
		}
	}
	if e < b0 {
		e = b0
	}
	P, ss, K = P[b0:e], append([]float64{}, ss[b0:e]...), K[b0:e]
	s0 := ss[0]
	for i := range ss {
		ss[i] -= s0
	}
	xs, zs := make([]float64, len(P)), make([]float64, len(P))
	for i, q := range P {
		xs[i], zs[i] = q.X, q.Y
	}
	gx, gz := gaussian1d(xs, 14), gaussian1d(zs, 14)
	// keep the ends where they were (portals of single pieces, buffer stops)
	L := ss[len(ss)-1]
	out := make([]Pt, len(P))
	for i := range P {
		w := math.Min(math.Max(math.Min(ss[i], L-ss[i])/30.0, 0), 1)
		out[i] = Pt{P[i].X*(1-w) + gx[i]*w, P[i].Y*(1-w) + gz[i]*w}
	}
	p.P, p.K = out, append([]int{}, K...)
}

const mStraight, mBlend = 72.0, 140.0

func (m *metro) alignments() {
	keep := m.pieces[:0]
	for _, p := range m.pieces {
		if p.Pair || float64(len(p.P))*2 > 400 {
			keep = append(keep, p)
		}
	}
	m.pieces = keep
	for _, p := range m.pieces {
		m.smoothPiece(p)
	}
	// assign stations to pieces, straighten each station's stretch
	var stn []*mStation
	for _, st := range m.stn {
		bi, bd, bs := -1, 0.0, 0.0
		q := Pt{st.X, st.Z}
		for pi, p := range m.pieces {
			L := Line(p.P)
			d := L.DistPt(q)
			if d < 70 && (bi < 0 || d < bd) {
				bi, bd, bs = pi, d, L.Locate(q)
			}
		}
		if bi >= 0 {
			st.Piece, st.S = bi, bs
			stn = append(stn, st)
		}
	}
	// two mapped nodes of the same interchange on one line? keep distinct; stations closer than 160 m along a piece: keep the first
	sort.SliceStable(stn, func(i, j int) bool {
		if stn[i].Piece != stn[j].Piece {
			return stn[i].Piece < stn[j].Piece
		}
		return stn[i].S < stn[j].S
	})
	var kept []*mStation
	for _, s := range stn {
		if len(kept) > 0 && kept[len(kept)-1].Piece == s.Piece && math.Abs(kept[len(kept)-1].S-s.S) < 160 {
			continue
		}
		kept = append(kept, s)
	}
	m.stn = kept
	for pi, p := range m.pieces {
		P := p.P
		ss := cumLen(P)
		for _, st := range m.onPiece(pi) {
			var idx []int
			for i, s := range ss {
				if math.Abs(s-st.S) <= mStraight {
					idx = append(idx, i)
				}
			}
			if len(idx) < 5 {
				continue
			}
			c, u := principalAxis(P, idx)
			np := make([]Pt, len(P))
			for i := range P {
				d := math.Abs(ss[i] - st.S)
				w := 1.0
				if d > mStraight {
					w = math.Min(math.Max(1-(d-mStraight)/mBlend, 0), 1)
				}
				w = w * w * (3 - 2*w)
				pr := (P[i].X-c.X)*u.X + (P[i].Y-c.Y)*u.Y
				px, pz := c.X+pr*u.X, c.Y+pr*u.Y
				np[i] = Pt{P[i].X*(1-w) + px*w, P[i].Y*(1-w) + pz*w}
			}
			P = np
		}
		p.P = P
	}
	// ease curves tighter than 160 m (OSM kinks, station blends) by local Laplacian smoothing outside the station straights
	for pi, p := range m.pieces {
		m.ease(p, m.onPiece(pi))
	}
	// final resampling every D metres, tangents, chainage
	for pi, p := range m.pieces {
		s0 := cumLen(p.P)
		Q, ss, _ := resample(p.P, mD, 0)
		K := make([]int, len(ss))
		for i, v := range ss {
			k := sort.SearchFloat64s(s0, v) // searchsorted left
			K[i] = p.K[min(max(k, 0), len(p.K)-1)]
		}
		p.Q, p.S, p.KS, p.T = Q, ss, K, unitTangents(Q, 0)
		for _, st := range m.onPiece(pi) {
			st.S = Line(Q).Locate(Pt{st.X, st.Z})
		}
	}
	s := "["
	for i, p := range m.pieces {
		if i > 0 {
			s += ", "
		}
		cnt := map[int]int{}
		var order []int
		for _, k := range p.KS {
			if cnt[k] == 0 {
				order = append(order, k)
			}
			cnt[k]++
		}
		sort.SliceStable(order, func(a, b int) bool { return cnt[order[a]] > cnt[order[b]] })
		cs := ""
		for j, k := range order {
			if j > 0 {
				cs += ", "
			}
			cs += fmt.Sprintf("%d: %d", k, cnt[k])
		}
		s += fmt.Sprintf("(%d, Counter({%s}))", int(math.RoundToEven(p.S[len(p.S)-1])), cs)
	}
	m.logf("pieces %s]", s)
}

func (m *metro) onPiece(pi int) []*mStation {
	var out []*mStation
	for _, s := range m.stn {
		if s.Piece == pi {
			out = append(out, s)
		}
	}
	return out
}

// principalAxis: mean and main direction of the points P[idx] (the first right singular vector of the centred points).
func principalAxis(P []Pt, idx []int) (Pt, Pt) {
	cx, cz := 0.0, 0.0
	for _, i := range idx {
		cx += P[i].X
		cz += P[i].Y
	}
	cx /= float64(len(idx))
	cz /= float64(len(idx))
	sxx, sxz, szz := 0.0, 0.0, 0.0
	for _, i := range idx {
		dx, dz := P[i].X-cx, P[i].Y-cz
		sxx += dx * dx
		sxz += dx * dz
		szz += dz * dz
	}
	th := 0.5 * math.Atan2(2*sxz, sxx-szz)
	return Pt{cx, cz}, Pt{math.Cos(th), math.Sin(th)}
}

func pyMod(a, b float64) float64 {
	r := math.Mod(a, b)
	if r != 0 && (b < 0) != (r < 0) {
		r += b
	}
	return r
}

func (m *metro) ease(p *mPiece, sts []*mStation) {
	P := append([]Pt{}, p.P...)
	n := len(P)
	ss := cumLen(P)
	fixed := make([]bool, n)
	for i := 0; i < 3 && i < n; i++ {
		fixed[i], fixed[n-1-i] = true, true
	}
	for _, st := range sts {
		for i := range ss {
			if math.Abs(ss[i]-st.S) <= mStraight+4 {
				fixed[i] = true
			}
		}
	}
	// ease in over 40 m from a fixed stretch (distance in samples to the nearest fixed one)
	wfix := make([]float64, n)
	last := -1 << 30
	dist := make([]float64, n)
	for i := 0; i < n; i++ {
		if fixed[i] {
			last = i
		}
		dist[i] = float64(i - last)
	}
	last = 1 << 30
	for i := n - 1; i >= 0; i-- {
		if fixed[i] {
			last = i
		}
		dist[i] = math.Min(dist[i], float64(last-i))
		wfix[i] = math.Min(math.Max(dist[i]*2.0/40.0, 0), 1)
	}
	// segment angles and lengths, and which interior points sit on a curve tighter than 170 m; after each step only the
	// segments next to a moved point are measured again (the same arithmetic as measuring them all)
	segA, segL := make([]float64, n), make([]float64, n)
	seg := func(k int) {
		d := sub2(P[k+1], P[k])
		segA[k], segL[k] = math.Atan2(d.Y, d.X), hyp(d.X, d.Y)
	}
	tightV := make([]bool, n)
	vert := func(i int) {
		da := math.Abs(pyMod(segA[i]-segA[i-1]+math.Pi, 2*math.Pi) - math.Pi)
		L := (segL[i-1] + segL[i]) / 2
		tightV[i] = L/math.Max(da, 1e-9) < 170
	}
	for k := 0; k+1 < n; k++ {
		seg(k)
	}
	for i := 1; i+1 < n; i++ {
		vert(i)
	}
	mask := make([]int, n) // iteration stamp
	segStamp := make([]int, n)
	var moved []int
	var next []Pt
	for it := 1; it <= 3000; it++ {
		tight := false
		moved = moved[:0]
		hiMark := 0
		for i := 1; i+1 < n; i++ {
			if !tightV[i] {
				continue
			}
			tight = true
			for q := max(1, i-12, hiMark); q < min(n-1, i+13); q++ {
				if mask[q] != it {
					mask[q] = it
					if !fixed[q] {
						moved = append(moved, q)
					}
				}
			}
			hiMark = max(hiMark, min(n-1, i+13))
		}
		if !tight || len(moved) == 0 {
			break
		}
		next = next[:0]
		for _, i := range moved {
			a, b := P[i-1], P[i+1]
			avg := Pt{(a.X + b.X) / 2, (a.Y + b.Y) / 2}
			next = append(next, Pt{P[i].X + 0.5*(wfix[i]*(avg.X-P[i].X)), P[i].Y + 0.5*(wfix[i]*(avg.Y-P[i].Y))})
		}
		for k, i := range moved {
			P[i] = next[k]
		}
		for _, i := range moved {
			for _, k := range []int{i - 1, i} {
				if segStamp[k] != it {
					segStamp[k] = it
					seg(k)
				}
			}
		}
		for _, i := range moved {
			for _, v := range []int{i - 1, i, i + 1} {
				if v >= 1 && v+1 < n {
					vert(v)
				}
			}
		}
	}
	p.P = P
}
