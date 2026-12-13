package worldgen

import (
	"crypto/md5"
	"encoding/binary"
	"fmt"
	"math"
	"sort"
	"strings"
)

// Stage 7 — private houses: plots (tools/world/s7_plots.py). OpenStreetMap's house footprints in Tashkent are mostly
// schematic (one square per household), so each is treated as a plot seed: houses are grouped along the lane they stand on,
// the frontage is split between neighbours, the depth runs back to the midline between lanes, and an archetype is chosen
// from the field research. Pass 2 gives the remaining houses in mahallas a yard of their own; pass 3 takes in houses still
// without one (under or beside a plot, or a new shared plot); last, every plot is sized in whole cells as the generator
// draws it and cut back, moved, turned or dropped until its walls cross nothing and its gate opens onto ground that leads
// to a street.

var Arch = []string{"O1", "O2", "O3", "O4", "O5", "O6", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "W1", "W2", "W3", "W4", "W5"}

func archIndex(a string) int {
	for i, s := range Arch {
		if s == a {
			return i
		}
	}
	panic("arch " + a)
}

var plotMaxD = map[string]float64{"old": 22, "grid": 32, "fringe": 46, "rebuilt": 34}
var plotFront = map[string][2]float64{"old": {7, 18}, "grid": {9, 22}, "fringe": {10, 24}, "rebuilt": {9, 24}}

// H01: md5 of the parts joined by "|" as a number in 0..1 (Python h01).
func H01(a ...any) float64 {
	s := make([]string, len(a))
	for i, x := range a {
		s[i] = fmt.Sprint(x)
	}
	h := md5.Sum([]byte(strings.Join(s, "|")))
	return float64(binary.BigEndian.Uint32(h[:4])) / 0xffffffff
}

type wt struct {
	k string
	w float64
}

func pick(r float64, table []wt) string {
	tot := 0.0
	for _, e := range table {
		tot += e.w
	}
	r *= tot
	for _, e := range table {
		r -= e.w
		if r <= 0 {
			return e.k
		}
	}
	return table[len(table)-1].k
}

func floorDiv(a, b int) int {
	q := a / b
	if (a%b != 0) && ((a < 0) != (b < 0)) {
		q--
	}
	return q
}

type Plot struct {
	X, Z, Y, Ang, W, D float64
	Arch               int
	Seed               int64
	Flags              int
	Verge              float64
	Poly               Ring
	Bid                int
	Ty                 string
	Pass               int
	ID                 string
	Grown, Cut, Turned bool
}

type PlotsOut struct {
	Plots   []*Plot
	Handled map[int]bool
}

func rectOf(P *Plot) Ring {
	ux, uz := math.Cos(P.Ang), math.Sin(P.Ang)
	fx, fz := -math.Sin(P.Ang), math.Cos(P.Ang)
	hw, hd := P.W/2, P.D/2
	r := make(Ring, 0, 4)
	for _, s := range [4][2]float64{{-1, -1}, {1, -1}, {1, 1}, {-1, 1}} {
		r = append(r, Pt{P.X + ux*s[0]*hw + fx*s[1]*hd, P.Z + uz*s[0]*hw + fz*s[1]*hd})
	}
	return r
}

func frameRect(ox, oz, ux, uz, nx, nz, a0, a1, d0, d1 float64) Ring {
	r := make(Ring, 0, 4)
	for _, ad := range [4][2]float64{{a0, d0}, {a1, d0}, {a1, d1}, {a0, d1}} {
		r = append(r, Pt{ox + ux*ad[0] + nx*ad[1], oz + uz*ad[0] + nz*ad[1]})
	}
	return r
}

const cellM = 1.5

func ncell(v float64, lo, hi int) int {
	return min(hi, max(lo, int(math.Floor(v/cellM+0.5))))
}

// cells32: the 32 m lookup cells a box touches.
func cells32(b Box) [][2]int {
	var out [][2]int
	for gx := int(math.Floor(b.X0 / 32)); gx <= int(math.Floor(b.X1/32)); gx++ {
		for gz := int(math.Floor(b.Y0 / 32)); gz <= int(math.Floor(b.Y1/32)); gz++ {
			out = append(out, [2]int{gx, gz})
		}
	}
	return out
}

// pyIntSetOrder: the order CPython iterates a set of up to 4 distinct small non-negative ints that differ by less than 8
// (by value modulo 8), which decides ties when such a set is sorted.
func pyIntSetOrder(v []int) []int {
	var u []int
	for _, x := range v {
		dup := false
		for _, y := range u {
			if x == y {
				dup = true
			}
		}
		if !dup {
			u = append(u, x)
		}
	}
	sort.SliceStable(u, func(i, j int) bool { return u[i]&7 < u[j]&7 })
	return u
}

func mp(r Ring) MPoly { return MPoly{Poly{r}} }

// Plots: stage 7. ground gives the natural ground height; boundary is the playable area (data/meta.json).
func Plots(C *Classified, R *Roads, Wt *Water, ground func(x, z float64) float64, boundary Ring, log func(...any)) *PlotsOut {
	isVeh := func(c int) bool { return inK(c, 0, 1, 2, 3, 4, 5, 8, 11, 13) }
	isFoot := func(c int) bool { return c == 6 || c == 7 }
	// ------------------------------------------------------------ lanes
	var lanes []*Way
	for _, w := range R.Ways {
		if (isVeh(w.Cls) || isFoot(w.Cls)) && !w.Bridge && len(w.Line()) >= 2 {
			lanes = append(lanes, w)
		}
	}
	laneGeom := make([]Line, len(lanes))
	laneLen := make([]float64, len(lanes))
	for i, w := range lanes {
		laneGeom[i] = w.Line()
		laneLen[i] = laneGeom[i].Length()
	}
	// nearest lane through an index of their segments (in lane order, so ties still go to the lower lane)
	var segA, segB []Pt
	var segL []int
	var sbx []Box
	for i, l := range laneGeom {
		for k := 0; k+1 < len(l); k++ {
			segA, segB, segL = append(segA, l[k]), append(segB, l[k+1]), append(segL, i)
			sbx = append(sbx, Box{math.Min(l[k].X, l[k+1].X), math.Min(l[k].Y, l[k+1].Y), math.Max(l[k].X, l[k+1].X), math.Max(l[k].Y, l[k+1].Y)})
		}
	}
	stree := NewSTRTree(sbx)
	nearestLane := func(p Pt, maxD float64, vehOnly bool) (int, float64) {
		var skip func(int) bool
		if vehOnly {
			skip = func(i int) bool { return !isVeh(lanes[segL[i]].Cls) }
		}
		k, d := stree.Nearest(func(b Box) float64 { return b.Dist(p) }, func(i int) float64 { return SegDist(p, segA[i], segB[i]) }, maxD, skip)
		if k < 0 {
			return -1, d
		}
		return segL[k], d
	}
	log("lanes ", len(lanes))

	// ------------------------------------------------------------ houses
	type house struct {
		bi   int
		b    *Bldg
		poly MPoly
		c    Pt
		area float64
	}
	var H []house
	for i, b := range C.B {
		if b.S == SHouse && b.LM == "" {
			m := MPoly{b.P}
			H = append(H, house{i, b, m, b.P.Centroid(), b.P.Area()})
		}
	}
	nH := len(H)
	log("houses ", nH)
	near := make([]int, nH)
	nd := make([]float64, nH)
	for h := range H {
		near[h], nd[h] = nearestLane(H[h].c, 70, false)
		if near[h] < 0 || !isVeh(lanes[near[h]].Cls) {
			if l, d := nearestLane(H[h].c, 70, true); l >= 0 && (near[h] < 0 || d < nd[h]+9) {
				near[h], nd[h] = l, d
			}
		}
	}
	ok := func(h int) bool { return near[h] >= 0 }
	nok := 0
	s := make([]float64, nH)
	sgn := make([]float64, nH)
	dEdge := make([]float64, nH)
	for h := range H {
		sgn[h] = 1
		if !ok(h) {
			continue
		}
		nok++
		L := laneGeom[near[h]]
		s[h] = L.Locate(H[h].c)
		p := L.Interpolate(s[h])
		a, b := L.Interpolate(math.Max(s[h]-1, 0)), L.Interpolate(math.Min(s[h]+1, laneLen[near[h]]))
		tl := math.Hypot(b.X-a.X, b.Y-a.Y) + 1e-9
		tx, tz := (b.X-a.X)/tl, (b.Y-a.Y)/tl
		if v := tx*(H[h].c.Y-p.Y) - tz*(H[h].c.X-p.X); v < 0 {
			sgn[h] = -1
		}
		dEdge[h] = LinePolyDist(L, H[h].b.P)
	}
	log("houses with a lane within 70 m ", nok)

	// ------------------------------------------------------------ mahalla type per tile
	tileOf := func(x, z float64) [2]int { return [2]int{int(math.Floor(x / T)), int(math.Floor(z / T))} }
	tileHouses := map[[2]int][]int{}
	var tileOrder [][2]int
	for h := range H {
		t := tileOf(H[h].c.X, H[h].c.Y)
		if _, ok := tileHouses[t]; !ok {
			tileOrder = append(tileOrder, t)
		}
		tileHouses[t] = append(tileHouses[t], h)
	}
	enclaves := [][2]float64{{69.329, 41.343}, {69.2557, 41.2979}, {69.329, 41.344}}
	hb := make([]Box, nH)
	for h := range H {
		hb[h] = H[h].b.P.Box()
	}
	htree := NewSTRTree(hb)
	gap := make([]float64, nH)
	for h := range H {
		gap[h] = 40
		p := H[h].b.P
		bx := hb[h]
		j, d := htree.Nearest(func(b Box) float64 { return b.BoxDist(bx) }, func(i int) float64 { return PolyPolyDist(p, H[i].b.P) }, 40,
			func(i int) bool { return i == h })
		if j >= 0 {
			gap[h] = d
		}
	}
	ttype := map[[2]int]string{}
	tcount := map[string]int{}
	for _, t := range tileOrder {
		idx := tileHouses[t]
		x, z := (float64(t[0])+0.5)*T, (float64(t[1])+0.5)*T
		lon, lat := Unproj(x, z)
		cover := 0.0
		gaps := make([]float64, len(idx))
		for k, i := range idx {
			cover += H[i].area
			gaps[k] = gap[i]
		}
		cover /= T * T
		encl := false
		for _, e := range enclaves {
			if math.Hypot((lon-e[0])*KX, (lat-e[1])*KZ) < 420 {
				encl = true
			}
		}
		var ty string
		switch {
		case 69.205 <= lon && lon <= 69.255 && 41.305 <= lat && lat <= 41.345 && cover > 0.14:
			ty = "old"
		case (len(idx) >= 6 && Median(gaps) > 4.0) || len(idx) < 6 || boundary.DistPt(Pt{x, z}) < 1600:
			ty = "fringe"
		case encl || H01("rb", floorDiv(t[0], 2), floorDiv(t[1], 2)) < 0.07:
			ty = "rebuilt"
		default:
			ty = "grid"
		}
		ttype[t] = ty
		tcount[ty]++
	}
	log("tile types ", tcount)

	// ------------------------------------------------------------ frontage along each lane side
	type cand struct {
		h, lane    int
		sg         float64
		lo, hi     float64
		off, verge float64
		ty         string
		narrow     bool
		nl, nr     bool
	}
	type gkey struct{ l, s int }
	groups := map[gkey][]int{}
	var gorder []gkey
	for h := range H {
		if !ok(h) {
			continue
		}
		k := gkey{near[h], int(sgn[h])}
		if _, e := groups[k]; !e {
			gorder = append(gorder, k)
		}
		groups[k] = append(groups[k], h)
	}
	var cands []cand
	droppedRear := 0
	for _, g := range gorder {
		idx := groups[g]
		w := lanes[g.l]
		L := laneLen[g.l]
		sort.SliceStable(idx, func(a, b int) bool { return s[idx[a]] < s[idx[b]] })
		var keep []int
		for _, i := range idx {
			if len(keep) > 0 && math.Abs(s[i]-s[keep[len(keep)-1]]) < 5.5 {
				if dEdge[i] < dEdge[keep[len(keep)-1]] {
					keep[len(keep)-1] = i
				}
				droppedRear++
			} else {
				keep = append(keep, i)
			}
		}
		side := byte('L')
		if g.s > 0 {
			side = 'R'
		}
		off0 := w.SideHalf(side)
		narrow := isFoot(w.Cls) || w.W < 3.2
		de := make([]float64, len(keep))
		for k, i := range keep {
			de[k] = dEdge[i]
		}
		setback := Median(de) - off0
		for k, i := range keep {
			ty := ttype[tileOf(H[i].c.X, H[i].c.Y)]
			fmax := plotFront[ty][1]
			lo := s[i] - fmax/2
			if k > 0 {
				lo = (s[keep[k-1]] + s[i]) / 2
			}
			hi := s[i] + fmax/2
			if k+1 < len(keep) {
				hi = (s[i] + s[keep[k+1]]) / 2
			}
			lo, hi = math.Max(math.Max(lo, s[i]-fmax/2), 1.5), math.Min(math.Min(hi, s[i]+fmax/2), L-1.5)
			if hi-lo < 4.5 {
				continue
			}
			verge := 0.25
			if !(ty == "old" || setback < 2.0) {
				verge = math.Min(4.0, math.Max(0.25, setback-1.2))
			}
			cands = append(cands, cand{h: i, lane: g.l, sg: float64(g.s), lo: lo, hi: hi, off: off0 + verge, verge: verge, ty: ty, narrow: narrow,
				nl: k > 0 && math.Abs(lo-(s[keep[k-1]]+s[i])/2) < 0.3, nr: k+1 < len(keep) && math.Abs(hi-(s[i]+s[keep[k+1]])/2) < 0.3})
		}
	}
	log(fmt.Sprintf("plot candidates %d | second-row houses merged %d", len(cands), droppedRear))
	nc := len(cands)
	ux, uz, nx, nz, frx, frz := make([]float64, nc), make([]float64, nc), make([]float64, nc), make([]float64, nc), make([]float64, nc), make([]float64, nc)
	for i, c := range cands {
		L := laneGeom[c.lane]
		sm := (c.lo + c.hi) / 2
		f := L.Interpolate(sm)
		a, b := L.Interpolate(math.Max(sm-1, 0)), L.Interpolate(math.Min(sm+1, laneLen[c.lane]))
		tl := math.Hypot(b.X-a.X, b.Y-a.Y) + 1e-9
		ux[i], uz[i] = (b.X-a.X)/tl, (b.Y-a.Y)/tl
		nx[i], nz[i] = -uz[i]*c.sg, ux[i]*c.sg
		frx[i], frz[i] = f.X+nx[i]*c.off, f.Y+nz[i]*c.off
	}

	// ------------------------------------------------------------ depth: back to the midline between this lane and the next
	depth := make([]float64, nc)
	alive := make([]bool, nc)
	for i := range cands {
		depth[i], alive[i] = 8, true
	}
	for k := 6.0; k < 48; k += 2 {
		any := false
		for i, c := range cands {
			if !alive[i] || k > plotMaxD[c.ty] {
				continue
			}
			any = true
			_, dmin := nearestLane(Pt{frx[i] + nx[i]*k, frz[i] + nz[i]*k}, -1, false)
			if dmin < (k+c.off)-2.0 {
				alive[i] = false
			} else {
				depth[i] = k
			}
		}
		if !any {
			break
		}
	}
	for i := range depth {
		depth[i] = math.Max(8, depth[i]-0.6)
	}
	rect := func(i int, W, D float64) Ring {
		hx, hz := ux[i]*W/2, uz[i]*W/2
		return Ring{{frx[i] - hx, frz[i] - hz}, {frx[i] + hx, frz[i] + hz}, {frx[i] + hx + nx[i]*D, frz[i] + hz + nz[i]*D}, {frx[i] - hx + nx[i]*D, frz[i] - hz + nz[i]*D}}
	}

	// ------------------------------------------------------------ obstacles: other buildings and street corridors
	var others []MPoly
	var otherB []int
	for i, b := range C.B {
		if b.S != SHouse || b.LM != "" {
			others = append(others, MPoly{b.P})
			otherB = append(otherB, i)
		}
	}
	var obst []*Shape
	for _, o := range others {
		obst = append(obst, NewShape(o))
	}
	for _, w := range R.Ways {
		if isVeh(w.Cls) && !w.Bridge && len(w.Line()) >= 2 {
			obst = append(obst, NewShape(w.Line().Buffer(math.Max(w.SideHalf('R'), w.SideHalf('L'))+0.1, BufferOpt{Cap: CapFlat})))
		}
	}
	boxesOf := func(ms []MPoly) []Box {
		b := make([]Box, len(ms))
		for i, m := range ms {
			b[i] = m.Box()
		}
		return b
	}
	shapeBoxes := func(ss []*Shape) []Box {
		b := make([]Box, len(ss))
		for i, x := range ss {
			b[i] = x.B
		}
		return b
	}
	otree := NewSTRTree(shapeBoxes(obst))
	obstBad := func(r Ring, share float64) bool {
		ra := r.Area()
		for _, j := range otree.Query(r.Box()) {
			if obst[j].ConvexArea(r) > share*ra {
				return true
			}
		}
		return false
	}
	order := make([]int, nc)
	for i := range order {
		order[i] = i
	}
	b2i := func(b bool) int {
		if b {
			return 1
		}
		return 0
	}
	sort.SliceStable(order, func(a, b int) bool {
		ca, cb := cands[order[a]], cands[order[b]]
		if ca.narrow != cb.narrow {
			return !ca.narrow
		}
		xa, xb := b2i(inK(lanes[ca.lane].Cls, 5, 11)), b2i(inK(lanes[cb.lane].Cls, 5, 11))
		if xa != xb {
			return xa < xb
		}
		return dEdge[ca.h] < dEdge[cb.h]
	})
	var acc []Ring // accepted rectangles of passes 1 and 2, in a 32 m hash
	grid := map[[2]int][]int{}
	accBad := func(r Ring) bool {
		seen := map[int]bool{}
		ra := r.Area()
		for _, cell := range cells32(r.Box()) {
			for _, j := range grid[cell] {
				if seen[j] {
					continue
				}
				seen[j] = true
				if ConvexInterArea(r, mp(acc[j])) > 0.04*ra {
					return true
				}
			}
		}
		return false
	}
	addAcc := func(r Ring) {
		acc = append(acc, r)
		for _, cell := range cells32(r.Box()) {
			grid[cell] = append(grid[cell], len(acc)-1)
		}
	}
	var plots []*Plot
	handled := map[int]bool{}
	nshrunk, ndrop := 0, 0
	bid := func(b *Bldg) string { return OID{b.N, b.X}.String() }
	gasOf := func(gh float64) int {
		if gh < 0.58 {
			return 1
		} else if gh < 0.91 {
			return 2
		}
		return 3
	}
	for _, i := range order {
		c := cands[i]
		W, D := c.hi-c.lo, depth[i]
		var p Ring
		attempt := 0
		for attempt = 0; attempt < 6; attempt++ {
			r := rect(i, W, D)
			if !obstBad(r, 0.03) && !accBad(r) {
				p = r
				break
			}
			if attempt%2 == 0 {
				D *= 0.75
			} else {
				W *= 0.82
			}
			if D < 8 || W < 5 {
				break
			}
		}
		if p == nil {
			ndrop++
			continue
		}
		if attempt > 0 {
			nshrunk++
		}
		addAcc(p)
		h := c.h
		b := H[h].b
		A := H[h].area
		V := len(b.P[0])
		mrr := MinRotatedRect(b.P[0])
		e1, e2 := math.Hypot(mrr[1].X-mrr[0].X, mrr[1].Y-mrr[0].Y), math.Hypot(mrr[2].X-mrr[1].X, mrr[2].Y-mrr[1].Y)
		Rr := math.Max(e1, e2) / math.Max(0.1, math.Min(e1, e2))
		F := A / math.Max(1, e1*e2)
		d := dEdge[h] - (c.off - c.verge)
		ty := c.ty
		rnd := H01(bid(b), "arch")
		pa := W * D
		var arch string
		switch ty {
		case "old":
			switch {
			case pa < 130 || c.narrow && W < 9:
				arch = "O5"
			case A >= 200 && V == 4 && F > 0.9:
				arch = pick(rnd, []wt{{"O4", 60}, {"O2", 40}})
			case A >= 130 && V >= 6:
				arch = pick(rnd, []wt{{"O1", 35}, {"O2", 45}, {"O3", 20}})
			default:
				arch = pick(rnd, []wt{{"O1", 30}, {"O2", 38}, {"O3", 14}, {"O4", 12}, {"O6", 6}})
			}
		case "rebuilt":
			if W < 11 {
				arch = "W4"
			} else {
				arch = pick(rnd, []wt{{"W1", 33}, {"W2", 28}, {"W3", 17}, {"W5", 9}, {"G1", 8}, {"G2", 5}})
			}
		default:
			switch {
			case Rr >= 2.5 && math.Min(e1, e2) <= 7:
				if W < 10 {
					arch = "G4"
				} else {
					arch = pick(rnd, []wt{{"G6", 60}, {"G4", 40}})
				}
			case W < 9.5:
				arch = "G4"
			case V >= 6 && A >= 180:
				arch = pick(rnd, []wt{{"G3", 50}, {"G2", 50}})
			case A >= 250 && V == 4 && F > 0.85:
				arch = pick(rnd, []wt{{"W1", 35}, {"W2", 25}, {"W3", 15}, {"G3", 25}})
			case ty == "grid" && d > 6:
				arch = pick(rnd, []wt{{"G2", 70}, {"W3", 10}, {"G5", 20}})
			case ty == "grid":
				arch = pick(rnd, []wt{{"G1", 45}, {"G2", 15}, {"G5", 12}, {"G8", 7}, {"G4", 6}, {"G7", 4}, {"W5", 3}, {"W1", 5}, {"W2", 3}})
			default:
				arch = pick(rnd, []wt{{"G6", 20}, {"G7", 22}, {"G5", 16}, {"G1", 14}, {"G2", 10}, {"W1", 5}, {"W5", 4}, {"G3", 5}, {"G8", 4}})
			}
			if arch == "G3" && W < 16 {
				arch = "G2"
			}
			if arch == "W3" && W < 16 {
				arch = "W1"
			}
			if arch == "G6" && D < 30 {
				arch = "G1"
			}
		}
		ccx, ccz := frx[i]+nx[i]*D/2, frz[i]+nz[i]*D/2
		ang := math.Atan2(nx[i], -nz[i])
		lid := lanes[c.lane].ID.String()
		gas := 0
		if ty != "rebuilt" {
			gas = gasOf(H01("gas", lid))
		}
		if ty != "old" && (c.sg > 0) != (H01("gs", lid) < 0.5) {
			gas = 0
		}
		lx := math.Cos(ang)*ux[i] + math.Sin(ang)*uz[i]
		nl, nr := c.nl, c.nr
		if lx <= 0 {
			nl, nr = c.nr, c.nl
		}
		flags := b2i(nl) | 2*b2i(nr) | (gas << 4)
		if D >= depth[i]-0.7 && depth[i] < plotMaxD[ty]-1 {
			flags |= 4
		}
		if c.narrow {
			flags |= 8
		}
		plots = append(plots, &Plot{X: ccx, Z: ccz, Y: ground(ccx, ccz), Ang: ang, W: W, D: D, Arch: archIndex(arch),
			Seed: int64(H01(bid(b), "seed") * 2e9), Flags: flags, Verge: c.verge, Poly: p, Bid: H[h].bi, Ty: ty, Pass: 1})
		handled[H[h].bi] = true
	}
	// every house whose centre lies inside an accepted plot is part of that compound
	centresIn := func() {
		pb := make([]Box, len(plots))
		for k, P := range plots {
			pb[k] = P.Poly.Box()
		}
		pt := NewSTRTree(pb)
		for h := range H {
			c := H[h].c
			for _, k := range pt.Query(Box{c.X, c.Y, c.X, c.Y}) {
				if mp(plots[k].Poly).Contains(c) {
					handled[H[h].bi] = true
					break
				}
			}
		}
	}
	centresIn()
	npass1 := len(plots)

	// ------------------------------------------------------------ pass 2: mahalla areas -> every remaining house gets a walled yard
	const G16 = 16.0
	nb := len(C.B)
	bxs, bzs, ba := make([]float64, nb), make([]float64, nb), make([]float64, nb)
	bh := make([]bool, nb)
	minx, minz, maxx, maxz := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for i, b := range C.B {
		c := b.P.Centroid()
		bxs[i], bzs[i], ba[i] = c.X, c.Y, b.P.Area()
		bh[i] = b.S == SHouse && b.LM == ""
		minx, minz, maxx, maxz = math.Min(minx, c.X), math.Min(minz, c.Y), math.Max(maxx, c.X), math.Max(maxz, c.Y)
	}
	gx0, gz0 := int(math.Floor(minx/G16))-4, int(math.Floor(minz/G16))-4
	gnx, gnz := int(math.Floor(maxx/G16))-gx0+5, int(math.Floor(maxz/G16))-gz0+5
	houseA, allA, houseN := make([]float64, gnx*gnz), make([]float64, gnx*gnz), make([]float64, gnx*gnz)
	for i := range C.B {
		k := (int(math.Floor(bzs[i]/G16))-gz0)*gnx + int(math.Floor(bxs[i]/G16)) - gx0
		allA[k] += ba[i]
		if bh[i] {
			houseA[k] += ba[i]
			houseN[k]++
		}
	}
	ha, aa, hn := BoxSum(houseA, gnx, gnz, 7), BoxSum(allA, gnx, gnz, 7), BoxSum(houseN, gnx, gnz, 7)
	mah := make([]bool, gnx*gnz)
	nm := 0
	for k := range mah {
		mah[k] = aa[k] > 0 && ha[k] >= 0.7*aa[k] && hn[k] >= 6
	}
	mah = Erode8(Erode8(Dilate8(Dilate8(mah, gnx, gnz), gnx, gnz), gnx, gnz), gnx, gnz)
	for _, v := range mah {
		if v {
			nm++
		}
	}
	log(fmt.Sprintf("mahalla area km2 %.1f", float64(nm)*G16*G16/1e6))
	inMahalla := func(x, z float64) bool {
		i, j := int(math.Floor(x/G16))-gx0, int(math.Floor(z/G16))-gz0
		return i >= 0 && i < gnx && j >= 0 && j < gnz && mah[j*gnx+i]
	}
	var left []int
	for h := range H {
		if !handled[H[h].bi] && inMahalla(H[h].c.X, H[h].c.Y) {
			left = append(left, h)
		}
	}
	log("pass 2: houses in mahallas without a plot ", len(left))
	n2, n2drop := 0, 0
	for _, h := range left {
		b := H[h].b
		cx, cz := H[h].c.X, H[h].c.Y
		var nxi, nzi float64
		if li, _ := nearestLane(H[h].c, 150, false); li >= 0 {
			L := laneGeom[li]
			p0 := L.Interpolate(L.Locate(H[h].c))
			ddx, ddz := cx-p0.X, cz-p0.Y
			dl := math.Hypot(ddx, ddz)
			if dl == 0 {
				dl = 1
			}
			nxi, nzi = ddx/dl, ddz/dl
		} else {
			mrr := MinRotatedRect(b.P[0])
			e1 := Pt{mrr[1].X - mrr[0].X, mrr[1].Y - mrr[0].Y}
			e2 := Pt{mrr[2].X - mrr[1].X, mrr[2].Y - mrr[1].Y}
			ln := e2
			if math.Hypot(e1.X, e1.Y) >= math.Hypot(e2.X, e2.Y) {
				ln = e1
			}
			ll := math.Hypot(ln.X, ln.Y)
			if ll == 0 {
				ll = 1
			}
			nxi, nzi = -ln.Y/ll, ln.X/ll
		}
		uxi, uzi := nzi, -nxi
		amin, amax, dmin, dmax := math.Inf(1), math.Inf(-1), math.Inf(1), math.Inf(-1)
		for _, q := range b.P[0] {
			a := (q.X-cx)*uxi + (q.Y-cz)*uzi
			d := (q.X-cx)*nxi + (q.Y-cz)*nzi
			amin, amax, dmin, dmax = math.Min(amin, a), math.Max(amax, a), math.Min(dmin, d), math.Max(dmax, d)
		}
		ty, okT := ttype[tileOf(cx, cz)]
		if !okT {
			ty = "grid"
		}
		fr := plotFront[ty]
		W := math.Min(fr[1], math.Max(fr[0], amax-amin+3))
		front := dmin - 2
		extra := 9.0
		if ty == "old" {
			extra = 6
		}
		D := math.Min(plotMaxD[ty], math.Max(10.5, dmax-dmin+2+extra))
		mid := (amax + amin) / 2
		var p Ring
		ox, oz := cx+uxi*mid+nxi*front, cz+uzi*mid+nzi*front
		for attempt := 0; attempt < 8; attempt++ {
			r := Ring{{ox - uxi*W/2, oz - uzi*W/2}, {ox + uxi*W/2, oz + uzi*W/2}, {ox + uxi*W/2 + nxi*D, oz + uzi*W/2 + nzi*D}, {ox - uxi*W/2 + nxi*D, oz - uzi*W/2 + nzi*D}}
			bad := obstBad(r, 0.03)
			if !bad {
				for _, j := range htree.Query(r.Box()) {
					if j != h && !handled[H[j].bi] && ConvexInterArea(r, H[j].poly) > 0.25*H[j].area {
						bad = true
						break
					}
				}
			}
			if !bad && !accBad(r) {
				p = r
				break
			}
			if attempt%2 == 0 {
				D *= 0.85
			} else {
				W *= 0.88
			}
			if D < 9 || W < 6 {
				break
			}
		}
		if p == nil {
			n2drop++
			continue
		}
		addAcc(p)
		rnd := H01(bid(b), "arch")
		var arch string
		switch ty {
		case "old":
			arch = "O5"
			if W*D >= 130 {
				arch = pick(rnd, []wt{{"O1", 30}, {"O2", 38}, {"O3", 14}, {"O4", 12}, {"O6", 6}})
			}
		case "rebuilt":
			arch = "W4"
			if W >= 11 {
				arch = pick(rnd, []wt{{"W1", 40}, {"W2", 25}, {"W5", 10}, {"G1", 15}, {"G2", 10}})
			}
		default:
			arch = "G4"
			if W >= 9.5 {
				arch = pick(rnd, []wt{{"G1", 40}, {"G2", 20}, {"G5", 14}, {"G7", 10}, {"G8", 6}, {"W1", 6}, {"W5", 4}})
			}
		}
		ccx, ccz := ox+nxi*D/2, oz+nzi*D/2
		gas := 0
		if ty != "rebuilt" {
			gas = gasOf(H01("gas2", bid(b)))
		}
		plots = append(plots, &Plot{X: ccx, Z: ccz, Y: ground(ccx, ccz), Ang: math.Atan2(nxi, -nzi), W: W, D: D, Arch: archIndex(arch),
			Seed: int64(H01(bid(b), "seed") * 2e9), Flags: gas << 4, Verge: 0.25, Poly: p, Bid: H[h].bi, Ty: ty, Pass: 2})
		handled[H[h].bi] = true
		n2++
	}
	// neighbour flags for pass-2 plots: a side counts as shared when another plot touches it
	plotTree := func(rs []Ring) *STRTree {
		b := make([]Box, len(rs))
		for k, r := range rs {
			b[k] = r.Box()
		}
		return NewSTRTree(b)
	}
	polysOf := func() []Ring {
		rs := make([]Ring, len(plots))
		for k, P := range plots {
			rs[k] = P.Poly
		}
		return rs
	}
	probeFlags := func(P *Plot, self int, tr *STRTree, rs []Ring, idx func(int) int, fl int) int {
		ux_, uz_ := math.Cos(P.Ang), math.Sin(P.Ang)
		fx_, fz_ := -math.Sin(P.Ang), math.Cos(P.Ang)
		for _, e := range []struct {
			bit    int
			dx, dz float64
		}{{1, -ux_, -uz_}, {2, ux_, uz_}, {4, -fx_, -fz_}} {
			ext := P.D / 2
			if e.bit != 4 {
				ext = P.W / 2
			}
			pr := Pt{P.X + e.dx*(ext+0.8), P.Z + e.dz*(ext+0.8)}
			for _, j := range tr.Query(Box{pr.X, pr.Y, pr.X, pr.Y}) {
				if idx(j) != self && mp(rs[j]).Contains(pr) {
					fl |= e.bit
					break
				}
			}
		}
		return fl
	}
	{
		rs := polysOf()
		tr := plotTree(rs)
		for pi := npass1; pi < len(plots); pi++ {
			plots[pi].Flags = probeFlags(plots[pi], pi, tr, rs, func(j int) int { return j }, plots[pi].Flags)
		}
	}
	// ------------------------------------------------------------ close slivers between neighbouring yards
	const gapMax = 1.4
	grown := 0
	for it := 0; it < 2; it++ {
		op := polysOf()
		tr := plotTree(op)
		for pi, P := range plots {
			ux_, uz_ := math.Cos(P.Ang), math.Sin(P.Ang)
			fx_, fz_ := -math.Sin(P.Ang), math.Cos(P.Ang)
			for _, e := range []struct {
				bit    int
				dx, dz float64
				side   byte
			}{{1, -ux_, -uz_, 'W'}, {2, ux_, uz_, 'W'}, {4, -fx_, -fz_, 'D'}} {
				if P.Flags&e.bit != 0 {
					continue
				}
				ext, span := P.D/2, P.W/2
				tx_, tz_ := ux_, uz_
				if e.side == 'W' {
					ext, span = P.W/2, P.D/2
					tx_, tz_ = fx_, fz_
				}
				cx0, cz0 := P.X+e.dx*ext, P.Z+e.dz*ext
				a := Pt{cx0 + tx_*span*0.8, cz0 + tz_*span*0.8}
				b := Pt{cx0 - tx_*span*0.8, cz0 - tz_*span*0.8}
				strip := Ring{a, b, {b.X + e.dx*gapMax, b.Y + e.dz*gapMax}, {a.X + e.dx*gapMax, a.Y + e.dz*gapMax}}
				best := -1.0
				for _, j := range tr.Query(strip.Box()) {
					if j == pi || !PolysIntersect(Poly{strip}, Poly{op[j]}) {
						continue
					}
					d := LinePolyDist(Line{a, b}, Poly{op[j]})
					if 0.05 < d && d < gapMax && (best < 0 || d < best) {
						best = d
					}
				}
				if best < 0 {
					continue
				}
				g := best + 0.02
				Q := *P
				if e.side == 'W' {
					Q.W = P.W + g
				} else {
					Q.D = P.D + g
				}
				Q.X, Q.Z = P.X+e.dx*g/2, P.Z+e.dz*g/2
				r := rectOf(&Q)
				if obstBad(r, 0.03) {
					continue
				}
				bad := false
				for _, k := range htree.Query(r.Box()) {
					if !handled[H[k].bi] && ConvexInterArea(r, H[k].poly) > 0.5 {
						bad = true
						break
					}
				}
				if bad {
					continue
				}
				P.W, P.D, P.X, P.Z, P.Poly = Q.W, Q.D, Q.X, Q.Z, r
				P.Flags |= e.bit
				op[pi] = r
				grown++
				P.Y = ground(P.X, P.Z)
			}
		}
	}
	log("slivers closed ", grown)
	centresIn()

	// ------------------------------------------------------------ pass 3: houses still without a yard
	const tol, take0, growD = 0.3, 0.4, 1.2
	drawn := func(P *Plot) Ring {
		Q := *P
		Q.W, Q.D = float64(ncell(P.W, 4, 17))*cellM, float64(ncell(P.D, 7, 33))*cellM
		return rectOf(&Q)
	}
	fpB := map[int]*Shape{}
	fpH := map[int]*Shape{}
	drawnFp := func(kind byte, j int) *Shape {
		m := fpB
		if kind == 'h' {
			m = fpH
		}
		if g, ok := m[j]; ok {
			return g
		}
		var g *Shape
		if kind == 'b' {
			g = NewShape(CellMask(others[j][0]))
		} else {
			g = NewShape(CellMask(H[j].b.P))
		}
		m[j] = g
		return g
	}
	othersTree := NewSTRTree(boxesOf(others))
	var hard []*Shape
	var street3 []*Shape
	for _, w := range R.Ways {
		if (isVeh(w.Cls) || inK(w.Cls, 6, 7, 12)) && !w.Bridge && len(w.Line()) >= 2 {
			d := math.Max(w.SideHalf('R'), w.SideHalf('L')) + 0.1
			if inK(w.Cls, 6, 7, 12) {
				d = w.W/2 + 0.2
			}
			street3 = append(street3, NewShape(w.Line().Buffer(d, BufferOpt{QuadSegs: 4})))
		}
	}
	var water3 []*Shape
	if Wt != nil {
		for _, r := range Wt.Water {
			if in(r.Kind, "flow", "lake", "pond", "basin") {
				water3 = append(water3, NewShape(r.Poly()))
			}
		}
	}
	hard = append(append(hard, street3...), water3...)
	hardTree := NewSTRTree(shapeBoxes(hard))
	waterTree := NewSTRTree(shapeBoxes(water3))
	DR := make([]Ring, len(plots))
	for k, P := range plots {
		DR[k] = drawn(P)
	}
	pgrid := map[[2]int][]int{}
	addPlotCells := func(k int) {
		for _, cell := range cells32(DR[k].Box()) {
			pgrid[cell] = append(pgrid[cell], k)
		}
	}
	for k := range DR {
		addPlotCells(k)
	}
	plotsNear := func(b Box, skip int) []int {
		set := map[int]bool{}
		for _, cell := range cells32(b) {
			for _, k := range pgrid[cell] {
				set[k] = true
			}
		}
		delete(set, skip)
		out := make([]int, 0, len(set))
		for k := range set {
			out = append(out, k)
		}
		sort.Ints(out)
		return out
	}
	isOpen := func(h int) bool { return !handled[H[h].bi] }
	// clear: nil (and false) if `full` (only its new `part`, when growing) crosses a street, path, water, a building or
	// another plot; else the open houses it takes in
	clear := func(full MPoly, part MPoly, own int) ([]int, bool) {
		if part == nil {
			part = full
		}
		pbox := part.Box()
		for _, j := range hardTree.Query(pbox) {
			if hard[j].InterArea(part) > tol {
				return nil, false
			}
		}
		for _, j := range plotsNear(pbox, own) {
			if InterArea(part, mp(DR[j])) > tol {
				return nil, false
			}
		}
		for _, j := range othersTree.Query(pbox.Grow(growD)) {
			if MPolyDist(part, others[j]) <= growD && drawnFp('b', j).InterArea(part) > tol {
				return nil, false
			}
		}
		var take []int
		for _, j := range htree.Query(full.Box().Grow(growD)) {
			if !isOpen(j) || MPolyDist(full, H[j].poly) > growD {
				continue
			}
			if InterArea(full, H[j].poly) >= take0*H[j].area {
				take = append(take, j)
			} else if MPolyDist(part, H[j].poly) <= growD && drawnFp('h', j).InterArea(part) > tol {
				return nil, false
			}
		}
		return take, true
	}
	contains := func(l []int, x int) bool {
		for _, y := range l {
			if y == x {
				return true
			}
		}
		return false
	}
	blocked := func(g Ring, take []int) float64 {
		gb := g.Box()
		gm := mp(g)
		s_ := 0.0
		for _, j := range othersTree.Query(gb.Grow(growD)) {
			if MPolyDist(gm, others[j]) <= growD {
				s_ += drawnFp('b', j).ConvexArea(g)
			}
		}
		for _, j := range waterTree.Query(gb) {
			s_ += water3[j].ConvexArea(g)
		}
		for _, j := range plotsNear(gb, -1) {
			s_ += ConvexInterArea(g, mp(DR[j]))
		}
		for _, j := range htree.Query(gb.Grow(growD)) {
			if isOpen(j) && !contains(take, j) && MPolyDist(gm, H[j].poly) <= growD {
				s_ += drawnFp('h', j).ConvexArea(g)
			}
		}
		return s_
	}
	var elig []int
	nopen := 0
	for h := range H {
		if !isOpen(h) {
			continue
		}
		nopen++
		nearPlot := false
		for _, j := range plotsNear(hb[h].Grow(6), -1) {
			if PolyPolyDist(H[h].b.P, Poly{DR[j]}) <= 6 {
				nearPlot = true
				break
			}
		}
		if inMahalla(H[h].c.X, H[h].c.Y) || nearPlot {
			elig = append(elig, h)
		}
	}
	log(fmt.Sprintf("pass 3: open houses %d | in mahallas or beside a plot %d", nopen, len(elig)))
	// 3a: mostly under a drawn plot already -> part of it
	n3a := 0
	for _, h := range elig {
		if !isOpen(h) {
			continue
		}
		for _, j := range plotsNear(hb[h], -1) {
			if ConvexInterArea(DR[j], H[h].poly) >= 0.3*H[h].area {
				handled[H[h].bi] = true
				n3a++
				break
			}
		}
	}
	// 3b: grow a neighbouring plot over the house (sideways or backwards; the front with its gate stays on the lane)
	n3b, n3bh := 0, 0
	for _, h := range elig {
		if !isOpen(h) {
			continue
		}
		hp := H[h].b.P[0]
		type grow struct {
			pa   float64
			j    int
			Q    Plot
			full Ring
			take []int
		}
		var best *grow
		for _, j := range plotsNear(hb[h].Grow(2.5), -1) {
			if PolyPolyDist(Poly{DR[j]}, H[h].b.P) > 2.5 {
				continue
			}
			P := plots[j]
			u := Pt{math.Cos(P.Ang), math.Sin(P.Ang)}
			fdir := Pt{-math.Sin(P.Ang), math.Cos(P.Ang)}
			cw, cd := ncell(P.W, 4, 17), ncell(P.D, 7, 33)
			pumin, pumax, pfmin := math.Inf(1), math.Inf(-1), math.Inf(1)
			for _, q := range hp {
				pu := (q.X-P.X)*u.X + (q.Y-P.Z)*u.Y
				pf := (q.X-P.X)*fdir.X + (q.Y-P.Z)*fdir.Y
				pumin, pumax, pfmin = math.Min(pumin, pu), math.Max(pumax, pu), math.Min(pfmin, pf)
			}
			for _, sd := range []struct {
				side string
				need float64
			}{{"-x", -pumin - float64(cw)*cellM/2}, {"+x", pumax - float64(cw)*cellM/2}, {"rear", -pfmin - float64(cd)*cellM/2}} {
				if sd.need <= 0.2 {
					continue
				}
				g := int(math.Ceil((sd.need - 0.2) / cellM))
				if g > 6 {
					continue
				}
				nw, ndd := cw+g, cd
				if sd.side == "rear" {
					nw, ndd = cw, cd+g
				}
				if nw > 17 || ndd > 33 {
					continue
				}
				var dx, dz float64
				switch sd.side {
				case "-x":
					dx, dz = -u.X, -u.Y
				case "+x":
					dx, dz = u.X, u.Y
				default:
					dx, dz = -fdir.X, -fdir.Y
				}
				Q := *P
				Q.W, Q.D = float64(nw)*cellM, float64(ndd)*cellM
				Q.X, Q.Z = P.X+dx*float64(g)*cellM/2, P.Z+dz*float64(g)*cellM/2
				full := rectOf(&Q)
				if ConvexInterArea(full, H[h].poly) < 0.5*H[h].area {
					continue
				}
				part := Difference(mp(full), mp(DR[j]))
				pa := part.Area()
				if best != nil && pa >= best.pa {
					continue
				}
				take, okc := clear(mp(full), part, j)
				if !okc || !contains(take, h) {
					continue
				}
				if sd.side != "rear" {
					e0, e1 := -float64(nw)*cellM/2, (float64(g)-float64(nw)/2)*cellM
					if sd.side != "-x" {
						e0, e1 = (float64(nw)/2-float64(g))*cellM, float64(nw)*cellM/2
					}
					fs := frameRect(Q.X, Q.Z, u.X, u.Y, fdir.X, fdir.Y, e0, e1, float64(ndd)*cellM/2, float64(ndd)*cellM/2+2)
					if blocked(fs, take) > 0.3*fs.Area() {
						continue
					}
				}
				best = &grow{pa, j, Q, full, take}
			}
		}
		if best == nil {
			continue
		}
		P := plots[best.j]
		P.W, P.D, P.X, P.Z, P.Poly, P.Grown = best.Q.W, best.Q.D, best.Q.X, best.Q.Z, best.full, true
		P.Y = ground(P.X, P.Z)
		DR[best.j] = best.full
		addPlotCells(best.j)
		for _, t := range best.take {
			handled[H[t].bi] = true
		}
		n3b++
		n3bh += len(best.take)
	}
	log(fmt.Sprintf("pass 3: houses under a plot %d | plots grown %d taking in %d houses", n3a, n3b, n3bh))

	// 3c: a new shared plot for a group of touching open houses (or for one house), its front toward the nearest lane
	var left3 []int
	for _, h := range elig {
		if isOpen(h) {
			left3 = append(left3, h)
		}
	}
	par := make([]int, len(left3))
	for k := range par {
		par[k] = k
	}
	var find func(a int) int
	find = func(a int) int {
		for par[a] != a {
			par[a] = par[par[a]]
			a = par[a]
		}
		return a
	}
	if len(left3) > 0 {
		lb3 := make([]Box, len(left3))
		for k, h := range left3 {
			lb3[k] = hb[h]
		}
		t3 := NewSTRTree(lb3)
		for k, h := range left3 {
			for _, m := range t3.Query(hb[h].Grow(1.5)) {
				if m != k && PolyPolyDist(H[h].b.P, H[left3[m]].b.P) <= 1.5 {
					ra, rb := find(k), find(m)
					par[max(ra, rb)] = min(ra, rb)
				}
			}
		}
	}
	clusters := map[int][]int{}
	for k, h := range left3 {
		r := find(k)
		clusters[r] = append(clusters[r], h)
	}
	type unitRes struct {
		r                    Ring
		take                 []int
		seed                 int
		w                    *Way
		ox, oz, nx, nz, W, D float64
	}
	tryUnit := func(unit []int) *unitRes {
		var U MPoly
		for _, q := range unit {
			U = append(U, H[q].b.P)
		}
		if len(unit) > 1 {
			U = Union(U)
		}
		c := U.Centroid()
		seed := unit[0]
		for _, q := range unit {
			if H[q].area > H[seed].area || (H[q].area == H[seed].area && q < seed) {
				seed = q
			}
		}
		li, _ := nearestLane(c, 80, false)
		if li < 0 {
			return nil
		}
		w := lanes[li]
		L := laneGeom[li]
		p0 := L.Interpolate(L.Locate(c))
		ddx, ddz := c.X-p0.X, c.Y-p0.Y
		dl := math.Hypot(ddx, ddz)
		if dl < 0.5 {
			return nil
		}
		nx0, nz0 := ddx/dl, ddz/dl
		half := math.Max(w.SideHalf('R'), w.SideHalf('L')) + 0.1
		if isFoot(w.Cls) {
			half = w.W/2 + 0.2
		}
		type frame struct {
			ox, oz, nx, nz, hf float64
			hasHf              bool
		}
		frames := []frame{{p0.X, p0.Y, nx0, nz0, half, true}}
		var pts []Pt
		for _, q := range unit {
			pts = append(pts, H[q].b.P[0]...)
		}
		if mrr := MinRotatedRect(pts); len(mrr) == 4 {
			bd, bn := -2.0, Pt{}
			for _, e := range []Pt{{mrr[1].X - mrr[0].X, mrr[1].Y - mrr[0].Y}, {mrr[2].X - mrr[1].X, mrr[2].Y - mrr[1].Y}} {
				el := math.Hypot(e.X, e.Y)
				if el == 0 {
					el = 1
				}
				n_ := Pt{-e.Y / el, e.X / el}
				dot := n_.X*nx0 + n_.Y*nz0
				if dot < 0 {
					n_, dot = Pt{-n_.X, -n_.Y}, -dot
				}
				if dot > bd {
					bd, bn = dot, n_
				}
			}
			if bd < 0.996 {
				frames = append(frames, frame{c.X, c.Y, bn.X, bn.Y, 0, false})
			}
		}
		for _, f := range frames {
			ux_, uz_ := f.nz, -f.nx
			amin, amax, dmin, dmax := math.Inf(1), math.Inf(-1), math.Inf(1), math.Inf(-1)
			for _, q := range pts {
				a := (q.X-f.ox)*ux_ + (q.Y-f.oz)*uz_
				d := (q.X-f.ox)*f.nx + (q.Y-f.oz)*f.nz
				amin, amax, dmin, dmax = math.Min(amin, a), math.Max(amax, a), math.Min(dmin, d), math.Max(dmax, d)
			}
			if amax-amin > 17*cellM+3 {
				continue
			}
			base := ncell(amax-amin+1, 4, 17)
			fr := []float64{dmin - 0.3, dmin - 1.5, dmin + 1.5}
			if f.hasHf {
				for k := range fr {
					fr[k] = math.Max(f.hf, fr[k])
				}
				fr = append(fr, f.hf)
			}
			var fronts []float64
			for _, v := range fr {
				v = math.Round(v*100) / 100
				dup := false
				for _, x := range fronts {
					if x == v {
						dup = true
					}
				}
				if !dup {
					fronts = append(fronts, v)
				}
			}
			ref := dmin - 0.3
			sort.SliceStable(fronts, func(a, b int) bool {
				da, db := math.Abs(fronts[a]-ref), math.Abs(fronts[b]-ref)
				if da != db {
					return da < db
				}
				return fronts[a] < fronts[b]
			})
			for _, f_ := range fronts {
				dd := dmax - f_
				var nds []int
				for _, e := range []float64{4.5, 1.5, 0, -3} {
					v := min(33, max(7, ncell(dd+e, 7, 33)))
					if !contains(nds, v) {
						nds = append(nds, v)
					}
				}
				sort.Sort(sort.Reverse(sort.IntSlice(nds)))
				var nws []int
				for _, e := range []int{0, -1, 1, -2} {
					nws = append(nws, min(17, max(4, base+e)))
				}
				nws = pyIntSetOrder(nws)
				sort.SliceStable(nws, func(a, b int) bool {
					return abs(nws[a]-base) < abs(nws[b]-base)
				})
				for _, ndd := range nds {
					for _, nw := range nws {
						for _, sh := range []float64{0, -1.5, 1.5} {
							mid := (amax+amin)/2 + sh
							W_, D_ := float64(nw)*cellM, float64(ndd)*cellM
							r := frameRect(f.ox, f.oz, ux_, uz_, f.nx, f.nz, mid-W_/2, mid+W_/2, f_, f_+D_)
							if ConvexInterArea(r, H[seed].poly) < take0*H[seed].area {
								continue
							}
							take, okc := clear(mp(r), nil, -1)
							if !okc || !contains(take, seed) {
								continue
							}
							fs := frameRect(f.ox, f.oz, ux_, uz_, f.nx, f.nz, mid-W_/2, mid+W_/2, f_-2, f_)
							if blocked(fs, take) > 0.1*fs.Area() {
								continue
							}
							fm := Pt{f.ox + ux_*mid + f.nx*(f_-0.3), f.oz + uz_*mid + f.nz*(f_-0.3)}
							lj, ld := nearestLane(fm, 40, false)
							if lj < 0 {
								continue
							}
							q := laneGeom[lj].Interpolate(laneGeom[lj].Locate(fm))
							if ld > 0.3 {
								// a straight way 1.2 m wide from the gate to the lane
								dx, dz := q.X-fm.X, q.Y-fm.Y
								l := math.Hypot(dx, dz)
								px, pz := -dz/l*0.6, dx/l*0.6
								wb := Ring{{fm.X + px, fm.Y + pz}, {q.X + px, q.Y + pz}, {q.X - px, q.Y - pz}, {fm.X - px, fm.Y - pz}}
								if blocked(wb, take) > 0.05*wb.Area()+0.1 {
									continue
								}
							}
							return &unitRes{r, take, seed, w, f.ox + ux_*mid + f.nx*f_, f.oz + uz_*mid + f.nz*f_, f.nx, f.nz, W_, D_}
						}
					}
				}
			}
		}
		return nil
	}
	roots := make([]int, 0, len(clusters))
	for r := range clusters {
		roots = append(roots, r)
	}
	sort.Slice(roots, func(a, b int) bool { return clusters[roots[a]][0] < clusters[roots[b]][0] })
	n3c, n3ch := 0, 0
	for _, root := range roots {
		unit := clusters[root]
		var tries [][]int
		if len(unit) > 1 {
			tries = append(tries, unit)
		}
		for _, h := range unit {
			tries = append(tries, []int{h})
		}
		for _, un := range tries {
			var u2 []int
			for _, h := range un {
				if isOpen(h) {
					u2 = append(u2, h)
				}
			}
			if len(u2) == 0 || (len(u2) > 1 && len(u2) < len(unit)) {
				continue
			}
			res := tryUnit(u2)
			if res == nil {
				continue
			}
			seed := res.seed
			ty, okT := ttype[tileOf(H[seed].c.X, H[seed].c.Y)]
			if !okT {
				ty = "grid"
			}
			rnd := H01(bid(H[seed].b), "arch")
			W, D := res.W, res.D
			var arch string
			switch ty {
			case "old":
				arch = "O5"
				if W*D >= 130 {
					arch = pick(rnd, []wt{{"O1", 30}, {"O2", 38}, {"O3", 14}, {"O4", 12}, {"O6", 6}})
				}
			case "rebuilt":
				arch = "W4"
				if W >= 11 {
					arch = pick(rnd, []wt{{"W1", 40}, {"W2", 25}, {"W5", 10}, {"G1", 15}, {"G2", 10}})
				}
			default:
				arch = "G4"
				if W >= 9.5 {
					arch = pick(rnd, []wt{{"G1", 40}, {"G2", 20}, {"G5", 14}, {"G7", 10}, {"G8", 6}, {"W1", 6}, {"W5", 4}})
				}
			}
			ccx, ccz := res.ox+res.nx*D/2, res.oz+res.nz*D/2
			gas := 0
			if ty != "rebuilt" {
				gas = gasOf(H01("gas2", bid(H[seed].b)))
			}
			fl := gas << 4
			if isFoot(res.w.Cls) || res.w.W < 3.2 {
				fl |= 8
			}
			plots = append(plots, &Plot{X: ccx, Z: ccz, Y: ground(ccx, ccz), Ang: math.Atan2(res.nx, -res.nz), W: W, D: D, Arch: archIndex(arch),
				Seed: int64(H01(bid(H[seed].b), "seed") * 2e9), Flags: fl, Verge: 0.25, Poly: res.r, Bid: H[seed].bi, Ty: ty, Pass: 3})
			DR = append(DR, res.r)
			addPlotCells(len(plots) - 1)
			for _, t := range res.take {
				handled[H[t].bi] = true
			}
			n3c++
			n3ch += len(res.take)
		}
	}
	nopen = 0
	nopenE := 0
	for h := range H {
		if isOpen(h) {
			nopen++
		}
	}
	for _, h := range elig {
		if isOpen(h) {
			nopenE++
		}
	}
	log(fmt.Sprintf("pass 3: new shared plots %d taking in %d houses | still open %d (in mahallas or beside a plot %d)", n3c, n3ch, nopen, nopenE))

	// ------------------------------------------------------------ clean-up: every plot as it is drawn
	pc := &plotCtx{plots: plots, nH: len(H), hb: hb, htree: htree, others: others, othersTree: othersTree, hard: hard,
		hardTree: hardTree, street3: street3, water3: water3, waterTree: waterTree, drawnFp: drawnFp, ground: ground, log: log}
	for h := range H {
		pc.hPoly = append(pc.hPoly, H[h].b.P)
		pc.hM = append(pc.hM, H[h].poly)
		pc.hC = append(pc.hC, H[h].c)
		pc.hArea = append(pc.hArea, H[h].area)
		pc.hBi = append(pc.hBi, H[h].bi)
	}
	out := pc.cleanup()
	log(fmt.Sprintf("pass 2: plots %d | dropped %d", n2, n2drop))
	for _, P := range plots {
		P.ID = "h" + C.B[P.Bid].SID
	}
	var kept []*Plot
	for k, P := range plots {
		if out.alive[k] {
			kept = append(kept, P)
		}
	}
	ac := map[string]int{}
	var ws, ds []float64
	for _, P := range kept {
		ac[Arch[P.Arch]]++
		ws = append(ws, P.W)
		ds = append(ds, P.D)
	}
	log(fmt.Sprintf("plots %d | shrunk %d dropped %d | houses absorbed %d of %d", len(kept), nshrunk, ndrop, len(out.held), len(H)))
	log("archetypes ", ac)
	log(fmt.Sprintf("size: frontage median %.1f depth median %.1f", Median(ws), Median(ds)))
	return &PlotsOut{Plots: kept, Handled: out.held}
}

func abs(x int) int {
	if x < 0 {
		return -x
	}
	return x
}

// CellMask: a building as stage 8 draws it: the 1.5 m cells of its oriented box whose centres lie within 0.35 m of the
// footprint, as one shape (grown by 1 cm).
func CellMask(p Poly) MPoly {
	mrr := MinRotatedRect(p[0])
	e1 := Pt{mrr[1].X - mrr[0].X, mrr[1].Y - mrr[0].Y}
	e2 := Pt{mrr[2].X - mrr[1].X, mrr[2].Y - mrr[1].Y}
	l1, l2 := math.Hypot(e1.X, e1.Y), math.Hypot(e2.X, e2.Y)
	bx, bz := (mrr[0].X+mrr[2].X)/2, (mrr[0].Y+mrr[2].Y)/2
	L, D, a := l2, l1, math.Atan2(e2.Y, e2.X)
	if l1 >= l2 {
		L, D, a = l1, l2, math.Atan2(e1.Y, e1.X)
	}
	gx, gz := max(1, int(PyRound(L/cellM))), max(1, int(PyRound(D/cellM)))
	if gx*gz > 40000 {
		gx, gz = min(gx, 200), min(gz, 200)
	}
	ca, sa := math.Cos(a), math.Sin(a)
	ins := make([]bool, gx*gz)
	anyIn := false
	for j := 0; j < gz; j++ {
		for i := 0; i < gx; i++ {
			lx := (float64(i)+0.5)*cellM - float64(gx)*cellM/2
			lz := (float64(j)+0.5)*cellM - float64(gz)*cellM/2
			q := Pt{bx + lx*ca - lz*sa, bz + lx*sa + lz*ca}
			if p.Contains(q) || p.BoundaryDist(q) < 0.35 {
				ins[j*gx+i] = true
				anyIn = true
			}
		}
	}
	if !anyIn {
		ins[(gz/2)*gx+gx/2] = true
	}
	var rects MPoly
	for j := 0; j < gz; j++ {
		for i := 0; i < gx; {
			if !ins[j*gx+i] {
				i++
				continue
			}
			i0 := i
			for i < gx && ins[j*gx+i] {
				i++
			}
			x0, x1 := float64(i0)*cellM-float64(gx)*cellM/2, float64(i)*cellM-float64(gx)*cellM/2
			z0, z1 := float64(j)*cellM-float64(gz)*cellM/2, float64(j+1)*cellM-float64(gz)*cellM/2
			var r Ring
			for _, pq := range [4][2]float64{{x0, z0}, {x1, z0}, {x1, z1}, {x0, z1}} {
				r = append(r, Pt{bx + pq[0]*ca - pq[1]*sa, bz + pq[0]*sa + pq[1]*ca})
			}
			rects = append(rects, Poly{r})
		}
	}
	return Union(rects).Buffer(0.01, BufferOpt{})
}
