package worldgen

import (
	"encoding/json"
	"fmt"
	"math"
	"math/big"
	"os"
	"path/filepath"
	"sort"
	"strconv"
)

// Stages 6-9 — buildings (tools/world/s8_buildings.py). Every classified footprint gets an oriented rectangle, the side
// that faces the street, and a footprint mask on the 1.5 m construction grid; the house plots of stage 7 are passed on.
//
// Tile records (s8_buildings_tiles):
//
//	b   buildings on the construction grid: [x_dm, z_dm, y_cm, angle_mrad, nx, nz, levels, seed, flags, kind, struct, runs,
//	    landmark?, info?]: (x, z) = centre of the cell grid; angle = direction of the grid's +x axis; its +z (the street
//	    side) looks toward (-sin a, cos a); nx * nz cells of 1.5 m; runs = footprint mask, row by row (i fastest), as
//	    alternating run lengths starting with 'outside'; flags: 1 shops on the ground floor; kind / struct index
//	    meta.json "kinds" / "structs"; landmark key or 0; info: indices into the tile's string table bs (bs[0] = ''):
//	    [name, tag, brand, cuisine, sub, poiTag, poiName, poiChain, "i,j", ...] (trailing zeros dropped)
//	bi  the buildings' stable ids, same order
//	hp  house plots: [arch, x_dm, z_dm, y_cm, ang_mrad, W_dm, D_dm, seed, flags, verge_dm]
//	hi  the plots' stable ids ("h" + the house's id)
//	bs  the tile's string table
//
// Skipped: buildings listed in metro_exclude.json (stage 9) and their plots, buildings standing in the open cut of a road
// tunnel ramp (stage 3b road cuts; a building only partly over one loses the cells over it) and houses in a canal.
// Also the pads (footprint, ground height) the terrain bake levels, and building_stats.json.

const s8Cell = 1.5

var (
	s8KindNames   = []string{"HOUSE", "APT", "GROCERY", "FOOD", "MED", "POLICE", "HARDWARE", "INDUSTRIAL", "SCHOOL", "OFFICE", "RETAIL", "FUEL", "RELIGIOUS", "HOTEL", "FIRE", "CULTURE", "SHED", "TRANSPORT", "CANOPY", "CONSTRUCTION", "MALL", "GUNSHOP"}
	s8StructNames = []string{"HOUSE", "BLOCK", "PUBLIC", "INDUSTRIAL", "SMALL", "CANOPY", "CONSTRUCTION"}
	// metres a bigger road may be farther than the nearest street and still be the front of a chain's shop
	s8Big = map[int]float64{0: 45, 1: 35, 2: 25, 3: 12}
)

// BuildingsIn: what stage 8 reads.
type BuildingsIn struct {
	C       *Classified
	Roads   *Roads
	Plots   *PlotsOut       // stage 7
	Arch    []string        // the plot archetype names (nil: Arch of stage 7)
	Water   *Water          // stage 2
	Cuts    *RoadCuts       // stage 3b (nil: none)
	Exclude map[string]bool // map building ids standing in the metro (metro_exclude.json), as strings
	Ground  func(x, z float64) float64
	Log     func(...any)
}

// BuildingsOut: the stage's results.
type BuildingsOut struct {
	Tiles *StageTiles // s8_buildings_tiles
	Pads  []Pad       // footprints and plots with the height the bake levels them to, in order
	Stats OD          // building_stats.json
}

// s8Counter: a counter that keeps its keys in the order they were first counted (as a Python Counter).
type s8Counter struct {
	keys []string
	n    map[string]int
}

func (c *s8Counter) inc(k string) {
	if c.n == nil {
		c.n = map[string]int{}
	}
	if _, ok := c.n[k]; !ok {
		c.keys = append(c.keys, k)
	}
	c.n[k]++
}
func (c *s8Counter) od() OD {
	o := OD{}
	for _, k := range c.keys {
		o = append(o, ODKV{k, c.n[k]})
	}
	return o
}

// ReadMetroExclude: the building ids of world/build/metro_exclude.json (stage 9) as strings; a missing file gives none.
func ReadMetroExclude(path string) (map[string]bool, error) {
	b, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return map[string]bool{}, nil
	} else if err != nil {
		return nil, err
	}
	var f struct {
		Exclude []json.RawMessage `json:"exclude"`
	}
	if err := json.Unmarshal(b, &f); err != nil {
		return nil, err
	}
	ex := map[string]bool{}
	for _, r := range f.Exclude {
		var s string
		if json.Unmarshal(r, &s) == nil {
			ex[s] = true
		} else {
			ex[string(r)] = true
		}
	}
	return ex, nil
}

// ---------------------------------------------------------------------------------------------------- oriented rectangle
// s8Hull: GEOS ConvexHull: the hull's corners clockwise from the lowest (then leftmost) point, closed; collinear points
// left out. Fewer than three distinct points: the points as given.
func s8Hull(in []Pt) []Pt {
	seen := map[Pt]bool{}
	var pts []Pt
	for _, p := range in {
		if !seen[p] {
			seen[p] = true
			pts = append(pts, p)
		}
	}
	if len(pts) < 3 {
		return pts
	}
	for i := 1; i < len(pts); i++ {
		if pts[i].Y < pts[0].Y || (pts[i].Y == pts[0].Y && pts[i].X < pts[0].X) {
			pts[0], pts[i] = pts[i], pts[0]
		}
	}
	o := pts[0]
	polar := func(p, q Pt) int {
		switch s58Orient(o, p, q) {
		case 1:
			return 1
		case -1:
			return -1
		}
		switch {
		case p.Y > q.Y:
			return 1
		case p.Y < q.Y:
			return -1
		case p.X > q.X:
			return 1
		case p.X < q.X:
			return -1
		}
		return 0
	}
	rest := pts[1:]
	sort.SliceStable(rest, func(i, j int) bool { return polar(rest[i], rest[j]) == -1 })
	st := []Pt{pts[0], pts[1], pts[2]}
	for i := 3; i < len(pts); i++ {
		p := st[len(st)-1]
		st = st[:len(st)-1]
		for len(st) > 0 && s58Orient(st[len(st)-1], p, pts[i]) > 0 {
			p = st[len(st)-1]
			st = st[:len(st)-1]
		}
		st = append(st, p, pts[i])
	}
	st = append(st, pts[0])
	// clean: no repeats, no point between its neighbours
	between := func(a, b, c Pt) bool {
		if s58Orient(a, b, c) != 0 {
			return false
		}
		if a.X != c.X {
			if (a.X <= b.X && b.X <= c.X) || (c.X <= b.X && b.X <= a.X) {
				return true
			}
		}
		if a.Y != c.Y {
			if (a.Y <= b.Y && b.Y <= c.Y) || (c.Y <= b.Y && b.Y <= a.Y) {
				return true
			}
		}
		return false
	}
	var out []Pt
	var prev *Pt
	for i := 0; i+1 < len(st); i++ {
		cur, next := st[i], st[i+1]
		if cur == next {
			continue
		}
		if prev != nil && between(*prev, cur, next) {
			continue
		}
		out = append(out, cur)
		prev = &out[len(out)-1]
	}
	return append(out, st[len(st)-1])
}

// s8LineIntersection: GEOS Intersection::intersection of two lines (CGAlgorithmsDD: in double-double precision, rounded
// once at the end; done here with exact products and a long division).
func s8LineIntersection(p1, p2, q1, q2 Pt) Pt {
	const prec = 320
	f := func(v float64) *big.Float { return new(big.Float).SetPrec(prec).SetFloat64(v) }
	sub := func(a, b *big.Float) *big.Float { return new(big.Float).SetPrec(prec).Sub(a, b) }
	mul := func(a, b *big.Float) *big.Float { return new(big.Float).SetPrec(prec).Mul(a, b) }
	add := func(a, b *big.Float) *big.Float { return new(big.Float).SetPrec(prec).Add(a, b) }
	q1x, q1y, q2x, q2y := f(q1.X), f(q1.Y), f(q2.X), f(q2.Y)
	p1x, p1y, p2x, p2y := f(p1.X), f(p1.Y), f(p2.X), f(p2.Y)
	qdy, qdx := sub(q2y, q1y), sub(q2x, q1x)
	pdy, pdx := sub(p2y, p1y), sub(p2x, p1x)
	denom := sub(mul(qdy, pdx), mul(qdx, pdy))
	if denom.Sign() == 0 {
		return Pt{math.NaN(), math.NaN()}
	}
	numx := sub(mul(qdx, sub(p1y, q1y)), mul(qdy, sub(p1x, q1x)))
	numy := sub(mul(pdx, sub(p1y, q1y)), mul(pdy, sub(p1x, q1x)))
	fp := new(big.Float).SetPrec(prec).Quo(numx, denom)
	fq := new(big.Float).SetPrec(prec).Quo(numy, denom)
	x, _ := add(p1x, mul(pdx, fp)).Float64()
	y, _ := add(q1y, mul(qdy, fq)).Float64()
	return Pt{x, y}
}

// s8StdLine: two points on the line a x + b y = c (GEOS Rectangle::createLineForStandardEquation).
func s8StdLine(a, b, c float64) (Pt, Pt) {
	if math.Abs(b) > math.Abs(a) {
		return Pt{0, c / b}, Pt{1, c/b - a/b}
	}
	return Pt{c / a, 0}, Pt{c/a - b/a, 1}
}

func s8PerpDist(a, b, p Pt) float64 {
	if a == b {
		return s58Dist(a, p)
	}
	len2 := float64((b.X-a.X)*(b.X-a.X)) + float64((b.Y-a.Y)*(b.Y-a.Y))
	s := (float64((a.Y-p.Y)*(b.X-a.X)) - float64((a.X-p.X)*(b.Y-a.Y))) / len2
	return math.Abs(s) * math.Sqrt(len2)
}

// s8MinRect: shapely minimum_rotated_rectangle of a polygon (GEOS MinimumAreaRectangle on the convex hull, rotating
// calipers): the corners in GEOS's order (base-right, base-left, opposite-left, opposite-right; clockwise).
func s8MinRect(r Ring) []Pt {
	h := s8Hull(r)
	if len(h) < 4 { // a line or a point: the diagonal of the extent
		b := PtsBox(r)
		return []Pt{{b.X0, b.Y0}, {b.X1, b.Y1}, {b.X1, b.Y1}, {b.X0, b.Y0}}
	}
	n := len(h) // closed
	next := func(i int) int {
		i++
		if i >= n-1 {
			i = 0
		}
		return i
	}
	oriented := func(a, b, p Pt, orient int) float64 {
		var d float64
		if a == b {
			d = s58Dist(a, p)
		} else {
			d = s8PerpDist(a, b, p)
			if s58Orient(a, b, p) < 0 {
				d = -d
			}
		}
		if orient == 0 {
			return math.Abs(d)
		}
		return d
	}
	further := func(d1, d2 float64, orient int) bool {
		switch orient {
		case 0:
			return math.Abs(d1) >= math.Abs(d2)
		case 1:
			return d1 >= d2
		}
		return d1 <= d2
	}
	furthest := func(a, b Pt, start, orient int) int {
		maxD := oriented(a, b, h[start], orient)
		nextD := maxD
		maxI, nextI := start, start
		for further(nextD, maxD, orient) {
			maxD, maxI = nextD, nextI
			nextI = next(maxI)
			if nextI == start {
				break
			}
			nextD = oriented(a, b, h[nextI], orient)
		}
		return maxI
	}
	minArea := math.MaxFloat64
	bi, di, li, ri := -1, -1, -1, -1
	diam, left, right := 1, 1, -1
	for i := 0; i < n-1; i++ {
		a, b := h[i], h[i+1]
		diam = furthest(a, b, diam, 0)
		dp := h[diam]
		// diamBasePt = segBase.project(diamPt)
		var base Pt
		if dp == a || dp == b {
			base = dp
		} else {
			f := s58ProjFactor(a, b, dp)
			base = Pt{a.X + f*(b.X-a.X), a.Y + f*(b.Y-a.Y)}
		}
		left = furthest(base, dp, left, 1)
		if i == 0 {
			right = diam
		}
		right = furthest(base, dp, right, -1)
		w := s8PerpDistSeg(base, dp, h[left]) + s8PerpDistSeg(base, dp, h[right])
		area := s58Dist(base, dp) * w
		if area < minArea {
			minArea, bi, di, li, ri = area, i, diam, left, right
		}
	}
	baseR, baseL, opp, leftP, rightP := h[bi], h[bi+1], h[di], h[li], h[ri]
	dx, dy := baseL.X-baseR.X, baseL.Y-baseR.Y
	lineC := func(a, b float64, p Pt) float64 { return float64(a*p.Y) - float64(b*p.X) }
	baseC, oppC := lineC(dx, dy, baseR), lineC(dx, dy, opp)
	leftC, rightC := lineC(-dy, dx, leftP), lineC(-dy, dx, rightP)
	b0, b1 := s8StdLine(-dy, dx, baseC)
	o0, o1 := s8StdLine(-dy, dx, oppC)
	l0, l1 := s8StdLine(-dx, -dy, leftC)
	r0, r1 := s8StdLine(-dx, -dy, rightC)
	pick := func(same bool, p Pt, a0, a1, c0, c1 Pt) Pt {
		if same {
			return p
		}
		return s8LineIntersection(a0, a1, c0, c1)
	}
	p0 := pick(rightP == baseR, baseR, b0, b1, r0, r1)
	p1 := pick(leftP == baseL, baseL, b0, b1, l0, l1)
	p2 := pick(leftP == opp, opp, o0, o1, l0, l1)
	p3 := pick(rightP == opp, opp, o0, o1, r0, r1)
	return []Pt{p0, p1, p2, p3}
}

// s8PerpDistSeg: GEOS LineSegment::distancePerpendicular.
func s8PerpDistSeg(a, b, p Pt) float64 {
	if a == b {
		return s58Dist(a, p)
	}
	return s8PerpDist(a, b, p)
}

// s8Obb: obb() of the Python stage: centre, long side, short side and the long side's direction.
func s8Obb(p Poly) (cx, cz, L, D, ang float64) {
	m := s8MinRect(p[0])
	e1 := Pt{m[1].X - m[0].X, m[1].Y - m[0].Y}
	e2 := Pt{m[2].X - m[1].X, m[2].Y - m[1].Y}
	l1, l2 := s5PyHypot(e1.X, e1.Y), s5PyHypot(e2.X, e2.Y)
	cx, cz = (m[0].X+m[2].X)/2, (m[0].Y+m[2].Y)/2
	if l1 >= l2 {
		return cx, cz, l1, l2, math.Atan2(e1.Y, e1.X)
	}
	return cx, cz, l2, l1, math.Atan2(e2.Y, e2.X)
}

// ---------------------------------------------------------------------------------------------------- the stage
func s8Strs(b *Bldg) [5]string { return [5]string{b.Name, b.Tag, b.Brand, b.Cuisine, b.Sub} }

// Buildings: stage 8.
func (w *World) Buildings(inp *BuildingsIn) *BuildingsOut {
	log := inp.Log
	if log == nil {
		log = w.Log
	}
	C := inp.C
	tileset := map[[2]int]bool{}
	for _, t := range w.Tiles {
		tileset[[2]int{t[0], t[1]}] = true
	}
	ground := inp.Ground
	if ground == nil {
		ground = w.Ground
	}
	arch := inp.Arch
	if arch == nil {
		arch = Arch
	}
	ex := inp.Exclude
	if ex == nil {
		ex = map[string]bool{}
	}
	// roads, for facing
	var roadLines, yardLines []Line
	var roadCls []int
	for _, wy := range inp.Roads.Ways {
		if wy.Bridge {
			continue
		}
		if inK(wy.Cls, 0, 1, 2, 3, 4, 13) {
			roadLines = append(roadLines, Line(wy.D))
			roadCls = append(roadCls, wy.Cls)
		} else if inK(wy.Cls, 5, 11) {
			yardLines = append(yardLines, Line(wy.D))
		}
	}
	linesTree := func(ls []Line) *STRTree {
		b := make([]Box, len(ls))
		for i, l := range ls {
			b[i] = PtsBox(l)
		}
		return NewSTRTree(b)
	}
	rtree, ytree := linesTree(roadLines), linesTree(yardLines)
	// open cuts of road tunnel ramps
	var cuts []MPoly
	if inp.Cuts != nil {
		cuts = inp.Cuts.Trench
	}
	cb := make([]Box, len(cuts))
	for i, c := range cuts {
		cb[i] = c.Box()
	}
	ctree := NewSTRTree(cb)
	// water: buildings and plots mostly in water are dropped (the game's canals sometimes run metres off the mapped ones)
	var water, water3 []MPoly
	for _, wb := range inp.Water.Water {
		if in(wb.Kind, "flow", "lake", "pond", "basin") {
			g := wb.Poly()
			water = append(water, g)
			water3 = append(water3, g.Buffer(3.0, BufferOpt{}))
		}
	}
	wbx, w3bx := make([]Box, len(water)), make([]Box, len(water3))
	for i := range water {
		wbx[i], w3bx[i] = water[i].Box(), water3[i].Box()
	}
	wtree, w3tree := NewSTRTree(wbx), NewSTRTree(w3bx)
	wsh, w3sh := make([]*Shape, len(water)), make([]*Shape, len(water3))
	for i := range water {
		wsh[i], w3sh[i] = NewShape(water[i]), NewShape(water3[i])
	}
	share := func(tr *STRTree, gs []*Shape, p Poly) float64 {
		a := 0.0
		for _, j := range tr.Query(p.Box()) {
			a += gs[j].InterArea(MPoly{p})
		}
		return a
	}
	wet := func(p Poly) float64 {
		if len(water) == 0 || len(p) == 0 {
			return 0
		}
		pa := p.Area()
		if pa <= 0 {
			return 0
		}
		return share(wtree, wsh, p) / pa
	}
	// a house in a canal: 5 % of its footprint in the water, or a fifth of it within 3 m of the water (on the bank cut the
	// bake digs round every canal) would stand over the canal on columns: it is left out
	inCanal := func(p Poly) bool {
		if len(water) == 0 || len(p) == 0 || p.Area() <= 0 {
			return false
		}
		if wet(p) >= 0.05 {
			return true
		}
		return share(w3tree, w3sh, p)/p.Area() >= 0.2
	}

	type tile struct {
		b, bi, hp, hi []any
		bs            []any
		sidx          map[string]int
	}
	tiles := map[[2]int]*tile{}
	var order [][2]int
	get := func(k [2]int) *tile {
		t := tiles[k]
		if t == nil {
			t = &tile{bs: []any{""}, sidx: map[string]int{}}
			tiles[k] = t
			order = append(order, k)
		}
		return t
	}
	S := func(k [2]int, v string) int {
		if v == "" {
			return 0
		}
		t := get(k)
		i, ok := t.sidx[v]
		if !ok {
			i = len(t.bs)
			t.sidx[v] = i
			t.bs = append(t.bs, v)
		}
		return i
	}
	var pads []Pad
	stats := &s8Counter{}
	// Mapped buildings that overlap (2026-12-16): the map often has a building drawn again inside another (a part, the
	// relation and its outer way, two imports of one block). When more than half of the smaller one lies in the larger,
	// the smaller is left out; otherwise the smaller one's grid gives up the cells over the larger, and either one's
	// cells that only the 0.35 m growth put over its neighbour are cleared, so no two buildings stand in each other.
	var cand []int
	for bi, b := range C.B {
		if !inp.Plots.Handled[bi] && !ex[fmt.Sprint(b.ID())] {
			cand = append(cand, bi)
		}
	}
	candAt := make(map[int]int, len(cand))
	obox, oarea := make([]Box, len(cand)), make([]float64, len(cand))
	for i, bi := range cand {
		candAt[bi], obox[i], oarea[i] = i, C.B[bi].P.Box(), C.B[bi].P.Area()
	}
	otree := NewSTRTree(obox)
	larger := func(i, j int) bool { // is candidate i the larger of the two (ties: the earlier map object)
		if oarea[i] != oarea[j] {
			return oarea[i] > oarea[j]
		}
		return cand[i] < cand[j]
	}
	dropped := map[int]bool{}
	for i := range cand {
		for _, j := range otree.Query(obox[i]) {
			if j <= i {
				continue
			}
			I := InterArea(MPoly{C.B[cand[i]].P}, MPoly{C.B[cand[j]].P})
			if I <= 0 {
				continue
			}
			sm := j
			if larger(j, i) {
				sm = i
			}
			if I > 0.5*oarea[sm] {
				dropped[cand[sm]] = true
				// a landmark drawn inside a larger building (the Hilton tower on its podium): the larger one carries its key
				lg := i + j - sm
				if s, l := C.B[cand[sm]], C.B[cand[lg]]; s.LM != "" && l.LM == "" {
					l.LM = s.LM
				}
			}
		}
	}
	for bi, b := range C.B {
		if inp.Plots.Handled[bi] {
			continue
		}
		if ex[fmt.Sprint(b.ID())] {
			stats.inc("skip_metro")
			continue
		}
		if dropped[bi] {
			stats.inc("skip_overlap")
			continue
		}
		poly := b.P
		pa := poly.Area()
		cutHit := false
		for _, j := range ctree.Query(poly.Box()) {
			if InterArea(cuts[j], MPoly{poly}) > 0.3*pa {
				cutHit = true
				break
			}
		}
		if cutHit {
			stats.inc("skip_roadcut")
			continue
		}
		if inCanal(poly) {
			stats.inc("skip_water")
			continue
		}
		c := MPoly{poly}.InteriorPoint()
		k := [2]int{int(math.Floor(c.X / T)), int(math.Floor(c.Y / T))}
		if !tileset[k] {
			continue
		}
		y := ground(c.X, c.Y)
		seed := int(H32(b.ID(), s58Round(c.X), s58Round(c.Y)) & 0x7fffffff)
		cx, cz, L, D, ang := s8Obb(poly)
		pads = append(pads, Pad{P: poly, Y: y})
		// facing: the front (+z of the grid) looks at the nearest street
		nx, nz := -math.Sin(ang), math.Cos(ang)
		P := Pt{cx, cz}
		type near struct {
			d    float64
			q    Pt
			road bool
		}
		var best *near
		for _, src := range []struct {
			tr    *STRTree
			ls    []Line
			bonus float64
		}{{rtree, roadLines, 0}, {ytree, yardLines, 12}} {
			i, _ := src.tr.NearestPt(P, func(i int) float64 { return s58LineDist(src.ls[i], P) }, -1)
			if i >= 0 {
				q := s58Closest(src.ls[i], P)
				dd := s58Dist(P, q) + src.bonus
				if best == nil || dd < best.d {
					best = &near{dd, q, src.bonus == 0}
				}
			}
		}
		if b.CH { // a chain is a tenant: its shopfront looks at the biggest road near it (owner, 2026-12-02)
			r := D/2 + 60
			bi, bd := -1, math.Inf(1)
			for _, i := range rtree.Query(Box{P.X - r, P.Y - r, P.X + r, P.Y + r}) {
				if d := s58LineDist(roadLines[i], P) - s8Big[roadCls[i]]; d < bd {
					bi, bd = i, d
				}
			}
			if bi >= 0 {
				q := s58Closest(roadLines[bi], P)
				best = &near{s58Dist(P, q), q, true}
			}
		}
		shop := 0
		if best != nil && best.d < 90 {
			if (best.q.X-cx)*nx+(best.q.Y-cz)*nz < 0 {
				ang += math.Pi
			}
			if best.road && best.d-D/2 < 25 && b.S == SBlock && (seed>>8)%100 < 75 {
				shop = 1
			}
		} else if seed&1 == 1 {
			ang += math.Pi
		}
		if b.TN { // a block with a shop, cafe, pharmacy or bank mapped in it has shop units
			shop = 1
		}
		ang = math.Atan2(math.Sin(ang), math.Cos(ang))
		// rasterise the footprint into 1.5 m cells in the building's own frame
		gx, gz := max(1, s58Round(L/s8Cell)), max(1, s58Round(D/s8Cell))
		if gx*gz > 40000 {
			gx, gz = min(gx, 200), min(gz, 200)
		}
		ca, sa := math.Cos(ang), math.Sin(ang)
		inside := make([]bool, gx*gz)
		wpt := make([]Pt, gx*gz)
		grown := s5PolyBuf(poly, 0.35)
		for j := 0; j < gz; j++ {
			for i := 0; i < gx; i++ {
				lx := (float64(i)+0.5)*s8Cell - float64(gx)*s8Cell/2
				lz := (float64(j)+0.5)*s8Cell - float64(gz)*s8Cell/2
				q := Pt{cx + lx*ca - lz*sa, cz + lx*sa + lz*ca}
				wpt[j*gx+i] = q
				inside[j*gx+i] = grown.hit(q)
			}
		}
		if me, ok := candAt[bi]; ok {
			carved := false
			for _, j := range otree.Query(obox[me].Grow(1)) {
				if j == me || dropped[cand[j]] {
					continue
				}
				other, big := C.B[cand[j]].P, larger(j, me)
				for c, q := range wpt {
					if inside[c] && other.Contains(q) && (big || !poly.Contains(q)) {
						inside[c], carved = false, true
					}
				}
			}
			if carved {
				anyIn := false
				for _, v := range inside {
					anyIn = anyIn || v
				}
				if !anyIn {
					stats.inc("skip_overlap")
					pads = pads[:len(pads)-1]
					continue
				}
				stats.inc("carved_overlap")
			}
		}
		// the part over an open cut (trench, its walls and half a cell) is left out: a floor or a wall would hang across
		// the ramp
		var cut MPoly
		for _, j := range ctree.Query(poly.Box().Grow(1.2)) {
			if MPolyDist(cuts[j], MPoly{poly}) <= 1.2 {
				cut = append(cut, cuts[j]...)
			}
		}
		if len(cut) > 0 {
			anyIn := false
			for i, q := range wpt {
				if inside[i] && cut.DistPt(q) < 1.15 {
					inside[i] = false
				}
				anyIn = anyIn || inside[i]
			}
			if !anyIn {
				stats.inc("skip_roadcut")
				pads = pads[:len(pads)-1]
				continue
			}
			stats.inc("notched_roadcut") // (its pad stays: the bake carves the cut after the pads)
		}
		anyIn := false
		for _, v := range inside {
			anyIn = anyIn || v
		}
		if !anyIn {
			inside[(gz/2)*gx+gx/2] = true
		}
		runs := []int{}
		cur, n := false, 0
		for _, v := range inside {
			if v != cur {
				runs = append(runs, n)
				cur, n = v, 0
			}
			n++
		}
		runs = append(runs, n)
		rec := []any{s58Round((cx - float64(k[0])*T) * 10), s58Round((cz - float64(k[1])*T) * 10), s58Round(y * 100), s58Round(ang * 1000),
			gx, gz, b.L, seed, shop, b.K, b.S, runs}
		var info []int
		for _, s := range s8Strs(b) {
			info = append(info, S(k, s))
		}
		if (shop == 1 && b.S == SBlock) || b.K == KMall {
			// places mapped in the building: tag, name, chain, and the cell "i,j" of the building's grid they stand in
			for _, p := range b.PP {
				lx := (p.X-cx)*ca + (p.Z-cz)*sa
				lz := -(p.X-cx)*sa + (p.Z-cz)*ca
				cell := strconv.Itoa(int(math.Floor((lx+float64(gx)*s8Cell/2)/s8Cell))) + "," +
					strconv.Itoa(int(math.Floor((lz+float64(gz)*s8Cell/2)/s8Cell)))
				info = append(info, S(k, p.Tag), S(k, p.Name), S(k, p.Chain), S(k, cell))
			}
		}
		for len(info) > 0 && info[len(info)-1] == 0 {
			info = info[:len(info)-1]
		}
		if b.LM != "" || len(info) > 0 {
			if b.LM != "" {
				rec = append(rec, b.LM)
			} else {
				rec = append(rec, 0)
			}
		}
		if len(info) > 0 {
			rec = append(rec, info)
			stats.inc("tagged")
		}
		if b.Sub != "" {
			stats.inc("sub_" + b.Sub)
		}
		t := get(k)
		t.b = append(t.b, rec)
		t.bi = append(t.bi, b.SID)
		stats.inc("grid")
		stats.inc("struct_" + s8StructNames[b.S])
	}
	// house plots from stage 7, plus a level pad each
	for _, p := range inp.Plots.Plots {
		k := [2]int{int(math.Floor(p.X / T)), int(math.Floor(p.Z / T))}
		if !tileset[k] {
			continue
		}
		hasB := p.Bid >= 0 && p.Bid < len(C.B)
		if hasB && ex[fmt.Sprint(C.B[p.Bid].ID())] {
			stats.inc("skip_metro_plot")
			continue
		}
		var pp Poly
		if len(p.Poly) > 0 {
			pp = Poly{p.Poly}
		}
		if wet(pp) > 0.3 || (hasB && inCanal(C.B[p.Bid].P)) { // (its house in a canal)
			stats.inc("skip_water_plot")
			continue
		}
		t := get(k)
		t.hp = append(t.hp, []int{p.Arch, s58Round((p.X - float64(k[0])*T) * 10), s58Round((p.Z - float64(k[1])*T) * 10), s58Round(p.Y * 100),
			s58Round(p.Ang * 1000), s58Round(p.W * 10), s58Round(p.D * 10), int(p.Seed), p.Flags, s58Round(p.Verge * 10)})
		t.hi = append(t.hi, "h"+C.B[p.Bid].SID)
		if pp != nil {
			pads = append(pads, Pad{P: pp, Y: p.Y})
		}
		stats.inc("plot")
	}
	st := &StageTiles{Recs: map[[2]int]*TileDoc{}}
	for _, k := range order {
		t := tiles[k]
		doc := &TileDoc{}
		for _, kv := range []struct {
			k string
			v []any
		}{{"b", t.b}, {"bi", t.bi}, {"hp", t.hp}, {"hi", t.hi}, {"bs", t.bs}} {
			if len(kv.v) == 0 || (kv.k == "bs" && len(kv.v) < 2) {
				continue
			}
			doc.Set(kv.k, PyJSON(kv.v, false, -1))
		}
		if len(doc.Keys) == 0 {
			continue
		}
		st.Tiles = append(st.Tiles, k)
		st.Recs[k] = doc
	}
	stOD := stats.od()
	log("buildings " + string(PyJSON(stOD, false, 0)))
	archs := make([]any, len(arch))
	for i, a := range arch {
		archs[i] = a
	}
	kinds, structs := make([]any, len(s8KindNames)), make([]any, len(s8StructNames))
	for i, s := range s8KindNames {
		kinds[i] = s
	}
	for i, s := range s8StructNames {
		structs[i] = s
	}
	out := &BuildingsOut{Tiles: st, Pads: pads,
		Stats: OD{{"kinds", kinds}, {"structs", structs}, {"archetypes", archs}, {"stats", stOD}, {"by_family", OD{}}}}
	return out
}

// WriteBuildings: world/build/s8_buildings_tiles.json.gz, pads.json.gz (neutral forms of the Python pickles) and
// building_stats.json (as Python writes it).
func (w *World) WriteBuildings(o *BuildingsOut) error {
	if err := s58WriteStageTiles(filepath.Join(w.Build, "s8_buildings_tiles.json.gz"), o.Tiles); err != nil {
		return err
	}
	p := make([][2]any, len(o.Pads))
	for i, pd := range o.Pads {
		p[i] = [2]any{GPoly(pd.P), pd.Y}
	}
	if err := WriteJSON(filepath.Join(w.Build, "pads.json.gz"), p); err != nil {
		return err
	}
	return WritePyJSON(filepath.Join(w.Build, "building_stats.json"), o.Stats, true, 1)
}
