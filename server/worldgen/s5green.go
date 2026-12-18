package worldgen

import (
	"fmt"
	"math"
	"path/filepath"
	"sort"
)

// Stage 5 — ground cover, paved areas, trees and street furniture (tools/world/s5_green.py).
//
// Tile records (s5_street_tiles):
//
//	pa  parking and other asphalt areas, pp  plazas and pedestrian areas (pavers): polygons like the street surfaces, cut
//	    into <= 16 m pieces
//	t   trees:     [category, x_dm, z_dm, seed 0..255] * n (flat)   categories: 0 big plane, 1 plane, 2 courtyard tree,
//	    3 poplar, 4 pine, 5 thuja, 6 young street tree, 7 fruit tree, 8 shrub
//	f   furniture: [type, x_dm, z_dm, yaw_mrad] * n (flat)          yaw = direction the object faces (its +z), toward the
//	    carriageway; types: 0 kerb lamp, 1 median double lamp, 2 utility pole with lamp, 3 old bus shelter, 4 new bus
//	    shelter, 5 bus sign, 6 traffic signal, 7 bench, 8 litter bin, 9 lantern cluster
//
// Also the mapped ground cover polygons with their cover class for the terrain bake (areas: parks, woods, fields, pitches,
// sand, paved areas). Every random choice is keyed by the map object it belongs to (its own generator, numpy's PCG64 with
// the same seed as the Python build), so a map patch only re-rolls what it touches.

// Cover classes of the terrain bake.
const (
	coverGrass = 1
	coverWood  = 2
	coverField = 3
	coverPaved = 7
	coverPitch = 8
	coverSand  = 10
)

// GreenIn: what stage 5 reads.
type GreenIn struct {
	Map   *Map        // map data with the patches applied (areas, lines, nodes); nil: C.Map
	C     *Classified // buildings (C.B)
	Roads *Roads      // stage 3 ways with their stage 3b cross sections
	Plots *PlotsOut   // stage 7 house plots and the houses they absorbed
	Water *Water      // stage 2 water bodies
	Log   func(...any)
}

// GreenOut: the stage's results.
type GreenOut struct {
	Tiles  *StageTiles // s5_street_tiles
	Areas  []CoverArea // areas (ground cover for the bake), in the Python order
	Counts map[string]int
}

func greenKind(t map[string]string) string {
	lu, le, na, am := t["landuse"], t["leisure"], t["natural"], t["amenity"]
	switch {
	case in(na, "wood", "scrub") || in(lu, "forest", "orchard", "vineyard"):
		return "wood"
	case in(le, "park", "garden", "golf_course", "dog_park") || in(lu, "grass", "village_green", "recreation_ground", "flowerbed",
		"plant_nursery", "greenery", "cemetery") || am == "grave_yard" || na == "grassland":
		return "grass"
	case in(lu, "farmland", "meadow", "allotments", "farmyard") || na == "heath":
		return "field"
	case in(le, "pitch", "track"):
		return "pitch"
	case in(am, "parking", "parking_space") || t["aeroway"] == "apron":
		return "parking"
	case in(t["highway"], "pedestrian", "footway") || t["place"] == "square" || le == "playground":
		return "plaza"
	case in(na, "sand", "beach", "shingle"):
		return "sand"
	}
	return ""
}

// s5Obst: one obstacle trees keep out of: a buffered carriageway, path or building, or a polygon (house plot, water).
type s5Obst struct {
	buf  *s5Buf
	poly MPoly
}

func (o *s5Obst) box() Box {
	if o.buf != nil {
		return o.buf.box
	}
	return o.poly.Box()
}
func (o *s5Obst) hit(p Pt) bool {
	if o.buf != nil {
		return o.buf.hit(p)
	}
	return o.poly.Contains(p)
}

// s5Buf: the area GEOS gives for a buffer with round joins (16 segments a quarter circle): the strips beside every segment,
// the fans of chords round the outside corners (a little inside the true circle) and, for a polygon, its inside.
type s5Buf struct {
	ring Ring // polygon buffers: the (simplified) outline
	segs []s5Strip
	r    float64
	fans []Ring
	fbox []Box
	box  Box
}

// s5Strip: a segment a -> b and its offset segment o0 -> o1 on one side (side 1 left, -1 right), as GEOS computes it.
type s5Strip struct {
	a, b, o0, o1 Pt
	side         int
}

func (b *s5Buf) strip(p0, p1 Pt, d float64, side int) {
	if p0 == p1 {
		return
	}
	dx, dy := p1.X-p0.X, p1.Y-p0.Y
	l := math.Sqrt(dx*dx + dy*dy)
	ux := float64(side) * d * dx / l
	uy := float64(side) * d * dy / l
	b.segs = append(b.segs, s5Strip{p0, p1, Pt{p0.X - uy, p0.Y + ux}, Pt{p1.X - uy, p1.Y + ux}, side})
}

func (b *s5Buf) hit(p Pt) bool {
	if !b.box.Contains(p) {
		return false
	}
	if b.ring != nil && inRing(b.ring, p) {
		return true
	}
	for i := range b.segs {
		s := &b.segs[i]
		a, c := s.a, s.b
		dx, dy := c.X-a.X, c.Y-a.Y
		t := ((p.X-a.X)*dx + (p.Y-a.Y)*dy) / (dx*dx + dy*dy)
		if t < 0 || t > 1 || math.Abs((p.X-a.X)*dy-(p.Y-a.Y)*dx) > 1.01*b.r*math.Sqrt(dx*dx+dy*dy) {
			continue
		}
		// between the segment and its offset (exact turns, as GEOS locates points)
		if s58Orient(a, c, p)*s.side >= 0 && s58Orient(s.o0, s.o1, p)*s.side < 0 {
			return true
		}
	}
	for i, f := range b.fans {
		if b.fbox[i].Contains(p) && inRing(f, p) {
			return true
		}
	}
	return false
}

// corner: the corner s0 -> s1 -> s2 offset by d to one side (side 1 left, -1 right): the end of the first offset segment,
// and at an outside turn the fan of the fillet round s1 (GEOS OffsetSegmentGenerator: a fillet from offset0.p1 to
// offset1.p0 in steps of a quarter circle / 16, all of equal angle).
func (b *s5Buf) corner(s0, s1, s2 Pt, d float64, side int) {
	off := func(p0, p1 Pt) (Pt, Pt) {
		dx, dy := p1.X-p0.X, p1.Y-p0.Y
		l := math.Sqrt(dx*dx + dy*dy)
		ux := float64(side) * d * dx / l
		uy := float64(side) * d * dy / l
		return Pt{p0.X - uy, p0.Y + ux}, Pt{p1.X - uy, p1.Y + ux}
	}
	if s0 == s1 || s1 == s2 {
		return
	}
	_, o0b := off(s0, s1)
	o1a, _ := off(s1, s2)
	b.box.Add(o0b)
	b.box.Add(o1a)
	or := s58Orient(s0, s1, s2)
	if !((or < 0 && side > 0) || (or > 0 && side < 0)) {
		return
	}
	fan := Ring{s1, o0b}
	if s58Dist(o0b, o1a) >= d*1e-3 {
		sa := math.Atan2(o0b.Y-s1.Y, o0b.X-s1.X)
		ea := math.Atan2(o1a.Y-s1.Y, o1a.X-s1.X)
		dir := 1.0
		if or < 0 {
			dir = -1
			if sa <= ea {
				sa += 2 * math.Pi
			}
		} else if sa >= ea {
			sa -= 2 * math.Pi
		}
		tot := math.Abs(sa - ea)
		if ns := int(tot/(math.Pi/2/16) + 0.5); ns >= 1 {
			inc := tot / float64(ns)
			for k := 0; k < ns; k++ {
				a := sa + dir*float64(k)*inc
				q := Pt{s1.X + d*math.Cos(a), s1.Y + d*math.Sin(a)}
				fan = append(fan, q)
				b.box.Add(q)
			}
		}
	}
	fan = append(fan, o1a)
	b.fans = append(b.fans, fan)
	b.fbox = append(b.fbox, fan.Box())
}

// s5PolyBuf: shapely poly.buffer(d) of a polygon's outer ring (d > 0), after GEOS's simplification of the ring.
func s5PolyBuf(p Poly, d float64) *s5Buf {
	b := &s5Buf{r: d, box: EmptyBox()}
	r := p[0].dedupe()
	if len(r) < 3 {
		for _, q := range r {
			b.box.Add(q)
		}
		b.box = b.box.Grow(d)
		return b
	}
	ring := append(append([]Pt{}, r...), r[0])
	side := 1 // a clockwise shell is offset to its left
	if r.SignedArea() > 0 {
		side = -1
	}
	tol := d * 0.01
	if side < 0 {
		tol = -tol
	}
	simp := s5SimplifyForBuffer(ring, tol)
	n := len(simp) - 1
	b.ring = Ring(simp[:n])
	for i := 1; i <= n; i++ {
		b.strip(simp[i-1], simp[i], d, side)
		b.corner(simp[(i-2+n)%n], simp[i-1], simp[i%n], d, side)
	}
	return b
}

// s5LineBuf: shapely line.buffer(d, cap_style='flat'): both sides, fans at the outside of each bend (a closed line is
// buffered as a ring on both sides, without caps). Returned in pieces of a few segments (their union is the buffer), so
// that a point only looks at the strips near it.
func s5LineBuf(l Line, d float64) []*s5Buf {
	var u Line
	for _, q := range l {
		if len(u) == 0 || u[len(u)-1] != q {
			u = append(u, q)
		}
	}
	n := len(u)
	closed := n >= 4 && u[0] == u[n-1]
	const per = 8 // segments a piece
	var out []*s5Buf
	for i0 := 0; i0+1 < n; i0 += per {
		i1 := min(n-1, i0+per)
		b := &s5Buf{r: d, box: EmptyBox()}
		for i := i0 + 1; i <= i1; i++ {
			b.strip(u[i-1], u[i], d, 1)
			b.strip(u[i-1], u[i], d, -1)
		}
		for i := i0; i <= i1; i++ {
			b.box.Add(u[i])
		}
		b.box = b.box.Grow(d)
		// the corners of the piece's vertices (the last one belongs to the next piece)
		for i := i0; i < i1; i++ {
			switch {
			case i > 0:
				b.corner(u[i-1], u[i], u[i+1], d, 1)
				b.corner(u[i+1], u[i], u[i-1], d, 1)
			case closed:
				b.corner(u[n-2], u[0], u[1], d, 1)
				b.corner(u[1], u[0], u[n-2], d, 1)
			}
		}
		out = append(out, b)
	}
	return out
}

type s5Tree struct {
	x, z float64
	c    int
}

// s5SimplifyForBuffer: GEOS BufferInputLineSimplifier: shallow concave corners (on the buffered side) close to the previous
// kept vertex removed, repeatedly; the ends stay.
func s5SimplifyForBuffer(pts []Pt, tol float64) []Pt {
	orient := 1
	if tol < 0 {
		orient = -1
		tol = -tol
	}
	del := make([]bool, len(pts))
	next := func(i int) int {
		j := i + 1
		for j < len(pts) && del[j] {
			j++
		}
		return j
	}
	shallow := func(p0, p1, p2 Pt) bool { return s58SegDist(p1, p0, p2) < tol }
	deletable := func(i0, i1, i2 int) bool {
		p0, p1, p2 := pts[i0], pts[i1], pts[i2]
		if s58Orient(p0, p1, p2) != orient || !shallow(p0, p1, p2) {
			return false
		}
		inc := (i2 - i0) / 10
		if inc <= 0 {
			inc = 1
		}
		for i := i0; i < i2; i += inc {
			if !shallow(p0, p1, pts[i]) {
				return false
			}
		}
		return true
	}
	for {
		changed := false
		i := 1
		mid := next(i)
		last := next(mid)
		for last < len(pts) {
			gone := false
			if deletable(i, mid, last) {
				del[mid] = true
				gone, changed = true, true
			}
			if gone {
				i = last
			} else {
				i = mid
			}
			mid = next(i)
			last = next(mid)
		}
		if !changed {
			break
		}
	}
	var out []Pt
	for i, p := range pts {
		if !del[i] {
			out = append(out, p)
		}
	}
	return out
}

// s5MappedNear: mapped single trees within about 30 m of a point that mark the area as mapped tree by tree.
const s5MappedNear = 4

// s5YoungParks: parks whose mapped trees are young (replanted); s5YoungCats: the categories they get (young tree, small tree).
var s5YoungParks = map[string]bool{
	"w802384567": true, // Amir Temur Square: the old plane trees were felled in November 2009 and the square replanted
}
var s5YoungCats = []int{6, 6, 2}

// s5Key: gkey(g) of the Python stage: rounded centroid and area.
func s5Key(m MPoly) []any {
	c := m.Centroid()
	return []any{s58Round(c.X), s58Round(c.Y), s58Round(m.Area())}
}

// Green: stage 5.
func (w *World) Green(inp *GreenIn) *GreenOut {
	log := inp.Log
	if log == nil {
		log = w.Log
	}
	C := inp.C
	M := inp.Map
	if M == nil {
		M = C.Map
	}
	tileset := map[[2]int]bool{}
	for _, t := range w.Tiles {
		tileset[[2]int{t[0], t[1]}] = true
	}
	region := Box{float64(w.TX0) * T, float64(w.TZ0) * T, float64(w.TX1+1) * T, float64(w.TZ1+1) * T}
	cnt := map[string]int{}

	// ---- mapped areas by kind
	kinds := []string{"wood", "grass", "parking", "pitch", "field", "plaza", "sand"}
	areas := map[string][]MPoly{}
	var young []MPoly // parks replanted recently (s5YoungParks): their mapped trees are young
	for _, a := range M.Areas {
		if _, ok := a.Tags["building"]; ok {
			continue
		}
		k := greenKind(a.Tags)
		if k == "" {
			continue
		}
	rings:
		for _, ar := range a.Rings {
			ext := Ring(ProjAll(ar.Outer)).dedupeClose()
			if len(ext) < 3 {
				continue
			}
			p := Poly{ext}
			for _, h := range ar.Holes {
				hr := Ring(ProjAll(h)).dedupeClose()
				if len(hr) < 3 {
					continue rings
				}
				p = append(p, hr)
			}
			g := MPoly{p}
			if !polyValid(p) {
				g = MakeValid(g)
			}
			if len(g) == 0 || g.Area() < 8 || !MPolyIntersectsBox(g, region) {
				continue
			}
			areas[k] = append(areas[k], g)
			if s5YoungParks[a.Key()] {
				young = append(young, g)
			}
		}
	}
	{
		s := "areas"
		for _, k := range kinds {
			s += fmt.Sprintf(" %s %d", k, len(areas[k]))
		}
		log(s)
	}

	// ---- obstacles
	var roads, veh []*Way
	for _, wy := range inp.Roads.Ways {
		if len(wy.D) >= 2 && !wy.Bridge {
			roads = append(roads, wy)
		}
	}
	for _, wy := range roads {
		if inK(wy.Cls, 0, 1, 2, 3, 4, 5, 8, 11, 13) {
			veh = append(veh, wy)
		}
	}
	var obst []*s5Obst
	nobst := 0 // as Python counts them (a whole line is one)
	for _, wy := range veh {
		nobst++
		for _, b := range s5LineBuf(Line(wy.D), wy.W/2+0.7) {
			obst = append(obst, &s5Obst{buf: b})
		}
	}
	for _, wy := range roads {
		if inK(wy.Cls, 6, 7, 12) {
			nobst++
			for _, b := range s5LineBuf(Line(wy.D), wy.W/2+0.2) {
				obst = append(obst, &s5Obst{buf: b})
			}
		}
	}
	nl := len(obst)
	for i, b := range C.B {
		if !inp.Plots.Handled[i] {
			obst = append(obst, &s5Obst{buf: s5PolyBuf(b.P, 0.8)})
		}
	}
	for _, p := range inp.Plots.Plots {
		if len(p.Poly) > 0 {
			obst = append(obst, &s5Obst{poly: MPoly{Poly{p.Poly}}})
		}
	}
	for _, wb := range inp.Water.Water {
		obst = append(obst, &s5Obst{poly: wb.Poly()})
	}
	ob := make([]Box, len(obst))
	for i, o := range obst {
		ob[i] = o.box()
	}
	otree := NewSTRTree(ob)
	log("obstacles ", nobst+len(obst)-nl)
	clear := func(p Pt) bool { return !otree.s58Visit(p, func(i int) bool { return obst[i].hit(p) }) }

	out := newS58Tiles()
	tkey := func(x, z float64) [2]int { return [2]int{int(math.Floor(x / T)), int(math.Floor(z / T))} }

	// ---- paved areas -> surface polygons in 16 m pieces
	npaved := 0
	for _, kk := range [][2]string{{"parking", "pa"}, {"plaza", "pp"}} {
		for _, g0 := range areas[kk[0]] {
			g := g0.Simplify(0.15)
			if len(g) == 0 {
				continue
			}
			bb := g.Box()
			for cx := int(s58FloorDiv(bb.X0, 16)); cx <= int(s58FloorDiv(bb.X1, 16)); cx++ {
				for cz := int(s58FloorDiv(bb.Y0, 16)); cz <= int(s58FloorDiv(bb.Y1, 16)); cz++ {
					k := [2]int{floorDiv(cx*16, 256), floorDiv(cz*16, 256)}
					if !tileset[k] {
						continue
					}
					x0, z0 := float64(cx*16), float64(cz*16)
					for _, p := range ClipByRect(g, x0, z0, x0+16, z0+16) {
						if p.Area() > 0.5 {
							l := out.list(k, kk[1])
							*l = append(*l, s5RingsDm(p, k))
							npaved++
						}
					}
				}
			}
		}
	}
	log("paved pieces ", npaved)

	// ---- trees
	var trees []s5Tree
	add := func(xs, zs []float64, cats []int, check bool) {
		for i := range xs {
			if !check || clear(Pt{xs[i], zs[i]}) {
				trees = append(trees, s5Tree{xs[i], zs[i], cats[i]})
			}
		}
	}
	// mapped trees and tree rows
	mapped := []int{1, 1, 2, 0}
	mappedCell := map[[2]int]int{} // mapped single trees per 10 m cell: parks mapped tree by tree get no generated trees
	{
		var xs, zs []float64
		var cs []int
		for _, n := range M.Nodes {
			if n.Tags["natural"] == "tree" {
				p := Proj(n.Lon, n.Lat)
				xs, zs = append(xs, p.X), append(zs, p.Y)
				c := mapped[int(H01("mt", n.ID())*4)%4]
				for _, g := range young {
					if g.Contains(p) {
						c = s5YoungCats[int(H01("my", n.ID())*3)%3]
						break
					}
				}
				cs = append(cs, c)
				mappedCell[[2]int{int(math.Floor(p.X / 10)), int(math.Floor(p.Y / 10))}]++
			}
		}
		for _, l := range M.Lines {
			if l.Tags["natural"] != "tree_row" {
				continue
			}
			ls := Line(ProjAll(l.Pts))
			n := int(s58FloorDiv(s58Len(ls), 8)) + 1
			for i := 0; i < n; i++ {
				q := s58Interp(ls, float64(i)*8.0)
				xs, zs = append(xs, q.X), append(zs, q.Y)
				cs = append(cs, mapped[int(H01("mr", l.ID(), i)*4)%4])
			}
		}
		add(xs, zs, cs, true)
	}
	nMapped := len(trees)

	// street trees in the verge between kerb and pavement
	for _, wy := range veh {
		cls := wy.Cls
		if !inK(cls, 0, 1, 2, 3, 4) {
			continue
		}
		D := wy.D
		seg, s := s58Cum(D)
		L := s[len(s)-1]
		if L < 24 {
			continue
		}
		dx, dz := s5Col(D, 0), s5Col(D, 1)
		big := cls == 1 || cls == 2
		step := 9.0
		if big {
			step = 8.0
		}
		for _, sd := range []struct {
			side string
			sg   float64
			x    [3]float64
		}{{"R", 1, wy.R}, {"L", -1, wy.L}} {
			q, v := sd.x[0], sd.x[1]
			if v < 1.2 {
				continue
			}
			offd := wy.W/2 + 0.15 + q + v/2
			rng := s5RngFor("street", wy.ID, sd.side)
			ss0 := s58Arange(9+H01(wy.ID, sd.side)*step, L-9, step)
			var ss []float64
			for _, v := range ss0 {
				if rng.Random() > 0.14 {
					ss = append(ss, v)
				}
			}
			if len(ss) == 0 {
				continue
			}
			p1 := 0.4
			c1 := 1
			if big {
				p1, c1 = 0.75, 0
			}
			rs := make([]float64, len(ss))
			for i := range rs {
				rs[i] = rng.Random()
			}
			cats := make([]int, len(ss))
			for i := range cats {
				cats[i] = rng.Choice([]int{1, 2, 2, 6, 3})
				if rs[i] < p1 {
					cats[i] = c1
				}
			}
			xs, zs := make([]float64, len(ss)), make([]float64, len(ss))
			for n, sv := range ss {
				x := s58Interp1(sv, s, dx)
				z := s58Interp1(sv, s, dz)
				i := min(max(s58Searchsorted(s, sv)-1, 0), len(seg)-1)
				tx := (D[i+1].X - D[i].X) / math.Max(seg[i], 1e-6)
				tz := (D[i+1].Y - D[i].Y) / math.Max(seg[i], 1e-6)
				xs[n] = x + float64(-tz*sd.sg)*offd
				zs[n] = z + float64(tx*sd.sg)*offd
			}
			add(xs, zs, cats, true)
		}
	}
	nStreet := len(trees) - nMapped

	// parks, woods, cemeteries: jittered grids, except where the map has the trees one by one (s5MappedNear or more mapped
	// trees within about 30 m: Amir Temur Square has its 578 young trees mapped and an open lawn round the statue)
	byMapper := func(p Pt) bool {
		cx, cz, n := int(math.Floor(p.X/10)), int(math.Floor(p.Y/10)), 0
		for dx := -3; dx <= 3; dx++ {
			for dz := -3; dz <= 3; dz++ {
				if dx*dx+dz*dz <= 10 {
					n += mappedCell[[2]int{cx + dx, cz + dz}]
				}
			}
		}
		return n >= s5MappedNear
	}
	nByMapper := 0
	scatter := func(bb Box, inside0 func(p Pt) bool, step, keep float64, rng *s5Rng) ([]float64, []float64) {
		inside := func(p Pt) bool {
			if !inside0(p) {
				return false
			}
			if byMapper(p) {
				nByMapper++
				return false
			}
			return true
		}
		gxs := s58Arange(bb.X0, bb.X1, step)
		gzs := s58Arange(bb.Y0, bb.Y1, step)
		n := len(gxs) * len(gzs)
		xs, zs := make([]float64, n), make([]float64, n)
		for j, z := range gzs {
			for i, x := range gxs {
				xs[j*len(gxs)+i] = x
				zs[j*len(gxs)+i] = z
			}
		}
		for i := range xs {
			xs[i] += rng.Uniform(0, step)
		}
		for i := range zs {
			zs[i] += rng.Uniform(0, step)
		}
		var ox, oz []float64
		for i := range xs {
			if rng.Random() < keep {
				ox, oz = append(ox, xs[i]), append(oz, zs[i])
			}
		}
		var rx, rz []float64
		for i := range ox {
			if inside(Pt{ox[i], oz[i]}) {
				rx, rz = append(rx, ox[i]), append(rz, oz[i])
			}
		}
		return rx, rz
	}
	choices := func(rng *s5Rng, l []int, n int) []int {
		c := make([]int, n)
		for i := range c {
			c[i] = rng.Choice(l)
		}
		return c
	}
	for _, g := range areas["wood"] {
		rng := s5RngFor(append([]any{"wood"}, s5Key(g)...)...)
		x, z := scatter(g.Box(), g.Contains, 6.5, 0.8, rng)
		add(x, z, choices(rng, []int{2, 2, 1, 3, 4, 7}, len(x)), true)
	}
	for _, g := range areas["grass"] {
		if g.Area() < 120 {
			continue
		}
		rng := s5RngFor(append([]any{"grass"}, s5Key(g)...)...)
		x, z := scatter(g.Box(), g.Contains, 10.5, 0.55, rng)
		add(x, z, choices(rng, []int{1, 2, 4, 4, 5, 0, 3}, len(x)), true)
	}
	nPark := len(trees) - nMapped - nStreet
	log("park trees left out where the map has the trees one by one ", nByMapper)
	cnt["park_by_mapper"] = nByMapper

	// courtyards of apartment blocks: near-continuous canopy (the ring 4.5 to 24 m round the block)
	for _, b := range C.B {
		if b.S != SBlock {
			continue
		}
		outer, inner := s5PolyBuf(b.P, 24), s5PolyBuf(b.P, 4.5)
		rng := s5RngFor("court", b.ID())
		x, z := scatter(outer.box, func(q Pt) bool { return outer.hit(q) && !inner.hit(q) }, 8.5, 0.5, rng)
		add(x, z, choices(rng, []int{2, 2, 2, 1, 7, 3, 4}, len(x)), true)
	}
	nCourt := len(trees) - nMapped - nStreet - nPark

	// mahalla lanes: fruit trees on the verge in front of plots that have one
	{
		var xs, zs []float64
		var cs []int
		for _, p := range inp.Plots.Plots {
			if p.Verge < 1.5 {
				continue
			}
			a := p.Ang
			ux, uz := math.Cos(a), math.Sin(a)
			fx, fz := -math.Sin(a), math.Cos(a)
			n := max(1, int(s58FloorDiv(p.W, 6)))
			for i := 0; i < n; i++ {
				if H01(p.Seed, "vt", i) < 0.45 {
					continue
				}
				u := (float64(i)+0.5)/float64(n)*p.W - p.W/2 + (H01(p.Seed, "vj", i)-0.5)*1.5
				d := p.D/2 + p.Verge*0.55
				xs = append(xs, p.X+ux*u+fx*d)
				zs = append(zs, p.Z+uz*u+fz*d)
				cs = append(cs, []int{7, 7, 7, 2, 6}[int(H01(p.Seed, "vc", i)*5)%5])
			}
		}
		add(xs, zs, cs, true)
	}
	nLane := len(trees) - nMapped - nStreet - nPark - nCourt

	// canal banks: poplars and willows
	{
		var xs, zs []float64
		var cs []int
		for _, wb := range inp.Water.Water {
			if wb.Kind != "flow" || clsNum(wb.Cls, 0) < 2 {
				continue
			}
			g := wb.Poly()
			line := s5BufferExterior(g, 4.5)
			if line == nil {
				continue
			}
			rng := s5RngFor(append([]any{"canal"}, s5Key(g)...)...)
			n := int(s58FloorDiv(s58Len(line), 13))
			for i := 0; i < n; i++ {
				if rng.Random() < 0.5 {
					q := s58Interp(line, float64(i)*13.0+rng.Uniform(0, 6))
					xs, zs = append(xs, q.X), append(zs, q.Y)
					cs = append(cs, rng.Choice([]int{3, 3, 2, 1}))
				}
			}
		}
		add(xs, zs, cs, true)
	}
	nCanal := len(trees) - nMapped - nStreet - nPark - nCourt - nLane

	// thin out trees that ended up closer than 3.2 m to another (a fixed priority per tree from its own place, not a
	// city-wide shuffle: removing one tree never changes the others)
	prio := make([]float64, len(trees))
	for i, t := range trees {
		prio[i] = H01("thin", s58Round(t.x*10), s58Round(t.z*10))
	}
	order := make([]int, len(trees))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(a, b int) bool { return prio[order[a]] < prio[order[b]] })
	cell := map[[2]int]int{}
	keep := make([]bool, len(trees))
	const thin = 3.2
	thin2 := thin * thin
	for _, i := range order {
		x, z := trees[i].x, trees[i].z
		cx, cz := int(s58FloorDiv(x, thin)), int(s58FloorDiv(z, thin))
		ok := true
		for dx := -1; dx <= 1; dx++ {
			for dz := -1; dz <= 1; dz++ {
				if j, has := cell[[2]int{cx + dx, cz + dz}]; has {
					ax, az := trees[j].x-x, trees[j].z-z
					if ax*ax+az*az < thin2 {
						ok = false
					}
				}
			}
		}
		if ok {
			cell[[2]int{cx, cz}] = i
			keep[i] = true
		}
	}
	nkeep := 0
	for i, t := range trees {
		if !keep[i] {
			continue
		}
		nkeep++
		k := tkey(t.x, t.z)
		if !tileset[k] {
			continue
		}
		l := out.list(k, "t")
		*l = append(*l, t.c, s58Round((t.x-float64(k[0])*T)*10), s58Round((t.z-float64(k[1])*T)*10),
			int(H01("ts", s58Round(t.x*10), s58Round(t.z*10))*255.999))
	}
	log(fmt.Sprintf("trees %d candidates %d: mapped %d street %d park %d courtyard %d lane %d canal %d", nkeep, len(trees), nMapped,
		nStreet, nPark, nCourt, nLane, nCanal))
	cnt["trees"], cnt["mapped"], cnt["street"], cnt["park"], cnt["courtyard"], cnt["lane"], cnt["canal"] = nkeep, nMapped, nStreet,
		nPark, nCourt, nLane, nCanal
	cnt["paved"] = npaved

	// ---- street furniture
	nf := map[int]int{}
	furn := func(typ int, x, z, yaw float64) {
		k := tkey(x, z)
		if tileset[k] {
			l := out.list(k, "f")
			*l = append(*l, typ, s58Round((x-float64(k[0])*T)*10), s58Round((z-float64(k[1])*T)*10), s58Round(yaw*1000))
			nf[typ]++
		}
	}
	for _, wy := range veh {
		cls := wy.Cls
		if !inK(cls, 0, 1, 2, 3, 4, 11, 13) {
			continue
		}
		D := wy.D
		seg, s := s58Cum(D)
		L := s[len(s)-1]
		if L < 30 {
			continue
		}
		step := 42.0
		if cls <= 3 || cls == 13 {
			step = 36.0
		}
		typ := 2
		if cls <= 4 || cls == 13 {
			typ = 0
		}
		if cls == 4 && H01(wy.ID, "pole") < 0.6 {
			typ = 2
		}
		if cls == 11 && H01(wy.ID, "lit") < 0.35 {
			continue
		}
		for n, sv := range s58Arange(6+H01(wy.ID, "lamp")*step, L-4, step) {
			i := min(len(seg)-1, max(0, s58Searchsorted(s, sv)-1))
			f := (sv - s[i]) / math.Max(seg[i], 1e-6)
			x := D[i].X + (D[i+1].X-D[i].X)*f
			z := D[i].Y + (D[i+1].Y-D[i].Y)*f
			tx := (D[i+1].X - D[i].X) / math.Max(seg[i], 1e-6)
			tz := (D[i+1].Y - D[i].Y) / math.Max(seg[i], 1e-6)
			sg := -1.0
			if (cls <= 3 && wy.Oneway) || n%2 == 0 || cls >= 11 {
				sg = 1 // stagger on two-way streets
			}
			offd := wy.W / 2
			if typ == 0 {
				offd += 0.45
			} else {
				offd += 0.35
			}
			furn(typ, x-float64(tz*sg)*offd, z+float64(tx*sg)*offd, math.Atan2(tz*sg, -(tx*sg)))
		}
	}
	// mapped bus stops, signals, benches, bins: put them at the kerb of the nearest street, facing it
	vlines := make([]Line, len(veh))
	vb := make([]Box, len(veh))
	for i, wy := range veh {
		vlines[i] = Line(wy.D)
		vb[i] = PtsBox(wy.D)
	}
	vtree := NewSTRTree(vb)
	for _, nd := range M.Nodes {
		k := ""
		switch {
		case nd.Tags["highway"] == "bus_stop":
			k = "bus"
		case nd.Tags["highway"] == "traffic_signals":
			k = "signal"
		case nd.Tags["amenity"] == "bench":
			k = "bench"
		case in(nd.Tags["amenity"], "waste_basket", "waste_disposal", "recycling"):
			k = "bin"
		}
		if k == "" {
			continue
		}
		P := Proj(nd.Lon, nd.Lat)
		l, _ := vtree.NearestPt(P, func(i int) float64 { return s58LineDist(vlines[i], P) }, 40)
		if l < 0 {
			continue
		}
		wy, ln := veh[l], vlines[l]
		s0 := s58Project(ln, P)
		a := s58Interp(ln, s0)
		b := s58Interp(ln, math.Min(s0+1, s58Len(ln)))
		tx, tz := b.X-a.X, b.Y-a.Y
		tl := s5PyHypot(tx, tz)
		if tl == 0 {
			tl = 1
		}
		tx, tz = tx/tl, tz/tl
		sg := -1.0
		if tx*(P.Y-a.Y)-tz*(P.X-a.X) >= 0 {
			sg = 1
		}
		nx, nz := -tz*sg, tx*sg // from the centre line toward the point's side
		if k == "signal" {
			for _, s2 := range []float64{1, -1} {
				o := wy.W/2 + 0.5
				furn(6, a.X+nx*s2*o, a.Y+nz*s2*o, math.Atan2(-nx*s2, -nz*s2))
			}
			continue
		}
		offd := wy.W/2 + map[string]float64{"bus": 1.6, "bench": 2.2, "bin": 1.2}[k]
		typ := map[string]int{"bench": 7, "bin": 8}[k]
		if k == "bus" { // by the map object's own id, not its place in the list
			switch hb := H01(nd.ID(), "b"); {
			case hb < 0.4:
				typ = 3
			case hb < 0.75:
				typ = 4
			default:
				typ = 5
			}
		}
		furn(typ, a.X+nx*offd, a.Y+nz*offd, math.Atan2(-nx, -nz))
	}
	log(fmt.Sprint("furniture ", nf))
	for t, n := range nf {
		cnt[fmt.Sprint("f", t)] = n
	}

	// ---- ground cover for the bake
	var cov []CoverArea
	for _, kc := range []struct {
		k string
		c int
	}{{"grass", coverGrass}, {"wood", coverWood}, {"field", coverField}, {"pitch", coverPitch}, {"sand", coverSand},
		{"parking", coverPaved}, {"plaza", coverPaved}} {
		for _, g := range areas[kc.k] {
			cov = append(cov, CoverArea{G: g, C: kc.c})
		}
	}
	return &GreenOut{Tiles: out.stage(nil), Areas: cov, Counts: cnt}
}

func s5Col(D []Pt, c int) []float64 {
	v := make([]float64, len(D))
	for i, p := range D {
		if c == 0 {
			v[i] = p.X
		} else {
			v[i] = p.Y
		}
	}
	return v
}

// s5BufferExterior: the outer ring of the area grown by d (the largest part), clockwise, closed, as a line.
func s5BufferExterior(g MPoly, d float64) Line {
	b := g.Buffer(d, BufferOpt{})
	p := largest(b)
	if len(p) == 0 {
		return nil
	}
	r := append(Ring{}, p[0]...)
	if r.SignedArea() > 0 {
		reverse(r)
	}
	return Line(r.Closed())
}

// s5RingsDm: rings_dm of the Python stage: a polygon as decimetre rings relative to the tile corner (outer ring clockwise,
// holes over 0.3 m2 counter-clockwise, as GEOS gives them).
func s5RingsDm(p Poly, k [2]int) [][]int {
	ox, oz := float64(k[0])*T, float64(k[1])*T
	enc := func(r Ring, outer bool) []int {
		if (r.SignedArea() > 0) == outer {
			r = append(Ring{}, r...)
			reverse(r)
		}
		f := make([]int, 0, 2*len(r))
		for _, q := range r {
			f = append(f, s58Round((q.X-ox)*10), s58Round((q.Y-oz)*10))
		}
		return f
	}
	rec := [][]int{enc(p[0], true)}
	for _, h := range p[1:] {
		if h.Area() > 0.3 {
			rec = append(rec, enc(h, false))
		}
	}
	return rec
}

// WriteGreen: world/build/s5_street_tiles.json.gz and areas.json.gz (the neutral forms of the Python pickles).
func (w *World) WriteGreen(o *GreenOut) error {
	if err := s58WriteStageTiles(filepath.Join(w.Build, "s5_street_tiles.json.gz"), o.Tiles); err != nil {
		return err
	}
	a := make([][2]any, len(o.Areas))
	for i, c := range o.Areas {
		a[i] = [2]any{GMPoly(c.G), c.C}
	}
	return WriteJSON(filepath.Join(w.Build, "areas.json.gz"), a)
}
