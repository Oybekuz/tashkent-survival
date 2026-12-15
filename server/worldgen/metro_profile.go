package worldgen

import (
	"fmt"
	"math"
	"sort"
	"strings"
)

// Metro stage: station kinds and sizes, track spacing, ground along the pieces, the vertical profile solve, structure types.

func styleOf(sty map[string]any, name, kind string) map[string]any {
	d := map[string]any{}
	add := func(v any) {
		if mm, ok := v.(map[string]any); ok {
			for k, x := range mm {
				d[k] = x
			}
		}
	}
	add(sty["default"])
	if kind == "e" {
		add(sty["elevated"])
	}
	if st, ok := sty["stations"].(map[string]any); ok {
		add(st[name])
	}
	return d
}

func (m *metro) stationKinds() error {
	sty, err := metroStyles(m.in.Root)
	if err != nil {
		return err
	}
	nu, ne := 0, 0
	for _, st := range m.stn {
		p := m.pieces[st.Piece]
		i := int(math.RoundToEven(st.S / mD))
		i = min(max(i, 0), len(p.Q)-1)
		st.Kind = "e"
		if p.KS[i] == 0 {
			st.Kind = "u"
			nu++
		} else {
			ne++
		}
		s := styleOf(sty, st.Name, st.Kind)
		st.Lp, _ = s["Lp"].(float64)
		st.Wp, _ = s["Wp"].(float64)
		st.Island = s["platform"] == "island"
		st.Esc = s["access"] == "escalators"
		st.Sep = mSEP
		if st.Island {
			st.Sep = st.Wp + 2.9
		}
	}
	m.logf("underground %d elevated %d", nu, ne)
	// track spacing per sample: SEP, flared to the island platform over 80 m at each end
	const flare = 80.0
	for pi, p := range m.pieces {
		sep := make([]float64, len(p.S))
		for i := range sep {
			sep[i] = mSEP
		}
		for _, st := range m.onPiece(pi) {
			if !st.Island {
				continue
			}
			h := st.Lp/2 + 6
			for i, s := range p.S {
				d := math.Abs(s - st.S)
				f := 0.0
				if d <= h {
					f = 1
				} else if d < h+flare {
					f = 0.5 + 0.5*math.Cos(math.Pi*(d-h)/flare)
				}
				sep[i] = math.Max(sep[i], mSEP+(st.Sep-mSEP)*f)
			}
		}
		if !p.Pair {
			for i := range sep {
				sep[i] = 0
			}
		}
		p.Sep = sep
	}
	return nil
}

type mRunK struct{ k, a, b int }

func runsOf(K []int) []mRunK {
	var out []mRunK
	for i := 0; i < len(K); {
		j := i
		for j < len(K) && K[j] == K[i] {
			j++
		}
		out = append(out, mRunK{K[i], i, j})
		i = j
	}
	return out
}

type mUnder struct {
	i    int
	ymax float64
	hl   float64
}

func clip(v, lo, hi float64) float64 { return pmin(pmax(v, lo), hi) }

// pmin, pmax: Python's min / max of two numbers (the first unless the second is smaller / larger).
func pmin(a, b float64) float64 {
	if b < a {
		return b
	}
	return a
}
func pmax(a, b float64) float64 {
	if b > a {
		return b
	}
	return a
}

// solve: the rail level along a piece. under: where this line passes beneath an earlier line or a road tunnel.
func (m *metro) solve(p *mPiece, stations []*mStation, under []mUnder) ([]float64, float64) {
	n := len(p.Q)
	K, g, gs, s := p.KS, p.G, p.Gs, p.S
	lo, hi, tgt, wt := make([]float64, n), make([]float64, n), make([]float64, n), make([]float64, n)
	for i := 0; i < n; i++ {
		lo[i], hi[i], wt[i] = -1e4, 1e4, 0.02
	}
	R := runsOf(K)
	// distance to the nearest tunnel mouth (tunnel samples) for the cover rule
	mouth := make([]float64, n)
	for i := range mouth {
		mouth[i] = 1e9
	}
	for _, r := range R {
		if r.k != 0 {
			continue
		}
		for i := r.a; i < r.b; i++ {
			if r.a > 0 {
				mouth[i] = pmin(mouth[i], s[i]-s[r.a])
			}
			if r.b < n {
				mouth[i] = pmin(mouth[i], s[r.b-1]-s[i])
			}
		}
	}
	for ri, r := range R {
		a, b := r.a, r.b
		switch r.k {
		case 0:
			for i := a; i < b; i++ {
				cover := clip((mouth[i]-6.0)/150.0, 0, 1) // mapped tunnels stay covered up to the mapped portal
				// a street crossing the line keeps the line in its box (no level crossing over an open cut)
				q, t := p.Q[i], p.T[i]
				nx, nz := -t.Y, t.X
				st := m.streetAt(q.X, q.Y) || m.streetAt(q.X+3*nx, q.Y+3*nz) || m.streetAt(q.X-3*nx, q.Y-3*nz)
				if mouth[i] < 6.0 && !st {
					hi[i] = g[i] + 0.6
				} else {
					hi[i] = gs[i] - (mMouthDepth + (mRailDepMin-mMouthDepth)*cover)
				}
				tgt[i] = g[i] - mDepthSt + 2.0
				wt[i] = 0.01
			}
		case 2:
			prevk, nextk := -1, -1
			if a > 0 {
				prevk = R[ri-1].k
			}
			if b < n {
				nextk = R[ri+1].k
			}
			if prevk == 0 && nextk == 0 {
				// clearance only over the canal / ravine itself (ground well below the banks), within 25 m of it; elsewhere the
				// line may run in an open trough below the banks, coming up from the mapped portals at the ruling gradient
				gmin := math.Inf(1)
				for i := a; i < b; i++ {
					gmin = pmin(gmin, g[i])
				}
				low := make([]bool, b-a)
				for i := a; i < b; i++ {
					low[i-a] = g[i] < gmin+2.5
				}
				for j := 0; j < b-a; j++ {
					near := false
					for q := max(0, j-8); q < min(b-a, j+9); q++ {
						near = near || low[q]
					}
					if near {
						lo[a+j] = gmin + 1.8
					} else {
						lo[a+j] = -1e4
					}
					tgt[a+j] = g[a+j] + 3
					wt[a+j] = 0
				}
			} else {
				// abutment zones next to surface track: the least height drops to 2 m above ground over 60 m
				for i := a; i < b; i++ {
					e := 1e9
					if prevk == 1 {
						e = pmin(e, s[i]-s[a])
					}
					if nextk == 1 {
						e = pmin(e, s[b-1]-s[i])
					}
					f := clip(e/60.0, 0, 1)
					lo[i] = g[i] + 2.0 + (mViaMin-2.0)*f
					tgt[i] = g[i] + mViaH
					wt[i] = 0.05
				}
			}
		default:
			for i := a; i < b; i++ {
				tgt[i], wt[i] = g[i]+0.6, 0.3
				lo[i], hi[i] = g[i]-7.0, g[i]+9.0
			}
		}
	}
	for _, u := range under {
		for i := range hi {
			d := math.Abs(s[i] - s[u.i])
			e := pmax(0, d-u.hl)
			hi[i] = pmin(hi[i], u.ymax+e*e/3000.0) // rounded ends (vertical curve R 1500 m)
		}
	}
	var flats [][]int
	for _, st := range stations {
		h := st.Lp/2 + 8
		var idx []int
		for i := range s {
			if math.Abs(s[i]-st.S) <= h {
				idx = append(idx, i)
			}
		}
		if len(idx) == 0 {
			continue
		}
		if st.Kind == "u" {
			yv := st.Ground - mDepthSt
			deep := false
			for _, u := range under { // next to a crossing below another line: may go deeper
				if math.Abs(s[u.i]-st.S) < 320 {
					deep = true
				}
			}
			// the running tunnel under a vestibule (beyond the platform end) keeps its crown and a 0.5 m slab under the
			// vestibule floor, which vestibules() puts by the lowest ground over it
			k := min(max(int(math.Round(st.S/mD)), 0), len(p.Q)-1)
			tl := hyp(p.T[k].X, p.T[k].Y)
			tx, tz := p.T[k].X/tl, p.T[k].Y/tl
			gv, gsv := math.Inf(1), math.Inf(1)
			for _, fe := range []float64{-1, 1} {
				for _, a := range []float64{st.Lp/2 - 26, st.Lp/2 + mVestLenOut} {
					for _, u := range []float64{-mVestW / 2, 0, mVestW / 2} {
						cx, cz := p.Q[k].X+tx*fe*a-tz*u, p.Q[k].Y+tz*fe*a+tx*u
						gv = math.Min(gv, m.height(cx, cz, false))
						gsv = math.Min(gsv, m.height(cx, cz, true))
					}
				}
			}
			hiV := math.Min(gv-mVestFloor, gsv-mVestH-0.3-0.45) - mCrown - 0.5
			for _, i := range idx {
				if deep {
					lo[i] = st.Ground - mDepthDeep
				} else {
					lo[i] = st.Ground - mDepthSt
				}
				hi[i] = pmin(st.Ground-mDepthMin, pmax(hiV, lo[i]))
				tgt[i] = yv
				wt[i] = 1
			}
			for _, u := range under { // a crossing just beyond the platform: the whole hall goes under
				dmin := math.Inf(1)
				for _, i := range idx {
					dmin = pmin(dmin, math.Abs(s[i]-s[u.i]))
				}
				if dmin <= u.hl+70 {
					for _, i := range idx {
						hi[i] = pmin(hi[i], u.ymax)
					}
				}
			}
		}
		flats = append(flats, idx)
	}
	// feasible envelope under the gradient limit, then a smooth fit inside it (sparse least squares, active bounds re-weighted)
	// gradient limit per step: 40 per mille, rising from 2 per mille at a station's flat end (vertical curve radius 1500 m)
	dist := make([]float64, n)
	for i := range dist {
		dist[i] = 1e9
	}
	for _, f := range flats {
		s0, s1 := s[f[0]], s[f[len(f)-1]]
		for i := range dist {
			dist[i] = pmin(dist[i], pmax(0, pmax(s0-s[i], s[i]-s1)))
		}
	}
	dm := make([]float64, n)
	for i := range dm {
		dm[i] = mD * pmin(mGrade, pmax(0.002, dist[i]/1500.0))
	}
	dmax := make([]float64, n-1) // per step i -> i + 1
	for i := range dmax {
		dmax[i] = pmin(dm[i+1], dm[i])
	}
	U, Lo := append([]float64{}, hi...), append([]float64{}, lo...)
	for i := 1; i < n; i++ {
		U[i] = pmin(U[i], U[i-1]+dmax[i-1])
		Lo[i] = pmax(Lo[i], Lo[i-1]-dmax[i-1])
	}
	for i := n - 2; i >= 0; i-- {
		U[i] = pmin(U[i], U[i+1]+dmax[i])
		Lo[i] = pmax(Lo[i], Lo[i+1]-dmax[i])
	}
	var bad []int
	worst := math.Inf(-1)
	for i := range U {
		if Lo[i] > U[i]+1e-6 {
			bad = append(bad, i)
		}
		worst = pmax(worst, Lo[i]-U[i])
	}
	if len(bad) > 0 {
		var eg []string
		for k := 0; k < len(bad) && len(eg) < 8; k += max(1, len(bad)/6) {
			eg = append(eg, fmt.Sprint(int(math.RoundToEven(s[bad[k]]))))
		}
		m.logf("  infeasible profile at %d samples, e.g. s = [%s] by up to %.1f m", len(bad), strings.Join(eg, ", "), worst)
		for i := range U {
			mid := (Lo[i] + U[i]) / 2
			if Lo[i] > U[i] {
				Lo[i] = mid
			}
			if Lo[i] > U[i] {
				U[i] = mid
			}
		}
	}
	// A0 = lam D2'D2 + D1' diag(f1) D1: symmetric, five bands
	f1 := make([]float64, n-1)
	for _, f := range flats {
		for i := f[0]; i < f[len(f)-1]; i++ {
			f1[i] = 1e4
		}
	}
	const lam = 400.0
	b0, b1, b2 := make([]float64, n), make([]float64, n), make([]float64, n) // diagonal, first and second off-diagonals
	for r := 0; r+2 < n; r++ {
		c := [3]float64{1, -2, 1}
		for x := 0; x < 3; x++ {
			b0[r+x] += lam * c[x] * c[x]
			if x < 2 {
				b1[r+x] += lam * c[x] * c[x+1]
			}
		}
		b2[r] += lam * c[0] * c[2]
	}
	for r := 0; r+1 < n; r++ {
		b0[r] += f1[r]
		b0[r+1] += f1[r]
		b1[r] -= f1[r]
	}
	w := make([]float64, n)
	t2 := make([]float64, n)
	for i := range w {
		w[i] = wt[i] + 1e-4
		t2[i] = clip(tgt[i], Lo[i], U[i])
	}
	var y []float64
	rhs := make([]float64, n)
	for it := 0; it < 25; it++ {
		d := make([]float64, n)
		for i := range d {
			d[i] = b0[i] + w[i]
			rhs[i] = w[i] * t2[i]
		}
		y = solvePenta(d, b1, b2, rhs)
		anyOut := false
		for i := range y {
			over, und := y[i] > U[i]+1e-3, y[i] < Lo[i]-1e-3
			if over || und {
				anyOut = true
			}
		}
		if !anyOut {
			break
		}
		for i := range y {
			over, und := y[i] > U[i]+1e-3, y[i] < Lo[i]-1e-3
			if over || und {
				w[i] = 50.0
			}
			if over {
				t2[i] = U[i]
			} else if und {
				t2[i] = Lo[i]
			}
		}
	}
	for i := range y {
		y[i] = clip(y[i], Lo[i], U[i])
	}
	flatMean := func() {
		for _, f := range flats {
			v := make([]float64, len(f))
			for k, i := range f {
				v[k] = y[i]
			}
			mu := npMean(v)
			for _, i := range f {
				y[i] = mu
			}
		}
	}
	// relax kinks left by the bounds: average with the neighbours, stay inside the envelope and the gradient, keep flats
	y2 := make([]float64, n)
	for it := 0; it < 300; it++ {
		copy(y2, y)
		for i := 1; i < n-1; i++ {
			y2[i] = 0.5*y[i] + 0.25*(y[i-1]+y[i+1])
		}
		for i := range y {
			y[i] = clip(y2[i], Lo[i], U[i])
		}
		flatMean()
		for i := 1; i < n; i++ {
			y[i] = pmin(pmax(y[i], y[i-1]-dmax[i-1]), y[i-1]+dmax[i-1])
		}
		for i := n - 2; i >= 0; i-- {
			y[i] = pmin(pmax(y[i], y[i+1]-dmax[i]), y[i+1]+dmax[i])
		}
	}
	flatMean()
	hard, isflat := make([]bool, n), make([]bool, n)
	for _, f := range flats {
		for i := max(0, f[0]-10); i < min(n, f[len(f)-1]+11); i++ {
			hard[i] = true
		}
		for _, i := range f {
			isflat[i] = true
		}
	}
	flatMean()
	// final fairing: bounds softened by 1.2 m so vertical curves stay round where two bounds meet
	for it := 0; it < 600; it++ {
		copy(y2, y)
		for i := 1; i < n-1; i++ {
			y2[i] = 0.5*y[i] + 0.25*(y[i-1]+y[i+1])
		}
		for i := range y {
			if isflat[i] {
				continue
			}
			l, u := Lo[i], U[i]
			if !hard[i] {
				l, u = l-1.2, u+1.2
			}
			y[i] = clip(y2[i], l, u)
		}
		for i := 1; i < n; i++ {
			if !isflat[i] {
				y[i] = pmin(pmax(y[i], y[i-1]-dmax[i-1]), y[i-1]+dmax[i-1])
			}
		}
		for i := n - 2; i >= 0; i-- {
			if !isflat[i] {
				y[i] = pmin(pmax(y[i], y[i+1]-dmax[i]), y[i+1]+dmax[i])
			}
		}
	}
	viol := 0.0
	for i := range y {
		viol = pmax(viol, pmax(lo[i]-y[i], y[i]-hi[i]))
	}
	return y, viol
}

// solvePenta: the symmetric positive definite five-band system (diagonal d, off-diagonals e1[i] = A[i][i+1], e2[i] = A[i][i+2])
// by LDL'.
func solvePenta(d, e1, e2, b []float64) []float64 {
	n := len(d)
	D := make([]float64, n)
	l1 := make([]float64, n) // L[i][i-1]
	l2 := make([]float64, n) // L[i][i-2]
	for i := 0; i < n; i++ {
		if i >= 2 {
			l2[i] = e2[i-2] / D[i-2]
		}
		if i >= 1 {
			v := e1[i-1]
			if i >= 2 {
				v -= l2[i] * D[i-2] * l1[i-1]
			}
			l1[i] = v / D[i-1]
		}
		v := d[i]
		if i >= 1 {
			v -= l1[i] * l1[i] * D[i-1]
		}
		if i >= 2 {
			v -= l2[i] * l2[i] * D[i-2]
		}
		D[i] = v
	}
	z := make([]float64, n)
	for i := 0; i < n; i++ {
		v := b[i]
		if i >= 1 {
			v -= l1[i] * z[i-1]
		}
		if i >= 2 {
			v -= l2[i] * z[i-2]
		}
		z[i] = v
	}
	x := make([]float64, n)
	for i := n - 1; i >= 0; i-- {
		v := z[i] / D[i]
		if i+1 < n {
			v -= l1[i+1] * x[i+1]
		}
		if i+2 < n {
			v -= l2[i+2] * x[i+2]
		}
		x[i] = v
	}
	return x
}

// lineCrossings: the points where two polylines cross (shapely intersection of two lines, as points; repeats removed).
func lineCrossings(a, b []Pt, ta *STRTree) []Pt {
	var out []Pt
	for j := 1; j < len(b); j++ {
		c, d := b[j-1], b[j]
		bb := EmptyBox()
		bb.Add(c)
		bb.Add(d)
		for _, i := range ta.Query(bb) {
			p, q := a[i], a[i+1]
			if !SegsCross(p, q, c, d) {
				continue
			}
			den := (q.X-p.X)*(d.Y-c.Y) - (q.Y-p.Y)*(d.X-c.X)
			if den == 0 {
				continue
			}
			t := ((c.X-p.X)*(d.Y-c.Y) - (c.Y-p.Y)*(d.X-c.X)) / den
			out = append(out, Pt{p.X + t*(q.X-p.X), p.Y + t*(q.Y-p.Y)})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].X != out[j].X {
			return out[i].X < out[j].X
		}
		return out[i].Y < out[j].Y
	})
	var u []Pt
	for _, p := range out {
		if len(u) == 0 || ptDist(u[len(u)-1], p) > 1e-6 {
			u = append(u, p)
		}
	}
	return u
}

func segTree(P []Pt) *STRTree {
	bs := make([]Box, len(P)-1)
	for i := range bs {
		b := EmptyBox()
		b.Add(P[i])
		b.Add(P[i+1])
		bs[i] = b
	}
	return NewSTRTree(bs)
}

func (m *metro) profiles() {
	for _, p := range m.pieces {
		n := len(p.Q)
		p.G, p.Gs, p.Gmax = make([]float64, n), make([]float64, n), make([]float64, n)
		for i, q := range p.Q {
			p.G[i] = m.height(q.X, q.Y, false)
			nx, nz := -p.T[i].Y, p.T[i].X
			hw := p.Sep[i]/2 + mCellOut + 1.3
			gs, gm := math.Inf(1), math.Inf(-1)
			for _, o := range []float64{-hw, -hw / 2, 0, hw / 2, hw} {
				gs = math.Min(gs, m.height(q.X+nx*o, q.Y+nz*o, true))
			}
			for _, o := range []float64{-hw, 0, hw} {
				gm = math.Max(gm, m.height(q.X+nx*o, q.Y+nz*o, false))
			}
			p.Gs[i], p.Gmax[i] = gs, gm
		}
	}
	// road tunnels and their ramps (stage 3): a line crossing one passes under its deck (road slab 0.6 m, the line's box,
	// 0.3 m between); a station hall near the crossing goes under it as a whole (its box is 2 m taller)
	type roadU struct {
		D     []Pt
		Y, Dr []float64
		W     float64
	}
	var roads []roadU
	if m.in.Roads != nil {
		for _, w := range m.in.Roads.Ways {
			if w.Dr == nil || len(w.Dr) == 0 {
				continue
			}
			mx := math.Inf(-1)
			for _, v := range w.Dr {
				mx = math.Max(mx, v)
			}
			if mx > 0.5 {
				roads = append(roads, roadU{w.D, w.Y, w.Dr, w.W})
			}
		}
	}
	for pi, p := range m.pieces {
		sts := m.onPiece(pi)
		for _, st := range sts {
			i := int(math.RoundToEven(st.S / mD))
			g := math.Inf(1)
			for k := max(0, i-3); k < min(len(p.G), i+4); k++ {
				g = math.Min(g, p.G[k])
			}
			st.Ground = g
		}
		// crossings with lines solved before: this one passes underneath (lines in OSM order)
		var under []mUnder
		LA := Line(p.Q)
		ta := segTree(p.Q)
		for qi := 0; qi < pi; qi++ {
			q := m.pieces[qi]
			LB := Line(q.Q)
			for _, pt := range lineCrossings(p.Q, q.Q, ta) {
				ia := int(math.RoundToEven(LA.Locate(pt) / mD))
				ib := int(math.RoundToEven(LB.Locate(pt) / mD))
				if q.KS[min(ib, len(q.KS)-1)] != 0 || p.KS[min(ia, len(p.KS)-1)] != 0 {
					continue
				}
				a, b := p.T[ia], q.T[ib]
				sn := math.Abs(a.X*b.Y - a.Y*b.X)
				if sn == 0 {
					sn = 0.2
				}
				hl := (q.Sep[ib]/2+6.0)/sn + 15.0 // the other structure's footprint along this line, plus margin
				under = append(under, mUnder{ia, q.Y[ib] - mCrossGap, hl})
				m.logf("  piece %d passes under piece %d at [%d, %d] rail <= %.1f over +-%.0f m", pi, qi,
					int(math.RoundToEven(pt.X)), int(math.RoundToEven(pt.Y)), q.Y[ib]-mCrossGap, hl)
			}
		}
		for _, r := range roads {
			for _, pt := range lineCrossings(p.Q, r.D, ta) {
				ia := int(math.RoundToEven(LA.Locate(pt) / mD))
				ib, bd := 0, math.Inf(1)
				for k, d := range r.D {
					if dd := hyp(d.X-pt.X, d.Y-pt.Y); dd < bd {
						ib, bd = k, dd
					}
				}
				if p.KS[min(ia, len(p.KS)-1)] != 0 || r.Dr[ib] <= 0.5 {
					continue
				}
				a := p.T[min(ia, len(p.T)-1)]
				e := sub2(r.D[min(ib+1, len(r.D)-1)], r.D[max(ib-1, 0)])
				el := math.Max(hyp(e.X, e.Y), 1e-6)
				e = Pt{e.X / el, e.Y / el}
				sn := math.Abs(a.X*e.Y - a.Y*e.X)
				if sn == 0 {
					sn = 0.2
				}
				hl := (r.W/2+1.0)/sn + 15.0
				hall := false
				for _, st := range sts {
					if st.Kind == "u" && math.Abs(st.S-float64(ia)*mD) <= st.Lp/2+8+hl+70 {
						hall = true
					}
				}
				box := mMouthDepth
				if hall {
					box = 7.6
				}
				ymax := r.Y[ib] - 0.6 - box - 0.3
				under = append(under, mUnder{ia, ymax, hl})
				m.logf("  piece %d passes under a road tunnel at [%d, %d] rail <= %.1f over +-%.0f m", pi,
					int(math.RoundToEven(pt.X)), int(math.RoundToEven(pt.Y)), ymax, hl)
			}
		}
		var viol float64
		p.Y, viol = m.solve(p, sts, under)
		gr := 0.0
		for i := 1; i < len(p.Y); i++ {
			gr = math.Max(gr, math.Abs(p.Y[i]-p.Y[i-1])/mD)
		}
		m.logf("piece %d length %d max bound violation %.2f m max grade %.1f per mille", pi, int(math.RoundToEven(p.S[len(p.S)-1])), viol, gr*1000)
	}
}

// ------------------------------------------------------------------------------------------ structure type per sample
// 0 tunnel, 1 station hall (underground), 2 open cut (U trench), 3 at grade, 4 embankment, 5 viaduct, 6 elevated station,
// 7 canal bridge
func (m *metro) structures() {
	for pi, p := range m.pieces {
		n := len(p.Q)
		typ := make([]int, n)
		R := runsOf(p.KS)
		for _, r := range R {
			a, b := r.a, r.b
			switch r.k {
			case 0:
				for i := a; i < b; i++ {
					if p.Y[i]-p.Gs[i] > -mMouthDepth {
						if p.Y[i]-0.6-p.G[i] > 0.9 {
							typ[i] = 4
						} else if p.Y[i]-p.Gmax[i] < 0.35 {
							typ[i] = 2
						} else {
							typ[i] = 3
						}
					}
				}
			case 2:
				canal := a > 0 && b < n
				if canal {
					for _, q := range R {
						if (q.b == a || q.a == b) && q.k != 0 {
							canal = false
						}
					}
				}
				for i := a; i < b; i++ {
					if !canal {
						typ[i] = 5
					} else if p.Y[i]-p.Gmax[i] < 0.35 {
						typ[i] = 2
					} else {
						typ[i] = 7
					}
				}
			default:
				for i := a; i < b; i++ {
					dy := p.Y[i] - 0.6 - p.G[i]
					if p.Y[i]-p.Gmax[i] < 0.35 {
						typ[i] = 2
					} else if dy > 0.9 {
						typ[i] = 4
					} else {
						typ[i] = 3
					}
				}
			}
		}
		// no flicker at a mouth: short tunnel stretches next to an open cut open up too, single-sample cuts close
		for it := 0; it < 2; it++ {
			R2 := runsOf(typ)
			for j, r := range R2 {
				nb0, nb1 := -1, -1
				if j > 0 {
					nb0 = R2[j-1].k
				}
				if j+1 < len(R2) {
					nb1 = R2[j+1].k
				}
				if r.k == 0 && r.b-r.a < 12 && (nb0 == 2 || nb1 == 2) {
					for i := r.a; i < r.b; i++ {
						typ[i] = 2
					}
				} else if r.k == 2 && r.b-r.a < 3 && nb0 == 0 && nb1 == 0 {
					for i := r.a; i < r.b; i++ {
						typ[i] = 0
					}
				}
			}
		}
		for _, st := range m.onPiece(pi) {
			h := st.Lp/2 + 6.0
			v := 6
			if st.Kind == "u" {
				h, v = st.Lp/2+4.0, 1
			}
			var idx []int
			for i, s := range p.S {
				if math.Abs(s-st.S) <= h {
					typ[i] = v
					idx = append(idx, i)
				}
			}
			st.S0, st.S1 = st.S-h, st.S+h
			st.K0, st.K1 = idx[0], idx[len(idx)-1]
			st.A0, st.A1 = PyRoundN(p.S[idx[0]]-st.S, 3), PyRoundN(p.S[idx[len(idx)-1]]-st.S, 3)
		}
		p.Typ = typ
		cnt := map[int]int{}
		var order []int
		for _, t := range typ {
			if cnt[t] == 0 {
				order = append(order, t)
			}
			cnt[t]++
		}
		var parts []string
		for _, t := range order {
			parts = append(parts, fmt.Sprintf("%d: %d", t, cnt[t]))
		}
		m.logf("piece %d types {%s}", pi, strings.Join(parts, ", "))
	}
}
