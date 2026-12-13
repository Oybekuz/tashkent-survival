package worldgen

import (
	"bytes"

	"encoding/json"
	"fmt"
	clipper "github.com/ctessum/go.clipper"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"sync"
)

// Pack (tools/world/pack_tiles.py): gathers the vector output of every stage into one JSON per tile plus
// public/world/meta.json.
//
// Tile JSON (public/world/tiles/<tx>_<tz>.json); horizontal coordinates are integer decimetres from the tile's north-west
// corner, heights are integer centimetres above y = 0:
//
//	w   water:   [kind, cls, [x, z, y, ...] outer ring, [hole], ...]    kind 0 flowing, 1 lake, 2 pond, 3 basin, 4 pool, 5 fountain
//	(further keys are added by later stages; each stage documents its own records in tools/world/FORMAT.md)
//	dz  power districts: 16 m raster, run-length coded (below)

// TileDoc: one tile's JSON object: keys in insertion order, each value as JSON text in Python's output form.
type TileDoc struct {
	Keys []string
	Vals map[string][]byte
}

// Set: a key's value (a new key goes last, an existing one keeps its place).
func (d *TileDoc) Set(k string, v []byte) {
	if d.Vals == nil {
		d.Vals = map[string][]byte{}
	}
	if _, ok := d.Vals[k]; !ok {
		d.Keys = append(d.Keys, k)
	}
	d.Vals[k] = v
}

// JSON: the object as json.dumps(td, separators=(',', ':'), ensure_ascii=False).
func (d *TileDoc) JSON() []byte {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, k := range d.Keys {
		if i > 0 {
			b.WriteByte(',')
		}
		PyStr(&b, k)
		b.WriteByte(':')
		b.Write(d.Vals[k])
	}
	b.WriteByte('}')
	return b.Bytes()
}

// StageTiles: a later stage's per-tile records ({(tx, tz): {key: value}}, e.g. s3_roads_tiles.pkl).
type StageTiles struct {
	Tiles [][2]int // in the stage's order
	Recs  map[[2]int]*TileDoc
}

// ReadStageTilesJSON: a stage's tile records from its neutral JSON dump (missing file: nil, nil).
func ReadStageTilesJSON(path string) (*StageTiles, error) {
	if _, err := os.Stat(path); os.IsNotExist(err) {
		return nil, nil
	}
	var raw KV[[2]int, json.RawMessage]
	if err := ReadJSON(path, &raw); err != nil {
		return nil, err
	}
	st := &StageTiles{Recs: map[[2]int]*TileDoc{}}
	for _, e := range raw.KV {
		d := json.NewDecoder(bytes.NewReader(e.V))
		if t, err := d.Token(); err != nil || t != json.Delim('{') {
			return nil, fmt.Errorf("%s: tile %v is not an object", path, e.K)
		}
		doc := &TileDoc{}
		for d.More() {
			k, err := d.Token()
			if err != nil {
				return nil, err
			}
			var v json.RawMessage
			if err := d.Decode(&v); err != nil {
				return nil, err
			}
			doc.Set(k.(string), Unascii(v))
		}
		st.Tiles = append(st.Tiles, e.K)
		st.Recs[e.K] = doc
	}
	return st, nil
}

// PackIn: what the pack reads.
type PackIn struct {
	W        *World // tiles, data/meta.json, natural ground (relief8.npy)
	Water    []*WaterBody
	Flow     map[int]FlowClass
	Table    *Grid         // water_table8.npy
	Stages   []*StageTiles // s3_roads_tiles, s5_street_tiles, s6_objects_tiles, s8_buildings_tiles (nil entries skipped)
	Foot     []MPoly       // roadcuts.pkl 'foot': open cuts and the slabs beside them
	District map[string]MPoly
	Stats    *JNode // world/build/building_stats.json (nil: none)
	Log      func(...any)
}

var waterKind = map[string]int{"flow": 0, "lake": 1, "pond": 2, "basin": 3, "pool": 4, "fountain": 5}

// eachTilePiece: the polygons (area > 0.5 m2) of a geometry cut to each tile of the map it touches.
func eachTilePiece(m MPoly, tiles map[[2]int]*TileDoc, f func(tx, tz int, p Poly)) {
	b := m.Box()
	for tx := int(math.Floor(b.X0 / T)); tx <= int(math.Floor(b.X1/T)); tx++ {
		for tz := int(math.Floor(b.Y0 / T)); tz <= int(math.Floor(b.Y1/T)); tz++ {
			if tiles[[2]int{tx, tz}] == nil {
				continue
			}
			for _, p := range ClipByRect(m, float64(tx)*T, float64(tz)*T, float64(tx+1)*T, float64(tz+1)*T) {
				if p.Area() > 0.5 {
					f(tx, tz, p)
				}
			}
		}
	}
}

func pyRoundInt(v float64) int64 { return int64(math.RoundToEven(v)) }

// Pack: the tile documents of every tile and meta.json, in the order the Python writes them.
func Pack(in *PackIn) (map[[2]int]*TileDoc, []byte, error) {
	w := in.W
	log := in.Log
	if log == nil {
		log = func(...any) {}
	}
	tiles := map[[2]int]*TileDoc{}
	for _, t := range w.Tiles {
		tiles[t] = &TileDoc{}
	}
	// ---- stage 2: water
	wrec := map[[2]int][][]byte{}
	nw := 0
	for _, wb := range in.Water {
		k := wb.Kind
		var yfn func(x, z float64) float64
		switch k {
		case "flow":
			bank := in.Flow[int(clsNum(wb.Cls, 0))].Bank
			yfn = func(x, z float64) float64 { return Bilinear(in.Table, w.BX0, w.BZ0, BCell, x, z) - bank }
		case "fountain":
			yfn = func(x, z float64) float64 { return w.Ground(x, z) + 0.35 }
		default:
			lv := wb.Level
			yfn = func(x, z float64) float64 { return lv }
		}
		cls := int64(clsNum(wb.Cls, 0))
		eachTilePiece(wb.Poly(), tiles, func(tx, tz int, p Poly) {
			var b bytes.Buffer
			fmt.Fprintf(&b, "[%d,%d", waterKind[k], cls)
			ox, oz := float64(tx)*T, float64(tz)*T
			for _, r := range p {
				b.WriteString(",[")
				for i, q := range SegmentizeRing(r, 12.0) {
					if i > 0 {
						b.WriteByte(',')
					}
					fmt.Fprintf(&b, "%d,%d,%d", pyRoundInt((q.X-ox)*10), pyRoundInt((q.Y-oz)*10), pyRoundInt(yfn(q.X, q.Y)*100))
				}
				b.WriteByte(']')
			}
			b.WriteByte(']')
			t := [2]int{tx, tz}
			wrec[t] = append(wrec[t], b.Bytes())
			nw++
		})
	}
	for t, rs := range wrec {
		tiles[t].Set("w", append(append([]byte{'['}, bytes.Join(rs, []byte{','})...), ']'))
	}
	log("water pieces", nw)
	// ---- later stages register here
	for _, st := range in.Stages {
		if st == nil {
			continue
		}
		for _, t := range st.Tiles {
			if td := tiles[t]; td != nil {
				rec := st.Recs[t]
				for _, k := range rec.Keys {
					td.Set(k, rec.Vals[k])
				}
			}
		}
	}
	// ---- open cuts of road tunnel ramps: no trees or street furniture in the trench or on the slabs beside it (the ground
	// there is carved; see bake.go)
	if len(in.Foot) > 0 {
		nd, err := cutBackFoot(in.Foot, w.Tiles, tiles)
		if err != nil {
			return nil, nil, err
		}
		log("trees / street objects / paved areas cut back in open cuts", nd)
	}
	// ---- power districts: 16 m raster per tile, run-length coded
	// dz = [value, count, value, count, ...] over 16 x 16 cells, row-major (z rows); value = index into meta.districts
	// (0 = outskirts)
	names := []string{"Outskirts"}
	if len(in.District) > 0 {
		var order []string
		for k := range in.District {
			order = append(order, k)
		}
		sort.Strings(order)
		names = append(names, order...)
		const DC = 16
		NC := int(T / DC)
		tests := make([]*areaTest, len(order))
		for i, name := range order {
			tests[i] = newAreaTest(in.District[name])
		}
		var wg sync.WaitGroup
		ch := make(chan [2]int)
		for k := 0; k < 8; k++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				val := make([]uint8, NC*NC)
				for t := range ch {
					for i := range val {
						val[i] = 0
					}
					px0, pz0 := float64(t[0])*T+0.5*DC, float64(t[1])*T+0.5*DC
					px1, pz1 := px0+float64(NC-1)*DC, pz0+float64(NC-1)*DC
					for di, name := range order {
						g := in.District[name]
						b := g.Box()
						if b.X1 < px0 || b.X0 > px1 || b.Y1 < pz0 || b.Y0 > pz1 {
							continue
						}
						for j := 0; j < NC; j++ {
							for i := 0; i < NC; i++ {
								p := Pt{(float64(i)+0.5)*DC + float64(t[0])*T, (float64(j)+0.5)*DC + float64(t[1])*T}
								if tests[di].contains(p) {
									val[j*NC+i] = uint8(di + 1)
								}
							}
						}
					}
					var b bytes.Buffer
					b.WriteByte('[')
					cur, n := val[0], 0
					first := true
					flush := func() {
						if !first {
							b.WriteByte(',')
						}
						first = false
						fmt.Fprintf(&b, "%d,%d", cur, n)
					}
					for _, v := range val {
						if v != cur {
							flush()
							cur, n = v, 0
						}
						n++
					}
					flush()
					b.WriteByte(']')
					tiles[t].Set("dz", b.Bytes()) // each goroutine writes its own tiles
				}
			}()
		}
		for _, t := range w.Tiles {
			ch <- t
		}
		close(ch)
		wg.Wait()
		log("district rasters", len(tiles))
	}
	// ---- meta.json
	mb, err := os.ReadFile(filepath.Join(w.Root, "data", "meta.json"))
	if err != nil {
		return nil, nil, err
	}
	m1, err := ParseJNode(mb)
	if err != nil {
		return nil, nil, err
	}
	meta := &JNode{Kind: 'o'}
	meta.Set("version", JInt(3))
	for _, k := range []string{"kinds", "structs", "archetypes"} {
		v := &JNode{Kind: 'a'}
		if in.Stats != nil && in.Stats.Get(k) != nil {
			v = in.Stats.Get(k)
		}
		meta.Set(k, v)
	}
	meta.Set("origin", &JNode{Kind: 'a', Arr: []*JNode{JFloat(Lat0), JFloat(Lon0)}})
	meta.Set("kx", JFloat(KX))
	meta.Set("kz", JFloat(KZ))
	meta.Set("tile", JFloat(T))
	meta.Set("cell", JFloat(FCell))
	meta.Set("bounds", m1.Get("bounds"))
	meta.Set("boundary", m1.Get("boundary"))
	tl := &JNode{Kind: 'a'}
	for _, t := range w.Tiles {
		tl.Arr = append(tl.Arr, &JNode{Kind: 'a', Arr: []*JNode{JInt(int64(t[0])), JInt(int64(t[1]))}})
	}
	meta.Set("tiles", tl)
	meta.Set("spawns", m1.Get("spawns"))
	meta.Set("landmarks", m1.Get("landmarks"))
	dn := &JNode{Kind: 'a'}
	for _, n := range names {
		dn.Arr = append(dn.Arr, JStr(n))
	}
	meta.Set("districts", dn)
	for _, k := range []string{"spawns", "landmarks"} {
		if l := meta.Get(k); l != nil {
			for _, o := range l.Arr {
				o.Set("y", JFloat(PyRoundN(w.Ground(o.Get("x").Float(), o.Get("z").Float()), 2)))
			}
		}
	}
	var b bytes.Buffer
	meta.Write(&b)
	return tiles, b.Bytes(), nil
}

// areaTest: an area prepared for many shapely.contains_xy tests (points on the boundary are outside).
type areaTest struct {
	parts []struct {
		box   Box
		rings [][]Pt
	}
}

func newAreaTest(m MPoly) *areaTest {
	a := &areaTest{}
	for _, q := range m {
		if len(q) == 0 || len(q[0]) == 0 {
			continue
		}
		var rs [][]Pt
		for _, r := range q {
			rs = append(rs, closedRing(r))
		}
		a.parts = append(a.parts, struct {
			box   Box
			rings [][]Pt
		}{q[0].Box(), rs})
	}
	return a
}

func (a *areaTest) contains(p Pt) bool {
	for _, q := range a.parts {
		if !q.box.Contains(p) || ringLocate(p, q.rings[0]) != 1 {
			continue
		}
		in := true
		for _, h := range q.rings[1:] {
			if ringLocate(p, h) != -1 {
				in = false
				break
			}
		}
		if in {
			return true
		}
	}
	return false
}

// cutBackFoot: trees (t), street objects (f) inside the open cuts removed, paved areas (pa, pp) cut back. Returns how many.
func cutBackFoot(foot []MPoly, order [][2]int, tiles map[[2]int]*TileDoc) (int, error) {
	var all MPoly
	for _, m := range foot {
		all = append(all, m...)
	}
	fu := clipKeep(clipper.CtUnion, all, nil)
	fb := fu.Box()
	nd := 0
	for _, t := range order {
		td := tiles[t]
		tx, tz := float64(t[0]), float64(t[1])
		if (tx+1)*T < fb.X0 || tx*T > fb.X1 || (tz+1)*T < fb.Y0 || tz*T > fb.Y1 {
			continue
		}
		g := ClipByRect(fu, tx*T-2, tz*T-2, (tx+1)*T+2, (tz+1)*T+2)
		if len(g) == 0 {
			continue
		}
		gt := newAreaTest(g)
		for _, key := range []string{"t", "f"} {
			v, ok := td.Vals[key]
			if !ok {
				continue
			}
			a, err := ParseJNode(v)
			if err != nil {
				return 0, err
			}
			if len(a.Arr) == 0 {
				continue
			}
			var keep []*JNode
			hit := 0
			for i := 0; i+3 < len(a.Arr); i += 4 {
				p := Pt{a.Arr[i+1].Float()/10 + tx*T, a.Arr[i+2].Float()/10 + tz*T}
				if gt.contains(p) {
					hit++
				} else {
					keep = append(keep, a.Arr[i:i+4]...)
				}
			}
			if hit > 0 {
				var b bytes.Buffer
				(&JNode{Kind: 'a', Arr: keep}).Write(&b)
				td.Set(key, b.Bytes())
				nd += hit
			}
		}
		// paved areas (stage 5) would be drawn on the carved ground: cut them back
		for _, key := range []string{"pa", "pp"} {
			v, ok := td.Vals[key]
			if !ok {
				continue
			}
			a, err := ParseJNode(v)
			if err != nil {
				return 0, err
			}
			if len(a.Arr) == 0 {
				continue
			}
			var out bytes.Buffer
			out.WriteByte('[')
			nrec := 0
			emit := func(rec []byte) {
				if nrec > 0 {
					out.WriteByte(',')
				}
				out.Write(rec)
				nrec++
			}
			for _, rec := range a.Arr {
				var poly Poly
				for _, rg := range rec.Arr {
					r := Ring{}
					for i := 0; i+1 < len(rg.Arr); i += 2 {
						r = append(r, Pt{rg.Arr[i].Float()/10 + tx*T, rg.Arr[i+1].Float()/10 + tz*T})
					}
					poly = append(poly, r)
				}
				var rb bytes.Buffer
				rec.Write(&rb)
				if len(poly) == 0 || len(poly[0]) < 3 {
					emit(rb.Bytes())
					continue
				}
				pm := clipKeep(clipper.CtUnion, MPoly{poly}, nil) // buffer(0)
				if !mpolysTouch(pm, g) {
					emit(rb.Bytes())
					continue
				}
				nd++
				for _, p := range clipKeep(clipper.CtDifference, pm, g) {
					if p.Area() < 0.3 {
						continue
					}
					var b bytes.Buffer
					b.WriteByte('[')
					for k, r := range p {
						if k > 0 {
							b.WriteByte(',')
						}
						r = geosOrient(r, k == 0)
						b.WriteByte('[')
						for i, q := range r {
							if i > 0 {
								b.WriteByte(',')
							}
							fmt.Fprintf(&b, "%d,%d", pyRoundInt((q.X-tx*T)*10), pyRoundInt((q.Y-tz*T)*10))
						}
						b.WriteByte(']')
					}
					b.WriteByte(']')
					emit(b.Bytes())
				}
			}
			out.WriteByte(']')
			td.Set(key, out.Bytes())
		}
	}
	return nd, nil
}

// clipKeep: a Clipper boolean operation that keeps collinear vertices (as GEOS overlays do).
func clipKeep(op clipper.ClipType, subj, clip MPoly) MPoly {
	c := clipper.NewClipper(clipper.IoPreserveCollinear)
	if ps := mpPaths(subj); len(ps) > 0 {
		c.AddPaths(ps, clipper.PtSubject, true)
	}
	if ps := mpPaths(clip); len(ps) > 0 {
		c.AddPaths(ps, clipper.PtClip, true)
	}
	t, ok := c.Execute2(op, clipper.PftNonZero, clipper.PftNonZero)
	if !ok || t == nil || t.Total() == 0 {
		return nil
	}
	return treeMPoly(t)
}

// geosOrient: rings as GEOS overlay results have them: shells clockwise, holes counter-clockwise (x right, y up).
func geosOrient(r Ring, shell bool) Ring {
	if (r.SignedArea() > 0) == shell {
		o := make(Ring, len(r))
		for i := range r {
			o[i] = r[len(r)-1-i]
		}
		return o
	}
	return r
}

// mpolysTouch: the two areas share at least a point.
func mpolysTouch(a, b MPoly) bool {
	for _, p := range a {
		for _, q := range b {
			if p.Box().Intersects(q.Box()) && PolysIntersect(p, q) {
				return true
			}
		}
	}
	return false
}

// WritePack: the tile JSON files to dir/tiles and meta.json to dir; returns the bytes of tile JSON written.
func WritePack(dir string, order [][2]int, tiles map[[2]int]*TileDoc, meta []byte) (int, error) {
	if err := os.MkdirAll(filepath.Join(dir, "tiles"), 0o755); err != nil {
		return 0, err
	}
	total := 0
	for _, t := range order {
		b := tiles[t].JSON()
		total += len(b)
		if err := os.WriteFile(filepath.Join(dir, "tiles", strconv.Itoa(t[0])+"_"+strconv.Itoa(t[1])+".json"), b, 0o644); err != nil {
			return total, err
		}
	}
	return total, os.WriteFile(filepath.Join(dir, "meta.json"), meta, 0o644)
}

// ReadDistricts: map/data/districts.json, {name: GeoJSON polygon in game coordinates}.
func ReadDistricts(root string) (map[string]MPoly, error) {
	b, err := os.ReadFile(filepath.Join(root, "map", "data", "districts.json"))
	if os.IsNotExist(err) {
		return nil, nil
	} else if err != nil {
		return nil, err
	}
	var raw map[string]struct {
		Type        string          `json:"type"`
		Coordinates json.RawMessage `json:"coordinates"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil, err
	}
	out := map[string]MPoly{}
	poly := func(c [][][2]float64) Poly {
		var p Poly
		for _, rc := range c {
			r := Ring{}
			for _, q := range rc {
				r = append(r, Pt{q[0], q[1]})
			}
			if len(r) > 1 && r[0] == r[len(r)-1] {
				r = r[:len(r)-1]
			}
			p = append(p, r)
		}
		return p
	}
	for k, g := range raw {
		switch g.Type {
		case "Polygon":
			var c [][][2]float64
			if err := json.Unmarshal(g.Coordinates, &c); err != nil {
				return nil, err
			}
			out[k] = MPoly{poly(c)}
		case "MultiPolygon":
			var c [][][][2]float64
			if err := json.Unmarshal(g.Coordinates, &c); err != nil {
				return nil, err
			}
			var m MPoly
			for _, pc := range c {
				m = append(m, poly(pc))
			}
			out[k] = m
		default:
			return nil, fmt.Errorf("districts.json %s: %s", k, g.Type)
		}
	}
	return out, nil
}
