package worldgen

import (
	"fmt"
	"math"
	"sort"
)

// The last part of stage 7: every plot as the generator draws it (whole 1.5 m cells centred on the plot), cut back or moved
// a cell at a time until its walls cross no street, path, water, building, house still drawn or earlier plot (or dropped);
// then the gate: the front must open onto ground that leads to a street, or another side becomes the front, or the plot is
// dropped. Repeated until nothing changes, since a dropped plot lets its houses be drawn again across others' walls.

type plotCtx struct {
	plots      []*Plot
	nH         int
	hPoly      []Poly
	hM         []MPoly
	hC         []Pt
	hArea      []float64
	hBi        []int
	hb         []Box
	htree      *STRTree
	others     []MPoly
	othersTree *STRTree
	hard       []*Shape
	hardTree   *STRTree
	street3    []*Shape
	water3     []*Shape
	waterTree  *STRTree
	drawnFp    func(kind byte, j int) *Shape
	ground     func(x, z float64) float64
	log        func(...any)

	DR      []Ring
	pgrid   map[[2]int][]int
	alive   []bool
	bidOf   map[int]int // house -> its own (first) plot
	settled bool
	eroded  map[[2]int]*Shape
	grownC  map[[2]int]MPoly // footprints as drawn grown by 15 cm, water by 0.5 m (the gate rasters)
}

func (c *plotCtx) grownOf(kind byte, j int) MPoly {
	key := [2]int{int(kind), j}
	if g, ok := c.grownC[key]; ok {
		return g
	}
	var g MPoly
	if kind == 'w' {
		g = c.water3[j].M.Buffer(0.5, BufferOpt{QuadSegs: 2})
	} else {
		g = grownM(c.drawnFp(kind, j).M)
	}
	c.grownC[key] = g
	return g
}

type cleanOut struct {
	alive []bool
	held  map[int]bool
}

func (c *plotCtx) plotsNear(b Box, skip int) []int {
	set := map[int]bool{}
	for _, cell := range cells32(b) {
		for _, k := range c.pgrid[cell] {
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

func (c *plotCtx) setDR(k int) {
	c.DR[k] = rectOf(c.plots[k])
	for _, cell := range cells32(c.DR[k].Box()) {
		found := false
		for _, x := range c.pgrid[cell] {
			if x == k {
				found = true
				break
			}
		}
		if !found {
			c.pgrid[cell] = append(c.pgrid[cell], k)
		}
	}
}

// erodedOf: kind 's' (hard[j]), 'b' or 'h' (drawn footprints) shrunk by 15 cm.
func (c *plotCtx) erodedOf(kind byte, j int) *Shape {
	key := [2]int{int(kind), j}
	if g, ok := c.eroded[key]; ok {
		return g
	}
	var g *Shape
	if kind == 's' {
		g = c.hard[j]
	} else {
		g = c.drawnFp(kind, j)
	}
	e := NewShape(g.M.Buffer(-0.15, BufferOpt{QuadSegs: 2}))
	c.eroded[key] = e
	return e
}

// deep: the part of g inside the plot when the wall runs through g (over 0.15 m inside it) or g reaches well into the yard.
func deep(rect Ring, g, ge *Shape) MPoly {
	if g.ConvexArea(rect) < 0.02 {
		return nil
	}
	piece := g.Clip(rect)
	if piece.Area() < 0.02 {
		return nil
	}
	if len(ge.M) > 0 && ge.RingLenInside(rect) > 0.3 {
		return piece
	}
	if piece.Buffer(-0.15, BufferOpt{QuadSegs: 2}).Area() > 0.05 {
		return piece
	}
	return nil
}

// held: house j is not drawn: it is an alive plot's own house, or its centre or TAKE of it lies in one.
func (c *plotCtx) held(j, k int, rect Ring) bool {
	if o, ok := c.bidOf[j]; ok && c.alive[o] {
		return true
	}
	for _, m := range c.plotsNear(c.hb[j], -1) {
		if !c.alive[m] {
			continue
		}
		r := c.DR[m]
		if m == k {
			r = rect
		}
		if mp(r).Contains(c.hC[j]) || ConvexInterArea(r, c.hM[j]) >= 0.4*c.hArea[j] {
			return true
		}
	}
	return false
}

func (c *plotCtx) violations(k int, rect Ring) []MPoly {
	var out []MPoly
	rb := rect.Box()
	rm := mp(rect)
	for _, j := range c.hardTree.Query(rb) {
		if p := deep(rect, c.hard[j], c.erodedOf('s', j)); p != nil {
			out = append(out, p)
		}
	}
	for _, j := range c.othersTree.Query(rb.Grow(1.2)) {
		if MPolyDist(rm, c.others[j]) > 1.2 {
			continue
		}
		if p := deep(rect, c.drawnFp('b', j), c.erodedOf('b', j)); p != nil {
			out = append(out, p)
		}
	}
	for _, j := range c.htree.Query(rb.Grow(1.2)) {
		if MPolyDist(rm, c.hM[j]) > 1.2 || c.held(j, k, rect) {
			continue
		}
		if p := deep(rect, c.drawnFp('h', j), c.erodedOf('h', j)); p != nil {
			out = append(out, p)
		}
	}
	for _, m := range c.plotsNear(rb, k) {
		if (m > k && !c.settled) || !c.alive[m] || ConvexInterArea(rect, mp(c.DR[m])) == 0 {
			continue
		}
		piece := Intersection(rm, mp(c.DR[m]))
		if piece.Buffer(-0.25, BufferOpt{QuadSegs: 2}).Area() > 0.05 {
			out = append(out, piece)
		}
	}
	return out
}

var oppSide = map[string]string{"-x": "+x", "+x": "-x", "rear": "front", "front": "rear"}

// shrink: cut plot k back a cell at a time (the cheapest side that frees one offending piece) until it is clean. Where the
// plot is already as small as the generator draws, it moves away from that side instead (each way once).
func (c *plotCtx) shrink(k int) bool {
	P := c.plots[k]
	moved := map[string]bool{}
	for it := 0; it < 12; it++ {
		V := c.violations(k, rectOf(P))
		if len(V) == 0 {
			return true
		}
		u := Pt{math.Cos(P.Ang), math.Sin(P.Ang)}
		fv := Pt{-math.Sin(P.Ang), math.Cos(P.Ang)}
		W, D := P.W, P.D
		type opt struct {
			cost float64
			how  string
			side string
			n    int
		}
		var best *opt
		for _, piece := range V {
			pamin, pamax, pdmin, pdmax := math.Inf(1), math.Inf(-1), math.Inf(1), math.Inf(-1)
			np := 0
			for _, pp := range piece {
				for _, r := range pp {
					for _, q := range r {
						pa := (q.X-P.X)*u.X + (q.Y-P.Z)*u.Y
						pd := (q.X-P.X)*fv.X + (q.Y-P.Z)*fv.Y
						pamin, pamax, pdmin, pdmax = math.Min(pamin, pa), math.Max(pamax, pa), math.Min(pdmin, pd), math.Max(pdmax, pd)
						np++
					}
				}
			}
			if np == 0 {
				continue
			}
			for _, sc := range []struct {
				side string
				cut  float64
			}{{"-x", pamax + W/2}, {"+x", W/2 - pamin}, {"rear", pdmax + D/2}, {"front", D/2 - pdmin}} {
				// 1e-3 (not 1e-6 as in Python): the overlay rounds to 0.1 mm
				n := int(math.Ceil(sc.cut/cellM - 1e-3))
				if n <= 0 {
					continue
				}
				lat := sc.side == "-x" || sc.side == "+x"
				other := W
				if lat {
					other = D
				}
				var opts []opt
				if !moved[oppSide[sc.side]] && n <= 4 {
					opts = append(opts, opt{float64(n) * cellM * other * 2, "move", sc.side, n})
				}
				span, lim := D, 7.0
				if lat {
					span, lim = W, 4
				}
				if span-float64(n)*cellM >= lim*cellM-1e-6 {
					f := 1.0
					if sc.side == "front" {
						f = 1.5
					}
					opts = append(opts, opt{float64(n) * cellM * other * f, "cut", sc.side, n})
				}
				for _, o := range opts {
					if best == nil || o.cost < best.cost {
						o := o
						best = &o
					}
				}
			}
		}
		if best == nil {
			return false
		}
		g := float64(best.n) * cellM
		if best.how == "move" {
			var d Pt
			switch best.side {
			case "-x":
				d = u
			case "+x":
				d = Pt{-u.X, -u.Y}
			case "rear":
				d = fv
			default:
				d = Pt{-fv.X, -fv.Y}
			}
			P.X += d.X * g
			P.Z += d.Y * g
			moved[best.side] = true
			P.Cut = true
			continue
		}
		if best.side == "-x" || best.side == "+x" {
			sg := 1.0
			if best.side == "+x" {
				sg = -1
			}
			P.W = W - g
			P.X += u.X * sg * g / 2
			P.Z += u.Y * sg * g / 2
		} else {
			sg := 1.0
			if best.side == "front" {
				sg = -1
			}
			P.D = D - g
			P.X += fv.X * sg * g / 2
			P.Z += fv.Y * sg * g / 2
		}
		P.Cut = true
	}
	return len(c.violations(k, rectOf(P))) == 0
}

// heldAll: the houses not drawn: alive plots' own houses and those with their centre or TAKE of them in an alive plot
// (as classify.B indices).
func (c *plotCtx) heldAll() map[int]bool {
	hs := map[int]bool{}
	var ks []int
	for k := range c.plots {
		if c.alive[k] {
			ks = append(ks, k)
			hs[c.plots[k].Bid] = true
		}
	}
	bx := make([]Box, len(ks))
	for i, k := range ks {
		bx[i] = c.DR[k].Box()
	}
	tr := NewSTRTree(bx)
	for h := 0; h < c.nH; h++ {
		if hs[c.hBi[h]] {
			continue
		}
		for _, m := range tr.Query(c.hb[h]) {
			r := c.DR[ks[m]]
			if mp(r).Contains(c.hC[h]) || ConvexInterArea(r, c.hM[h]) >= 0.4*c.hArea[h] {
				hs[c.hBi[h]] = true
				break
			}
		}
	}
	return hs
}

func (c *plotCtx) clean(todo []int, hidx map[int]int) (int, int, map[int]bool, map[int]bool) {
	held0 := c.heldAll()
	ncut, ndrop := 0, 0
	touched := map[int]bool{}
	for rnd := 0; rnd < 6; rnd++ {
		for _, k := range todo {
			if !c.alive[k] {
				continue
			}
			P := c.plots[k]
			before := [4]float64{P.X, P.Z, P.W, P.D}
			if !c.shrink(k) {
				c.alive[k] = false
				ndrop++
			} else if [4]float64{P.X, P.Z, P.W, P.D} != before {
				ncut++
				touched[k] = true
			}
			c.setDR(k)
		}
		held1 := c.heldAll()
		reopened := c.reopened(held0, held1, hidx)
		held0 = held1
		if len(reopened) == 0 {
			break
		}
		todo = c.plotsOver(reopened)
		c.log(fmt.Sprintf("clean-up: houses drawn again %d -> plots to check again %d", len(reopened), len(todo)))
	}
	return ncut, ndrop, touched, held0
}

// reopened: houses held before and not now, in building order.
func (c *plotCtx) reopened(before, now map[int]bool, hidx map[int]int) []int {
	var bs []int
	for b := range before {
		if !now[b] {
			bs = append(bs, b)
		}
	}
	sort.Ints(bs)
	var out []int
	for _, b := range bs {
		if h, ok := hidx[b]; ok {
			out = append(out, h)
		}
	}
	return out
}

// plotsOver: alive plots whose drawn rectangle meets one of these houses as drawn.
func (c *plotCtx) plotsOver(hs []int) []int {
	set := map[int]bool{}
	for _, h := range hs {
		fp := c.drawnFp('h', h)
		for _, m := range c.plotsNear(fp.Box(), -1) {
			if c.alive[m] && (fp.ConvexArea(c.DR[m]) > 0 || MPolyDist(mp(c.DR[m]), fp.M) == 0) {
				set[m] = true
			}
		}
	}
	out := make([]int, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	sort.Ints(out)
	return out
}

const gatePX, gateMG, gateGM = 0.5, 32.0, 0.15

func fillMPoly(m []bool, n int, g MPoly, x0, z0 float64) {
	win := Box{x0 - 1, z0 - 1, x0 + float64(n)*gatePX + 1, z0 + float64(n)*gatePX + 1}
	for _, p := range g {
		if len(p) == 0 || len(p[0]) < 3 || !p[0].Box().Intersects(win) {
			continue
		}
		r := make([]Pt, len(p[0]))
		for i, q := range p[0] {
			r[i] = Pt{(q.X - x0) / gatePX, (q.Y - z0) / gatePX}
		}
		FillRing(m, n, n, r)
	}
}

func grownM(g MPoly) MPoly { return g.Buffer(gateGM, BufferOpt{Join: JoinMitre, QuadSegs: 1}) }

func (c *plotCtx) gatePass(ks []int, held map[int]bool, streetTree *STRTree) (int, int) {
	byTile := map[[2]int][]int{}
	sort.Ints(ks)
	for _, k := range ks {
		if c.alive[k] {
			P := c.plots[k]
			t := [2]int{int(math.Floor(P.X / T)), int(math.Floor(P.Z / T))}
			byTile[t] = append(byTile[t], k)
		}
	}
	tiles := make([][2]int, 0, len(byTile))
	for t := range byTile {
		tiles = append(tiles, t)
	}
	sort.Slice(tiles, func(a, b int) bool {
		if tiles[a][0] != tiles[b][0] {
			return tiles[a][0] < tiles[b][0]
		}
		return tiles[a][1] < tiles[b][1]
	})
	turned, dropped := 0, 0
	n := int((T + 2*gateMG) / gatePX)
	for _, t := range tiles {
		x0, z0 := float64(t[0])*T-gateMG, float64(t[1])*T-gateMG
		win := Box{x0, z0, x0 + T + 2*gateMG, z0 + T + 2*gateMG}
		st := make([]bool, n*n)
		bl := make([]bool, n*n)
		for _, j := range streetTree.Query(win) {
			fillMPoly(st, n, c.street3[j].M, x0, z0)
		}
		for _, j := range c.othersTree.Query(win) {
			fillMPoly(bl, n, c.grownOf('b', j), x0, z0)
		}
		for _, j := range c.htree.Query(win) {
			if !held[c.hBi[j]] {
				fillMPoly(bl, n, c.grownOf('h', j), x0, z0)
			}
		}
		for _, j := range c.waterTree.Query(win) {
			fillMPoly(bl, n, c.grownOf('w', j), x0, z0)
		}
		for _, m := range c.plotsNear(win, -1) {
			if c.alive[m] {
				fillMPoly(bl, n, grownM(mp(c.DR[m])), x0, z0)
			}
		}
		blk := Dilate8(bl, n, n)
		free := make([]bool, n*n)
		for i := range free {
			free[i] = !blk[i]
		}
		lab, nl := Label4(free, n, n)
		good := make([]bool, nl+1)
		for i := range st {
			if st[i] && !blk[i] {
				good[lab[i]] = true
			}
		}
		for i := 0; i < n; i++ {
			good[lab[i]], good[lab[(n-1)*n+i]], good[lab[i*n]], good[lab[i*n+n-1]] = true, true, true, true
		}
		good[0] = false
		for _, k := range byTile[t] {
			P := c.plots[k]
			a := P.Ang
			u := Pt{math.Cos(a), math.Sin(a)}
			fv := Pt{-math.Sin(a), math.Cos(a)}
			hw, hd := P.W/2, P.D/2
			type side struct{ rot, share, run float64 }
			var sides []side
			for _, sd := range []struct {
				rot   float64
				sgn   float64
				along byte
				half  float64
			}{{0, 1, 'u', hw}, {math.Pi, -1, 'u', hw}, {math.Pi / 2, -1, 'f', hd}, {-math.Pi / 2, 1, 'f', hd}} {
				var ox, oz, tx, tz, ex, ez float64
				if sd.along == 'u' {
					ox, oz, tx, tz, ex, ez = P.X+sd.sgn*fv.X*hd, P.Z+sd.sgn*fv.Y*hd, u.X, u.Y, sd.sgn*fv.X, sd.sgn*fv.Y
				} else {
					ox, oz, tx, tz, ex, ez = P.X+sd.sgn*u.X*hw, P.Z+sd.sgn*u.Y*hw, fv.X, fv.Y, sd.sgn*u.X, sd.sgn*u.Y
				}
				if sd.along == 'f' && !(P.D <= 17*cellM+1e-6 && P.W >= 7*cellM-1e-6) {
					continue
				}
				var hits []bool
				for s := -sd.half + 0.25; s < sd.half; s += gatePX {
					hit := false
					for _, dd := range []float64{1.0, 1.5} {
						ii, jj := int((ox+tx*s+ex*dd-x0)/gatePX), int((oz+tz*s+ez*dd-z0)/gatePX)
						if ii >= 0 && ii < n && jj >= 0 && jj < n && good[lab[jj*n+ii]] {
							hit = true
							break
						}
					}
					hits = append(hits, hit)
				}
				run, bestRun, nh := 0, 0, 0
				for _, h := range hits {
					if h {
						run++
						nh++
					} else {
						run = 0
					}
					bestRun = max(bestRun, run)
				}
				sides = append(sides, side{sd.rot, float64(nh) / float64(max(1, len(hits))), float64(bestRun) * gatePX})
			}
			front := sides[0]
			if front.share >= 0.8 {
				continue
			}
			var pk *side
			for i := range sides {
				if sides[i].share >= 0.8 && (pk == nil || sides[i].share > pk.share) {
					pk = &sides[i]
				}
			}
			if pk == nil && front.run >= 3.0 {
				continue
			}
			if pk == nil {
				for i := range sides {
					if sides[i].run >= 3.0 && (pk == nil || sides[i].run > pk.run) {
						pk = &sides[i]
					}
				}
			}
			if pk == nil {
				c.alive[k] = false
				dropped++
				continue
			}
			na := a + pk.rot
			P.Ang = math.Atan2(math.Sin(na), math.Cos(na))
			if math.Abs(math.Abs(pk.rot)-math.Pi/2) < 1e-6 {
				P.W, P.D = P.D, P.W
			}
			P.Turned = true
			turned++
			c.setDR(k)
		}
	}
	return turned, dropped
}

// overlapping: of two alive plots that overlap, the later one (it gives way).
func (c *plotCtx) overlapping() map[int]bool {
	var ks []int
	for k := range c.plots {
		if c.alive[k] {
			ks = append(ks, k)
		}
	}
	bx := make([]Box, len(ks))
	for i, k := range ks {
		bx[i] = c.DR[k].Box()
	}
	tr := NewSTRTree(bx)
	out := map[int]bool{}
	for a, k := range ks {
		for _, b := range tr.Query(bx[a]) {
			if a >= b || ConvexInterArea(c.DR[k], mp(c.DR[ks[b]])) == 0 {
				continue
			}
			if Intersection(mp(c.DR[k]), mp(c.DR[ks[b]])).Buffer(-0.25, BufferOpt{QuadSegs: 2}).Area() > 0.05 {
				out[ks[b]] = true
			}
		}
	}
	return out
}

func (c *plotCtx) cleanup() *cleanOut {
	NP := len(c.plots)
	for _, P := range c.plots {
		P.W = float64(ncell(P.W, 4, 17)) * cellM
		P.D = float64(ncell(P.D, 7, 33)) * cellM
	}
	c.DR = make([]Ring, NP)
	c.pgrid = map[[2]int][]int{}
	c.alive = make([]bool, NP)
	c.eroded = map[[2]int]*Shape{}
	c.grownC = map[[2]int]MPoly{}
	for k, P := range c.plots {
		c.DR[k] = rectOf(P)
		c.alive[k] = true
		for _, cell := range cells32(c.DR[k].Box()) {
			c.pgrid[cell] = append(c.pgrid[cell], k)
		}
	}
	hidx := map[int]int{}
	for h := 0; h < c.nH; h++ {
		hidx[c.hBi[h]] = h
	}
	c.bidOf = map[int]int{}
	for k, P := range c.plots {
		h, ok := hidx[P.Bid]
		if !ok {
			h = -1
		}
		if _, e := c.bidOf[h]; !e {
			c.bidOf[h] = k
		}
	}
	sb := make([]Box, len(c.street3))
	for i, s := range c.street3 {
		sb[i] = s.B
	}
	streetTree := NewSTRTree(sb)
	all := make([]int, NP)
	for k := range all {
		all[k] = k
	}
	ncut, ndrop1, _, heldset := c.clean(all, hidx)
	c.settled = true
	c.log(fmt.Sprintf("clean-up: plots cut back %d | dropped %d", ncut, ndrop1))
	nturn, ngdrop := c.gatePass(append([]int(nil), all...), heldset, streetTree)
	c.log(fmt.Sprintf("gates: plots turned to another side %d | dropped (no way in) %d", nturn, ngdrop))
	changed := map[int]bool{}
	for k := range c.plots {
		if !c.alive[k] {
			changed[k] = true
		}
	}
	for rnd := 0; rnd < 6; rnd++ {
		heldBefore := heldset
		heldset = c.heldAll()
		reopened := c.reopened(heldBefore, heldset, hidx)
		todo := map[int]bool{}
		for _, m := range c.plotsOver(reopened) {
			todo[m] = true
		}
		for m := range c.overlapping() {
			todo[m] = true
		}
		dead0 := map[int]bool{}
		for k := range c.plots {
			if !c.alive[k] {
				dead0[k] = true
			}
		}
		if len(todo) > 0 {
			tl := make([]int, 0, len(todo))
			for k := range todo {
				tl = append(tl, k)
			}
			sort.Ints(tl)
			var touched2 map[int]bool
			_, _, touched2, heldset = c.clean(tl, hidx)
			for k := range touched2 {
				changed[k] = true
			}
			for k := range todo {
				changed[k] = true
			}
		}
		for k := range c.plots {
			if !c.alive[k] && !dead0[k] {
				changed[k] = true
			}
		}
		if len(changed) == 0 {
			break
		}
		near := map[int]bool{}
		for k := range changed {
			for _, m := range c.plotsNear(c.DR[k].Box().Grow(40), -1) {
				if c.alive[m] {
					near[m] = true
				}
			}
		}
		nl := make([]int, 0, len(near))
		for k := range near {
			nl = append(nl, k)
		}
		nturn2, ngdrop2 := c.gatePass(nl, heldset, streetTree)
		c.log(fmt.Sprintf("settle round %d: re-cleaned %d | houses drawn again %d | gates checked %d turned %d dropped %d", rnd+1, len(todo), len(reopened), len(near), nturn2, ngdrop2))
		changed = map[int]bool{}
		for k := range near {
			if !c.alive[k] {
				changed[k] = true
			}
		}
		if len(todo) == 0 && ngdrop2 == 0 {
			break
		}
	}
	heldset = c.heldAll()
	// neighbour flags of plots made or changed here and in pass 3: a side counts as shared when another plot touches it
	var ks []int
	for k := range c.plots {
		if c.alive[k] {
			ks = append(ks, k)
		}
	}
	rs := make([]Ring, len(ks))
	bx := make([]Box, len(ks))
	for i, k := range ks {
		rs[i] = c.DR[k]
		bx[i] = rs[i].Box()
	}
	tr := NewSTRTree(bx)
	for _, k := range ks {
		P := c.plots[k]
		P.Poly = c.DR[k]
		if P.Cut {
			P.Y = c.ground(P.X, P.Z)
		}
		if P.Pass != 3 && !P.Grown && !P.Cut && !P.Turned {
			continue
		}
		fl := P.Flags
		if P.Cut || P.Turned {
			fl &^= 7
		}
		ux, uz := math.Cos(P.Ang), math.Sin(P.Ang)
		fx, fz := -math.Sin(P.Ang), math.Cos(P.Ang)
		for _, e := range []struct {
			bit    int
			dx, dz float64
		}{{1, -ux, -uz}, {2, ux, uz}, {4, -fx, -fz}} {
			ext := P.D / 2
			if e.bit != 4 {
				ext = P.W / 2
			}
			pr := Pt{P.X + e.dx*(ext+0.8), P.Z + e.dz*(ext+0.8)}
			for _, j := range tr.Query(Box{pr.X, pr.Y, pr.X, pr.Y}) {
				if ks[j] != k && mp(rs[j]).Contains(pr) {
					fl |= e.bit
					break
				}
			}
		}
		P.Flags = fl
	}
	c.log(fmt.Sprintf("clean-up: plots kept %d of %d", len(ks), NP))
	return &cleanOut{alive: c.alive, held: heldset}
}
