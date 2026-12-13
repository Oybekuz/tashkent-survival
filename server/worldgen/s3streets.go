package worldgen

import (
	"bytes"
	"encoding/json"
	"math"
	"runtime"
	"sort"
	"sync"
)

// Stage 3b — street surfaces (tools/world/s3b_streets.py). Turns the road network into ground polygons per tile:
// carriageways, kerbs, irrigation ditches (ariq), verges, pavements, plus centre-line records and bridge records.
//
// Tile records (decimetres from the tile corner; heights in cm; polygons are [outer ring, hole, ...] of flat [x, z, ...]):
//
//	sa  asphalt of main roads        sb  asphalt of minor roads, yards and lanes     sd  dirt tracks
//	sk  kerb stones (top +0.15 m)    sq  ariq channels (0.6 m wide, 0.4 m deep)       sv  verge (earth strip, +0.10 m)
//	sw  pavement / footpaths (+0.15 m)
//	r   centre lines: [cls, width_dm, flags, lanes, name or 0, [x, z, y, ...]]   flags: 1 bridge, 2 one-way, 4 tunnel, 8 lit,
//	    16 below its surface (tunnel or ramp)
//	br  bridges (whole way, in the tile of its midpoint): [cls, width_dm, flags, walk_dm, lift_cm, structure id,
//	    [tx0, tz0, tx1, tz1] end directions x1000, [x, z, y, g, ...]]   g = natural ground height (cm)
//	rt  depressed way parts: [cls, hw_dm, wall_dm, clear_cm, roof_cm, first sample index, [x, z, y, yl, yr, state, tx, tz, ...], n]
//	rh  portals: [x, z, y, ys, ux, uz, wall_dm, clear_cm, roof_cm, own]
//	rs  pavement slabs at ground level beside open cuts: [[x, z, y, ...] outer, [hole] ...]
//	rf  walkable slab strips: [cx, cz, ux, uz, hx_dm, hz_dm, y_cm, gx, gz]
//
// Also: roadcuts (trench polygons, slab footprints, open-cut centre lines) and the street cover per tile (the corridor
// shrunk by 1 m, for the terrain bake and the green stage).

const (
	kerbH, ariqW                            = 0.15, 0.6
	cutGap, wallT, slabW, carveR, portalExt = 0.5, 0.4, 6.0, 2.9, 3.5
	streetMargin                            = 45.0
)

var streetSides = map[int][2]float64{CTrunk: {2.5, 2.5}, CPrimary: {2.5, 3.0}, CSecondary: {2.0, 2.5}, CTertiary: {1.5, 2.0}, CResidential: {1.0, 1.5}}

func isMajor(c int) bool { return inK(c, CTrunk, CPrimary, CSecondary, CTertiary, CLink) }
func isWalk(c int) bool  { return inK(c, CPedestrian, CFoot, CSteps) }

// CrossSection: the street furniture strip widths of a way: ariq, verge, walk for the right and left side.
func (w *Way) CrossSection() {
	_, side := streetSides[w.Cls]
	w.Kerb = side || w.Cls == CLink || w.Cls == CService
	if w.Bridge {
		if side {
			w.R, w.L = [3]float64{0, 0, 1.5}, [3]float64{0, 0, 1.5}
		} else {
			w.R, w.L = [3]float64{}, [3]float64{}
		}
		return
	}
	if !side || w.Tunnel {
		w.R, w.L = [3]float64{}, [3]float64{}
		return
	}
	s := streetSides[w.Cls]
	q := 0.0
	if w.Cls != CTrunk && H01(w.ID, "ariq") < 0.7 {
		q = ariqW
	}
	full := [3]float64{q, s[0], s[1]}
	w.R, w.L = full, full
	if w.Oneway && w.Cls <= CTertiary {
		w.L = [3]float64{0, 1.2, 0} // the left of a one-way carriageway is the median
	}
}

// states: per dense sample 0 at grade, 1 open cut, 2 covered; nil for a way that never leaves the surface.
func (w *Way) states() []int {
	mx := 0.0
	for _, d := range w.Dr {
		mx = math.Max(mx, d)
	}
	if mx <= 0 {
		return nil
	}
	st := make([]int, len(w.Dr))
	for i, d := range w.Dr {
		if d > 0 {
			st[i] = 1
		}
		if w.Cov != nil && w.Cov[i] {
			st[i] = 2
		}
	}
	return st
}

func streetRuns(mask []bool) [][2]int {
	var out [][2]int
	for i := 0; i < len(mask); {
		if mask[i] {
			j := i
			for j+1 < len(mask) && mask[j+1] {
				j++
			}
			out = append(out, [2]int{i, j})
			i = j + 1
		} else {
			i++
		}
	}
	return out
}

// CutRun: the open cut of a road tunnel ramp.
type CutRun struct {
	D    []Pt
	Y    []float64
	R    float64
	Way  int
	Wf   float64
	Caps [2]bool
	ext  Line
}

type RoadCuts struct {
	Trench []MPoly
	Foot   []MPoly
	Runs   []*CutRun
}

type cutRunJSON struct {
	D    *ND     `json:"D"`
	Y    *ND     `json:"y"`
	R    float64 `json:"R"`
	Way  int     `json:"way"`
	Wf   float64 `json:"wf"`
	Caps [2]bool `json:"caps"`
}
type roadCutsJSON struct {
	Trench []*Geom       `json:"trench"`
	Foot   []*Geom       `json:"foot"`
	Runs   []*cutRunJSON `json:"runs"`
}

func (c *RoadCuts) MarshalJSON() ([]byte, error) {
	j := roadCutsJSON{Trench: []*Geom{}, Foot: []*Geom{}, Runs: []*cutRunJSON{}}
	for _, m := range c.Trench {
		j.Trench = append(j.Trench, GMPoly(m))
	}
	for _, m := range c.Foot {
		j.Foot = append(j.Foot, GMPoly(m))
	}
	for _, r := range c.Runs {
		j.Runs = append(j.Runs, &cutRunJSON{ptsND(r.D), vecND(r.Y), r.R, r.Way, r.Wf, r.Caps})
	}
	return json.Marshal(j)
}
func (c *RoadCuts) UnmarshalJSON(b []byte) error {
	var j roadCutsJSON
	if err := json.Unmarshal(b, &j); err != nil {
		return err
	}
	*c = RoadCuts{}
	for _, g := range j.Trench {
		c.Trench = append(c.Trench, g.MPoly())
	}
	for _, g := range j.Foot {
		c.Foot = append(c.Foot, g.MPoly())
	}
	for _, r := range j.Runs {
		c.Runs = append(c.Runs, &CutRun{D: r.D.Pts(), Y: r.Y.vec(), R: r.R, Way: r.Way, Wf: r.Wf, Caps: r.Caps})
	}
	return nil
}

// TileRec: one tile's records (key -> list of records), keys in the order they were first added (as a Python dict).
type TileRec struct {
	keys []string
	m    map[string][]any
}

func (r *TileRec) Add(k string, v ...any) {
	if r.m == nil {
		r.m = map[string][]any{}
	}
	if _, ok := r.m[k]; !ok {
		r.keys = append(r.keys, k)
	}
	r.m[k] = append(r.m[k], v...)
}
func (r *TileRec) Get(k string) []any { return r.m[k] }
func (r *TileRec) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, k := range r.keys {
		if i > 0 {
			b.WriteByte(',')
		}
		kb, _ := json.Marshal(k)
		vb, err := json.Marshal(r.m[k])
		if err != nil {
			return nil, err
		}
		b.Write(kb)
		b.WriteByte(':')
		b.Write(vb)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// StreetsOut: the stage's results.
type StreetsOut struct {
	Tiles KV[[2]int, *TileRec] // in the order of the world's tiles
	Cover KV[[2]int, *Geom]    // street corridors shrunk by 1 m, per tile that has streets
	Cuts  *RoadCuts
	cover map[[2]int]MPoly
}

func r10(v float64) int   { return int(PyRound(v * 10)) }
func r100(v float64) int  { return int(PyRound(v * 100)) }
func r1000(v float64) int { return int(PyRound(v * 1000)) }
func tileKey(x, z float64) [2]int {
	return [2]int{int(math.Floor(x / T)), int(math.Floor(z / T))}
}
func ptKey1(p Pt) string { return pyRoundKey(p.X, 1) + "," + pyRoundKey(p.Y, 1) }

func unit(d Pt) Pt {
	l := math.Max(math.Hypot(d.X, d.Y), 1e-6)
	return Pt{d.X / l, d.Y / l}
}

// singleSided: shapely line.buffer(d, quad_segs=q, single_sided=True) for d > 0 (the left of the line's direction).
func singleSided(l Line, d float64, q int) MPoly {
	var parts MPoly
	for i := 0; i+1 < len(l); i++ {
		a, b := l[i], l[i+1]
		if a == b {
			continue
		}
		u := unit(Pt{b.X - a.X, b.Y - a.Y})
		n := Pt{-u.Y * d, u.X * d}
		parts = append(parts, Poly{Ring{a, b, {b.X + n.X, b.Y + n.Y}, {a.X + n.X, a.Y + n.Y}}})
	}
	// the outer side of a turn: a round join
	for i := 1; i+1 < len(l); i++ {
		a, v, b := l[i-1], l[i], l[i+1]
		if a == v || v == b {
			continue
		}
		if orient(a, v, b) >= 0 {
			continue
		}
		a0 := math.Atan2(v.Y-a.Y, v.X-a.X) + math.Pi/2
		a1 := math.Atan2(b.Y-v.Y, b.X-v.X) + math.Pi/2
		for a1 > a0 {
			a1 -= 2 * math.Pi
		}
		steps := max(1, int(math.Ceil((a0-a1)/(math.Pi/2/float64(q)))))
		r := Ring{v}
		for k := 0; k <= steps; k++ {
			t := a0 + (a1-a0)*float64(k)/float64(steps)
			r = append(r, Pt{v.X + d*math.Cos(t), v.Y + d*math.Sin(t)})
		}
		parts = append(parts, Poly{r})
	}
	return Union(parts)
}

// sided: a polygon reaching dr to the right and dl to the left of the lines (map view; z grows south, so shapely's left
// is the driver's right).
func sided(ls []Line, dr, dl float64) MPoly {
	if math.Abs(dr-dl) < 1e-6 {
		return BufferLines(ls, dr, BufferOpt{QuadSegs: 2})
	}
	var g MPoly
	for _, l := range ls {
		if dr > 0 {
			g = append(g, singleSided(l, dr, 2)...)
		}
		if dl > 0 {
			r := append(Line{}, l...)
			reverse(r)
			g = append(g, singleSided(r, dl, 2)...)
		}
	}
	if len(g) == 0 {
		return nil
	}
	return Union(g).Buffer(0.01, BufferOpt{})
}

func boxPoly(x0, z0, x1, z1 float64) MPoly { return MPoly{Poly{Box{x0, z0, x1, z1}.Ring()}} }
func clipBox(g MPoly, x0, z0, x1, z1 float64) MPoly {
	if len(g) == 0 {
		return nil
	}
	return Intersection(g, boxPoly(x0, z0, x1, z1))
}

// lineHitsBox: does the polyline touch the box.
func lineHitsBox(l Line, b Box) bool {
	if !PtsBox(l).Intersects(b) {
		return false
	}
	for i := 0; i+1 < len(l); i++ {
		if segHitsBox(l[i], l[i+1], b) {
			return true
		}
	}
	return len(l) == 1 && b.Contains(l[0])
}
func segHitsBox(a, c Pt, b Box) bool { _, _, ok := segClip(a, c, b); return ok }

// ringsDm: polygons as decimetre rings relative to the tile corner (simplified 4 cm; outer rings clockwise as GEOS gives).
func ringsDm(g MPoly, tx, tz int, minarea float64) [][][]int {
	var out [][][]int
	ox, oz := float64(tx)*T, float64(tz)*T
	enc := func(r Ring, outer bool) []int {
		if (r.SignedArea() > 0) == outer {
			r = append(Ring{}, r...)
			reverse(r)
		}
		f := make([]int, 0, 2*len(r))
		for _, p := range r {
			f = append(f, r10(p.X-ox), r10(p.Y-oz))
		}
		return f
	}
	for _, p := range g {
		if p.Area() < minarea {
			continue
		}
		for _, q := range p.Simplify(0.04) {
			rec := [][]int{enc(q[0], true)}
			for _, h := range q[1:] {
				if h.Area() > 0.05 {
					rec = append(rec, enc(h, false))
				}
			}
			out = append(out, rec)
		}
	}
	return out
}

func (m MPoly) Length() float64 {
	s := 0.0
	for _, p := range m {
		s += p.Length()
	}
	return s
}
func linesLen(ls []Line) float64 {
	s := 0.0
	for _, l := range ls {
		s += l.Length()
	}
	return s
}

// Streets: stage 3b. Fills in the ways' cross sections (and wf of depressed ways).
func (w *World) Streets(R *Roads) *StreetsOut {
	ways := R.Ways
	for _, wy := range ways {
		wy.CrossSection()
	}
	lines := make([]Line, len(ways))
	lb := make([]Box, len(ways))
	for i, wy := range ways {
		lines[i] = Line(wy.D)
		lb[i] = lines[i].Box()
	}
	tree := NewSTRTree(lb)
	tileset := map[[2]int]bool{}
	for _, t := range w.Tiles {
		tileset[t] = true
	}

	// ------------------------------------------------------------ road tunnels and ramps
	type portal struct {
		p, u  Pt
		y, ys float64
		wf    float64
		tp    [2]float64
		way   int
	}
	pieces := make([][]Line, len(ways)) // per way: its at-grade parts (or the whole line)
	covKey := map[string]bool{}         // positions of covered samples: an open cut that ends on one meets its tunnel there
	for _, wy := range ways {
		for i, c := range wy.Cov {
			if c {
				covKey[ptKey1(wy.D[i])] = true
			}
		}
	}
	cuts := &RoadCuts{}
	var portals []portal
	sts := make([][]int, len(ways))
	for wi, wy := range ways {
		st := wy.states()
		sts[wi] = st
		if st == nil {
			pieces[wi] = []Line{lines[wi]}
			continue
		}
		D := wy.D
		n := len(D)
		at := make([]bool, n)
		open := make([]bool, n)
		for i, s := range st {
			at[i], open[i] = s == 0, s == 1
		}
		for _, r := range streetRuns(at) {
			if r[1] > r[0] {
				pieces[wi] = append(pieces[wi], Line(D[r[0]:r[1]+1]))
			}
		}
		wf := wy.W/2 + cutGap
		wy.Wf = wf
		for _, r := range streetRuns(open) {
			i0, i1 := max(0, r[0]-1), min(n-1, r[1]+1)
			if i1 <= i0 {
				continue
			}
			core := append([]Pt{}, D[i0:i1+1]...)
			pts := append([]Pt{}, core...)
			caps := [2]bool{true, true} // flat end (false: the cut goes on in the next way)
			for k, co := range [2][2]int{{i0, i0 + 1}, {i1, i1 - 1}} {
				c, o := co[0], co[1]
				front := k == 0
				isEnd := c == 0 || c == n-1
				isPortal := st[c] == 2 || (isEnd && covKey[ptKey1(D[c])])
				if isEnd && st[c] == 1 && wy.Dr[c] > 0 && !isPortal {
					caps[k] = false
				}
				if isPortal { // portal at sample c, the tunnel continues away from o
					u := unit(Pt{D[c].X - D[o].X, D[c].Y - D[o].Y})
					portals = append(portals, portal{D[c], u, wy.Y[c], wy.Ys[c], wf, *wy.Tp, wi})
					e := Pt{D[c].X + u.X*portalExt, D[c].Y + u.Y*portalExt}
					if front {
						pts = append([]Pt{e}, pts...)
					} else {
						pts = append(pts, e)
					}
				}
			}
			tr := Line(core).Buffer(wf, BufferOpt{Cap: CapFlat, QuadSegs: 2})
			ft := Line(pts).Buffer(wf+slabW, BufferOpt{Cap: CapFlat, QuadSegs: 2})
			for k, c := range [2]int{i0, i1} {
				if !caps[k] {
					tr = Union(tr, BufferPt(D[c], wf, 4))
					ft = Union(ft, BufferPt(D[c], wf+slabW, 4))
				}
			}
			cuts.Trench = append(cuts.Trench, tr)
			cuts.Foot = append(cuts.Foot, ft)
			ys := append([]float64{}, wy.Y[i0:i1+1]...)
			cuts.Runs = append(cuts.Runs, &CutRun{D: core, Y: ys, R: wf + carveR, Way: wi, Wf: wf, Caps: caps, ext: Line(pts)})
		}
	}
	var footU, trenchU, slabU MPoly
	for _, f := range cuts.Foot {
		footU = append(footU, f...)
	}
	for _, t := range cuts.Trench {
		trenchU = append(trenchU, t...)
	}
	footU, trenchU = Union(footU), Union(trenchU)
	slabU = Difference(footU, trenchU)
	fb := make([]Box, len(cuts.Foot))
	for i, f := range cuts.Foot {
		fb[i] = f.Box()
	}
	ftree := NewSTRTree(fb)
	w.Logf("road tunnels: open-cut runs %d portals %d slab m2 %.0f", len(cuts.Runs), len(portals), slabU.Area())

	// ------------------------------------------------------------ street polygons per tile (parallel, deterministic)
	recs := make([]*TileRec, len(w.Tiles))
	covers := make([]MPoly, len(w.Tiles))
	var next int64 = -1
	var mu sync.Mutex
	var wg sync.WaitGroup
	for k := 0; k < runtime.GOMAXPROCS(0); k++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				mu.Lock()
				next++
				i := int(next)
				mu.Unlock()
				if i >= len(w.Tiles) {
					return
				}
				recs[i], covers[i] = w.streetTile(w.Tiles[i], ways, pieces, tree, lb, cuts.Foot, ftree, fb)
			}
		}()
	}
	wg.Wait()
	out := &StreetsOut{Cuts: cuts, cover: map[[2]int]MPoly{}}
	idx := map[[2]int]int{}
	for i, t := range w.Tiles {
		idx[t] = i
		if recs[i] == nil {
			recs[i] = &TileRec{}
		}
	}
	add := func(k [2]int, key string, v any) bool {
		i, ok := idx[k]
		if !ok {
			return false
		}
		recs[i].Add(key, v)
		return true
	}

	// ------------------------------------------------------------ centre lines and bridges
	nr, nb := 0, 0
	type endRef struct{ wi, e int }
	ends := map[string][]endRef{}
	for wi, wy := range ways {
		if !wy.Bridge || len(wy.D) < 2 {
			continue
		}
		ends[ptKey1(wy.D[0])] = append(ends[ptKey1(wy.D[0])], endRef{wi, 0})
		ends[ptKey1(wy.D[len(wy.D)-1])] = append(ends[ptKey1(wy.D[len(wy.D)-1])], endRef{wi, 1})
	}
	endVec := func(D []Pt, e int) Pt {
		if e == 0 {
			return unit(Pt{D[1].X - D[0].X, D[1].Y - D[0].Y})
		}
		n := len(D)
		return unit(Pt{D[n-1].X - D[n-2].X, D[n-1].Y - D[n-2].Y})
	}
	endDir := func(wi, e int) Pt { // direction of travel at a bridge way's end, averaged with the bridge way that continues it
		D := ways[wi].D
		a := endVec(D, e)
		p := D[0]
		if e == 1 {
			p = D[len(D)-1]
		}
		var others []endRef
		for _, o := range ends[ptKey1(p)] {
			if o.wi != wi {
				others = append(others, o)
			}
		}
		if len(others) == 1 {
			b := endVec(ways[others[0].wi].D, others[0].e)
			if (others[0].e == 0) == (e == 0) {
				b = Pt{-b.X, -b.Y}
			}
			if a.X*b.X+a.Y*b.Y > 0.5 {
				a = Pt{a.X + b.X, a.Y + b.Y}
				l := math.Hypot(a.X, a.Y)
				a = Pt{a.X / l, a.Y / l}
			}
		}
		return a
	}
	for wi, wy := range ways {
		D, y := wy.D, wy.Y
		if len(D) < 2 {
			continue
		}
		flags := 0
		if wy.Bridge {
			flags |= 1
		}
		if wy.Oneway {
			flags |= 2
		}
		if wy.Tunnel {
			flags |= 4
		}
		if wy.Lit {
			flags |= 8
		}
		for _, d := range wy.Dr {
			if d > 0 {
				flags |= 16
				break
			}
		}
		var name any = 0
		if wy.Name != "" {
			name = wy.Name
		}
		emit := func(k [2]int, i0, i1 int) {
			if !tileset[k] {
				return
			}
			pts := make([]int, 0, 3*(i1-i0+1))
			for i := i0; i <= i1; i++ {
				pts = append(pts, r10(D[i].X-float64(k[0])*T), r10(D[i].Y-float64(k[1])*T), r100(y[i]))
			}
			add(k, "r", []any{wy.Cls, r10(wy.W), flags, wy.Lanes, name, pts})
			nr++
		}
		// split the profile into per-tile runs (by segment midpoint)
		var cur [2]int
		has := false
		i0 := 0
		for i := 0; i+1 < len(D); i++ {
			k := tileKey((D[i].X+D[i+1].X)/2, (D[i].Y+D[i+1].Y)/2)
			if !has {
				cur, has = k, true
			}
			if k != cur {
				emit(cur, i0, i)
				cur, i0 = k, i
			}
		}
		if has {
			emit(cur, i0, len(D)-1)
		}
		if wy.Bridge {
			mid := D[len(D)/2]
			k := tileKey(mid.X, mid.Y)
			if !tileset[k] {
				continue
			}
			pts := make([]int, 0, 4*len(D))
			for i, p := range D {
				pts = append(pts, r10(p.X-float64(k[0])*T), r10(p.Y-float64(k[1])*T), r100(y[i]), r100(w.Ground(p.X, p.Y)))
			}
			d0, d1 := endDir(wi, 0), endDir(wi, 1)
			add(k, "br", []any{wy.Cls, r10(wy.W), flags, r10(wy.R[2]), r100(wy.Lift), wy.Comp,
				[]int{r1000(d0.X), r1000(d0.Y), r1000(d1.X), r1000(d1.Y)}, pts})
			nb++
		}
	}

	// ------------------------------------------------------------ road tunnels: depressed way parts, portals, slabs, strips
	nrt := 0
	type dEnd struct {
		wi, e int
		d     Pt
	}
	dends := map[string][]dEnd{}
	for wi, wy := range ways {
		if sts[wi] == nil || len(wy.D) < 2 {
			continue
		}
		D := wy.D
		n := len(D)
		dends[ptKey1(D[0])] = append(dends[ptKey1(D[0])], dEnd{wi, 0, unit(Pt{D[1].X - D[0].X, D[1].Y - D[0].Y})})
		dends[ptKey1(D[n-1])] = append(dends[ptKey1(D[n-1])], dEnd{wi, 1, unit(Pt{D[n-1].X - D[n-2].X, D[n-1].Y - D[n-2].Y})})
	}
	jointDir := func(wi, e int, a Pt) Pt {
		D := ways[wi].D
		p := D[0]
		if e == 1 {
			p = D[len(D)-1]
		}
		var others []dEnd
		for _, o := range dends[ptKey1(p)] {
			if o.wi != wi {
				others = append(others, o)
			}
		}
		if len(others) != 1 {
			return a
		}
		b := others[0].d
		if others[0].e == e { // head-to-head or tail-to-tail: the other runs backwards
			b = Pt{-b.X, -b.Y}
		}
		if a.X*b.X+a.Y*b.Y < 0.5 {
			return a
		}
		c := Pt{a.X + b.X, a.Y + b.Y}
		l := math.Hypot(c.X, c.Y)
		return Pt{c.X / l, c.Y / l}
	}
	for wi, wy := range ways {
		st := sts[wi]
		if st == nil {
			continue
		}
		D, y, n, wf := wy.D, wy.Y, len(wy.D), wy.Wf
		clear, roof := wy.Tp[0], wy.Tp[1]
		Tn := make([]Pt, n)
		for i := 0; i < n; i++ {
			a, b := D[max(0, i-1)], D[min(n-1, i+1)]
			Tn[i] = unit(Pt{b.X - a.X, b.Y - a.Y})
		}
		if n >= 2 {
			Tn[0] = jointDir(wi, 0, Tn[0])
			Tn[n-1] = jointDir(wi, 1, Tn[n-1])
		}
		gl, gr := make([]float64, n), make([]float64, n)
		for i := 0; i < n; i++ {
			nl := Pt{-Tn[i].Y, Tn[i].X} // right of travel (tile builder convention)
			gl[i] = w.Ground(D[i].X-nl.X*(wf+1), D[i].Y-nl.Y*(wf+1)) + 0.12
			gr[i] = w.Ground(D[i].X+nl.X*(wf+1), D[i].Y+nl.Y*(wf+1)) + 0.12
		}
		flush := func(k [2]int, a, b int) {
			if !tileset[k] {
				return
			}
			pts := make([]int, 0, 8*(b-a+1))
			for i := a; i <= b; i++ {
				pts = append(pts, r10(D[i].X-float64(k[0])*T), r10(D[i].Y-float64(k[1])*T), r100(y[i]), r100(gl[i]), r100(gr[i]), st[i],
					r1000(Tn[i].X), r1000(Tn[i].Y))
			}
			add(k, "rt", []any{wy.Cls, int(PyRound(wy.W * 5)), r10(wf), r100(clear), r100(roof), a, pts, n})
			nrt++
		}
		var cur [2]int
		has := false
		i0, prev := 0, 0
		for k := 0; k+1 < n; k++ {
			if st[k] == 0 && st[k+1] == 0 {
				continue
			}
			tk := tileKey((D[k].X+D[k+1].X)/2, (D[k].Y+D[k+1].Y)/2)
			if has && (tk != cur || k != prev+1) {
				flush(cur, i0, prev+1)
				has = false
			}
			if !has {
				cur, i0, has = tk, k, true
			}
			prev = k
		}
		if has {
			flush(cur, i0, prev+1)
		}
	}
	for _, P := range portals {
		x, z, u, wf := P.p.X, P.p.Y, P.u, P.wf
		own := tileKey(x, z)
		b := EmptyBox()
		for _, c := range [4]Pt{{-3.4, -(wf + 0.6)}, {3.4, -(wf + 0.6)}, {3.4, wf + 0.6}, {-3.4, wf + 0.6}} {
			b.Add(Pt{x + c.X*u.X - c.Y*u.Y, z + c.X*u.Y + c.Y*u.X})
		}
		for tx := int(math.Floor(b.X0 / T)); tx <= int(math.Floor(b.X1/T)); tx++ {
			for tz := int(math.Floor(b.Y0 / T)); tz <= int(math.Floor(b.Y1/T)); tz++ {
				k := [2]int{tx, tz}
				ownF := 0
				if k == own {
					ownF = 1
				}
				add(k, "rh", []any{r10(x - float64(tx)*T), r10(z - float64(tz)*T), r100(P.y), r100(w.Ground(x, z) + 0.12),
					r1000(u.X), r1000(u.Y), r10(wf), r100(P.tp[0]), r100(P.tp[1]), ownF})
			}
		}
	}
	nslab := 0
	if len(slabU) > 0 {
		b := slabU.Box()
		for tx := int(math.Floor(b.X0 / T)); tx <= int(math.Floor(b.X1/T)); tx++ {
			for tz := int(math.Floor(b.Y0 / T)); tz <= int(math.Floor(b.Y1/T)); tz++ {
				k := [2]int{tx, tz}
				if !tileset[k] {
					continue
				}
				g := clipBox(slabU, float64(tx)*T, float64(tz)*T, float64(tx+1)*T, float64(tz+1)*T)
				for _, p := range g {
					if p.Area() < 0.3 {
						continue
					}
					for _, sp := range p.Simplify(0.05) {
						var rec [][]int
						for ri, r := range sp {
							if (r.SignedArea() > 0) == (ri == 0) {
								r = append(Ring{}, r...)
								reverse(r)
							}
							var flat []int
							for _, q := range segmentizeRing(r, 3.0) {
								flat = append(flat, r10(q.X-float64(tx)*T), r10(q.Y-float64(tz)*T), r100(w.Ground(q.X, q.Y)+0.12))
							}
							rec = append(rec, flat)
						}
						add(k, "rs", rec)
						nslab++
					}
				}
			}
		}
	}
	// walkable strips on the slabs: 2.8 m wide, left out where they would cover a trench or its walls (tested in pieces
	// of about 1 m)
	nrf := 0
	walls := trenchU.Buffer(wallT, BufferOpt{})
	wallsB := make([]Box, len(walls))
	for i, p := range walls {
		wallsB[i] = p.Box()
	}
	wtree := NewSTRTree(wallsB)
	stripOK := func(p0, p1, nn Pt) bool {
		q := Poly{Ring{{p0.X - nn.X*1.4, p0.Y - nn.Y*1.4}, {p1.X - nn.X*1.4, p1.Y - nn.Y*1.4}, {p1.X + nn.X*1.4, p1.Y + nn.Y*1.4},
			{p0.X + nn.X*1.4, p0.Y + nn.Y*1.4}}}
		qs := q.Buffer(-0.05, BufferOpt{})
		for _, qp := range qs {
			for _, j := range wtree.Query(qp.Box()) {
				if PolysIntersect(qp, walls[j]) {
					return false
				}
			}
		}
		return true
	}
	for _, run := range cuts.Runs {
		E, wf := run.ext, run.Wf
		for i := 0; i+1 < len(E); i++ {
			a, b := E[i], E[i+1]
			d := Pt{b.X - a.X, b.Y - a.Y}
			L := math.Hypot(d.X, d.Y)
			if L < 0.3 {
				continue
			}
			u := Pt{d.X / L, d.Y / L}
			nn := Pt{-u.Y, u.X}
			np := max(1, int(PyRound(L)))
			start, stop := -(wf+slabW)+1.4, wf+slabW-1.3
			cnt := int(math.Ceil((stop - start) / 2.8))
			for oi := 0; oi < cnt; oi++ {
				off := start + float64(oi)*2.8
				pa, pb := Pt{a.X + nn.X*off, a.Y + nn.Y*off}, Pt{b.X + nn.X*off, b.Y + nn.Y*off}
				lerp := func(f float64) Pt { return Pt{pa.X + (pb.X-pa.X)*f, pa.Y + (pb.Y-pa.Y)*f} }
				var parts [][2]float64
				if stripOK(pa, pb, nn) {
					parts = [][2]float64{{0, 1}}
				} else {
					for j := 0; j < np; j++ {
						f0, f1 := float64(j)/float64(np), float64(j+1)/float64(np)
						if !stripOK(lerp(f0), lerp(f1), nn) {
							continue
						}
						if len(parts) > 0 && parts[len(parts)-1][1] == f0 {
							parts[len(parts)-1][1] = f1
						} else {
							parts = append(parts, [2]float64{f0, f1})
						}
					}
				}
				ga0, gb0 := w.Ground(pa.X, pa.Y)+0.12, w.Ground(pb.X, pb.Y)+0.12
				for _, f := range parts {
					c := lerp((f[0] + f[1]) / 2)
					Lp := L * (f[1] - f[0])
					ga, gb := ga0+(gb0-ga0)*f[0], ga0+(gb0-ga0)*f[1]
					k := tileKey(c.X, c.Y)
					if !tileset[k] || Lp < 0.3 {
						continue
					}
					add(k, "rf", []any{r10(c.X - float64(k[0])*T), r10(c.Y - float64(k[1])*T), r1000(u.X), r1000(u.Y), r10(Lp / 2), 14,
						r100((ga + gb) / 2), r1000(u.X * (gb - ga) / Lp), r1000(u.Y * (gb - ga) / Lp)})
					nrf++
				}
			}
		}
	}
	w.Logf("road tunnel records %d portals %d slab pieces %d slab strips %d", nrt, len(portals), nslab, nrf)

	ntiles := 0
	npoly := map[string]int{}
	for i, t := range w.Tiles {
		out.Tiles.KV = append(out.Tiles.KV, struct {
			K [2]int
			V *TileRec
		}{t, recs[i]})
		for _, k := range []string{"sa", "sb", "sd", "sk", "sq", "sw", "sv"} {
			npoly[k] += len(recs[i].Get(k))
		}
		if covers[i] != nil {
			out.Cover.KV = append(out.Cover.KV, struct {
				K [2]int
				V *Geom
			}{t, GMPoly(covers[i])})
			out.cover[t] = covers[i]
			ntiles++
		}
	}
	w.Logf("polygons %v centre-line pieces %d bridge pieces %d tiles with streets %d", npoly, nr, nb, ntiles)
	return out
}

// segmentizeRing: shapely.segmentize on a ring (no edge longer than maxLen; the ring without its closing point).
func segmentizeRing(r Ring, maxLen float64) []Pt {
	var out []Pt
	for i := range r {
		a, b := r[i], r[(i+1)%len(r)]
		out = append(out, a)
		L := math.Hypot(b.X-a.X, b.Y-a.Y)
		k := int(math.Ceil(L / maxLen))
		for j := 1; j < k; j++ {
			f := float64(j) / float64(k)
			out = append(out, Pt{a.X + (b.X-a.X)*f, a.Y + (b.Y-a.Y)*f})
		}
	}
	return out
}

func (w *World) streetTile(t [2]int, ways []*Way, pieces [][]Line, tree *STRTree, lb []Box, foot []MPoly, ftree *STRTree, fb []Box) (*TileRec, MPoly) {
	tx, tz := t[0], t[1]
	x0, z0 := float64(tx)*T, float64(tz)*T
	big := Box{x0 - streetMargin, z0 - streetMargin, x0 + T + streetMargin, z0 + T + streetMargin}
	var idx []int
	for _, i := range tree.Query(big) {
		if lineHitsBox(Line(ways[i].D), big) {
			idx = append(idx, i)
		}
	}
	if len(idx) == 0 {
		return nil, nil
	}
	var A1, A2, AD, AK, Q, WB, WX, OUT, BR, BRt, UN MPoly
	for _, j := range ftree.Query(big) { // open cuts of road tunnels: walls and slabs, no street
		if MPolyIntersectsBox(foot[j], big) {
			BRt = append(BRt, foot[j]...)
		}
	}
	// a road that passes under a bridge (more than 2.5 m below its deck, within the deck's cut) keeps its surfaces there: only the
	// roads at the deck's level stop where the deck takes over (the at-grade road under an overpass had no street at all)
	type deck struct {
		D  []Pt
		Y  []float64
		r  float64
		bb Box
	}
	var decks []deck
	for _, i := range idx {
		if wy := ways[i]; wy.Bridge && len(wy.Y) == len(wy.D) && len(wy.D) > 1 {
			b := PtsBox(wy.D)
			r := wy.W/2 + 4.0
			decks = append(decks, deck{wy.D, wy.Y, r, Box{b.X0 - r - 20, b.Y0 - r - 20, b.X1 + r + 20, b.Y1 + r + 20}})
		}
	}
	under := func(wy *Way) bool {
		if len(decks) == 0 || wy.Bridge || len(wy.Y) != len(wy.D) {
			return false
		}
		for k := 0; k+1 < len(wy.D); k++ {
			a, b := wy.D[k], wy.D[k+1]
			n := int(math.Ceil(math.Hypot(b.X-a.X, b.Y-a.Y)/2)) + 1
			for q := 0; q <= n; q++ {
				f := float64(q) / float64(n)
				px, pz, py := a.X+(b.X-a.X)*f, a.Y+(b.Y-a.Y)*f, wy.Y[k]+(wy.Y[k+1]-wy.Y[k])*f
				for _, dk := range decks {
					if px < dk.bb.X0 || px > dk.bb.X1 || pz < dk.bb.Y0 || pz > dk.bb.Y1 {
						continue
					}
					for j := 0; j+1 < len(dk.D); j++ {
						c, e := dk.D[j], dk.D[j+1]
						ex, ez := e.X-c.X, e.Y-c.Y
						L2 := ex*ex + ez*ez
						if L2 < 1e-9 {
							continue
						}
						t := math.Min(math.Max(((px-c.X)*ex+(pz-c.Y)*ez)/L2, 0), 1)
						if math.Hypot(px-c.X-t*ex, pz-c.Y-t*ez) < dk.r+wy.W/2 && dk.Y[j]+t*(dk.Y[j+1]-dk.Y[j])-py > 2.5 {
							return true
						}
					}
				}
			}
		}
		return false
	}
	clipB := Box{x0 - streetMargin - 30, z0 - streetMargin - 30, x0 + T + streetMargin + 30, z0 + T + streetMargin + 30}
	for _, i := range idx {
		wy := ways[i]
		cls := wy.Cls
		low := under(wy)
		for _, piece := range pieces[i] {
			ln := clipLineBox(piece, clipB)
			if len(ln) == 0 || linesLen(ln) < 1e-3 {
				continue
			}
			hw := wy.W / 2
			if wy.Bridge {
				BR = append(BR, BufferLines(ln, hw+4.0, BufferOpt{Cap: CapFlat})...)
				continue
			}
			if low { // its whole corridor, kerbs, pavements and verges too
				side := math.Max(wy.R[0]+wy.R[1]+wy.R[2], wy.L[0]+wy.L[1]+wy.L[2])
				k := 0.0
				if wy.Kerb {
					k = kerbH
				}
				UN = append(UN, BufferLines(ln, hw+k+side+0.5, BufferOpt{QuadSegs: 2})...)
			}
			if isWalk(cls) {
				c := CapRound
				if cls == CSteps {
					c = CapFlat
				}
				WX = append(WX, BufferLines(ln, hw, BufferOpt{QuadSegs: 2, Cap: c})...)
				continue
			}
			core := BufferLines(ln, hw, BufferOpt{QuadSegs: 2})
			switch {
			case isMajor(cls):
				A1 = append(A1, core...)
			case cls == CTrack:
				AD = append(AD, core...)
			default:
				A2 = append(A2, core...)
			}
			k := 0.0
			if wy.Kerb {
				k = kerbH
				AK = append(AK, BufferLines(ln, hw+k, BufferOpt{QuadSegs: 2})...)
			} else {
				AK = append(AK, core...)
			}
			for si, s := range [2][3]float64{wy.R, wy.L} {
				q, v, wk := s[0], s[1], s[2]
				if q+v+wk <= 0 {
					continue
				}
				dr := func(d float64) MPoly {
					if si == 0 {
						return sided(ln, d, 0)
					}
					return sided(ln, 0, d)
				}
				if q != 0 {
					Q = append(Q, dr(hw+k+q)...)
				}
				if wk != 0 {
					WB = append(WB, Difference(dr(hw+k+q+v+wk), dr(hw+k+q+v))...)
				}
				OUT = append(OUT, dr(hw+k+q+v+wk)...)
			}
		}
	}
	U := func(gs ...MPoly) MPoly {
		var all MPoly
		for _, g := range gs {
			all = append(all, g...)
		}
		if len(all) == 0 {
			return nil
		}
		return Union(all)
	}
	cut := U(BR) // at-grade surfaces stop where a bridge deck takes over (not those of a road under it) and at open cuts of tunnels
	if len(cut) > 0 && len(UN) > 0 {
		cut = Difference(cut, U(UN))
	}
	if len(BRt) > 0 {
		cut = U(cut, BRt)
	}
	a1 := U(A1)
	a2 := Difference(U(A2), a1)
	ad := Difference(U(AD), U(a1, a2))
	aAll := U(a1, a2, ad)
	ak := U(AK, aAll)
	wx := Difference(U(WX), ak)
	kerb := Difference(ak, aAll)
	ariq := Difference(Difference(U(Q), ak), wx)
	walk := Difference(Difference(U(WB, wx), ak), ariq)
	corridor := U(OUT, walk, ak)
	verge := Difference(corridor, U(ak, ariq, walk))
	rec := &TileRec{}
	for _, kg := range []struct {
		k string
		g MPoly
	}{{"sa", a1}, {"sb", a2}, {"sd", ad}, {"sk", kerb}, {"sq", ariq}, {"sw", walk}, {"sv", verge}} {
		g := kg.g
		if len(cut) > 0 {
			g = Difference(g, cut)
		}
		g = clipBox(g, x0, z0, x0+T, z0+T)
		for _, r := range ringsDm(g, tx, tz, 0.08) {
			rec.Add(kg.k, r)
		}
	}
	cv := corridor
	if len(cut) > 0 {
		cv = Difference(cv, cut)
	}
	cv = clipBox(cv, x0-8, z0-8, x0+T+8, z0+T+8).Buffer(-1.0, BufferOpt{})
	return rec, cv
}

// MPolyIntersectsBox: does the area touch the box.
func MPolyIntersectsBox(m MPoly, b Box) bool {
	if !m.Box().Intersects(b) {
		return false
	}
	bp := Poly{b.Ring()}
	for _, p := range m {
		if p.Box().Intersects(b) && PolysIntersect(p, bp) {
			return true
		}
	}
	return false
}

var _ = sort.Ints

// clipLineBox: the parts of a polyline inside a box.
func clipLineBox(l Line, b Box) []Line {
	var out []Line
	var cur Line
	for i := 0; i+1 < len(l); i++ {
		a, c := l[i], l[i+1]
		t0, t1, ok := segClip(a, c, b)
		if !ok {
			if len(cur) > 1 {
				out = append(out, cur)
			}
			cur = nil
			continue
		}
		p0 := Pt{a.X + (c.X-a.X)*t0, a.Y + (c.Y-a.Y)*t0}
		p1 := Pt{a.X + (c.X-a.X)*t1, a.Y + (c.Y-a.Y)*t1}
		if t0 > 0 || len(cur) == 0 {
			if len(cur) > 1 {
				out = append(out, cur)
			}
			cur = Line{p0}
		}
		cur = append(cur, p1)
		if t1 < 1 {
			out = append(out, cur)
			cur = nil
		}
	}
	if len(cur) > 1 {
		out = append(out, cur)
	}
	return out
}

// segClip: Liang-Barsky; the parameter range of the segment inside the box.
func segClip(a, c Pt, b Box) (float64, float64, bool) {
	t0, t1 := 0.0, 1.0
	dx, dy := c.X-a.X, c.Y-a.Y
	for _, e := range [4][2]float64{{-dx, a.X - b.X0}, {dx, b.X1 - a.X}, {-dy, a.Y - b.Y0}, {dy, b.Y1 - a.Y}} {
		p, q := e[0], e[1]
		if p == 0 {
			if q < 0 {
				return 0, 0, false
			}
			continue
		}
		r := q / p
		if p < 0 {
			if r > t1 {
				return 0, 0, false
			}
			t0 = math.Max(t0, r)
		} else {
			if r < t0 {
				return 0, 0, false
			}
			t1 = math.Min(t1, r)
		}
	}
	return t0, t1, t0 <= t1
}
