package worldgen

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
)

// Stage 11, aprons (tools/world/s11_aprons.py): the free ground in front of cafes and supermarkets, for cafe terraces and
// small car parks. Runs on the packed tiles (after the pack and the metro), so it sees every tile's roads, pavements,
// buildings, plots, trees and street furniture, also across tile borders. It places nothing: the tile builder
// (public/src/w/apron.js) knows which shop unit a chain took, where its glass front and doors are, and lays the tables /
// parking bays out inside these polygons. Running it again on the same tiles gives the same output (it replaces its key).
//
// Tile record (tile JSON key `ap`, one entry per candidate building of the tile's `b` list):
//
//	ap  [b index, terrace polygons, car park polygons]   polygons = [[outer ring, hole, ...], ...] of flat [x, z, ...] dm
//	    terrace  free ground: no carriageway, kerb, ariq or verge, no other building, house plot, water, bridge or tunnel
//	             cut, no tree or street object (with room around it), no car park, no footpath, and not the walking line
//	             of a pavement (the 1.8 m of pavement next to the street stays clear)
//	    car park the same, but no pavement or plaza at all (a mapped parking area counts as free)
//
// Both lie in a ring around the building, as far as 18 m out from any of its sides, and never inside it. Candidates:
// buildings mapped as a cafe / restaurant / fast food / bakery (kind FOOD, or the tags), or named for or holding one of the
// chains with a front.
//
// The shapes are cut as shapely cuts them (s11geos.go: GEOS-like buffers and simplification); polygons and ring starts
// may come in another order than the Python's.

const (
	s11CellM    = 1.5
	s11OutFront = 18.0 // ring: metres out from every side of the building's grid box
	s11WalkKeep = 1.8  // pavement next to the street that stays free (the walking line)
)

var (
	s11TreeR    = []float64{1.0, 1.0, 0.9, 0.8, 0.8, 0.8, 0.7, 0.8, 1.0} // per tree category: trunk + room
	s11FurnR    = map[int]float64{0: 0.6, 1: 0.6, 2: 0.6, 3: 2.6, 4: 2.6, 5: 0.6, 6: 0.6, 7: 1.3, 8: 0.9, 9: 0.6}
	s11FootCls  = map[int]bool{6: true, 7: true, 12: true}
	s11Chains   = map[string]bool{"safia": true, "korzinka": true, "havas": true, "kfc": true, "evos": true, "oqtepa": true, "bellissimo": true, "feedup": true, "maxway": true, "look": true}
	s11NameRx   = []string{"safia", "сафия", "korzinka", "корзинка"}
	s11FoodTags = map[string]bool{"cafe": true, "restaurant": true, "fast_food": true, "bakery": true, "confectionery": true, "pastry": true, "ice_cream": true, "food_court": true}
)

// ApronIn: the packed tiles (all of them; pack.go) and meta.json's building kinds.
type ApronIn struct {
	Tiles map[[2]int]*TileDoc
	Kinds []string
	Log   func(...any)
}

// ApronOut: the `ap` value (JSON text) of every tile that has aprons.
type ApronOut struct {
	AP                    map[[2]int][]byte
	Candidates, Buildings int
	TerraceArea, CarArea  float64
}

// s11Frame: a building record's grid: centre in world metres, rotation, cells and the occupied mask.
type s11Frame struct {
	cx, cz, ca, sa float64
	nx, nz         int
	mask           []bool
}

func s11Num(v any) float64 {
	if f, ok := v.(float64); ok {
		return f
	}
	return math.NaN()
}
func s11Arr(v any) []any { a, _ := v.([]any); return a }

func s11FrameOf(r []any, k [2]int) s11Frame {
	nx, nz := int(s11Num(r[4])), int(s11Num(r[5]))
	a := s11Num(r[3])
	F := s11Frame{cx: s11Num(r[0])/10 + float64(k[0])*T, cz: s11Num(r[1])/10 + float64(k[1])*T,
		ca: math.Cos(a / 1000), sa: math.Sin(a / 1000), nx: nx, nz: nz, mask: make([]bool, nx*nz)}
	o, v := 0, false
	for _, n := range s11Arr(r[11]) {
		c := int(s11Num(n))
		if v {
			for i := o; i < o+c && i < len(F.mask); i++ {
				F.mask[i] = true
			}
		}
		o += c
		v = !v
	}
	return F
}

// world: building-grid metres (0..nx*1.5, 0..nz*1.5; +z = front) to world.
func (F *s11Frame) world(lx, lz float64) Pt {
	ux, uz := lx-float64(F.nx)*s11CellM/2, lz-float64(F.nz)*s11CellM/2
	return Pt{F.cx + ux*F.ca - uz*F.sa, F.cz + ux*F.sa + uz*F.ca}
}

func (F *s11Frame) rect(x0, z0, x1, z1 float64) Poly {
	return Poly{Ring{F.world(x0, z0), F.world(x1, z0), F.world(x1, z1), F.world(x0, z1)}}
}

// footprint: the occupied cells, row runs merged.
func (F *s11Frame) footprint() MPoly {
	var rects MPoly
	for j := 0; j < F.nz; j++ {
		for i := 0; i < F.nx; {
			if !F.mask[i+j*F.nx] {
				i++
				continue
			}
			i0 := i
			for i < F.nx && F.mask[i+j*F.nx] {
				i++
			}
			rects = append(rects, F.rect(float64(i0)*s11CellM, float64(j)*s11CellM, float64(i)*s11CellM, float64(j+1)*s11CellM))
		}
	}
	if len(rects) == 0 {
		return nil
	}
	return s11Union(rects)
}

func s11Candidate(r []any, bs []string, kinds []string) bool {
	var info []any
	if len(r) > 13 {
		info = s11Arr(r[13])
	}
	s := func(i int) string {
		if len(info) == 0 || i >= len(info) {
			return ""
		}
		j := int(s11Num(info[i]))
		if j < 0 {
			j += len(bs)
		}
		if j < 0 || j >= len(bs) {
			return ""
		}
		return bs[j]
	}
	name := strings.ToLower(s(0) + " " + s(2))
	if k := int(s11Num(r[9])); k >= 0 && k < len(kinds) && kinds[k] == "FOOD" {
		return true
	}
	if s11FoodTags[s(1)] {
		return true
	}
	for _, n := range s11NameRx {
		if strings.Contains(name, n) {
			return true
		}
	}
	if len(info) > 5 {
		for i := 5; i < len(info)-3; i += 4 {
			if s11FoodTags[s(i)] || s11Chains[s(i+2)] {
				return true
			}
		}
	}
	return false
}

// s11Tile: the decoded values of a tile the stage reads.
type s11Tile struct {
	v map[string]any
}

func s11Decode(d *TileDoc, keys ...string) *s11Tile {
	t := &s11Tile{v: map[string]any{}}
	for _, k := range keys {
		if b, ok := d.Vals[k]; ok {
			var x any
			must(json.Unmarshal(b, &x))
			t.v[k] = x
		}
	}
	return t
}
func (t *s11Tile) arr(k string) []any { return s11Arr(t.v[k]) }

// s11Polys: tile records [[outer, hole, ...], ...] (tile-local dm) as polygons in world metres (invalid ones as
// buffer(0) makes them), area over minArea.
func s11Polys(recs []any, k [2]int, minArea float64) []MPoly {
	ox, oz := float64(k[0])*T, float64(k[1])*T
	var out []MPoly
	for _, rec := range recs {
		rr := s11Arr(rec)
		if len(rr) == 0 {
			continue
		}
		var p Poly
		for ri, r := range rr {
			f := s11Arr(r)
			ring := Ring{}
			for i := 0; i < len(f)-1; i += 2 {
				ring = append(ring, Pt{s11Num(f[i])/10 + ox, s11Num(f[i+1])/10 + oz})
			}
			if ri == 0 && len(ring) < 3 {
				break
			}
			if len(ring) >= 3 {
				p = append(p, ring)
			}
		}
		if len(p) == 0 {
			continue
		}
		m := s11Fix(p)
		if len(m) > 0 && s11MArea(m) > minArea {
			out = append(out, m)
		}
	}
	return out
}

// s11Path: flat [x, z, ...] with the given stride from offset 0, in world metres.
func s11Path(f []any, stride int, k [2]int) Line {
	ox, oz := float64(k[0])*T, float64(k[1])*T
	var l Line
	for i := 0; i < len(f)-(stride-1); i += stride {
		l = append(l, Pt{s11Num(f[i])/10 + ox, s11Num(f[i+1])/10 + oz})
	}
	return l
}

type s11Layer struct {
	g    []MPoly
	box  []Box
	tree *STRTree
}

func (L *s11Layer) add(m MPoly) int {
	L.g = append(L.g, m)
	L.box = append(L.box, m.Box())
	return len(L.g) - 1
}

// near: the union of the layer's shapes that meet the band (one left out), and the shapes.
func (L *s11Layer) near(band Poly, skip int) (MPoly, MPoly) {
	if L.tree == nil {
		return nil, nil
	}
	var sel MPoly
	for _, i := range L.tree.Query(band.Box()) {
		if i == skip {
			continue
		}
		for _, p := range L.g[i] {
			if PolysIntersect(p, band) {
				sel = append(sel, L.g[i]...)
				break
			}
		}
	}
	if len(sel) == 0 {
		return nil, nil
	}
	return s11Union(sel), sel
}

type s11Cand struct {
	k    [2]int
	bi   int
	F    s11Frame
	band Poly
}

// Aprons: the stage on the packed tiles.
func Aprons(in *ApronIn) *ApronOut {
	logf := in.Log
	if logf == nil {
		logf = func(...any) {}
	}
	keys := make([][2]int, 0, len(in.Tiles))
	for k := range in.Tiles {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		return keys[i][0] < keys[j][0] || (keys[i][0] == keys[j][0] && keys[i][1] < keys[j][1])
	})

	// candidates
	var cands []s11Cand
	bld := map[[2]int][]any{}
	for _, k := range keys {
		d := in.Tiles[k]
		if _, ok := d.Vals["b"]; !ok {
			continue
		}
		t := s11Decode(d, "b", "bs")
		b := t.arr("b")
		bld[k] = b
		if len(b) == 0 {
			continue
		}
		bs := []string{""}
		if v, ok := t.v["bs"]; ok {
			bs = bs[:0]
			for _, s := range s11Arr(v) {
				str, _ := s.(string)
				bs = append(bs, str)
			}
		}
		for bi, rv := range b {
			r := s11Arr(rv)
			if !s11Candidate(r, bs, in.Kinds) {
				continue
			}
			F := s11FrameOf(r, k)
			nx, nz := float64(F.nx)*s11CellM, float64(F.nz)*s11CellM
			band := F.rect(-s11OutFront, -s11OutFront, nx+s11OutFront, nz+s11OutFront)
			cands = append(cands, s11Cand{k, bi, F, band})
		}
	}
	logf("candidates", len(cands))

	// tiles needed: those the bands touch, and those within 160 m (their buildings and bridges)
	need, needB := map[[2]int]bool{}, map[[2]int]bool{}
	for _, c := range cands {
		for _, m := range []float64{0, 160} {
			b := c.band.Box()
			S := need
			if m > 0 {
				b = s11BufPolys(MPoly{c.band}, m, 16, false).Box()
				S = needB
			}
			for tx := int(math.Floor(b.X0 / T)); tx <= int(math.Floor(b.X1/T)); tx++ {
				for tz := int(math.Floor(b.Y0 / T)); tz <= int(math.Floor(b.Y1/T)); tz++ {
					S[[2]int{tx, tz}] = true
				}
			}
		}
	}
	var nb [][2]int
	for k := range needB {
		nb = append(nb, k)
	}
	sort.Slice(nb, func(i, j int) bool { return nb[i][0] < nb[j][0] || (nb[i][0] == nb[j][0] && nb[i][1] < nb[j][1]) })

	// obstacles of the needed tiles (world metres)
	names := []string{"road", "walk", "plaza", "park", "foot", "hard", "bld"}
	G := map[string]*s11Layer{}
	for _, n := range names {
		G[n] = &s11Layer{}
	}
	own := map[[3]int]int{}
	var pts []Pt
	var rad []float64
	for _, k := range nb {
		d := in.Tiles[k]
		if d == nil {
			continue
		}
		ox, oz := float64(k[0])*T, float64(k[1])*T
		b := bld[k]
		for bi, rv := range b {
			F := s11FrameOf(s11Arr(rv), k)
			own[[3]int{k[0], k[1], bi}] = G["bld"].add(s11BufPolys(F.footprint(), 0.6, 2, false))
		}
		var t *s11Tile
		if need[k] {
			t = s11Decode(d, "br", "sa", "sb", "sd", "sk", "sq", "sv", "sw", "pp", "pa", "rs", "r", "w", "rt", "bx", "hp", "t", "f")
		} else {
			t = s11Decode(d, "br")
		}
		for _, bv := range t.arr("br") { // bridges too: a whole bridge is stored in the tile of its middle
			br := s11Arr(bv)
			P := s11Arr(br[7])
			if len(P) >= 8 {
				G["hard"].add(s11BufLines([]Line{s11Path(P, 4, k)}, s11Num(br[1])/20+3.0, 2))
			}
		}
		if !need[k] {
			continue
		}
		for _, key := range []string{"sa", "sb", "sd", "sk", "sq", "sv"} {
			for _, m := range s11Polys(t.arr(key), k, 0.05) {
				G["road"].add(m)
			}
		}
		for _, m := range s11Polys(t.arr("sw"), k, 0.05) {
			G["walk"].add(m)
		}
		for _, m := range s11Polys(t.arr("pp"), k, 0.05) {
			G["plaza"].add(m)
		}
		for _, m := range s11Polys(t.arr("pa"), k, 0.05) {
			G["park"].add(m)
		}
		for _, m := range s11Polys(t.arr("rs"), k, 0.05) { // (read with a stride of 2, as the Python does)
			G["hard"].add(s11BufPolys(m, 0.5, 16, false))
		}
		for _, rv := range t.arr("r") {
			r := s11Arr(rv)
			P := s11Arr(r[5])
			if s11FootCls[int(s11Num(r[0]))] && len(P) >= 6 {
				G["foot"].add(s11BufLines([]Line{s11Path(P, 3, k)}, s11Num(r[1])/20+0.5, 2))
			}
		}
		for _, wv := range t.arr("w") {
			w := s11Arr(wv)
			var p Poly
			for ri, g := range w[2:] {
				ring := Ring(s11Path(s11Arr(g), 3, k))
				if ri == 0 && len(ring) < 3 {
					break
				}
				if len(ring) >= 3 {
					p = append(p, ring)
				}
			}
			if len(p) > 0 {
				if m := s11Fix(p); len(m) > 0 {
					G["hard"].add(s11BufPolys(m, 1.0, 16, false))
				}
			}
		}
		for _, tv := range t.arr("rt") {
			tr := s11Arr(tv)
			P := s11Arr(tr[6])
			if len(P) >= 16 {
				G["hard"].add(s11BufLines([]Line{s11Path(P, 8, k)}, s11Num(tr[2])/10+1.5, 2))
			}
		}
		for _, rv := range t.arr("bx") {
			ring := Ring(s11Path(s11Arr(s11Arr(rv)[5]), 2, k))
			if len(ring) >= 3 {
				G["bld"].add(s11BufPolys(MPoly{Poly{ring}}, 0.6, 2, false))
			}
		}
		for _, pv := range t.arr("hp") {
			p := s11Arr(pv)
			cx, cz, a := s11Num(p[1])/10+ox, s11Num(p[2])/10+oz, s11Num(p[4])/1000
			W, D := s11Num(p[5])/10+0.6, s11Num(p[6])/10+0.6
			ca, sa := math.Cos(a), math.Sin(a)
			var ring Ring
			for _, uv := range [][2]float64{{-W / 2, -D / 2}, {W / 2, -D / 2}, {W / 2, D / 2}, {-W / 2, D / 2}} {
				ring = append(ring, Pt{cx + uv[0]*ca - uv[1]*sa, cz + uv[0]*sa + uv[1]*ca})
			}
			G["bld"].add(MPoly{Poly{ring}})
		}
		tr := t.arr("t")
		for i := 0; i < len(tr)-3; i += 4 {
			if c := int(s11Num(tr[i])); c >= 0 && c < len(s11TreeR) {
				pts = append(pts, Pt{s11Num(tr[i+1])/10 + ox, s11Num(tr[i+2])/10 + oz})
				rad = append(rad, s11TreeR[c])
			}
		}
		f := t.arr("f")
		for i := 0; i < len(f)-3; i += 4 {
			r, ok := s11FurnR[int(s11Num(f[i]))]
			if !ok {
				r = 0.8
			}
			pts = append(pts, Pt{s11Num(f[i+1])/10 + ox, s11Num(f[i+2])/10 + oz})
			rad = append(rad, r)
		}
	}
	cnt := map[string]int{}
	for _, n := range names {
		L := G[n]
		cnt[n] = len(L.g)
		if len(L.g) > 0 {
			L.tree = NewSTRTree(L.box)
		}
	}
	pboxes := make([]Box, len(pts))
	for i, p := range pts {
		pboxes[i] = Box{p.X, p.Y, p.X, p.Y}
	}
	ptree := NewSTRTree(pboxes)
	logf("obstacles", fmt.Sprint(cnt), "points", len(pts))

	// per candidate
	type result struct {
		t, c   []byte
		at, ac float64
	}
	res := make([]result, len(cands))
	var wg sync.WaitGroup
	next := make(chan int)
	for w := 0; w < runtime.GOMAXPROCS(0); w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range next {
				c := &cands[i]
				skip, ok := own[[3]int{c.k[0], c.k[1], c.bi}]
				if !ok {
					skip = -1
				}
				band := MPoly{c.band}
				ownb := s11BufPolys(c.F.footprint(), 0.25, 16, true)
				road, _ := G["road"].near(c.band, -1)
				walk, walkL := G["walk"].near(c.band, -1)
				plaza, plazaL := G["plaza"].near(c.band, -1)
				park, parkL := G["park"].near(c.band, -1)
				foot, footL := G["foot"].near(c.band, -1)
				hard, hardL := G["hard"].near(c.band, -1)
				blds, bldL := G["bld"].near(c.band, skip)
				roadb := s11BufPolys(road, 0.3, 2, false)
				// the shapes whose outlines make the free ground's (they give its vertices and their order, s11order.go)
				leaves := []MPoly{band, roadb, footL, hardL, bldL, ownb}
				var keep MPoly
				if len(walk) > 0 && len(road) > 0 {
					keepr := s11BufPolys(road, s11WalkKeep, 2, false)
					keep = s11Inter(walk, keepr)
					leaves = append(leaves, walkL, keepr)
				}
				blocked := []MPoly{roadb, foot, hard, blds, ownb, keep}
				zone := s11BufPolys(band, 3.0, 16, false)
				var circles MPoly
				for _, j := range ptree.Query(zone.Box()) {
					if zone.Contains(pts[j]) {
						circles = append(circles, Poly{s11Circle(pts[j], rad[j], 3)})
					}
				}
				if len(circles) > 0 {
					blocked = append(blocked, s11Union(circles))
					leaves = append(leaves, circles)
				}
				obst := s11Union(blocked...)
				free := s11GeosOrder(s11Diff(band, obst), leaves...)
				terr, car := free, free
				if len(park) > 0 {
					terr = s11GeosOrder(s11Diff(free, park), free, parkL)
				}
				if len(walk) > 0 || len(plaza) > 0 {
					car = s11GeosOrder(s11Diff(free, s11Union(walk, plaza)), free, walkL, plazaL)
				}
				res[i] = result{s11RingsDm(terr, c.k), s11RingsDm(car, c.k), s11MArea(terr), s11MArea(car)}
			}
		}()
	}
	for i := range cands {
		next <- i
	}
	close(next)
	wg.Wait()

	out := &ApronOut{AP: map[[2]int][]byte{}, Candidates: len(cands)}
	recs := map[[2]int][][]byte{}
	var order [][2]int
	for i, c := range cands {
		r := res[i]
		if r.t == nil && r.c == nil {
			continue
		}
		var b bytes.Buffer
		b.WriteByte('[')
		b.WriteString(strconv.Itoa(c.bi))
		b.WriteByte(',')
		s11WriteOr(&b, r.t)
		b.WriteByte(',')
		s11WriteOr(&b, r.c)
		b.WriteByte(']')
		if recs[c.k] == nil {
			order = append(order, c.k)
		}
		recs[c.k] = append(recs[c.k], b.Bytes())
		out.Buildings++
		out.TerraceArea += r.at
		out.CarArea += r.ac
	}
	for _, k := range order {
		out.AP[k] = append(append([]byte{'['}, bytes.Join(recs[k], []byte{','})...), ']')
	}
	logf("aprons", out.Buildings, fmt.Sprintf("buildings; terrace area %.0f m2, car park area %.0f m2", out.TerraceArea, out.CarArea))
	return out
}

func s11WriteOr(b *bytes.Buffer, v []byte) {
	if v == nil {
		b.WriteString("[]")
		return
	}
	b.Write(v)
}

// s11RingsDm: the polygons of 2 m2 and more, simplified to 5 cm, as tile records (holes of 0.2 m2 and more); nil if none.
// The polygons come as GEOS's overlay gives them (s11GeosOrder).
func s11RingsDm(g MPoly, k [2]int) []byte {
	ox, oz := float64(k[0])*T, float64(k[1])*T
	var b bytes.Buffer
	n := 0
	ring := func(r Ring) {
		b.WriteByte('[')
		for i, q := range r {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString(strconv.FormatInt(pyRoundInt((q.X-ox)*10), 10))
			b.WriteByte(',')
			b.WriteString(strconv.FormatInt(pyRoundInt((q.Y-oz)*10), 10))
		}
		b.WriteByte(']')
	}
	for _, p := range g {
		if s11PolyArea(p) < 2.0 {
			continue
		}
		q := s11SimplifyPoly(p, 0.05)
		if n == 0 {
			b.WriteByte('[')
		} else {
			b.WriteByte(',')
		}
		n++
		b.WriteByte('[')
		ring(q[0])
		for _, h := range q[1:] {
			if s11RingArea(h) > 0.2 {
				b.WriteByte(',')
				ring(h)
			}
		}
		b.WriteByte(']')
	}
	if n == 0 {
		return nil
	}
	b.WriteByte(']')
	return b.Bytes()
}

// ApplyAprons: the `ap` keys set on the tiles (a new key goes last, an old one keeps its place; tiles without aprons lose
// theirs); returns the tiles whose value changed, sorted.
func ApplyAprons(tiles map[[2]int]*TileDoc, ap map[[2]int][]byte) [][2]int {
	var changed [][2]int
	for k, d := range tiles {
		old, had := d.Vals["ap"]
		nw, has := ap[k]
		switch {
		case has && (!had || !bytes.Equal(old, nw)):
			d.Set("ap", nw)
		case !has && had:
			delete(d.Vals, "ap")
			for i, kk := range d.Keys {
				if kk == "ap" {
					d.Keys = append(d.Keys[:i:i], d.Keys[i+1:]...)
					break
				}
			}
		default:
			continue
		}
		changed = append(changed, k)
	}
	sort.Slice(changed, func(i, j int) bool {
		return changed[i][0] < changed[j][0] || (changed[i][0] == changed[j][0] && changed[i][1] < changed[j][1])
	})
	return changed
}

// ReadTileDocs: dir/tiles/*.json as tile documents (values kept as their JSON text).
func ReadTileDocs(dir string) (map[[2]int]*TileDoc, error) {
	files, err := filepath.Glob(filepath.Join(dir, "tiles", "*.json"))
	if err != nil {
		return nil, err
	}
	out := make(map[[2]int]*TileDoc, len(files))
	var mu sync.Mutex
	var wg sync.WaitGroup
	errs := make(chan error, 1)
	ch := make(chan string)
	for w := 0; w < runtime.GOMAXPROCS(0); w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for f := range ch {
				var tx, tz int
				if _, err := fmt.Sscanf(strings.TrimSuffix(filepath.Base(f), ".json"), "%d_%d", &tx, &tz); err != nil {
					continue
				}
				b, err := os.ReadFile(f)
				if err == nil {
					var d *TileDoc
					d, err = ParseTileDoc(b)
					if err == nil {
						mu.Lock()
						out[[2]int{tx, tz}] = d
						mu.Unlock()
						continue
					}
				}
				select {
				case errs <- fmt.Errorf("%s: %v", f, err):
				default:
				}
			}
		}()
	}
	for _, f := range files {
		ch <- f
	}
	close(ch)
	wg.Wait()
	select {
	case err := <-errs:
		return nil, err
	default:
	}
	return out, nil
}

// ParseTileDoc: a tile JSON object, its values kept as their JSON text.
func ParseTileDoc(b []byte) (*TileDoc, error) {
	d := json.NewDecoder(bytes.NewReader(b))
	if t, err := d.Token(); err != nil || t != json.Delim('{') {
		return nil, fmt.Errorf("not an object")
	}
	doc := &TileDoc{Vals: map[string][]byte{}}
	for d.More() {
		k, err := d.Token()
		if err != nil {
			return nil, err
		}
		var v json.RawMessage
		if err := d.Decode(&v); err != nil {
			return nil, err
		}
		doc.Set(k.(string), v)
	}
	return doc, nil
}

// ApronsDir: the stage on a built world (public/world: meta.json and tiles/); rewrites the tiles whose `ap` changes and
// returns how many.
func ApronsDir(dir string, logf func(...any)) (int, error) {
	mb, err := os.ReadFile(filepath.Join(dir, "meta.json"))
	if err != nil {
		return 0, err
	}
	var meta struct {
		Kinds []string `json:"kinds"`
	}
	if err := json.Unmarshal(mb, &meta); err != nil {
		return 0, err
	}
	tiles, err := ReadTileDocs(dir)
	if err != nil {
		return 0, err
	}
	o := Aprons(&ApronIn{Tiles: tiles, Kinds: meta.Kinds, Log: logf})
	changed := ApplyAprons(tiles, o.AP)
	for _, k := range changed {
		if err := os.WriteFile(filepath.Join(dir, "tiles", fmt.Sprintf("%d_%d.json", k[0], k[1])), tiles[k].JSON(), 0o644); err != nil {
			return 0, err
		}
	}
	if logf != nil {
		logf("tiles written", len(changed))
	}
	return len(changed), nil
}
