package worldgen

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"sync/atomic"
)

// Terrain bake (tools/world/bake_terrain.py): every stage that shapes the ground combined into the per-tile height and
// cover rasters, public/world/tiles/<tx>_<tz>.bin.gz =
//
//	int16 LE [131*131]  height in cm above y=0, row-major (z then x), delta-coded along x (first column along z)
//	uint8    [131*131]  ground cover class (Cover* below)
//
// Sample spacing is 2 m. The raster carries a one-sample apron: sample (i, j) sits at x = tx*256 + (i-1)*2,
// z = tz*256 + (j-1)*2, so indices 1..129 span the tile (129 repeats index 1 of the next tile) and 0 / 130 belong to the
// neighbours (for normals and blending).
//
// Order of operations: natural relief -> water channels and basins (s2) -> street grading (s3) -> building pads (later
// stages) -> covered road tunnels -> open cuts of road tunnel ramps (s3b roadcuts): the ground within R of an open cut's
// centre line drops 0.3 m under the road (flat ends at the portal and where the ramp leaves the ground). The 2 m raster
// cannot hold a vertical wall, so the slope between carved and natural samples (up to 2.9 m wide) lies under the pavement
// slabs beside the cut (records rs / rf) and, at a portal, inside the terrain hole the tile builder cuts there. Parts of a
// way below its surface are not graded as streets.
//
// The whole map is baked in chunks of 8 x 8 tiles with a 48-sample margin; chunks run in parallel and each writes only its
// own tiles, so the output does not depend on the number of workers.

const (
	CoverEarth = iota
	CoverGrass
	CoverWood
	CoverField
	CoverStreet
	CoverWaterbed
	CoverPad
	CoverPaved
	CoverPitch
	CoverBank
	CoverSand
	CoverYard
)

const (
	bakeChunk  = 8  // tiles per chunk side
	bakeMargin = 48 // margin in cells
	BakeN      = FN + 2
)

// CoverArea: a mapped ground cover polygon of stage 5 (areas.pkl: parks, woods, fields, pitches, paved areas).
type CoverArea struct {
	G MPoly
	C int
}

// Pad: a building footprint and the height its ground is levelled to (pads.pkl; extra_pads.json).
type Pad struct {
	P Poly
	Y float64
}

// RoadCut: an open cut of a road tunnel ramp (roadcuts.pkl runs): centre line, road heights, half width, flat ends.
type RoadCut struct {
	D    []Pt
	Y    []float64
	R    float64
	Caps [2]bool
}

// FlowClass / StillKind: water.pkl FLOW (cls -> name, bank, depth, run) and STILL (kind -> ..., depth, run).
type FlowClass struct {
	Name             string
	Bank, Depth, Run float64
}
type StillKind struct{ A, Depth, Run float64 }

// BakeIn: what the bake reads. Ways nil: no street grading (no roads.pkl / streets_cover.pkl yet); Areas, Pads, ExtraPads,
// Cuts may be empty.
type BakeIn struct {
	Tiles       [][2]int
	BX0, BZ0    float64 // origin of the 8 m rasters
	Relief      *Grid   // relief8.npy: natural ground
	Table       *Grid   // water_table8.npy
	Water       []*WaterBody
	Flow        map[int]FlowClass
	Still       map[string]StillKind
	Ways        []*Way
	StreetCover map[[2]int]MPoly // street corridors with their own surface, per tile
	Areas       []CoverArea
	Pads        []Pad
	ExtraPads   []Pad // set pieces: these also level footpaths running under them; never water
	Cuts        []RoadCut
}

var stillKinds = []string{"lake", "pond", "basin", "pool"}

// draw order of the street lines: paths first, main roads last
var streetPri = map[int]int{7: 0, 12: 0, 6: 1, 8: 2, 5: 3, 11: 4, 4: 5, 13: 6, 3: 7, 2: 8, 1: 9, 0: 10}

// Baker: the bake's inputs prepared for many chunks (spatial indexes, the relief spline); safe for concurrent chunks.
type Baker struct {
	in      *BakeIn
	tileset map[[2]int]bool
	spline  *Spline3
	water   []*WaterBody // without fountains
	wpoly   []MPoly
	wtree   *STRTree
	lines   []Line
	rtree   *STRTree
	atree   *STRTree
	aarea   []float64
	ptree   *STRTree
	pbuf    []atomic.Pointer[Ring]
	xtree   *STRTree
	xbuf    []atomic.Pointer[Ring]
	ctree   *STRTree
	tun     []*Way
}

func NewBaker(in *BakeIn) *Baker {
	b := &Baker{in: in, tileset: map[[2]int]bool{}}
	for _, t := range in.Tiles {
		b.tileset[t] = true
	}
	b.spline = NewSpline3(in.Relief)
	var boxes []Box
	for _, w := range in.Water {
		if w.Kind == "fountain" {
			continue
		}
		b.water = append(b.water, w)
		b.wpoly = append(b.wpoly, w.Poly())
		boxes = append(boxes, w.Poly().Box())
	}
	b.wtree = NewSTRTree(boxes)
	if in.Ways != nil {
		boxes = nil
		for _, w := range in.Ways {
			l := w.Line()
			b.lines = append(b.lines, l)
			boxes = append(boxes, l.Box())
			if w.Cov != nil {
				for _, v := range w.Cov {
					if v {
						b.tun = append(b.tun, w)
						break
					}
				}
			}
		}
		b.rtree = NewSTRTree(boxes)
	}
	boxes = nil
	for _, a := range in.Areas {
		boxes = append(boxes, a.G.Box())
		b.aarea = append(b.aarea, a.G.Area())
	}
	b.atree = NewSTRTree(boxes)
	padTree := func(ps []Pad) *STRTree {
		bx := make([]Box, len(ps))
		for i, p := range ps {
			bx[i] = p.P.Box()
		}
		return NewSTRTree(bx)
	}
	b.ptree, b.pbuf = padTree(in.Pads), make([]atomic.Pointer[Ring], len(in.Pads))
	b.xtree, b.xbuf = padTree(in.ExtraPads), make([]atomic.Pointer[Ring], len(in.ExtraPads))
	boxes = nil
	for _, c := range in.Cuts {
		boxes = append(boxes, PtsBox(c.D).Grow(c.R+1))
	}
	b.ctree = NewSTRTree(boxes)
	return b
}

// chunk: the working rasters of one chunk (n x n samples from X0, Z0).
type chunk struct {
	b      *Baker
	n      int
	X0, Z0 float64
	xl, zl float64 // the last sample's x, z
	H      []float64
	h32    bool // H still float32 in the Python (no float64 step has run yet)
	cover  []uint8
}

func (c *chunk) set(i int, v float64) {
	if c.h32 {
		v = float64(float32(v))
	}
	c.H[i] = v
}

// TileRaster: one tile's 131 x 131 heights and cover classes (with the apron).
type TileRaster struct {
	H     []float64
	Cover []uint8
	h32   bool
}

// BakeChunk: cx, cz = tile coordinates of the chunk's north-west tile. Returns the tiles of the chunk that are in the map.
func (b *Baker) BakeChunk(cx, cz int) map[[2]int]*TileRaster {
	n := bakeChunk*(FN-1) + 1 + 2*bakeMargin
	c := &chunk{b: b, n: n, X0: float64(cx)*T - bakeMargin*FCell, Z0: float64(cz)*T - bakeMargin*FCell, h32: true}
	c.xl, c.zl = c.X0+float64(n-1)*FCell, c.Z0+float64(n-1)*FCell
	rr, cc := make([]float64, n), make([]float64, n)
	for i := 0; i < n; i++ {
		cc[i] = (c.X0 + float64(i)*FCell - b.in.BX0) / BCell
		rr[i] = (c.Z0 + float64(i)*FCell - b.in.BZ0) / BCell
	}
	c.H = b.spline.SampleGrid(rr, cc)
	for i, v := range c.H {
		c.H[i] = float64(float32(v))
	}
	c.cover = make([]uint8, n*n)
	if len(b.in.Areas) > 0 {
		c.paintCover()
	}
	c.water()
	if b.in.Ways != nil {
		c.gradeStreets()
	}
	if len(b.in.Pads) > 0 {
		c.levelPads(b.in.Pads, b.ptree, b.pbuf, false)
	}
	if len(b.in.ExtraPads) > 0 {
		c.levelPads(b.in.ExtraPads, b.xtree, b.xbuf, true)
	}
	c.coverTunnels()
	c.carveCuts()
	out := map[[2]int]*TileRaster{}
	for j := 0; j < bakeChunk; j++ {
		for i := 0; i < bakeChunk; i++ {
			t := [2]int{cx + i, cz + j}
			if !b.tileset[t] {
				continue
			}
			a, bb := bakeMargin+i*(FN-1), bakeMargin+j*(FN-1)
			tr := &TileRaster{H: make([]float64, BakeN*BakeN), Cover: make([]uint8, BakeN*BakeN), h32: c.h32}
			for y := 0; y < BakeN; y++ {
				src := (bb-1+y)*n + a - 1
				copy(tr.H[y*BakeN:(y+1)*BakeN], c.H[src:src+BakeN])
				copy(tr.Cover[y*BakeN:(y+1)*BakeN], c.cover[src:src+BakeN])
			}
			out[t] = tr
		}
	}
	return out
}

func (c *chunk) box() Box { return Box{c.X0, c.Z0, c.xl, c.zl} }

// mapped ground cover (stage 5): small areas on top of large ones (ties: list order)
func (c *chunk) paintCover() {
	b := c.b
	idx := b.atree.Query(c.box())
	sort.SliceStable(idx, func(i, j int) bool {
		if b.aarea[idx[i]] != b.aarea[idx[j]] {
			return b.aarea[idx[i]] > b.aarea[idx[j]]
		}
		return idx[i] < idx[j]
	})
	for _, i := range idx {
		a := b.in.Areas[i]
		g := ClipByRect(a.G, c.X0-4, c.Z0-4, c.xl+4, c.zl+4)
		v := uint8(a.C)
		PaintPolys(c.n, c.n, 0, 0, c.n-1, c.n-1, g, c.X0, c.Z0, FCell, func(x, y int) { c.cover[y*c.n+x] = v })
	}
}

// water (mask rasterised at 0.5 m so banks follow the mapped waterline, not the 2 m grid)
func (c *chunk) water() {
	b := c.b
	idx := b.wtree.Query(c.box())
	if len(idx) == 0 {
		return
	}
	key := func(i int) (int, float64) {
		w := b.water[i]
		if w.Kind != "flow" {
			return 1, 9
		}
		return 0, clsNum(w.Cls, 9)
	}
	sort.SliceStable(idx, func(i, j int) bool {
		a1, a2 := key(idx[i])
		b1, b2 := key(idx[j])
		if a1 != b1 {
			return a1 < b1
		}
		if a2 != b2 {
			return a2 < b2
		}
		return idx[i] < idx[j]
	})
	const SS = 4
	hs := FCell / SS
	nh := (c.n-1)*SS + 1
	type piece struct {
		g MPoly
		w *WaterBody
	}
	var ps []piece
	wb := EmptyBox()
	for _, i := range idx {
		g := ClipByRect(b.wpoly[i], c.X0-4, c.Z0-4, c.xl+4, c.zl+4)
		if len(g) == 0 {
			continue
		}
		ps = append(ps, piece{g, b.water[i]})
		wb = wb.Union(g.Box())
	}
	if len(ps) == 0 {
		return
	}
	// the pixels the water can touch (painting is limited to them; the result is the same as on the whole image)
	wx0, wx1 := max(0, int(math.Floor((wb.X0-c.X0)/hs))-1), min(nh-1, int(math.Ceil((wb.X1-c.X0)/hs))+1)
	wy0, wy1 := max(0, int(math.Floor((wb.Y0-c.Z0)/hs))-1), min(nh-1, int(math.Ceil((wb.Y1-c.Z0)/hs))+1)
	if wx0 > wx1 || wy0 > wy1 {
		return
	}
	ww := wx1 - wx0 + 1
	cls := make([]uint8, ww*(wy1-wy0+1)) // 0 none, 1..4 flowing classes (ditch..big), 10+ still kinds
	lvl := make([]float32, len(cls))
	for _, p := range ps {
		var v uint8
		var lv float32
		still := p.w.Kind != "flow"
		if still {
			k := 0
			for k < len(stillKinds) && stillKinds[k] != p.w.Kind {
				k++
			}
			v, lv = uint8(10+k), float32(p.w.Level)
		} else {
			v = uint8(clsNum(p.w.Cls, 0)) + 1
		}
		PaintPolys(nh, nh, wx0, wy0, wx1, wy1, p.g, c.X0, c.Z0, hs, func(x, y int) {
			i := (y-wy0)*ww + x - wx0
			cls[i] = v
			if still {
				lvl[i] = lv
			}
		})
	}
	at := func(y, x int) int { return (y-wy0)*ww + x - wx0 }
	inWin := func(y, x int) bool { return y >= wy0 && y <= wy1 && x >= wx0 && x <= wx1 }
	rows0, rows1, cols0, cols1 := math.MaxInt, -1, math.MaxInt, -1
	for y := wy0; y <= wy1; y++ {
		for x := wx0; x <= wx1; x++ {
			if cls[at(y, x)] > 0 {
				rows0, rows1 = min(rows0, y), max(rows1, y)
				cols0, cols1 = min(cols0, x), max(cols1, x)
			}
		}
	}
	if rows1 < 0 {
		return
	}
	// work on the bounding box of the water plus 48 m
	pad := int(48 / hs)
	r0, r1 := max(0, floorDiv(rows0-pad, SS)*SS), min(nh, (floorDiv(rows1+pad, SS)+1)*SS+1)
	c0, c1 := max(0, floorDiv(cols0-pad, SS)*SS), min(nh, (floorDiv(cols1+pad, SS)+1)*SS+1)
	sx, sy := c1-c0, r1-r0
	wsub, dry := make([]bool, sx*sy), make([]bool, sx*sy)
	for y := 0; y < sy; y++ {
		for x := 0; x < sx; x++ {
			hy, hx := y+r0, x+c0
			wet := inWin(hy, hx) && cls[at(hy, hx)] > 0
			wsub[y*sx+x], dry[y*sx+x] = wet, !wet
		}
	}
	oz, ox, nox, noy := EDTFeatures(wsub, sx, sy, SS)
	iz, ix, _, _ := EDTFeatures(dry, sx, sy, SS)
	in := b.in
	for k := 0; k < noy; k++ {
		for l := 0; l < nox; l++ {
			o := k*nox + l
			ly, lx := k*SS, l*SS
			dist := func(fz, fx int32) float64 {
				a, bb := float64(int(fz)-ly), float64(int(fx)-lx)
				return math.Sqrt(a*a+bb*bb) * hs
			}
			dOut, dIn := dist(oz[o], ox[o]), dist(iz[o], ix[o])
			izn, ixn := int(oz[o])+r0, int(ox[o])+c0
			wet := wsub[ly*sx+lx]
			var cn uint8
			var S float32
			if inWin(izn, ixn) {
				cn, S = cls[at(izn, ixn)], lvl[at(izn, ixn)]
			}
			depth, run := float32(0), float32(1)
			switch {
			case cn >= 1 && cn <= 4:
				f := in.Flow[int(cn)-1]
				tbn := Linear(in.Table, (c.Z0+float64(izn)*hs-in.BZ0)/BCell, (c.X0+float64(ixn)*hs-in.BX0)/BCell)
				S, depth, run = float32(tbn-f.Bank), float32(f.Depth), float32(f.Run)
			case cn >= 10 && int(cn) < 10+len(stillKinds):
				s := in.Still[stillKinds[cn-10]]
				depth, run = float32(s.Depth), float32(s.Run)
			}
			hi := (r0/SS+k)*c.n + c0/SS + l
			Hs := c.H[hi]
			dm := math.Max(0, dOut-hs*0.5) // metres beyond the waterline
			bankH := 1e9
			if run > 0 {
				bankH = float64(S+float32(0.06)) + dm/float64(max(run, float32(0.01)))
			}
			if !wet && bankH < Hs {
				c.set(hi, bankH)
				c.cover[hi] = CoverBank
			}
			if wet {
				f := (dIn - hs*0.5) / float64(max(depth*float32(1.2), float32(0.5)))
				bed := float64(S) - math.Max(0.12, float64(depth)*math.Min(math.Max(f, 0), 1))
				c.set(hi, math.Min(Hs, bed))
				c.cover[hi] = CoverWaterbed
			}
		}
	}
}

// clsNum: a water body's cls as a number (def when missing).
func clsNum(v any, def float64) float64 {
	if f, ok := v.(float64); ok {
		return f
	}
	return def
}

// streetHalf: half-width of the strip that is graded flat for a way: carriageway + kerb + ariq + verge + pavement.
func streetHalf(w *Way) float64 {
	k := 0.0
	if w.Kerb {
		k = 0.15
	}
	return w.W/2 + k + math.Max(0+w.R[0]+w.R[1]+w.R[2], 0+w.L[0]+w.L[1]+w.L[2])
}

// lineHitsBox: the polyline intersects the (closed) box.
func bakeLineHitsBox(l Line, b Box) bool {
	for i := 0; i+1 < len(l); i++ {
		if bakeSegHitsBox(l[i], l[i+1], b) {
			return true
		}
	}
	return len(l) == 1 && b.Contains(l[0])
}
func bakeSegHitsBox(a, c Pt, b Box) bool {
	t0, t1 := 0.0, 1.0
	dx, dy := c.X-a.X, c.Y-a.Y
	for _, e := range [4][2]float64{{-dx, a.X - b.X0}, {dx, b.X1 - a.X}, {-dy, a.Y - b.Y0}, {dy, b.Y1 - a.Y}} {
		p, q := e[0], e[1]
		if p == 0 {
			if q < 0 {
				return false
			}
			continue
		}
		r := q / p
		if p < 0 {
			t0 = math.Max(t0, r)
		} else {
			t1 = math.Min(t1, r)
		}
		if t0 > t1 {
			return false
		}
	}
	return true
}

// streets (stage 3): the ground graded to the centre-line profiles, the street corridors marked as street cover
func (c *chunk) gradeStreets() {
	b, n := c.b, c.n
	bb := c.box()
	idx := b.rtree.QueryFn(bb, func(i int) bool { return bakeLineHitsBox(b.lines[i], bb) })
	if len(idx) == 0 {
		return
	}
	pri := func(i int) int {
		if p, ok := streetPri[b.in.Ways[i].Cls]; ok {
			return p
		}
		return 3
	}
	sort.SliceStable(idx, func(i, j int) bool {
		if pri(idx[i]) != pri(idx[j]) {
			return pri(idx[i]) < pri(idx[j])
		}
		return idx[i] < idx[j]
	})
	yimg, wimg, bimg := make([]float32, n*n), make([]float32, n*n), make([]uint8, n*n)
	// bridges: the deck's footprint (fimg), the line and footprint of raised bridges (limg) and the deck's height along its line (ybimg)
	fimg, limg, ybimg := make([]uint8, n*n), make([]uint8, n*n), make([]float32, n*n)
	for i := range yimg {
		yimg[i], ybimg[i] = -1e9, -1e9
	}
	anyBridge := false
	for _, i := range idx {
		w := b.in.Ways[i]
		D, y := b.lines[i], w.Y
		hw := float32(streetHalf(w) + 1.0)
		var dr []float64
		if w.Dr != nil {
			dr = w.Dr
		}
		var bv uint8 = 1
		if w.Bridge {
			bv = 255
		}
		ok := func(k int) bool {
			px, pz := (D[k].X-c.X0)/FCell, (D[k].Y-c.Z0)/FCell
			return px > -40 && px < float64(n+40) && pz > -40 && pz < float64(n+40)
		}
		for k := 0; k+1 < len(D); k++ {
			if !(ok(k) || ok(k+1)) {
				continue
			}
			if dr != nil && (dr[k] > 0 || dr[k+1] > 0) {
				continue // tunnel or ramp: carved separately (carveCuts)
			}
			yv := float32((y[k] + y[k+1]) / 2)
			ax, az, bx, bz := (D[k].X-c.X0)/FCell, (D[k].Y-c.Z0)/FCell, (D[k+1].X-c.X0)/FCell, (D[k+1].Y-c.Z0)/FCell
			LinePixels(ax, az, bx, bz, n, n, func(x, yy int) {
				p := yy*n + x
				yimg[p], wimg[p], bimg[p] = yv, hw, bv
			})
			if w.Bridge { // the deck's footprint, square at its ends
				anyBridge = true
				LinePixels(ax, az, bx, bz, n, n, func(x, yy int) { ybimg[yy*n+x] = yv })
				ex, ez := bx-ax, bz-az
				el := math.Max(1e-6, math.Hypot(ex, ez))
				q := (float64(hw) - 1.0) / FCell
				qx, qz := -ez/el*q, ex/el*q
				quad := []Pt{{X: ax + qx, Y: az + qz}, {X: bx + qx, Y: bz + qz}, {X: bx - qx, Y: bz - qz}, {X: ax - qx, Y: az - qz}}
				lifted := w.Lift > 0
				PolySpansWin(n, n, 0, 0, n-1, n-1, quad, func(yy, a, b int) {
					for x := a; x <= b; x++ {
						fimg[yy*n+x] = 1
						if lifted {
							limg[yy*n+x] = 1
						}
					}
				})
				if lifted {
					LinePixels(ax, az, bx, bz, n, n, func(x, yy int) { limg[yy*n+x] = 1 })
				}
			}
		}
	}
	on := make([]bool, n*n)
	hit := false
	for i, v := range yimg {
		if v > -1e8 {
			on[i], hit = true, true
		}
	}
	if !hit {
		return
	}
	d, fz, fx := EDT(on, n, n)
	Y, HW := make([]float32, n*n), make([]float32, n*n)
	bridge, inside := make([]bool, n*n), make([]bool, n*n)
	ym, m := make([]float32, n*n), make([]float32, n*n)
	for i := range d {
		d[i] *= FCell
		f := int(fz[i])*n + int(fx[i])
		Y[i], HW[i], bridge[i] = yimg[f], wimg[f], bimg[f] == 255
	}
	// under a deck, the embankment of the road leading onto it stops at the abutment line: cells nearest to that road but under
	// the deck kept its height before (one here, one not, along the line: a sawtooth of ground under the deck's end)
	// (only a road at the deck's own height, the one that leads onto it: not a raised road that passes under the bridge)
	if anyBridge {
		onb := make([]bool, n*n)
		for i, v := range ybimg {
			onb[i] = v > -1e8
		}
		_, bz, bx := EDT(onb, n, n)
		for i := range d {
			yb := ybimg[int(bz[i])*n+int(bx[i])]
			if fimg[i] > 0 && float64(Y[i])-c.H[i] > 1.0 && math.Abs(float64(Y[i]-yb)) < 1.5 {
				bridge[i] = true
			}
		}
	}
	for i := range d {
		inside[i] = d[i] <= float64(HW[i]) && !bridge[i]
		if inside[i] {
			m[i] = 1
		}
		ym[i] = Y[i] * m[i]
	}
	// smooth the piecewise-constant target along the street, within the flat strip only
	gy, gm := ndGaussian(ym, n, n, 1.5), ndGaussian(m, n, n, 1.5)
	H0 := append([]float64(nil), c.H...)
	for i := range d {
		if inside[i] {
			c.H[i] = float64(gy[i] / max(gm[i], float32(1e-3)))
		}
	}
	// shoulders: fill or cut eases back to the natural ground over 1.5 m per metre of height difference
	for i := range d {
		var delta float64
		if c.h32 {
			delta = float64(Y[i] - float32(c.H[i]))
		} else {
			delta = float64(Y[i]) - c.H[i]
		}
		lb := math.Max(3.0, float64(float32(math.Abs(delta))*float32(1.5)))
		t := math.Min(math.Max((d[i]-float64(HW[i]))/lb, 0), 1)
		t = t * t * (3 - 2*t)
		if !inside[i] && !bridge[i] && t < 1 && c.cover[i] != CoverWaterbed {
			c.H[i] = float64(Y[i])*(1-t) + c.H[i]*t
		}
	}
	c.h32 = false
	// the ends of embankments at a raised bridge: the ground nearest the bridge got no shoulder, so the fill stopped in a cliff along
	// the abutment line, beside the deck and under it. There the slope goes on round the end of the fill (a spill-through slope,
	// as under the ends of Tashkent's overpasses), measured from the edge of the raised strip, and only ever fills.
	if anyBridge {
		emb, anyEmb, anyCone := make([]bool, n*n), false, false
		for i := range d {
			if inside[i] && float64(gy[i]/max(gm[i], float32(1e-3)))-H0[i] > 1.0 {
				emb[i], anyEmb = true, true
			}
			f := int(fz[i])*n + int(fx[i])
			if bridge[i] && (limg[f] == 1 || limg[i] == 1) {
				anyCone = true
			}
		}
		if anyEmb && anyCone {
			d3, z3, x3 := EDT(emb, n, n)
			H1 := append([]float64(nil), c.H...)
			for i := range d {
				f := int(fz[i])*n + int(fx[i])
				if !bridge[i] || !(limg[f] == 1 || limg[i] == 1) || c.cover[i] == CoverWaterbed {
					continue
				}
				y3 := H1[int(z3[i])*n+int(x3[i])]
				dh := y3 - H0[i]
				if dh <= 0.3 {
					continue
				}
				t3 := math.Min(math.Max(d3[i]*FCell/math.Max(3.0, dh*1.5), 0), 1)
				t3 = t3 * t3 * (3 - 2*t3)
				if t3 < 1 {
					c.H[i] = math.Max(c.H[i], y3*(1-t3)+H0[i]*t3)
				}
			}
		}
	}
	if anyBridge {
		c.deckEnds(H0)
	}
	// street corridors that have their own surface mesh (the terrain under them is hidden)
	if b.in.StreetCover != nil {
		img := make([]bool, n*n)
		for tx := int(math.Floor((c.X0 - 8) / T)); tx <= int(math.Floor((c.xl+8)/T)); tx++ {
			for tz := int(math.Floor((c.Z0 - 8) / T)); tz <= int(math.Floor((c.zl+8)/T)); tz++ {
				if g, ok := b.in.StreetCover[[2]int{tx, tz}]; ok {
					PaintPolys(n, n, 0, 0, n-1, n-1, g, c.X0, c.Z0, FCell, func(x, y int) { img[y*n+x] = true })
				}
			}
		}
		for i, v := range img {
			if v {
				c.cover[i] = CoverStreet
			}
		}
	}
}

// deckEnds: at the end of a raised deck the ground of the approach stays at the road's height up to the deck and 1.9 m under it,
// so the 2 m raster's drop to the ground below happens inside the abutment (public/src/w/tilebuild.js: 3.6 m thick, its top 1 m
// under the road, reaching 3 m under the deck). Before, the drop began on the approach: the road surface lying on the ground
// sagged up to half a metre in the last 2 m before the deck, and the abutment's top showed in the step. H0: the ground before
// the streets were graded (a deck end over ground less than 2 m below it is left alone).
func (c *chunk) deckEnds(H0 []float64) {
	b, n := c.b, c.n
	bb := Box{c.X0 - 30, c.Z0 - 30, c.xl + 30, c.zl + 30} // ends just outside the chunk reach into it
	idx := b.rtree.QueryFn(bb, func(i int) bool { return bakeLineHitsBox(b.lines[i], bb) })
	near := func(p Pt, self int) bool { // a road at grade (not a deck, not a tunnel) ends or passes at p: the deck's approach
		for _, j := range idx {
			if j == self || b.in.Ways[j].Bridge {
				continue
			}
			for k, q := range b.lines[j] {
				if math.Hypot(q.X-p.X, q.Y-p.Y) < 0.5 && (b.in.Ways[j].Dr == nil || b.in.Ways[j].Dr[k] <= 0) {
					return true
				}
			}
		}
		return false
	}
	for _, i := range idx {
		w := b.in.Ways[i]
		D := b.lines[i]
		if !w.Bridge || w.Lift <= 0 || len(D) < 2 || len(w.Y) != len(D) {
			continue
		}
		for _, end := range [2]int{0, len(D) - 1} {
			nb := 1
			if end > 0 {
				nb = len(D) - 2
			}
			E, Q := D[end], D[nb]
			L := math.Hypot(Q.X-E.X, Q.Y-E.Y)
			if L < 1e-6 || !near(E, i) {
				continue
			}
			tx, tz := (Q.X-E.X)/L, (Q.Y-E.Y)/L
			ye, sl := w.Y[end], (w.Y[nb]-w.Y[end])/L // the road's height at the end and its rise per metre into the deck
			gx, gz := int(math.Round((E.X+tx*4-c.X0)/FCell)), int(math.Round((E.Y+tz*4-c.Z0)/FCell))
			if gx >= 0 && gx < n && gz >= 0 && gz < n && H0[gz*n+gx] > ye-2 {
				continue // the deck is not high over the ground here
			}
			hw := streetHalf(w) + 0.7
			r := hw + 3
			x0, x1 := int(math.Floor((E.X-r-c.X0)/FCell)), int(math.Ceil((E.X+r-c.X0)/FCell))
			z0, z1 := int(math.Floor((E.Y-r-c.Z0)/FCell)), int(math.Ceil((E.Y+r-c.Z0)/FCell))
			for yy := max(z0, 0); yy <= min(z1, n-1); yy++ {
				for x := max(x0, 0); x <= min(x1, n-1); x++ {
					k := yy*n + x
					px, pz := c.X0+float64(x)*FCell-E.X, c.Z0+float64(yy)*FCell-E.Y
					a, cr := px*tx+pz*tz, math.Abs(-px*tz+pz*tx)
					if cr > hw || a < -2.5 || a >= 1.95 || c.cover[k] == CoverWaterbed {
						continue
					}
					y := ye + sl*a - 0.05
					if a >= 0 {
						y -= 0.07 // under the deck: clear of its road surface
					}
					c.H[k] = math.Max(c.H[k], y)
				}
			}
		}
	}
	c.h32 = false
}

// padRing: the outline of a pad grown by 1.2 m with mitred corners (computed once per pad).
func padRing(ps []Pad, cache []atomic.Pointer[Ring], i int) Ring {
	if r := cache[i].Load(); r != nil {
		return *r
	}
	g := ps[i].P.Buffer(1.2, BufferOpt{Join: JoinMitre})
	var r Ring
	best := -1.0
	for _, p := range g {
		if a := p[0].Area(); a > best {
			best, r = a, p[0]
		}
	}
	cache[i].Store(&r)
	return r
}

// building pads (stage 8): the ground under every footprint is levelled to the building's base height. force: set pieces
// that also level footpaths (never water).
func (c *chunk) levelPads(ps []Pad, tree *STRTree, cache []atomic.Pointer[Ring], force bool) {
	n := c.n
	idx := tree.Query(c.box())
	if len(idx) == 0 {
		return
	}
	yl := make([]float32, n*n)
	for i := range yl {
		yl[i] = -1e9
	}
	// overlapping pads: the later one in the list wins. List order, not the spatial index's order (which depends on the
	// whole set), so removing one building (a map patch) changes only the ground under it
	for _, i := range idx {
		r := padRing(ps, cache, i)
		ext := PixRing(r, c.X0, c.Z0, FCell)
		if len(ext) < 3 {
			continue
		}
		v := float32(ps[i].Y)
		PolySpans(n, n, ext, func(y, a, b int) {
			row := yl[y*n:]
			for x := a; x <= b; x++ {
				row[x] = v
			}
		})
	}
	on := make([]bool, n*n)
	hit := false
	for i, v := range yl {
		if v > -1e8 {
			on[i], hit = true, true
		}
	}
	if !hit {
		return
	}
	d, fz, fx := EDT(on, n, n)
	for i := range d {
		Y := float64(yl[int(fz[i])*n+int(fx[i])])
		t := math.Min(math.Max(d[i]*FCell/4.0, 0), 1)
		t = t * t * (3 - 2*t)
		cv := c.cover[i]
		free := cv != CoverWaterbed && (force || cv != CoverStreet)
		if free && t < 1 {
			c.H[i] = Y*(1-t) + c.H[i]*t
		}
		if on[i] && free {
			c.cover[i] = CoverPad
		}
	}
	c.h32 = false
}

// covered road tunnels (stage 3): the ground over a tunnel never lies below its roof. The depth was measured from the
// natural ground; a building pad levelled lower than that (a large footprint on a slope) would leave the roof sticking out
// of it. Runs after the pads and before the open cuts are carved (a portal's mouth stays carved).
func (c *chunk) coverTunnels() {
	n := c.n
	for _, w := range c.b.tun {
		D, Y, cov := w.Line(), w.Y, w.Cov
		clear, roof := w.Tp[0], w.Tp[1]
		R := w.W/2 + 0.5 + 0.4 // wall face + wall
		bx := PtsBox(D)
		if bx.X1 < c.X0-R || bx.X0 > c.xl+R || bx.Y1 < c.Z0-R || bx.Y0 > c.zl+R {
			continue
		}
		for k := 0; k+1 < len(D); k++ {
			if !cov[k] || !cov[k+1] {
				continue
			}
			a, bp := D[k], D[k+1]
			dx, dz := bp.X-a.X, bp.Y-a.Y
			L2 := dx*dx + dz*dz
			if L2 < 1e-9 {
				continue
			}
			i0 := max(0, int(math.Floor((math.Min(a.X, bp.X)-R-c.X0)/FCell)))
			i1 := min(n-1, int(math.Floor((math.Max(a.X, bp.X)+R-c.X0)/FCell))+1)
			j0 := max(0, int(math.Floor((math.Min(a.Y, bp.Y)-R-c.Z0)/FCell)))
			j1 := min(n-1, int(math.Floor((math.Max(a.Y, bp.Y)+R-c.Z0)/FCell))+1)
			sl := math.Sqrt(L2)
			for j := j0; j <= j1; j++ {
				gz := c.Z0 + float64(j)*FCell
				for i := i0; i <= i1; i++ {
					gx := c.X0 + float64(i)*FCell
					t := ((gx-a.X)*dx + (gz-a.Y)*dz) / L2
					if !(t >= 0 && t <= 1 && math.Abs((gx-a.X)*dz-(gz-a.Y)*dx)/sl <= R) {
						continue
					}
					top := Y[k] + math.Min(math.Max(t, 0), 1)*(Y[k+1]-Y[k]) + clear + roof + 0.05
					p := j*n + i
					if top > c.H[p] {
						c.set(p, top)
					}
				}
			}
		}
	}
}

// open cuts of road tunnel ramps (stage 3b)
func (c *chunk) carveCuts() {
	n := c.n
	for _, ci := range c.b.ctree.Query(c.box()) {
		r := &c.b.in.Cuts[ci]
		D, Y, R := r.D, r.Y, r.R
		bx := PtsBox(D)
		x0, z0, x1, z1 := bx.X0-R-2, bx.Y0-R-2, bx.X1+R+2, bx.Y1+R+2
		i0, i1 := max(0, int(math.Floor((x0-c.X0)/FCell))), min(n-1, int(math.Floor((x1-c.X0)/FCell))+1)
		j0, j1 := max(0, int(math.Floor((z0-c.Z0)/FCell))), min(n-1, int(math.Floor((z1-c.Z0)/FCell))+1)
		if i1 < i0 || j1 < j0 {
			continue
		}
		m := len(D) - 1
		for j := j0; j <= j1; j++ {
			gz := c.Z0 + float64(j)*FCell
			for i := i0; i <= i1; i++ {
				gx := c.X0 + float64(i)*FCell
				best, yb, past := 1e9, 0.0, false
				for k := 0; k < m; k++ {
					a, b := D[k], D[k+1]
					dx, dz := b.X-a.X, b.Y-a.Y
					L2 := dx*dx + dz*dz
					if L2 < 1e-9 {
						continue
					}
					t := ((gx-a.X)*dx + (gz-a.Y)*dz) / L2
					tc := math.Min(math.Max(t, 0), 1)
					dist := math.Hypot(gx-(a.X+tc*dx), gz-(a.Y+tc*dz))
					if dist < best {
						best, yb = dist, Y[k]+tc*(Y[k+1]-Y[k])
						// flat ends (at grade, at a portal): nearest to the end and beyond it
						past = (k == 0 && r.Caps[0] && t < 0) || (k == m-1 && r.Caps[1] && t > 1)
					}
				}
				if best <= R && !past {
					p := j*n + i
					if yb-0.3 < c.H[p] {
						c.set(p, yb-0.3)
					}
					c.cover[p] = CoverPaved
				}
			}
		}
	}
}

// Encode: the tile file's bytes before compression: delta-coded int16 heights in cm, then the cover classes.
func (t *TileRaster) Encode() []byte {
	q := make([]int32, len(t.H))
	for i, h := range t.H {
		var v float64
		if t.h32 {
			v = float64(float32(h) * 100)
		} else {
			v = h * 100
		}
		q[i] = int32(math.Min(math.Max(math.RoundToEven(v), -32000), 32000))
	}
	buf := make([]byte, 0, 3*len(q))
	for y := 0; y < BakeN; y++ {
		for x := 0; x < BakeN; x++ {
			i := y*BakeN + x
			d := q[i]
			if x > 0 {
				d -= q[i-1]
			} else if y > 0 {
				d -= q[i-BakeN]
			}
			buf = binary.LittleEndian.AppendUint16(buf, uint16(int16(d)))
		}
	}
	return append(buf, t.Cover...)
}

// Write: the tile as <dir>/<tx>_<tz>.bin.gz.
func (t *TileRaster) Write(dir string, tx, tz int) error {
	var bb bytes.Buffer
	z, _ := gzip.NewWriterLevel(&bb, 6)
	z.Name = fmt.Sprintf("%d_%d.bin", tx, tz)
	z.Write(t.Encode())
	z.Close()
	return os.WriteFile(filepath.Join(dir, fmt.Sprintf("%d_%d.bin.gz", tx, tz)), bb.Bytes(), 0o644)
}

// Bake: every chunk that holds tiles of the range tx0, tz0, tx1, tz1 (nil: the whole map) baked on `workers` goroutines;
// the tiles of the range written to dir (public/world/tiles). Returns the number of tiles written.
func (b *Baker) Bake(dir string, rng *[4]int, workers int, log func(...any)) (int, error) {
	a := [4]int{math.MaxInt, math.MaxInt, math.MinInt, math.MinInt}
	if rng != nil {
		a = *rng
	} else {
		for _, t := range b.in.Tiles {
			a[0], a[1], a[2], a[3] = min(a[0], t[0]), min(a[1], t[1]), max(a[2], t[0]), max(a[3], t[1])
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return 0, err
	}
	c0x, c0z := floorDiv(a[0], bakeChunk)*bakeChunk, floorDiv(a[1], bakeChunk)*bakeChunk
	var jobs [][2]int
	for cz := c0z; cz <= a[3]; cz += bakeChunk {
		for cx := c0x; cx <= a[2]; cx += bakeChunk {
			has := false
			for j := 0; j < bakeChunk && !has; j++ {
				for i := 0; i < bakeChunk && !has; i++ {
					has = b.tileset[[2]int{cx + i, cz + j}]
				}
			}
			if has {
				jobs = append(jobs, [2]int{cx, cz})
			}
		}
	}
	workers = max(1, min(workers, len(jobs)))
	var next, done, ntile atomic.Int64
	var mu sync.Mutex
	var firstErr error
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				k := int(next.Add(1)) - 1
				if k >= len(jobs) {
					return
				}
				for t, tr := range b.BakeChunk(jobs[k][0], jobs[k][1]) {
					if a[0] <= t[0] && t[0] <= a[2] && a[1] <= t[1] && t[1] <= a[3] {
						if err := tr.Write(dir, t[0], t[1]); err != nil {
							mu.Lock()
							if firstErr == nil {
								firstErr = err
							}
							mu.Unlock()
						}
						ntile.Add(1)
					}
				}
				if d := done.Add(1); d%20 == 0 && log != nil {
					log("chunks", d, "/", len(jobs))
				}
			}
		}()
	}
	wg.Wait()
	if firstErr != nil {
		return int(ntile.Load()), firstErr
	}
	if log != nil {
		log("baked", ntile.Load(), "tiles")
	}
	return int(ntile.Load()), nil
}
