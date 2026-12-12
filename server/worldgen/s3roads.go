package worldgen

import (
	"container/heap"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
)

// Stage 3 — roads and bridges (network, elevations, profiles; tools/world/s3_roads.py).
// Every way gets a dense 3D profile. At grade the road follows the natural relief; a bridge that crosses another road or a
// railway is lifted to clear it and the roads leading to it ramp up on embankments (max 4.5 % grade); a bridge that only
// spans water or a dip runs straight between its two abutments.
// Road tunnels (not building passages or culverts, which stay at grade) run below the ground: every connected tunnel
// structure sits `depth` under the natural ground (clear height + roof + cover, by class), and the roads that continue it
// straight on ramp down to it in an open cut (6 % main roads, 8 % minor, 12 % service). Where no continuation is long
// enough, the tunnel's own ends become the ramp. Per way the profile carries, besides y: dr (depth of the road under the
// surface it would have at grade, per dense sample), ys (that surface), cov (covered: roof fits under the ground), tp.

const (
	CTrunk = iota
	CPrimary
	CSecondary
	CTertiary
	CResidential
	CService
	CPedestrian
	CFoot
	CTrack
	CRunway
	CTaxiway
	CLane
	CSteps
	CLink
)

var roadClasses = map[string]struct {
	cls int
	w   float64
}{
	"motorway": {CTrunk, 15}, "trunk": {CTrunk, 15}, "primary": {CPrimary, 13}, "secondary": {CSecondary, 11}, "tertiary": {CTertiary, 9},
	"motorway_link": {CLink, 7.5}, "trunk_link": {CLink, 7.5}, "primary_link": {CLink, 7}, "secondary_link": {CLink, 6.5}, "tertiary_link": {CLink, 6},
	"residential": {CResidential, 6.5}, "unclassified": {CResidential, 6.5}, "road": {CResidential, 6}, "busway": {CResidential, 7},
	"living_street": {CLane, 4.6}, "service": {CService, 3.8}, "pedestrian": {CPedestrian, 6}, "footway": {CFoot, 2.2}, "path": {CFoot, 1.8},
	"cycleway": {CFoot, 2.0}, "steps": {CSteps, 2.4}, "track": {CTrack, 3.0},
}

const clearRoad, clearRail = 5.8, 6.8 // deck surface above the road / rail it crosses
const profStep = 6.0                  // profile sample spacing

func rampGradeOf(cls int) float64 {
	switch cls {
	case CSteps:
		return 0.5
	case CFoot, CPedestrian:
		return 0.085
	}
	return 0.045
}

type llKey [2]int64

func keyLL(p LL) llKey { return llKey{int64(math.Round(p[0] * 1e7)), int64(math.Round(p[1] * 1e7))} }

// fnumRoad: Python float(str(s).replace(',', '.').split()[0].split(';')[0]); ok false on failure.
func fnumRoad(s string, has bool) (float64, bool) {
	if !has {
		return 0, false
	}
	f := strings.Fields(strings.ReplaceAll(s, ",", "."))
	if len(f) == 0 {
		return 0, false
	}
	v, err := strconv.ParseFloat(strings.Split(f[0], ";")[0], 64)
	if err != nil {
		return 0, false
	}
	return v, true
}

func tag(t map[string]string, k string) (string, bool) { v, ok := t[k]; return v, ok }

// pqItem: a heap entry ordered like Python's (key, node) tuples.
type pqItem struct {
	k float64
	n int
}
type pq []pqItem

func (h pq) Len() int { return len(h) }
func (h pq) Less(i, j int) bool {
	if h[i].k != h[j].k {
		return h[i].k < h[j].k
	}
	return h[i].n < h[j].n
}
func (h pq) Swap(i, j int)          { h[i], h[j] = h[j], h[i] }
func (h *pq) Push(x any)            { *h = append(*h, x.(pqItem)) }
func (h *pq) Pop() any              { o := *h; x := o[len(o)-1]; *h = o[:len(o)-1]; return x }
func (h *pq) push(k float64, n int) { heap.Push(h, pqItem{k, n}) }
func (h *pq) pop() (float64, int)   { e := heap.Pop(h).(pqItem); return e.k, e.n }

// unionFind in Python's form: par[find(a)] = find(b).
type unionFind []int

func newUF(n int) unionFind {
	u := make(unionFind, n)
	for i := range u {
		u[i] = i
	}
	return u
}
func (u unionFind) find(a int) int {
	for u[a] != a {
		u[a] = u[u[a]]
		a = u[a]
	}
	return a
}

// orderedLists: node -> way indices, iterated in the order nodes were first seen (a Python dict of lists).
type orderedLists struct {
	order []int
	m     map[int][]int
}

func (o *orderedLists) add(k, v int) {
	if o.m == nil {
		o.m = map[int][]int{}
	}
	if _, ok := o.m[k]; !ok {
		o.order = append(o.order, k)
	}
	o.m[k] = append(o.m[k], v)
}

// densify: the polyline with samples at most profStep apart and the values interpolated the same way.
func densify(P []Pt, vals []float64) ([]Pt, []float64) {
	out, ov := []Pt{P[0]}, []float64{vals[0]}
	for i := 0; i+1 < len(P); i++ {
		L := math.Hypot(P[i+1].X-P[i].X, P[i+1].Y-P[i].Y)
		k := max(1, int(math.Ceil(L/profStep)))
		for j := 1; j <= k; j++ {
			f := float64(j) / float64(k)
			out = append(out, Pt{P[i].X*(1-f) + P[i+1].X*f, P[i].Y*(1-f) + P[i+1].Y*f})
			ov = append(ov, vals[i]*(1-f)+vals[i+1]*f)
		}
	}
	return out, ov
}

func pyRoundKey(v float64, d int) string { return strconv.FormatFloat(v, 'f', d, 64) }

// Roads: stage 3.
func (w *World) Roads(m *Map) (*Roads, error) {
	rx0, rz0 := (float64(w.TX0)-0.5)*T, (float64(w.TZ0)-0.5)*T
	rx1, rz1 := (float64(w.TX1)+1.5)*T, (float64(w.TZ1)+1.5)*T
	var ways []*Way
	var rails []*Rail
	outside := func(P []Pt) bool {
		b := PtsBox(P)
		return b.X1 < rx0 || b.X0 > rx1 || b.Y1 < rz0 || b.Y0 > rz1
	}
	keysOf := func(ps []LL) []llKey {
		k := make([]llKey, len(ps))
		for i, p := range ps {
			k[i] = keyLL(p)
		}
		return k
	}
	for _, l := range m.Lines {
		t := l.Tags
		hw, rw := t["highway"], t["railway"]
		tunV, tunHas := tag(t, "tunnel")
		tunnel := tunHas && tunV != "no"
		if rc, ok := roadClasses[hw]; ok && t["area"] != "yes" {
			P := ProjAll(l.Pts)
			if outside(P) {
				continue
			}
			cls, wd := rc.cls, rc.w
			ln, lnOK := fnumRoad(tag(t, "lanes"))
			if lnOK && ln != 0 && cls <= CResidential {
				wd = math.Max(wd*0.6, math.Min(26, ln*3.5+1.0))
			}
			if v, ok := fnumRoad(tag(t, "width")); ok && v != 0 && 1.5 < v && v < 40 && cls >= CResidential {
				wd = v
			}
			under := tunnel && tunV != "building_passage" && tunV != "culvert"
			if tunnel && inK(cls, CFoot, CSteps, CPedestrian) && tunV != "building_passage" { // pedestrian underpasses: not modelled
				continue
			}
			brV, brHas := tag(t, "bridge")
			br := brHas && brV != "no"
			layer := 0
			if lv, ok := fnumRoad(tag(t, "layer")); ok {
				layer = int(lv)
			} else if br {
				layer = 1
			} else if tunnel && tunV == "yes" {
				layer = -1
			}
			name := t["name"]
			if name == "" {
				name = t["name:uz"]
			}
			if name == "" {
				name = t["name:ru"]
			}
			lanes := 0
			if lnOK && ln != 0 {
				lanes = int(ln)
			}
			ways = append(ways, &Way{ID: OID{l.N, l.X}, Cls: cls, Hw: hw, W: wd, Lanes: lanes, Oneway: t["oneway"] == "yes", Bridge: br, Tunnel: tunnel,
				Under: under, Layer: layer, Name: Cut(name, 60), Surface: t["surface"], Lit: t["lit"] == "yes", Sidewalk: t["sidewalk"],
				keys: keysOf(l.Pts), P: P})
		} else if in(rw, "rail", "light_rail", "tram", "narrow_gauge", "subway") && !tunnel {
			P := ProjAll(l.Pts)
			if outside(P) {
				continue
			}
			brV, brHas := tag(t, "bridge")
			br := brHas && brV != "no"
			layer := 0
			if lv, ok := fnumRoad(tag(t, "layer")); ok {
				layer = int(lv)
			} else if br {
				layer = 1
			}
			rails = append(rails, &Rail{ID: OID{l.N, l.X}, Kind: rw, Bridge: br, Layer: layer, P: P, keys: keysOf(l.Pts), Service: t["service"]})
		}
	}
	nb, nt, nu := 0, 0, 0
	for _, wy := range ways {
		if wy.Bridge {
			nb++
		}
		if wy.Tunnel {
			nt++
		}
		if wy.Under {
			nu++
		}
	}
	w.Logf("ways %d rails %d | bridges %d tunnels %d below ground %d", len(ways), len(rails), nb, nt, nu)

	// ------------------------------------------------------------ graph
	nid := map[llKey]int{}
	node := func(k llKey) int {
		i, ok := nid[k]
		if !ok {
			i = len(nid)
			nid[k] = i
		}
		return i
	}
	for _, wy := range ways {
		wy.n = make([]int, len(wy.keys))
		for i, k := range wy.keys {
			wy.n[i] = node(k)
		}
	}
	NN := len(nid)
	nxz := make([]Pt, NN)
	for _, wy := range ways {
		for i, n := range wy.n {
			nxz[n] = wy.P[i]
		}
	}
	type adjE struct {
		m    int
		L    float64
		wi   int
		i, j int
	}
	adj := make([][]adjE, NN)
	for wi, wy := range ways {
		for i := 0; i+1 < len(wy.n); i++ {
			L := math.Hypot(wy.P[i+1].X-wy.P[i].X, wy.P[i+1].Y-wy.P[i].Y)
			a, b := wy.n[i], wy.n[i+1]
			adj[a] = append(adj[a], adjE{b, L, wi, i, i + 1})
			adj[b] = append(adj[b], adjE{a, L, wi, i + 1, i})
		}
	}

	// ------------------------------------------------------------ which bridges cross traffic
	nw := len(ways)
	geoms := make([]Line, 0, nw+len(rails))
	for _, wy := range ways {
		geoms = append(geoms, Line(wy.P))
	}
	for _, r := range rails {
		geoms = append(geoms, Line(r.P))
	}
	gb := make([]Box, len(geoms))
	for i, g := range geoms {
		gb[i] = g.Box()
	}
	tree := NewSTRTree(gb)
	// A bridge clears what is really under it: the deck of a lower bridge it crosses (lower layers first) or the ground,
	// plus the clearance. OSM layers only order the levels.
	underDeck := func(j int) float64 {
		if j >= nw {
			r := rails[j-nw]
			if r.Bridge && r.Layer > 0 {
				return clearRoad + 1.0 // a rail bridge: one level up
			}
			return 0
		}
		if ways[j].Bridge {
			return ways[j].Lift
		}
		return 0
	}
	var bidx []int
	for i, wy := range ways {
		if wy.Bridge {
			bidx = append(bidx, i)
		}
	}
	sort.SliceStable(bidx, func(a, b int) bool { return ways[bidx[a]].Layer < ways[bidx[b]].Layer })
	ncross := 0
	for _, wi := range bidx {
		wy := ways[wi]
		mine := map[llKey]bool{}
		for _, k := range wy.keys {
			mine[k] = true
		}
		for _, j := range tree.Query(gb[wi]) {
			if j == wi || !LinesIntersect(geoms[wi], geoms[j]) {
				continue
			}
			var oLayer int
			var oKeys []llKey
			if j < nw {
				oLayer, oKeys = ways[j].Layer, ways[j].keys
			} else {
				oLayer, oKeys = rails[j-nw].Layer, rails[j-nw].keys
			}
			if oLayer >= wy.Layer {
				continue
			}
			if j < nw && inK(ways[j].Cls, CFoot, CSteps) && inK(wy.Cls, CFoot, CSteps) {
				continue
			}
			joined := false
			for _, k := range oKeys {
				if mine[k] {
					joined = true // joined at a node: a junction, not a crossing
					break
				}
			}
			if joined {
				continue
			}
			clr := clearRoad
			if j >= nw && rails[j-nw].Kind != "tram" {
				clr = clearRail
			}
			if j < nw && inK(ways[j].Cls, CFoot, CSteps, CPedestrian) {
				clr = 3.2
			}
			wy.Lift = math.Max(wy.Lift, underDeck(j)+clr)
		}
		if wy.Lift > 0 {
			ncross++
		}
	}
	w.Logf("bridges crossing traffic %d", ncross)
	// connected bridge structures (ways joined end to end) share one lift
	par := newUF(nw)
	var bridgeAt orderedLists
	for wi, wy := range ways {
		if wy.Bridge {
			for _, n := range wy.n {
				bridgeAt.add(n, wi)
			}
		}
	}
	for _, n := range bridgeAt.order {
		lst := bridgeAt.m[n]
		for _, a := range lst[1:] {
			par[par.find(a)] = par.find(lst[0])
		}
	}
	var comp orderedLists
	for wi, wy := range ways {
		if wy.Bridge {
			comp.add(par.find(wi), wi)
		}
	}
	nlift := 0
	for _, c := range comp.order {
		lst := comp.m[c]
		lift := 0.0
		for _, i := range lst {
			lift = math.Max(lift, ways[i].Lift)
		}
		for _, i := range lst {
			ways[i].Lift, ways[i].Comp, ways[i].HasComp = lift, c, true
		}
		if lift > 0 {
			nlift++
		}
	}
	w.Logf("bridge structures %d lifted %d", len(comp.order), nlift)

	// ------------------------------------------------------------ lift field: ramps leading to lifted bridges
	e := make([]float64, NN)
	h := &pq{}
	for _, n := range bridgeAt.order {
		v := 0.0
		for _, i := range bridgeAt.m[n] {
			v = math.Max(v, ways[i].Lift)
		}
		if v > 0 {
			e[n] = v
			h.push(-v, n)
		}
	}
	for h.Len() > 0 {
		v, n := h.pop()
		v = -v
		if v < e[n]-1e-9 {
			continue
		}
		for _, a := range adj[n] {
			wy := ways[a.wi]
			if wy.Under { // tunnels get their own profile
				continue
			}
			// a bridge at least as high keeps its own level; a lower one rises with the ramp
			if wy.Bridge && wy.Lift >= v {
				continue
			}
			nv := v - rampGradeOf(wy.Cls)*a.L
			if nv > e[a.m]+1e-6 && nv > 0.02 {
				e[a.m] = nv
				h.push(-nv, a.m)
			}
		}
	}
	nr := 0
	for _, v := range e {
		if v > 0.02 {
			nr++
		}
	}
	w.Logf("nodes on ramps %d", nr)

	// ------------------------------------------------------------ road tunnels: depth per way vertex
	liftE := e
	type tunp struct{ clear, roof, cover, grade float64 }
	TUNP := map[string]tunp{"main": {5.0, 0.8, 1.2, 0.06}, "minor": {4.2, 0.6, 1.0, 0.08}, "service": {3.4, 0.5, 0.8, 0.12}}
	// a tunnel mapped at layer -2 or lower runs under the pedestrian underpasses of a metro station: its roof goes under them
	const underLevel = 4.2
	gord := map[string]int{"service": 0, "minor": 1, "main": 2}
	tgroup := func(cls int) string {
		if inK(cls, CTrunk, CPrimary, CSecondary, CTertiary, CLink) {
			return "main"
		}
		if cls == CService {
			return "service"
		}
		return "minor"
	}
	isVeh := func(c int) bool {
		return inK(c, CTrunk, CPrimary, CSecondary, CTertiary, CResidential, CService, CTrack, CLane, CLink, CPedestrian)
	}
	for _, wy := range ways {
		wy.drv = make([]float64, len(wy.n))
	}
	tpar := newUF(nw)
	var tunAt orderedLists
	for wi, wy := range ways {
		if wy.Under {
			for _, n := range wy.n {
				tunAt.add(n, wi)
			}
		}
	}
	for _, n := range tunAt.order {
		lst := tunAt.m[n]
		for _, a := range lst[1:] {
			tpar[tpar.find(a)] = tpar.find(lst[0])
		}
	}
	var tcomp orderedLists
	for wi, wy := range ways {
		if wy.Under {
			tcomp.add(tpar.find(wi), wi)
		}
	}
	nramp, rampLen, nside := 0, 0.0, 0
	walkable := func(wy *Way) bool { return !(wy.Under || wy.Bridge || wy.Tunnel) && isVeh(wy.Cls) }
	tpMax := func(wy *Way, c, r float64) {
		if wy.Tp == nil || c > wy.Tp[0] || (c == wy.Tp[0] && r > wy.Tp[1]) {
			wy.Tp = &[2]float64{c, r}
		}
	}
	for _, c := range tcomp.order {
		lst := tcomp.m[c]
		grp := tgroup(ways[lst[0]].Cls)
		minLayer := ways[lst[0]].Layer
		for _, i := range lst {
			if g := tgroup(ways[i].Cls); gord[g] > gord[grp] {
				grp = g
			}
			minLayer = min(minLayer, ways[i].Layer)
		}
		tp := TUNP[grp]
		cover := tp.cover
		if minLayer <= -2 {
			cover += underLevel
		}
		depth := tp.clear + tp.roof + cover
		for _, i := range lst {
			ways[i].Tp = &[2]float64{tp.clear, tp.roof}
		}
		nodeSet := map[int]bool{}
		var nodes []int
		for _, i := range lst {
			for _, n := range ways[i].n {
				if !nodeSet[n] {
					nodeSet[n] = true
					nodes = append(nodes, n)
				}
			}
		}
		// ends: structure nodes where an at-grade road joins, or dead ends; walk on along the straightest continuation
		ends := map[int]float64{}
		var endOrder []int
		for _, n := range nodes {
			var inner, outer []adjE
			for _, a := range adj[n] {
				if ways[a.wi].Under {
					inner = append(inner, a)
				} else {
					outer = append(outer, a)
				}
			}
			if len(outer) == 0 && len(inner) > 1 {
				continue
			}
			type cand struct {
				cs  float64
				e   adjE
				din Pt
			}
			var best *cand
			for _, a0 := range inner { // direction of travel out of the tunnel at n
				din := Pt{nxz[n].X - nxz[a0.m].X, nxz[n].Y - nxz[a0.m].Y}
				l := math.Hypot(din.X, din.Y)
				if l < 1e-6 {
					continue
				}
				din = Pt{din.X / l, din.Y / l}
				for _, eo := range outer {
					if !walkable(ways[eo.wi]) {
						continue
					}
					dout := Pt{nxz[eo.m].X - nxz[n].X, nxz[eo.m].Y - nxz[n].Y}
					lo := math.Hypot(dout.X, dout.Y)
					if lo < 1e-6 {
						continue
					}
					cs := (din.X*dout.X + din.Y*dout.Y) / lo
					if cs > 0.5 && (best == nil || cs > best.cs) {
						best = &cand{cs, eo, din}
					}
				}
			}
			type step struct {
				wi, i, j int
				s0, s1   float64
			}
			var path []step
			sTot := 0.0
			reached := false
			// a tunnel that branches off a road which goes on past the mouth: the tunnel takes its whole descent inside itself
			if best != nil {
				for _, eo := range outer {
					if walkable(ways[eo.wi]) && eo.m != best.e.m {
						best = nil
						nside++
						break
					}
				}
			}
			if best != nil {
				seen := map[int]bool{n: true}
				cur := n
				ec := &best.e
				dprev := best.din
				for ec != nil && sTot < depth/tp.grade {
					a := *ec
					path = append(path, step{a.wi, a.i, a.j, sTot, sTot + a.L})
					sTot += a.L
					if seen[a.m] {
						break
					}
					seen[a.m] = true
					if _, ok := tunAt.m[a.m]; ok {
						reached = true
						break
					}
					d := Pt{nxz[a.m].X - nxz[cur].X, nxz[a.m].Y - nxz[cur].Y}
					if l := math.Hypot(d.X, d.Y); l > 1e-6 {
						dprev = Pt{d.X / l, d.Y / l}
					} else {
						dprev = d
					}
					cur = a.m
					var nxt *adjE
					bcs := 0.0
					for k := range adj[a.m] {
						e2 := adj[a.m][k]
						if !walkable(ways[e2.wi]) || seen[e2.m] {
							continue
						}
						d2 := Pt{nxz[e2.m].X - nxz[a.m].X, nxz[e2.m].Y - nxz[a.m].Y}
						l2 := math.Hypot(d2.X, d2.Y)
						if l2 < 1e-6 {
							continue
						}
						cs := (dprev.X*d2.X + dprev.Y*d2.Y) / l2
						if cs > 0.6 && (nxt == nil || cs > bcs) {
							e2c := e2
							nxt, bcs = &e2c, cs
						}
					}
					ec = nxt
				}
			}
			full := reached || sTot >= depth/tp.grade
			deff := depth
			if !full {
				deff = math.Min(depth, tp.grade*sTot)
			}
			ends[n] = deff
			endOrder = append(endOrder, n)
			for _, st := range path {
				wy := ways[st.wi]
				wy.drv[st.i] = math.Max(wy.drv[st.i], deff-tp.grade*st.s0)
				wy.drv[st.j] = math.Max(wy.drv[st.j], deff-tp.grade*st.s1)
				tpMax(wy, tp.clear, tp.roof)
			}
			if len(path) > 0 {
				nramp++
				rampLen += math.Min(sTot, depth/tp.grade)
			}
		}
		// inside the structure: depth limited by the ramps at its ends
		dist := map[int]float64{}
		hh := &pq{}
		for _, n := range endOrder {
			dist[n] = ends[n]
			*hh = append(*hh, pqItem{ends[n], n})
		}
		heap.Init(hh)
		for hh.Len() > 0 {
			v, n := hh.pop()
			if d, ok := dist[n]; ok && v > d+1e-9 {
				continue
			}
			for _, a := range adj[n] {
				if !ways[a.wi].Under {
					continue
				}
				nv := v + tp.grade*a.L
				d, ok := dist[a.m]
				if !ok {
					d = 1e9
				}
				if nv < d-1e-9 {
					dist[a.m] = nv
					hh.push(nv, a.m)
				}
			}
		}
		for _, i := range lst {
			wy := ways[i]
			for k, n := range wy.n {
				d, ok := dist[n]
				if !ok {
					d = depth
				}
				wy.drv[k] = math.Min(depth, d)
			}
		}
	}
	w.Logf("tunnel structures %d ramps %d ramp length km %.2f | side branches (no ramp on the through road) %d", len(tcomp.order), nramp, rampLen/1000, nside)
	// ramps that meet: depth spreads from a node where another ramp arrives deeper along ways that are already ramps
	nd := map[int]float64{}
	var ndOrder []int
	onramp := make([]bool, nw)
	for wi, wy := range ways {
		mx := 0.0
		for _, v := range wy.drv {
			mx = math.Max(mx, v)
		}
		onramp[wi] = walkable(wy) && mx > 0
		if !onramp[wi] {
			continue
		}
		for k, n := range wy.n {
			if _, ok := nd[n]; !ok {
				ndOrder = append(ndOrder, n)
				nd[n] = 0
			}
			if wy.drv[k] > nd[n] {
				nd[n] = wy.drv[k]
			}
		}
	}
	hh := &pq{}
	for _, n := range ndOrder {
		if nd[n] > 0 {
			*hh = append(*hh, pqItem{-nd[n], n})
		}
	}
	heap.Init(hh)
	for hh.Len() > 0 {
		v, n := hh.pop()
		v = -v
		if v < nd[n]-1e-9 {
			continue
		}
		for _, a := range adj[n] {
			if !onramp[a.wi] {
				continue
			}
			nv := v - TUNP[tgroup(ways[a.wi].Cls)].grade*a.L
			if nv > nd[a.m]+1e-6 {
				nd[a.m] = nv
				hh.push(-nv, a.m)
			}
		}
	}
	nj := 0
	for wi, wy := range ways {
		if !onramp[wi] {
			continue
		}
		deeper := false
		for k, n := range wy.n {
			nv := math.Max(wy.drv[k], nd[n])
			if nv > wy.drv[k]+1e-6 {
				deeper = true
			}
			wy.drv[k] = nv
		}
		if deeper {
			nj++
		}
	}
	w.Logf("ramp ways deepened where another ramp meets them %d", nj)

	// ------------------------------------------------------------ dense profiles
	covOf := func(wy *Way) {
		if wy.Tp == nil {
			return
		}
		wy.Cov = make([]bool, len(wy.Dr))
		for i, d := range wy.Dr {
			wy.Cov[i] = d >= wy.Tp[0]+wy.Tp[1]+0.25 && wy.Under
		}
	}
	for _, wy := range ways {
		ev := make([]float64, len(wy.n))
		for i, n := range wy.n {
			ev[i] = liftE[n]
		}
		D, ed := densify(wy.P, ev)
		_, dr := densify(wy.P, wy.drv)
		for i := range dr {
			if dr[i] < 0.05 {
				dr[i] = 0
			}
		}
		wy.D, wy.E, wy.Dr = D, ed, dr
		wy.Ys = make([]float64, len(D))
		wy.Y = make([]float64, len(D))
		for i, p := range D {
			wy.Ys[i] = w.Ground(p.X, p.Y) + ed[i]
			wy.Y[i] = wy.Ys[i] - dr[i]
		}
		covOf(wy)
	}
	w.forks(ways, func(cls int) float64 { return TUNP[tgroup(cls)].grade }, covOf)

	// ------------------------------------------------------------ bridges: straight (harmonic) profile between the ends
	nsolved := 0
	for _, c := range comp.order {
		w.bridgeProfile(ways, comp.m[c], liftE, func(gi int) bool {
			for _, a := range adj[gi] {
				if !ways[a.wi].Bridge {
					return true
				}
			}
			return false
		})
		nsolved++
	}
	w.Logf("bridge profiles solved %d", nsolved)

	// reports
	maxg := 0.0
	for _, wy := range ways {
		if len(wy.D) > 1 && wy.Cls != CSteps {
			for i := 0; i+1 < len(wy.D); i++ {
				L := math.Hypot(wy.D[i+1].X-wy.D[i].X, wy.D[i+1].Y-wy.D[i].Y)
				maxg = math.Max(maxg, math.Abs(wy.Y[i+1]-wy.Y[i])/math.Max(L, 0.5))
			}
		}
	}
	w.Logf("max grade on non-step ways %.3f", maxg)
	for _, wy := range ways {
		wy.keys, wy.n, wy.drv = nil, nil, nil
	}
	for _, r := range rails {
		r.D, _ = densify(r.P, make([]float64, len(r.P)))
		r.Y = make([]float64, len(r.D))
		for i, p := range r.D {
			r.Y[i] = w.Ground(p.X, p.Y)
		}
		r.keys = nil
	}
	return &Roads{Ways: ways, Rails: rails}, nil
}

// forks of depressed ways at a small angle (a car-park ramp leaving a trench): over the wedge where the two corridors
// overlap, the shallower branch takes the deeper one's depth (at the same distance from the fork) and returns to its own at
// its ramp grade. A branch that climbs away from the fork (another ramp going up) is left alone.
func (w *World) forks(ways []*Way, rampGrade func(cls int) float64, covOf func(*Way)) {
	const forkMax = 60.0
	type ws struct{ wi, i int }
	forkAt := map[string][]ws{}
	var keys []string
	for wi, wy := range ways {
		mx := 0.0
		for _, d := range wy.Dr {
			mx = math.Max(mx, d)
		}
		if wy.Bridge || mx <= 0 {
			continue
		}
		for i, p := range wy.D {
			if wy.Dr[i] > 0 {
				k := pyRoundKey(p.X, 1) + "," + pyRoundKey(p.Y, 1)
				if _, ok := forkAt[k]; !ok {
					keys = append(keys, k)
				}
				forkAt[k] = append(forkAt[k], ws{wi, i})
			}
		}
	}
	branch := func(wy *Way, i, step int) ([]int, []float64) {
		idx, s := []int{i}, []float64{0}
		for j := i + step; j >= 0 && j < len(wy.D); j += step {
			s = append(s, s[len(s)-1]+math.Hypot(wy.D[j].X-wy.D[j-step].X, wy.D[j].Y-wy.D[j-step].Y))
			idx = append(idx, j)
		}
		return idx, s
	}
	nfork := 0
	raise := map[int]map[int]float64{}
	var raiseOrder []int
	for _, key := range keys {
		lst := forkAt[key]
		distinct := map[int]bool{}
		for _, e := range lst {
			distinct[e.wi] = true
		}
		if len(distinct) < 2 {
			continue
		}
		type br struct {
			wi  int
			idx []int
			s   []float64
			u   Pt
		}
		var brs []br
		for _, e := range lst {
			for _, step := range []int{-1, 1} {
				if e.i+step >= 0 && e.i+step < len(ways[e.wi].D) {
					idx, s := branch(ways[e.wi], e.i, step)
					D := ways[e.wi].D
					d := Pt{D[idx[1]].X - D[e.i].X, D[idx[1]].Y - D[e.i].Y}
					if s[1] > 1e-3 {
						brs = append(brs, br{e.wi, idx, s, Pt{d.X / s[1], d.Y / s[1]}})
					}
				}
			}
		}
		for _, a := range brs {
			for _, b := range brs {
				if a.wi == b.wi {
					continue
				}
				dot := math.Max(-1, math.Min(1, a.u.X*b.u.X+a.u.Y*b.u.Y))
				ang := math.Acos(dot) * 180 / math.Pi
				if ang >= forkMax || ang < 1 {
					continue
				}
				A, B := ways[a.wi], ways[b.wi]
				Lo := math.Min(30, (A.W/2+B.W/2+1.0)/math.Sin(ang*math.Pi/180))
				if (A.Dr[a.idx[1]]-A.Dr[a.idx[0]])/a.s[1] < -0.02 { // A climbs away: another ramp
					continue
				}
				bd := make([]float64, len(b.idx))
				for k, j := range b.idx {
					bd[k] = B.Dr[j]
				}
				for k := 1; k < len(a.idx); k++ {
					if a.s[k] > Lo+1e-6 {
						break
					}
					dB := interpNaN(a.s[k], b.s, bd)
					if math.IsNaN(dB) {
						break
					}
					if dB > A.Dr[a.idx[k]]+0.02 {
						if raise[a.wi] == nil {
							raise[a.wi] = map[int]float64{}
							raiseOrder = append(raiseOrder, a.wi)
						}
						raise[a.wi][a.idx[k]] = math.Max(raise[a.wi][a.idx[k]], dB)
						nfork++
					}
				}
			}
		}
	}
	for _, wi := range raiseOrder {
		wy := ways[wi]
		g := rampGrade(wy.Cls)
		s := make([]float64, len(wy.D))
		for i := 1; i < len(wy.D); i++ {
			s[i] = s[i-1] + math.Hypot(wy.D[i].X-wy.D[i-1].X, wy.D[i].Y-wy.D[i-1].Y)
		}
		ks := make([]int, 0, len(raise[wi]))
		for i := range raise[wi] {
			ks = append(ks, i)
		}
		sort.Ints(ks)
		for _, i := range ks {
			v := raise[wi][i]
			for k := range wy.Dr {
				wy.Dr[k] = math.Max(wy.Dr[k], v-g*math.Abs(s[k]-s[i]))
			}
		}
		for k := range wy.Y {
			wy.Y[k] = wy.Ys[k] - wy.Dr[k]
		}
		covOf(wy)
	}
	w.Logf("fork samples deepened over the wedge %d ways %d", nfork, len(raise))
}

// interpNaN: numpy.interp(x, xp, fp, right=nan) for increasing xp, x >= xp[0].
func interpNaN(x float64, xp, fp []float64) float64 {
	n := len(xp)
	if x > xp[n-1] {
		return math.NaN()
	}
	if x <= xp[0] {
		return fp[0]
	}
	k := sort.SearchFloat64s(xp, x)
	if xp[k] == x {
		return fp[k]
	}
	f := (x - xp[k-1]) / (xp[k] - xp[k-1])
	return fp[k-1] + f*(fp[k]-fp[k-1])
}

// bridgeProfile: a straight (harmonic) profile over one bridge structure between its fixed points: where a road that is no
// bridge joins, and dangling ends; the ends meet the road that joins them, ramp included.
func (w *World) bridgeProfile(ways []*Way, lst []int, liftE []float64, joinsRoad func(node int) bool) {
	key := map[string]int{}
	var pts []Pt
	pid := func(p Pt) int {
		k := pyRoundKey(p.X, 2) + "," + pyRoundKey(p.Y, 2)
		if i, ok := key[k]; ok {
			return i
		}
		key[k] = len(pts)
		pts = append(pts, p)
		return len(pts) - 1
	}
	type edge struct {
		a, b int
		L    float64
	}
	var edges []edge
	pids := make([][]int, len(lst))
	for li, wi := range lst {
		D := ways[wi].D
		ids := make([]int, len(D))
		for i, p := range D {
			ids[i] = pid(p)
		}
		pids[li] = ids
		for i := 0; i+1 < len(ids); i++ {
			if a, b := ids[i], ids[i+1]; a != b {
				edges = append(edges, edge{a, b, math.Hypot(pts[a].X-pts[b].X, pts[a].Y-pts[b].Y)})
			}
		}
	}
	n := len(pts)
	deg := make([]int, n)
	for _, e := range edges {
		deg[e.a]++
		deg[e.b]++
	}
	fixed := make([]bool, n)
	efix := make([]float64, n)
	for _, wi := range lst {
		wy := ways[wi]
		for i, gi := range wy.n {
			k := pid(wy.P[i])
			efix[k] = math.Max(efix[k], liftE[gi])
			if joinsRoad(gi) {
				fixed[k] = true
			}
		}
	}
	nf := 0
	for i := range fixed {
		if deg[i] <= 1 {
			fixed[i] = true
		}
		if fixed[i] {
			nf++
		}
	}
	if nf < 2 {
		o := make([]int, n)
		for i := range o {
			o[i] = i
		}
		sort.SliceStable(o, func(a, b int) bool { return deg[o[a]] < deg[o[b]] })
		for _, i := range o[:min(2, n)] {
			fixed[i] = true
		}
	}
	lift := ways[lst[0]].Lift
	yfix := make([]float64, n)
	for i, p := range pts {
		yfix[i] = w.Ground(p.X, p.Y) + math.Max(lift, efix[i])
	}
	// Laplace system for the free points: sum w_ij (y_i - y_j) = 0, solved by conjugate gradients
	type nb struct {
		j int
		w float64
	}
	nbs := make([][]nb, n)
	diag := make([]float64, n)
	for _, e := range edges {
		wg := 1.0 / math.Max(e.L, 0.05)
		for _, ij := range [2][2]int{{e.a, e.b}, {e.b, e.a}} {
			i, j := ij[0], ij[1]
			if !fixed[i] {
				diag[i] += wg
				nbs[i] = append(nbs[i], nb{j, wg})
			}
		}
	}
	y := make([]float64, n)
	free := make([]int, 0, n)
	for i := range y {
		if fixed[i] || diag[i] == 0 {
			fixed[i] = true
			y[i] = yfix[i]
		} else {
			free = append(free, i)
			y[i] = yfix[i]
		}
	}
	if len(free) > 0 {
		apply := func(x []float64, out []float64) { // A x on the free points (fixed ones held at zero)
			for _, i := range free {
				s := diag[i] * x[i]
				for _, q := range nbs[i] {
					if !fixed[q.j] {
						s -= q.w * x[q.j]
					}
				}
				out[i] = s
			}
		}
		b := make([]float64, n)
		for _, i := range free {
			for _, q := range nbs[i] {
				if fixed[q.j] {
					b[i] += q.w * yfix[q.j]
				}
			}
		}
		r, p, ap := make([]float64, n), make([]float64, n), make([]float64, n)
		apply(y, ap)
		rr := 0.0
		bb := 0.0
		for _, i := range free {
			r[i] = b[i] - ap[i]
			p[i] = r[i]
			rr += r[i] * r[i]
			bb += b[i] * b[i]
		}
		for it := 0; it < 20*len(free)+100 && rr > 1e-24*math.Max(bb, 1); it++ {
			apply(p, ap)
			pap := 0.0
			for _, i := range free {
				pap += p[i] * ap[i]
			}
			if pap == 0 {
				break
			}
			a := rr / pap
			rn := 0.0
			for _, i := range free {
				y[i] += a * p[i]
				r[i] -= a * ap[i]
				rn += r[i] * r[i]
			}
			bt := rn / rr
			rr = rn
			for _, i := range free {
				p[i] = r[i] + bt*p[i]
			}
		}
	}
	for li, wi := range lst {
		wy := ways[wi]
		wy.Y = make([]float64, len(pids[li]))
		for i, k := range pids[li] {
			wy.Y[i] = y[k]
		}
	}
}

var _ = fmt.Sprint
