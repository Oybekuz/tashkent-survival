package worldgen

import (
	"math"
	"strconv"
)

// Metro stage: the output records (metro.json, metro_exclude.json, metro_openings.json, per-tile records).

var mHalqa = map[string]bool{"Texnopark": true, "Yashnobod": true, "Tuzel": true, "Olmos": true, "Rohat": true, "Yangiobod": true,
	"Qo‘yliq": true, "Matonat": true, "Qiyot": true, "Tolarik": true, "Xonobod": true, "Quruvchilar": true, "Turon": true, "Qipchok": true}

func (st *mStation) od() OD {
	var vest, phole any
	if st.Vest != nil {
		v := make([]any, len(st.Vest))
		for i, x := range st.Vest {
			v[i] = x.od()
		}
		vest = v
	}
	if st.Phole != nil {
		phole = st.Phole
	}
	return OD{{"id", st.ID}, {"name", st.Name}, {"name_en", st.NameEn}, {"osm", st.Osm}, {"kind", st.Kind}, {"piece", st.Piece},
		{"s", st.S}, {"s0", st.S0}, {"s1", st.S1}, {"k0", st.K0}, {"k1", st.K1}, {"A0", st.A0}, {"A1", st.A1}, {"esc", st.Esc},
		{"cx", st.Cx}, {"cz", st.Cz}, {"ax", st.Ax}, {"az", st.Az}, {"yr", st.Yr}, {"ground", st.Ground}, {"Lp", st.Lp},
		{"Wp", st.Wp}, {"sep", st.Sep}, {"island", st.Island}, {"vest", vest}, {"phole", phole}}
}

func xs3(P []Pt, i0, i1 int, z bool) []float64 {
	o := make([]float64, 0, i1-i0)
	for _, p := range P[i0:i1] {
		if z {
			o = append(o, r3(p.Y))
		} else {
			o = append(o, r3(p.X))
		}
	}
	return o
}
func ts5(P []Pt, i0, i1 int, z bool) []float64 {
	o := make([]float64, 0, i1-i0)
	for _, p := range P[i0:i1] {
		if z {
			o = append(o, r5(p.Y))
		} else {
			o = append(o, r5(p.X))
		}
	}
	return o
}

func (m *metro) outputs(H *mHoles, transfers []*mTransfer, trains []*mTrain, yards []*mYard, excl []OID) *MetroOut {
	o := &MetroOut{Tiles: map[[2]int]OD{}}
	ex := make([]any, len(excl))
	for i, e := range excl {
		ex[i] = e
	}
	o.Exclude = OD{{"v", 1}, {"note", "OSM building ids that stand in the metro (elevated stations, viaduct decks, open cuts, surface track); stage 8 should skip them"},
		{"exclude", ex}}
	for pi, p := range m.pieces {
		for _, st := range m.onPiece(pi) {
			if mHalqa[st.Name] {
				p.Ln = "halqa"
			}
		}
	}
	var pj, sj, tj, xj, yj []any
	for _, p := range m.pieces {
		n := len(p.S)
		pj = append(pj, OD{{"pair", p.Pair}, {"n", n}, {"x", xs3(p.Q, 0, n, false)}, {"z", xs3(p.Q, 0, n, true)},
			{"tx", ts5(p.T, 0, n, false)}, {"tz", ts5(p.T, 0, n, true)}, {"y", r3s(p.Y)}, {"g", r3s(p.G)}, {"gs", r3s(p.Gs)},
			{"gm", r3s(p.Gmax)}, {"sep", r3s(p.Sep)}, {"typ", append([]int{}, p.Typ...)}})
	}
	stOD := make([]OD, len(m.stn))
	for i, st := range m.stn {
		stOD[i] = st.od()
		sj = append(sj, stOD[i])
	}
	trOD := make([]OD, len(trains))
	for i, t := range trains {
		trOD[i] = t.od()
		tj = append(tj, trOD[i])
	}
	xfOD := make([]OD, len(transfers))
	for i, t := range transfers {
		xfOD[i] = t.od()
		xj = append(xj, xfOD[i])
	}
	holes := OD{}
	for _, k := range H.keys {
		holes = append(holes, ODKV{tileName(k), H.m[k]})
	}
	for _, y := range yards {
		n := len(y.Q)
		yj = append(yj, OD{{"x", xs3(y.Q, 0, n, false)}, {"z", xs3(y.Q, 0, n, true)}, {"tx", ts5(y.T, 0, n, false)}, {"tz", ts5(y.T, 0, n, true)},
			{"y", r3s(y.Y)}})
	}
	nz := func(a []any) []any {
		if a == nil {
			return []any{}
		}
		return a
	}
	o.Net = OD{{"v", 1}, {"D", mD}, {"SEP", mSEP}, {"PLAT_H", mPlatH}, {"pieces", nz(pj)}, {"stations", nz(sj)}, {"trains", nz(tj)},
		{"transfers", nz(xj)}, {"holes", holes}, {"yards", nz(yj)}}

	// per tile: every piece window that touches the tile (+ margins), the segments it owns, stations / trains / holes / yards it owns
	type tileRec struct {
		a, s, t, y, x, o []any
		h                [][]float64
		hasX, hasO       bool
	}
	tiles := map[[2]int]*tileRec{}
	get := func(k [2]int) *tileRec {
		r := tiles[k]
		if r == nil {
			r = &tileRec{}
			tiles[k] = r
			o.TileKeys = append(o.TileKeys, k)
		}
		return r
	}
	for pi, p := range m.pieces {
		n := len(p.S)
		owner := make([][2]int, n-1)
		var keys [][2]int
		seen := map[[2]int]bool{}
		for i := 0; i+1 < n; i++ {
			owner[i] = ownTile((p.Q[i].X+p.Q[i+1].X)/2, (p.Q[i].Y+p.Q[i+1].Y)/2)
			if !seen[owner[i]] {
				seen[owner[i]] = true
				keys = append(keys, owner[i])
			}
		}
		for _, key := range keys {
			var segs []int
			for i, ow := range owner {
				if ow == key {
					segs = append(segs, i)
				}
			}
			i0, i1 := max(0, segs[0]-12), min(n, segs[len(segs)-1]+14) // window with margins (cross-sections look at neighbours)
			// owned segment index ranges (global indices)
			var rr []any
			a, prev := segs[0], segs[0]
			for _, i := range segs[1:] {
				if i != prev+1 {
					rr = append(rr, []int{a, prev + 1})
					a = i
				}
				prev = i
			}
			rr = append(rr, []int{a, prev + 1})
			rec := OD{{"p", pi}, {"pair", p.Pair}, {"i0", i0}, {"ln", p.Ln}, {"x", xs3(p.Q, i0, i1, false)}, {"z", xs3(p.Q, i0, i1, true)},
				{"y", r3s(p.Y[i0:i1])}, {"g", r3s(p.G[i0:i1])}, {"gs", r3s(p.Gs[i0:i1])}, {"gm", r3s(p.Gmax[i0:i1])}, {"sep", r3s(p.Sep[i0:i1])},
				{"tx", ts5(p.T, i0, i1, false)}, {"tz", ts5(p.T, i0, i1, true)}, {"typ", append([]int{}, p.Typ[i0:i1]...)}, {"own", rr}}
			t := get(key)
			t.a = append(t.a, rec)
		}
	}
	for i, st := range m.stn {
		t := get(ownTile(st.Cx, st.Cz))
		t.s = append(t.s, stOD[i])
	}
	for i, xr := range transfers {
		mp := xr.Pts[len(xr.Pts)/2]
		t := get(ownTile(mp[0], mp[1]))
		t.x, t.hasX = append(t.x, xfOD[i]), true
	}
	for i, tr := range trains {
		c := tr.Cars[len(tr.Cars)/2]
		t := get(ownTile(c[0], c[2]))
		t.t = append(t.t, trOD[i])
	}
	for _, k := range H.keys {
		get(k).h = H.m[k]
	}
	var openings []any
	for _, st := range m.stn {
		for _, v := range st.Vest {
			for _, op := range v.Open {
				rec := append(op.od(), ODKV{"station", st.ID}, ODKV{"name", st.Name},
					ODKV{"vest", OD{{"e", v.E}, {"a0", v.A0}, {"a1", v.A1}, {"w", v.W}, {"h", v.H}, {"y", v.Y}}},
					ODKV{"frame", OD{{"cx", st.Cx}, {"cz", st.Cz}, {"ax", st.Ax}, {"az", st.Az}}})
				openings = append(openings, rec)
				t := get(ownTile(op.X, op.Z))
				t.o, t.hasO = append(t.o, rec), true
			}
		}
	}
	var keep []any
	for _, xr := range transfers {
		pts := make([]any, len(xr.Pts))
		for i, p := range xr.Pts {
			pts[i] = []float64{p[0], p[1], p[2]}
		}
		keep = append(keep, OD{{"id", xr.ID}, {"pts", pts}, {"w", xr.W + 0.8}, {"h", xr.H + 0.6}})
	}
	o.Openings = OD{{"v", 1}, {"note", "metro vestibule openings for the street entrances; see design/wip/metro/INTERFACE.md"},
		{"openings", nz(openings)}, {"keepout", nz(keep)}}
	for _, y := range yards {
		n := len(y.Q)
		owner := make([][2]int, n-1)
		var keys [][2]int
		seen := map[[2]int]bool{}
		for i := 0; i+1 < n; i++ {
			owner[i] = ownTile((y.Q[i].X+y.Q[i+1].X)/2, (y.Q[i].Y+y.Q[i+1].Y)/2)
			if !seen[owner[i]] {
				seen[owner[i]] = true
				keys = append(keys, owner[i])
			}
		}
		for _, key := range keys {
			i0, i1 := math.MaxInt, 0
			for i, ow := range owner {
				if ow == key {
					i0, i1 = min(i0, i), max(i1, i+2)
				}
			}
			t := get(key)
			t.y = append(t.y, OD{{"x", xs3(y.Q, i0, i1, false)}, {"z", xs3(y.Q, i0, i1, true)}, {"tx", ts5(y.T, i0, i1, false)},
				{"tz", ts5(y.T, i0, i1, true)}, {"y", r3s(y.Y[i0:i1])}})
		}
	}
	for k, t := range tiles {
		h := t.h
		if h == nil {
			h = [][]float64{}
		}
		rec := OD{{"v", 1}, {"a", nz(t.a)}, {"s", nz(t.s)}, {"t", nz(t.t)}, {"h", h}, {"y", nz(t.y)}}
		if t.hasX {
			rec = append(rec, ODKV{"x", t.x})
		}
		if t.hasO {
			rec = append(rec, ODKV{"o", t.o})
		}
		o.Tiles[k] = rec
	}
	m.logf("tiles with metro %d", len(o.Tiles))
	return o
}

func tileName(k [2]int) string { return strconv.Itoa(k[0]) + "_" + strconv.Itoa(k[1]) }
