package worldgen

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
)

// Metro stage: station frames, vestibules and their openings, terrain holes, transfer passages, parked trains, depot yard
// tracks, map buildings in the way.

// at: interpolated centre point, tangent, rail level, track spacing at chainage s.
func (p *mPiece) at(s float64) (x, z, tx, tz, y, sep float64) {
	s = math.Min(math.Max(s, 0.0), p.S[len(p.S)-1])
	i := min(int(math.Floor(s/mD)), len(p.S)-2)
	f := (s - p.S[i]) / mD
	x = p.Q[i].X + (p.Q[i+1].X-p.Q[i].X)*f
	z = p.Q[i].Y + (p.Q[i+1].Y-p.Q[i].Y)*f
	tx = p.T[i].X + (p.T[i+1].X-p.T[i].X)*f
	tz = p.T[i].Y + (p.T[i+1].Y-p.T[i].Y)*f
	l := hyp(tx, tz)
	y = p.Y[i] + (p.Y[i+1]-p.Y[i])*f
	sep = p.Sep[i] + (p.Sep[i+1]-p.Sep[i])*f
	return x, z, tx / l, tz / l, y, sep
}

func r3(v float64) float64 { return PyRoundN(v, 3) }
func r5(v float64) float64 { return PyRoundN(v, 5) }
func r3s(a []float64) []float64 {
	o := make([]float64, len(a))
	for i, v := range a {
		o[i] = r3(v)
	}
	return o
}

type mEntrance struct {
	Osm       OID
	X, Z      float64
	Name, Ref string
	FX, FZ    float64
	St        string
	HA, HU    float64
}

type mOpen struct {
	ID, Side string
	A, U     float64
	X, Z, Y  float64
	NX, NZ   float64
	W, H     float64
	Ent      []OID
	To       string // transfer openings
}

func (o *mOpen) od() OD {
	r := OD{{"id", o.ID}, {"side", o.Side}, {"a", o.A}, {"u", o.U}, {"x", o.X}, {"z", o.Z}, {"y", o.Y}, {"nx", o.NX}, {"nz", o.NZ},
		{"w", o.W}, {"h", o.H}}
	if o.To != "" {
		return append(r, ODKV{"to", o.To})
	}
	ent := make([]any, len(o.Ent))
	for i, e := range o.Ent {
		ent[i] = e
	}
	return append(r, ODKV{"ent", ent})
}

type mVest struct {
	E                     int
	Y, Rise, AHead, AFoot float64
	A0, A1, W, H          float64
	Open, Xfer            []*mOpen
}

func (v *mVest) od() OD {
	op, xf := make([]any, len(v.Open)), make([]any, len(v.Xfer))
	for i, o := range v.Open {
		op[i] = o.od()
	}
	for i, o := range v.Xfer {
		xf[i] = o.od()
	}
	return OD{{"e", v.E}, {"y", v.Y}, {"rise", v.Rise}, {"a_head", v.AHead}, {"a_foot", v.AFoot}, {"a0", v.A0}, {"a1", v.A1},
		{"w", v.W}, {"h", v.H}, {"open", op}, {"ent", []any{}}, {"xfer", xf}}
}

const (
	mVestW, mVestLenOut, mVestH = 18.0, 20.0, 3.0 // vestibule inner width, length beyond the platform end, clear height
	mOpenW, mOpenH              = 4.5, 2.7
)

type mXF struct {
	ID     string
	A, B   string
	Ea, Eb mXferEnd
}

func (m *metro) station(id string) *mStation {
	for _, s := range m.stn {
		if s.ID == id {
			return s
		}
	}
	return nil
}

func (m *metro) vestibules() error {
	var ENTR []*mEntrance
	for _, n := range m.in.Map.Nodes {
		if n.Tags["railway"] == "subway_entrance" {
			p := Proj(n.Lon, n.Lat)
			ENTR = append(ENTR, &mEntrance{Osm: OID{n.N, n.X}, X: p.X, Z: p.Y, Name: n.Tags["name"], Ref: n.Tags["ref"]})
		}
	}
	// where each entrance's stair ends underground (the street-entrance work's survey: walk-down bearing at the stair head);
	// the opening is put on the side of the vestibule that faces the stair foot, not the stair head
	// (a missing survey changes where the openings go without any other sign, so it stops the build)
	sv, err := metroEntrances(m.in.Root)
	if err != nil || len(sv) == 0 {
		return fmt.Errorf("metro: could not read the entrance survey public/src/kit/metroentry_data.js: %v", err)
	}
	bear := map[OID]mEntSurvey{}
	head := map[OID]Pt{}
	for _, r := range sv {
		bear[r.ID] = r
		if r.Lon != nil {
			head[r.ID] = Proj(*r.Lon, *r.Lat)
		}
	}
	for _, e := range ENTR {
		if h, ok := head[e.Osm]; ok { // the surveyed stair head
			e.X, e.Z = h.X, h.Y
		}
		b, ok := bear[e.Osm]
		if ok && (b.T == nil || (*b.T != "none" && *b.T != "bldg")) && b.B != nil {
			a := *b.B * math.Pi / 180
			e.FX, e.FZ = e.X+math.Sin(a)*14.0, e.Z-math.Cos(a)*14.0
		} else {
			e.FX, e.FZ = e.X, e.Z
		}
	}
	m.logf("entrance bearings %d", len(bear))
	for si, st := range m.stn {
		x, z, tx, tz, y, _ := m.pieces[st.Piece].at(st.S)
		st.ID = fmt.Sprintf("m%02d", si)
		st.Cx, st.Cz, st.Ax, st.Az, st.Yr = r3(x), r3(z), PyRoundN(tx, 6), PyRoundN(tz, 6), r3(y)
	}
	// every entrance belongs to its nearest underground station (within 320 m), once
	for _, e := range ENTR {
		bd, bid := 1e9, ""
		for _, o := range m.stn {
			if o.Kind != "u" {
				continue
			}
			if d := hyp(e.X-o.Cx, e.Z-o.Cz); d < bd {
				bd, bid = d, o.ID
			}
		}
		if bd <= 320 {
			e.St = bid
		}
	}
	// interchanges: each pair is linked in the paid area of the vestibules facing each other; Do'stlik's passage comes up
	// beside Texnopark's stair tower at street level
	byName := map[string]*mStation{}
	for _, st := range m.stn {
		byName[st.Name] = st
	}
	m.byName = byName
	for _, pr := range mXPairs {
		A, B := byName[pr[0]], byName[pr[1]]
		if A == nil || B == nil || A.Kind != "u" {
			continue
		}
		var ends []mXferEnd
		for _, so := range [][2]*mStation{{A, B}, {B, A}} {
			S, O := so[0], so[1]
			dx, dz := O.Cx-S.Cx, O.Cz-S.Cz
			e := -1
			if dx*S.Ax+dz*S.Az >= 0 {
				e = 1
			}
			side := "L"
			if -dx*S.Az+dz*S.Ax >= 0 {
				side = "R"
			}
			if S.Kind == "u" {
				S.Xfer = append(S.Xfer, mXferEnd{e, side, O.ID})
			}
			ends = append(ends, mXferEnd{E: e, Side: side})
		}
		m.xf = append(m.xf, mXF{fmt.Sprintf("x%d", len(m.xf)), A.ID, B.ID, ends[0], ends[1]})
	}
	nv, no := 0, 0
	for _, st := range m.stn {
		p := m.pieces[st.Piece]
		x, z, tx, tz, y, _ := p.at(st.S)
		if st.Kind != "u" {
			continue
		}
		rx, rz := -tz, tx // right of the axis
		W := func(a, u float64) (float64, float64) { return x + tx*a + rx*u, z + tz*a + rz*u }
		yp := y + mPlatH
		// entrances within 320 m, split by end
		type mine struct {
			e    *mEntrance
			a, u float64
		}
		var M []mine
		for _, e := range m.entr(ENTR, st.ID) {
			fx, fz := e.FX-x, e.FZ-z
			hx, hz := e.X-x, e.Z-z
			e.HA, e.HU = hx*tx+hz*tz, hx*rx+hz*rz // stair head in the station frame
			M = append(M, mine{e, fx*tx + fz*tz, fx*rx + fz*rz})
		}
		st.Vest = []*mVest{}
		endSet := map[int]bool{}
		for _, q := range M {
			if q.a >= 0 {
				endSet[1] = true
			} else {
				endSet[-1] = true
			}
		}
		for _, xf := range st.Xfer {
			endSet[xf.E] = true
		}
		var ends []int
		for _, e := range []int{-1, 1} {
			if endSet[e] {
				ends = append(ends, e)
			}
		}
		if len(ends) == 0 {
			ends = []int{1}
		}
		half := st.Lp / 2
		for _, e := range ends {
			fe := float64(e)
			// stair from the platform end up to the vestibule; its foot on the platform, its head at the platform end
			aHead := fe * (half - 2.0)
			gmin, gsmin := math.Inf(1), math.Inf(1)
			for _, a := range []float64{half - 26, half + mVestLenOut} {
				for _, u := range []float64{-mVestW / 2, 0, mVestW / 2} {
					cx, cz := W(fe*a, u)
					gmin = math.Min(gmin, m.height(cx, cz, false))
					gsmin = math.Min(gsmin, m.height(cx, cz, true))
				}
			}
			// floor; slab top at least 0.45 m under the ground
			yv := math.RoundToEven(math.Min(gmin-mVestFloor, gsmin-mVestH-0.3-0.45)*20) / 20
			if st.Ground-st.Yr > 13.5 { // deep (interchange) stations: escalators
				st.Esc = true
			}
			rise := yv - yp
			run := rise * 2.0
			if st.Esc {
				run = rise * 1.732
			}
			v := &mVest{E: e, Y: r3(yv), Rise: r3(rise), AHead: r3(aHead), AFoot: r3(aHead - fe*run),
				A0: r3(fe * (half - 2.0 - run - 4.0)), A1: r3(fe * (half + mVestLenOut)), W: mVestW, H: mVestH}
			type gate struct {
				pos float64
				osm OID
			}
			gates := map[string][]gate{} // side -> [(position along the wall, entrance)]
			sideOK := func(a float64) bool { return (a >= 0) == (e > 0) || len(ends) == 1 }
			// an end-wall entrance whose stair foot lands inside the usual vestibule length: end the vestibule 4 m before that foot
			feet := math.Inf(1)
			for _, q := range M {
				if sideOK(q.a) && math.Abs(q.u) < mVestW/2+2 && half+11 < q.a*fe && q.a*fe < half+mVestLenOut+4 {
					feet = math.Min(feet, q.a*fe)
				}
			}
			if !math.IsInf(feet, 1) {
				v.A1 = r3(fe * math.Max(half+11.0, feet-4.0))
			}
			// an entrance stair that would stand inside the vestibule box: end the vestibule 1 m before the stair (exit-only
			// hall if short)
			forceE := map[OID]bool{}
			for _, q := range M {
				if !sideOK(q.a) {
					continue
				}
				amin, amax := math.Min(q.a*fe, q.e.HA*fe), math.Max(q.a*fe, q.e.HA*fe)
				umin, umax := math.Min(q.u, q.e.HU)-1.6, math.Max(q.u, q.e.HU)+1.6
				if amax > half && amin < math.Abs(v.A1) && umax > -mVestW/2-0.3 && umin < mVestW/2+0.3 {
					v.A1 = r3(fe * math.Max(half+1.0, math.Min(math.Abs(v.A1), amin-1.0)))
					forceE[q.e.Osm] = true
				}
			}
			lenOut := math.Abs(v.A1) - half
			loA, hiA := half+2.6, half+lenOut-2.6 // side-wall openings anywhere beside the vestibule hall
			xsides := map[string]bool{}           // a transfer passage leaves from this wall (paid area)
			for _, xf := range st.Xfer {
				if xf.E == e {
					xsides[xf.Side] = true
				}
			}
			for _, q := range M {
				if (q.a >= 0) != (e > 0) && len(ends) > 1 {
					continue
				}
				// the side whose wall the stair foot stands farthest in front of (end wall at a1, side walls at u = +-w/2)
				cand := []struct {
					k string
					v float64
				}{{"E", q.a*fe - math.Abs(v.A1) + 0.5}, {"R", q.u - mVestW/2}, {"L", -q.u - mVestW/2}}
				side := cand[0].k
				bv := cand[0].v
				for _, c := range cand[1:] {
					if c.v > bv {
						side, bv = c.k, c.v
					}
				}
				if forceE[q.e.Osm] || lenOut < 7.8 { // (a short exit-only hall has openings on its end wall only)
					side = "E"
				}
				var pos float64
				if side == "E" {
					pos = math.Max(-(mVestW/2 - 2.6), math.Min(mVestW/2-2.6, q.u))
				} else {
					l := loA
					if xsides[side] {
						l += 5.0
					}
					pos = fe * math.Max(l, math.Min(hiA, q.a*fe))
				}
				gates[side] = append(gates[side], gate{pos, q.e.Osm})
			}
			var sides []string
			for k := range gates {
				sides = append(sides, k)
			}
			sort.Strings(sides)
			for _, side := range sides {
				gs := gates[side]
				sort.SliceStable(gs, func(i, j int) bool {
					if gs[i].pos != gs[j].pos {
						return gs[i].pos < gs[j].pos
					}
					return oidLess(gs[i].osm, gs[j].osm)
				})
				var groups [][]gate
				for _, g := range gs {
					if len(groups) > 0 && g.pos-groups[len(groups)-1][len(groups[len(groups)-1])-1].pos < 5.0 {
						groups[len(groups)-1] = append(groups[len(groups)-1], g)
					} else {
						groups = append(groups, []gate{g})
					}
				}
				for gi, grp := range groups {
					sum := 0.0
					var ents []OID
					for _, g := range grp {
						sum += g.pos
						ents = append(ents, g.osm)
					}
					pos := sum / float64(len(grp))
					var a, u, nx, nz float64
					if side == "E" {
						a, u, nx, nz = v.A1, pos, tx*fe, tz*fe
					} else {
						sg := -1.0
						if side == "R" {
							sg = 1
						}
						a, u, nx, nz = pos, sg*mVestW/2, rx*sg, rz*sg
					}
					ox, oz := W(a, u)
					ox += nx * 0.3 // the opening's plane is the outer face of the 0.3 m wall
					oz += nz * 0.3
					id := st.ID + endLetter(e) + side
					if gi > 0 {
						id += strconv.Itoa(gi + 1)
					}
					v.Open = append(v.Open, &mOpen{ID: id, Side: side, A: r3(a), U: r3(u), X: r3(ox), Z: r3(oz), Y: v.Y, NX: r5(nx), NZ: r5(nz),
						W: mOpenW, H: mOpenH, Ent: ents})
				}
			}
			// transfer openings: in the side wall, between the stair head and the turnstiles (paid area)
			v.Xfer = []*mOpen{}
			for _, xf := range st.Xfer {
				if xf.E != e {
					continue
				}
				sg := -1.0
				if xf.Side == "R" {
					sg = 1
				}
				a, u, nx, nz := fe*(half+2.7), sg*mVestW/2, rx*sg, rz*sg
				ox, oz := W(a, u)
				ox += nx * 0.3
				oz += nz * 0.3
				v.Xfer = append(v.Xfer, &mOpen{ID: st.ID + endLetter(e) + "X", Side: xf.Side, A: r3(a), U: r3(u), X: r3(ox), Z: r3(oz), Y: v.Y,
					NX: r5(nx), NZ: r5(nz), W: mOpenW, H: mOpenH, To: xf.To})
			}
			st.Vest = append(st.Vest, v)
			nv++
			no += len(v.Open)
		}
	}
	m.logf("vestibules %d openings %d", nv, no)
	return nil
}

func (m *metro) entr(E []*mEntrance, id string) []*mEntrance {
	var out []*mEntrance
	for _, e := range E {
		if e.St == id {
			out = append(out, e)
		}
	}
	return out
}

func endLetter(e int) string {
	if e < 0 {
		return "A"
	}
	return "B"
}

// oidLess: Python's order of two ids (numbers before nothing else is ever compared in practice).
func oidLess(a, b OID) bool {
	if a.X != b.X {
		return a.X < b.X
	}
	return a.N < b.N
}

var mXPairs = [][2]string{{"Paxtakor", "Alisher Navoiy"}, {"Amir Temur xiyoboni", "Yunus Rajabiy"}, {"Oybek", "Mingoʻrik"}, {"Do'stlik", "Texnopark"}}
var mDPairs = [][2]string{{"Amir Temur xiyoboni", "Yunus Rajabiy"}, {"Oybek", "Mingoʻrik"}}

// ------------------------------------------------------------------------------------------ terrain holes over open cuts
type mHoles struct {
	m    map[[2]int][][]float64 // tile -> [cx, cz, ux, uz, hx, hz] world metres
	keys [][2]int
}

func (h *mHoles) add(k [2]int, rec []float64) {
	if _, ok := h.m[k]; !ok {
		h.keys = append(h.keys, k)
	}
	h.m[k] = append(h.m[k], rec)
}

func ownTile(x, z float64) [2]int { return [2]int{int(math.Floor(x / T)), int(math.Floor(z / T))} }

func (m *metro) openCutHoles() *mHoles {
	H := &mHoles{m: map[[2]int][][]float64{}}
	for _, p := range m.pieces {
		typ, n := p.Typ, len(p.Typ)
		for i := 0; i < n; {
			if typ[i] != 2 {
				i++
				continue
			}
			j := i
			for j < n && typ[j] == 2 {
				j++
			}
			// chunks: straight enough that the chord stays inside the wall thickness
			for a := i; a < j-1; {
				b := a + 1
				for b < j-1 && b-a < 13 {
					c0, c1 := p.Q[a], p.Q[b+1]
					d := sub2(c1, c0)
					L := norm2(d)
					sag := 0.0
					for k := a; k < b+2; k++ {
						sag = math.Max(sag, math.Abs(d.X/L*(p.Q[k].Y-c0.Y)-d.Y/L*(p.Q[k].X-c0.X)))
					}
					if sag > 0.12 {
						break
					}
					b++
				}
				c0, c1 := p.Q[a], p.Q[b]
				d := sub2(c1, c0)
				L := norm2(d)
				u := Pt{d.X / L, d.Y / L}
				mid := Pt{(c0.X + c1.X) / 2, (c0.Y + c1.Y) / 2}
				hw := math.Max(p.Sep[a], p.Sep[b])/2 + mCellOut + 0.25
				hl := L/2 + 0.05
				keys := []([2]int){ownTile(mid.X, mid.Y)}
				for _, sa := range []float64{-1, 1} {
					for _, sb := range []float64{-1, 1} {
						c := Pt{mid.X + u.X*sa*hl + -u.Y*sb*hw, mid.Y + u.Y*sa*hl + u.X*sb*hw}
						keys = append(keys, ownTile(c.X, c.Y))
					}
				}
				rec := []float64{r3(mid.X), r3(mid.Y), r5(u.X), r5(u.Y), r3(L/2 + 0.05), r3(hw)}
				for _, k := range uniqKeys(keys) {
					H.add(k, rec)
				}
				a = b
			}
			i = j
		}
	}
	tot, most := 0, 0
	for _, v := range H.m {
		tot += len(v)
		most = max(most, len(v))
	}
	m.logf("terrain holes %d tiles %d most in one tile %d", tot, len(H.m), most)
	return H
}

// uniqKeys: the distinct tiles, sorted (Python iterates a set here; only the key order of the output differs).
func uniqKeys(k [][2]int) [][2]int {
	sort.Slice(k, func(i, j int) bool {
		if k[i][0] != k[j][0] {
			return k[i][0] < k[j][0]
		}
		return k[i][1] < k[j][1]
	})
	var out [][2]int
	for i, x := range k {
		if i == 0 || x != k[i-1] {
			out = append(out, x)
		}
	}
	return out
}

// ------------------------------------------------------------------------------------------ transfer passages
type mTransfer struct {
	ID, A, B, An, Bn string
	W, H             float64
	Exit, Direct     bool
	Pts              [][3]float64
	Hole             []float64
}

func (t *mTransfer) od() OD {
	pts := make([]any, len(t.Pts))
	for i, p := range t.Pts {
		pts[i] = []float64{p[0], p[1], p[2]}
	}
	r := OD{{"id", t.ID}, {"a", t.A}, {"b", t.B}, {"an", t.An}, {"bn", t.Bn}, {"w", t.W}, {"h", t.H}, {"exit", t.Exit}}
	if t.Direct {
		r = append(r, ODKV{"direct", true})
	}
	r = append(r, ODKV{"pts", pts})
	if t.Hole != nil {
		r = append(r, ODKV{"hole", t.Hole})
	}
	return r
}

func xopen(st *mStation, to string) *mOpen {
	for _, v := range st.Vest {
		for _, o := range v.Xfer {
			if o.To == to {
				return o
			}
		}
	}
	return nil
}

func (m *metro) groundMinAlong(P0, P1 Pt) float64 {
	L := ptDist(P0, P1)
	n := max(2, int(L/4.0)+1)
	g := math.Inf(1)
	for i := 0; i < n; i++ {
		g = math.Min(g, m.height(P0.X+(P1.X-P0.X)*float64(i)/float64(n-1), P0.Y+(P1.Y-P0.Y)*float64(i)/float64(n-1), true))
	}
	return g
}

func pathLen(pts [][3]float64) float64 {
	s := 0.0
	for i := 0; i+1 < len(pts); i++ {
		s += hyp(pts[i+1][0]-pts[i][0], pts[i+1][1]-pts[i][1])
	}
	return s
}

func (m *metro) transfers(H *mHoles) []*mTransfer {
	var out []*mTransfer
	for _, xf := range m.xf {
		A, B := m.station(xf.A), m.station(xf.B)
		oa := xopen(A, B.ID)
		if oa == nil {
			continue
		}
		S0, N0, ya := Pt{oa.X, oa.Z}, Pt{oa.NX, oa.NZ}, oa.Y
		pts := [][3]float64{{S0.X - N0.X*0.3, S0.Y - N0.Y*0.3, ya}, {S0.X + N0.X*4.0, S0.Y + N0.Y*4.0, ya}}
		exit := B.Kind != "u"
		var T0, M0, P2 Pt
		var yb float64
		if !exit {
			ob := xopen(B, A.ID)
			if ob == nil {
				continue
			}
			T0, M0, yb = Pt{ob.X, ob.Z}, Pt{ob.NX, ob.NZ}, ob.Y
			P2 = Pt{T0.X + M0.X*4.0, T0.Y + M0.Y*4.0}
		} else {
			// street exit beside the elevated / surface station's stair tower (side nearest A), stair up to the ground
			sgn := -1.0
			if xf.Eb.Side == "R" {
				sgn = 1
			}
			uo := sgn * (B.Sep/2 + 1.45 + B.Wp + 4.6)
			a := -6.0
			T0 = Pt{B.Cx + B.Ax*a - B.Az*uo, B.Cz + B.Az*a + B.Ax*uo}
			yb = m.height(T0.X, T0.Y, false)
			P2 = T0
		}
		// middle level: below both ends' levels and 3.75 m under the street along the way
		P1 := Pt{pts[1][0], pts[1][1]}
		ym := math.Min(ya, m.groundMinAlong(P1, P2)-3.75)
		if !exit {
			ym = math.Min(ym, yb)
		}
		L := ptDist(P1, P2)
		ux, uz := (P2.X-P1.X)/L, (P2.Y-P1.Y)/L
		along := func(d, y float64) [3]float64 { return [3]float64{P1.X + ux*d, P1.Y + uz*d, y} }
		d := 0.0
		if ya-ym > 0.05 { // flights 3 m clear of a turn
			run := (ya - ym) * 2.0
			pts = append(pts, along(3.0, ya), along(3.0+run, ym))
			d = 3.0 + run
		}
		if !exit {
			rb := 0.0
			if yb-ym > 0.05 {
				rb = (yb - ym) * 2.0
			}
			if L-rb-d < 8.0 {
				rb = 0.0
			}
			if rb != 0 {
				pts = append(pts, along(L-rb-3.0, ym), along(L-3.0, yb))
			} else if math.Abs(yb-ym) > 0.05 {
				pts = append(pts, along(L-3.0, ym))
			}
			pts = append(pts, [3]float64{P2.X, P2.Y, yb}, [3]float64{T0.X - M0.X*0.3, T0.Y - M0.Y*0.3, yb})
		} else {
			run := (yb - ym) * 2.0
			e := d + 2.0 + run
			if L-2.0 > d+2.0+run {
				e = L - 2.0
			}
			pts = append(pts, along(math.Max(d+2.0, L-run-2.0), ym), along(e, yb), along(L, yb))
		}
		rec := &mTransfer{ID: xf.ID, A: A.ID, B: B.ID, An: A.Name, Bn: B.Name, W: 4.5, H: 3.0, Exit: exit}
		for _, p := range pts {
			rec.Pts = append(rec.Pts, [3]float64{r3(p[0]), r3(p[1]), r3(p[2])})
		}
		if exit { // terrain hole over the stair that comes up to the street (last flight + 2 m landing)
			Pa, Pb := rec.Pts[len(rec.Pts)-3], rec.Pts[len(rec.Pts)-1]
			L2 := hyp(Pb[0]-Pa[0], Pb[1]-Pa[1])
			u := Pt{(Pb[0] - Pa[0]) / L2, (Pb[1] - Pa[1]) / L2}
			mid := Pt{(Pa[0] + Pb[0]) / 2, (Pa[1] + Pb[1]) / 2}
			rec.Hole = []float64{r3(mid.X), r3(mid.Y), r5(u.X), r5(u.Y), r3(L2/2 + 0.05), 2.5}
			H.add(ownTile(mid.X, mid.Y), rec.Hole)
		}
		out = append(out, rec)
		m.logf("transfer %s -> %s length %.0f m levels %.1f / %.1f / %.1f", A.Name, B.Name, pathLen(rec.Pts), ya, ym, yb)
	}
	// direct platform-to-platform tunnels (about 140 m): a stair goes down through the middle of each island platform (toward
	// the other station) to a passage under the tracks; the passage climbs the difference between the two lines with a flight
	// halfway
	const drop, pw = 5.2, 3.0
	for _, pr := range mDPairs {
		A, B := m.byName[pr[0]], m.byName[pr[1]]
		if A == nil || B == nil {
			continue
		}
		var ends [][][3]float64
		for _, so := range [][2]*mStation{{A, B}, {B, A}} {
			S, O := so[0], so[1]
			dx, dz := O.Cx-S.Cx, O.Cz-S.Cz
			pj := dx*S.Ax + dz*S.Az
			sg := -1.0
			if pj >= 0 {
				sg = 1
			}
			run := drop * 2.0
			lim := S.Lp/2 - 6.0
			for _, v := range S.Vest {
				if float64(v.E) == sg {
					lim = math.Abs(v.AFoot) - 3.0
				}
			}
			aC := sg * math.Max(run/2+3.0, math.Min(math.Abs(pj), lim-run/2-5.0))
			aTop, aBot := aC-sg*run/2, aC+sg*run/2
			yp := S.Yr + mPlatH
			S.Phole = append(S.Phole, OD{{"a0", r3(math.Min(aTop, aBot))}, {"a1", r3(math.Max(aTop, aBot))}, {"w", pw}, {"top", r3(aTop)}, {"to", O.ID}})
			Wp := func(a, y float64) [3]float64 { return [3]float64{S.Cx + S.Ax*a, S.Cz + S.Az*a, y} }
			ends = append(ends, [][3]float64{Wp(aTop-sg*0.6, yp), Wp(aTop, yp), Wp(aBot, yp-drop), Wp(aBot+sg*4.0, yp-drop)})
		}
		ea, eb := ends[0], ends[1]
		Pa, Pb := ea[len(ea)-1], eb[len(eb)-1]
		L := hyp(Pb[0]-Pa[0], Pb[1]-Pa[1])
		dy := Pb[2] - Pa[2]
		run := math.Abs(dy) * 2.0
		u := Pt{(Pb[0] - Pa[0]) / L, (Pb[1] - Pa[1]) / L}
		mid := L / 2
		m0 := [3]float64{Pa[0] + u.X*(mid-run/2), Pa[1] + u.Y*(mid-run/2), Pa[2]}
		m1 := [3]float64{Pa[0] + u.X*(mid+run/2), Pa[1] + u.Y*(mid+run/2), Pb[2]}
		pts := append(append([][3]float64{}, ea...), m0, m1)
		for i := len(eb) - 1; i >= 0; i-- {
			pts = append(pts, eb[i])
		}
		nd := 0
		for _, t := range out {
			if t.Direct {
				nd++
			}
		}
		rec := &mTransfer{ID: fmt.Sprintf("d%d", nd), A: A.ID, B: B.ID, An: A.Name, Bn: B.Name, W: pw, H: 2.7, Direct: true}
		for _, p := range pts {
			rec.Pts = append(rec.Pts, [3]float64{r3(p[0]), r3(p[1]), r3(p[2])})
		}
		out = append(out, rec)
		m.logf("direct transfer %s -> %s length %.0f m climb %.1f m", A.Name, B.Name, pathLen(rec.Pts), dy)
	}
	return out
}

// ------------------------------------------------------------------------------------------ parked trains
const mCarPitch = 19.8

type mTrain struct {
	ID    string
	Piece int
	S     any // a float at a station, an int in a tunnel (as Python keeps it)
	Side  int
	Model string
	Cars  [][5]float64
	Where string
}

func (t *mTrain) od() OD {
	cars := make([]any, len(t.Cars))
	for i, c := range t.Cars {
		cars[i] = []float64{c[0], c[1], c[2], c[3], c[4]}
	}
	return OD{{"id", t.ID}, {"piece", t.Piece}, {"s", t.S}, {"side", t.Side}, {"model", t.Model}, {"cars", cars}, {"where", t.Where}}
}

func (m *metro) trains() []*mTrain {
	var out []*mTrain
	place := func(pi int, sMid float64, sOut any, side, cars int, model, where string) {
		p := m.pieces[pi]
		var poses [][5]float64
		for c := 0; c < cars; c++ {
			sc := sMid + (float64(c)-float64(cars-1)/2)*mCarPitch
			var pts [2][3]float64
			for k, b := range []float64{-6.0, 6.0} {
				x, z, tx, tz, y, sep := p.at(sc + b)
				pts[k] = [3]float64{x - tz*float64(side)*sep/2, z + tx*float64(side)*sep/2, y}
			}
			x0, z0, y0 := pts[0][0], pts[0][1], pts[0][2]
			x1, z1, y1 := pts[1][0], pts[1][1], pts[1][2]
			poses = append(poses, [5]float64{r3((x0 + x1) / 2), r3((y0 + y1) / 2), r3((z0 + z1) / 2), r5(math.Atan2(x1-x0, z1-z0)),
				r5(math.Atan2(y1-y0, hyp(x1-x0, z1-z0)))})
		}
		out = append(out, &mTrain{fmt.Sprintf("t%03d", len(out)), pi, sOut, side, model, poses, where})
	}
	pick := func(b bool, x, y int) int {
		if b {
			return x
		}
		return y
	}
	mdl := func(b bool) string {
		if b {
			return "old"
		}
		return "new"
	}
	for _, st := range m.stn {
		hv := H32("train", st.Name)
		if hv%100 < 38 && m.pieces[st.Piece].Pair {
			place(st.Piece, st.S, PyRoundN(st.S, 2), pick(hv&256 != 0, 1, -1), 4, mdl(hv&512 != 0), st.ID)
		}
	}
	for pi, p := range m.pieces {
		if !p.Pair {
			continue
		}
		L := p.S[len(p.S)-1]
		for k := 0; k < int(math.Floor(L/1500)); k++ {
			sMid := 750 + k*1500 + int(H32("tt", pi, k)%400) - 200
			i := int(math.Floor(float64(sMid) / mD))
			if !(120 < float64(sMid) && float64(sMid) < L-120) {
				continue
			}
			busy := false
			for q := max(0, i-30); q < min(len(p.Typ), i+30); q++ {
				busy = busy || p.Typ[q] != 0
			}
			if busy || H32("tk", pi, k)%3 != 0 {
				continue
			}
			place(pi, float64(sMid), sMid, pick(H32("ts", pi, k)&1 != 0, 1, -1), 4, mdl(H32("tm", pi, k)&1 != 0), "tunnel")
		}
	}
	ns := 0
	for _, t := range out {
		if t.Where != "tunnel" {
			ns++
		}
	}
	m.logf("parked trains %d in stations %d", len(out), ns)
	return out
}

// ------------------------------------------------------------------------------------------ depot yard tracks (surface, single)
type mYard struct {
	Q, T []Pt
	Y    []float64
}

// mBldg: the outer ring of a building area (shapely Polygon of rings[0][0]); its validity is worked out when needed.
type mBldg struct {
	a     *Area
	ring  Ring
	box   Box
	valid int8 // 0 not known yet, 1 valid, -1 not
}

func (b *mBldg) isValid() bool {
	if b.valid == 0 {
		b.valid = -1
		if b.ring.IsSimple() {
			b.valid = 1
		}
	}
	return b.valid > 0
}

func (m *metro) buildings() []*mBldg {
	if m.bldg != nil {
		return m.bldg
	}
	m.bldg = []*mBldg{}
	for _, a := range m.in.Map.Areas {
		b := a.Tags["building"]
		if b == "" || b == "no" || len(a.Rings) == 0 {
			continue
		}
		r := Ring(ProjAll(a.Rings[0].Outer)).dedupeClose()
		if len(r) < 3 { // fewer than 4 coordinates once closed: shapely cannot build it
			continue
		}
		m.bldg = append(m.bldg, &mBldg{a: a, ring: r, box: r.Box()})
	}
	return m.bldg
}

func (m *metro) yards() []*mYard {
	var BLD []Poly
	for _, b := range m.buildings() {
		if b.ring.Area() > 300 && b.isValid() {
			BLD = append(BLD, Poly{b.ring})
		}
	}
	bb := make([]Box, len(BLD))
	for i, p := range BLD {
		bb[i] = p.Box()
	}
	btree := NewSTRTree(bb)
	// segments of all pieces, for the distance to the running lines
	type seg struct{ a, b Pt }
	var segs []seg
	var sb []Box
	for _, p := range m.pieces {
		for i := 0; i+1 < len(p.Q); i++ {
			segs = append(segs, seg{p.Q[i], p.Q[i+1]})
			b := EmptyBox()
			b.Add(p.Q[i])
			b.Add(p.Q[i+1])
			sb = append(sb, b)
		}
	}
	stree := NewSTRTree(sb)
	var ways []*mWay
	for _, w := range m.yard {
		if w.kind == 1 {
			ways = append(ways, w)
		}
	}
	var out []*mYard
	CP, _ := mChain(ways)
	for _, P := range CP {
		if len(P) < 2 {
			continue
		}
		Q, ss, _ := resample(P, mD, 0)
		if ss[len(ss)-1] < 30 {
			continue
		}
		ok := make([]bool, len(Q))
		for i, q := range Q {
			inside := false
			for _, k := range btree.Query(Box{q.X, q.Y, q.X, q.Y}) {
				if BLD[k].Contains(q) {
					inside = true
					break
				}
			}
			near := false
			for _, k := range stree.Query(Box{q.X - 9, q.Y - 9, q.X + 9, q.Y + 9}) {
				if SegDist(q, segs[k].a, segs[k].b) < 9 {
					near = true
					break
				}
			}
			ok[i] = !inside && !near
		}
		for i := 0; i < len(Q); {
			if !ok[i] {
				i++
				continue
			}
			j := i
			for j < len(Q) && ok[j] {
				j++
			}
			if j-i >= 6 {
				q := append([]Pt{}, Q[i:j]...)
				y := &mYard{Q: q, T: unitTangents(q, 0), Y: make([]float64, len(q))}
				for k, c := range q {
					y.Y[k] = m.height(c.X, c.Y, false) + 0.6
				}
				out = append(out, y)
			}
			i = j
		}
	}
	n := 0
	for _, y := range out {
		n += len(y.Q)
	}
	m.logf("yard tracks %d km %.1f", len(out), float64(n)*mD/1000)
	return out
}

// ------------------------------------------------------------------------------------------ map buildings in the way (for stage 8 to skip)
// buildings whose footprint meets an elevated station box, a viaduct deck (when the building reaches the deck) or an open cut
func (m *metro) exclusions() []OID {
	type corr struct {
		r      Ring
		kind   int
		soffit float64 // deck soffit height above ground
	}
	var C []corr
	for _, p := range m.pieces {
		for i := 0; i+1 < len(p.S); i++ {
			t := p.Typ[i]
			if t != 2 && t != 3 && t != 4 && t != 5 && t != 7 {
				continue
			}
			ex := 4.5
			if t == 5 || t == 7 {
				ex = 2.9
			} else if t == 2 {
				ex = mCellOut + 0.6
			}
			hw := p.Sep[i]/2 + ex
			a, b := p.Q[i], p.Q[i+1]
			nx, nz := -p.T[i].Y, p.T[i].X
			r := Ring{{a.X + nx*hw, a.Y + nz*hw}, {b.X + nx*hw, b.Y + nz*hw}, {b.X - nx*hw, b.Y - nz*hw}, {a.X - nx*hw, a.Y - nz*hw}}
			so := 0.0
			if t == 5 || t == 7 {
				so = p.Y[i] - 2.3 - p.G[i]
			}
			C = append(C, corr{r, t, so})
		}
	}
	for _, st := range m.stn {
		if st.Kind != "e" {
			continue
		}
		w := st.Wp
		if st.Island {
			w = 2.6
		}
		hw := st.Sep/2 + w + 6.0
		L := st.Lp/2 + 8
		an := math.Atan2(st.Az, st.Ax)
		c, s := math.Cos(an), math.Sin(an)
		var r Ring
		for _, q := range []Pt{{-L, -hw}, {L, -hw}, {L, hw}, {-L, hw}} {
			r = append(r, Pt{q.X*c - q.Y*s + st.Cx, q.X*s + q.Y*c + st.Cz})
		}
		C = append(C, corr{r, 6, 0.0})
	}
	cb := make([]Box, len(C))
	for i, c := range C {
		cb[i] = c.r.Box()
	}
	ctree := NewSTRTree(cb)
	seen := map[OID]bool{}
	var excl []OID
	for _, b := range m.buildings() {
		if len(ctree.Query(b.box)) == 0 {
			continue
		}
		var bp MPoly
		if b.isValid() {
			bp = MPoly{Poly{b.ring}}
		} else {
			bp = MakeValid(MPoly{Poly{b.ring}})
		}
		if len(bp) == 0 {
			continue
		}
		lv := b.a.Tags["building:levels"]
		h := 3.0*1.0 + 1.0
		if isPyDigitNum(lv) {
			f, _ := strconv.ParseFloat(lv, 64)
			h = 3.0*f + 1.0
		}
		for _, j := range ctree.Query(bp.Box()) {
			c := C[j]
			if ConvexInterArea(c.r, bp) < 2.0 {
				continue
			}
			if (c.kind == 5 || c.kind == 7) && h < c.soffit {
				continue
			}
			id := OID{b.a.N, b.a.X}
			if !seen[id] {
				seen[id] = true
				excl = append(excl, id)
			}
			break
		}
	}
	sort.Slice(excl, func(i, j int) bool { return oidLess(excl[i], excl[j]) })
	m.logf("map buildings in the way %d", len(excl))
	return excl
}

// isPyDigitNum: lv.replace('.', ”, 1).isdigit() (ASCII digits).
func isPyDigitNum(s string) bool {
	s = strings.Replace(s, ".", "", 1)
	if s == "" {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
