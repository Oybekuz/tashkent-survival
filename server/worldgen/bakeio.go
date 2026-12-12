package worldgen

import (
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
)

// Readers of the bake's inputs in the neutral JSON form of the Python pickles (tools/world/dump_json.py), for running the Go
// stages on the output of the Python ones while both exist.

// ReadWaterJSON: water.json.gz -> the water bodies, FLOW and STILL.
func ReadWaterJSON(path string) ([]*WaterBody, map[int]FlowClass, map[string]StillKind, error) {
	var W Water
	if err := ReadJSON(path, &W); err != nil {
		return nil, nil, nil, err
	}
	flow, still, err := W.Classes()
	return W.Water, flow, still, err
}

// Classes: FLOW and STILL of water.pkl.
func (W *Water) Classes() (map[int]FlowClass, map[string]StillKind, error) {
	var fk KV[int, []json.RawMessage]
	if err := json.Unmarshal(W.Flow, &fk); err != nil {
		return nil, nil, err
	}
	flow := map[int]FlowClass{}
	for _, e := range fk.KV {
		var f FlowClass
		if len(e.V) != 4 {
			return nil, nil, fmt.Errorf("FLOW %d: %d values", e.K, len(e.V))
		}
		json.Unmarshal(e.V[0], &f.Name)
		json.Unmarshal(e.V[1], &f.Bank)
		json.Unmarshal(e.V[2], &f.Depth)
		json.Unmarshal(e.V[3], &f.Run)
		flow[e.K] = f
	}
	var sk map[string][3]float64
	if err := json.Unmarshal(W.Still, &sk); err != nil {
		return nil, nil, err
	}
	still := map[string]StillKind{}
	for k, v := range sk {
		still[k] = StillKind{v[0], v[1], v[2]}
	}
	return flow, still, nil
}

// ReadAreasJSON: areas.json.gz, [[polygon, class], ...].
func ReadAreasJSON(path string) ([]CoverArea, error) {
	var raw [][2]json.RawMessage
	if err := ReadJSON(path, &raw); err != nil {
		return nil, err
	}
	out := make([]CoverArea, len(raw))
	for i, r := range raw {
		var g Geom
		if err := json.Unmarshal(r[0], &g); err != nil {
			return nil, err
		}
		out[i].G = g.MPoly()
		json.Unmarshal(r[1], &out[i].C)
	}
	return out, nil
}

// ReadPadsJSON: pads.json.gz, [[polygon, y], ...].
func ReadPadsJSON(path string) ([]Pad, error) {
	var raw [][2]json.RawMessage
	if err := ReadJSON(path, &raw); err != nil {
		return nil, err
	}
	out := make([]Pad, len(raw))
	for i, r := range raw {
		var g Geom
		if err := json.Unmarshal(r[0], &g); err != nil {
			return nil, err
		}
		out[i].P = g.Poly()
		json.Unmarshal(r[1], &out[i].Y)
	}
	return out, nil
}

// ReadExtraPads: world/build/extra_pads.json (set pieces with their own buildings: [{"poly": [[x, z], ...], "y": y}, ...]).
// A missing file gives no pads.
func ReadExtraPads(path string) ([]Pad, error) {
	b, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return nil, nil
	} else if err != nil {
		return nil, err
	}
	var raw []struct {
		Poly [][2]float64 `json:"poly"`
		Y    float64      `json:"y"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil, err
	}
	out := make([]Pad, len(raw))
	for i, e := range raw {
		r := Ring{}
		for _, p := range e.Poly {
			r = append(r, Pt{p[0], p[1]})
		}
		if len(r) > 1 && r[0] == r[len(r)-1] {
			r = r[:len(r)-1]
		}
		out[i] = Pad{Poly{r}, e.Y}
	}
	return out, nil
}

// RoadCuts: roadcuts.pkl (stage 3b): the open cuts and their footprints.
type RoadCuts struct {
	Runs []RoadCut
	Foot []MPoly
}

// ReadRoadCutsJSON: roadcuts.json.gz.
func ReadRoadCutsJSON(path string) (*RoadCuts, error) {
	var raw struct {
		Runs []struct {
			D, Y *ND
			R    float64
			Caps []bool
		}
		Foot []*Geom
	}
	if err := ReadJSON(path, &raw); err != nil {
		return nil, err
	}
	rc := &RoadCuts{}
	for _, r := range raw.Runs {
		c := RoadCut{D: r.D.Pts(), Y: r.Y.Data, R: r.R, Caps: [2]bool{true, true}}
		if len(r.Caps) == 2 {
			c.Caps = [2]bool{r.Caps[0], r.Caps[1]}
		}
		rc.Runs = append(rc.Runs, c)
	}
	for _, g := range raw.Foot {
		rc.Foot = append(rc.Foot, g.MPoly())
	}
	return rc, nil
}

// ReadStreetCoverJSON: streets_cover.json.gz ({(tx, tz): WKB}), the tiles keep() accepts (nil: all).
func ReadStreetCoverJSON(path string, keep func(t [2]int) bool) (map[[2]int]MPoly, error) {
	var raw KV[[2]int, struct {
		B string `json:"_b"`
	}]
	if err := ReadJSON(path, &raw); err != nil {
		return nil, err
	}
	out := map[[2]int]MPoly{}
	for _, e := range raw.KV {
		if keep != nil && !keep(e.K) {
			continue
		}
		b, err := hex.DecodeString(e.V.B)
		if err != nil {
			return nil, err
		}
		m, err := ParseWKB(b)
		if err != nil {
			return nil, fmt.Errorf("tile %v: %v", e.K, err)
		}
		out[e.K] = m
	}
	return out, nil
}

// ParseWKB: the polygons of a WKB geometry as bake_terrain.paint takes them: a Polygon, the parts of a MultiPolygon, or the
// Polygon members of a collection (other members ignored). Closing points dropped.
func ParseWKB(b []byte) (MPoly, error) {
	p := &wkbReader{b: b}
	m, _ := p.geom(true)
	return m, p.err
}

type wkbReader struct {
	b   []byte
	o   binary.ByteOrder
	err error
}

func (r *wkbReader) u32() uint32 {
	if len(r.b) < 4 {
		r.err = fmt.Errorf("wkb: short")
		return 0
	}
	v := r.o.Uint32(r.b)
	r.b = r.b[4:]
	return v
}
func (r *wkbReader) f64() float64 {
	if len(r.b) < 8 {
		r.err = fmt.Errorf("wkb: short")
		return 0
	}
	v := math.Float64frombits(r.o.Uint64(r.b))
	r.b = r.b[8:]
	return v
}

// geom: reads one geometry; returns its polygons (top: whether multi parts count) and its type.
func (r *wkbReader) geom(top bool) (MPoly, uint32) {
	if r.err != nil || len(r.b) < 5 {
		r.err = fmt.Errorf("wkb: short")
		return nil, 0
	}
	if r.b[0] == 1 {
		r.o = binary.LittleEndian
	} else {
		r.o = binary.BigEndian
	}
	r.b = r.b[1:]
	t := r.u32()
	dims := 2
	if t&0x80000000 != 0 { // EWKB Z / M flags
		dims++
	}
	if t&0x40000000 != 0 {
		dims++
	}
	t &= 0x0fffffff
	switch t / 1000 { // ISO Z, M, ZM
	case 1, 2:
		dims = 3
	case 3:
		dims = 4
	}
	t %= 1000
	pt := func() Pt {
		x, y := r.f64(), r.f64()
		for k := 2; k < dims; k++ {
			r.f64()
		}
		return Pt{x, y}
	}
	switch t {
	case 1:
		pt()
	case 2:
		n := int(r.u32())
		for i := 0; i < n && r.err == nil; i++ {
			pt()
		}
	case 3:
		nr := int(r.u32())
		var p Poly
		for i := 0; i < nr && r.err == nil; i++ {
			n := int(r.u32())
			ring := make(Ring, 0, n)
			for k := 0; k < n && r.err == nil; k++ {
				ring = append(ring, pt())
			}
			if len(ring) > 1 && ring[0] == ring[len(ring)-1] {
				ring = ring[:len(ring)-1]
			}
			p = append(p, ring)
		}
		if len(p) == 0 {
			return nil, t
		}
		return MPoly{p}, t
	case 4, 5, 6, 7:
		n := int(r.u32())
		var m MPoly
		for i := 0; i < n && r.err == nil; i++ {
			o := r.o
			g, st := r.geom(false)
			r.o = o
			if st == 3 && (t == 6 || t == 7) && top {
				m = append(m, g...)
			}
		}
		return m, t
	default:
		r.err = fmt.Errorf("wkb: type %d", t)
	}
	return nil, t
}

// LoadBakeInJSON: the bake's inputs from a folder of neutral JSON dumps (water, roads, streets_cover, areas, pads, roadcuts)
// and a build folder (relief8.npy, water_table8.npy, extra_pads.json). keep limits the street cover tiles read (nil: all).
func LoadBakeInJSON(w *World, jsonDir, buildDir string, keep func(t [2]int) bool) (*BakeIn, error) {
	in := &BakeIn{Tiles: w.Tiles, BX0: w.BX0, BZ0: w.BZ0}
	var err error
	if in.Relief, err = ReadNpy(filepath.Join(buildDir, "relief8.npy")); err != nil {
		return nil, err
	}
	if in.Table, err = ReadNpy(filepath.Join(buildDir, "water_table8.npy")); err != nil {
		return nil, err
	}
	if in.Water, in.Flow, in.Still, err = ReadWaterJSON(filepath.Join(jsonDir, "water.json.gz")); err != nil {
		return nil, err
	}
	var R Roads
	if err := ReadJSON(filepath.Join(jsonDir, "roads.json.gz"), &R); err == nil {
		if in.StreetCover, err = ReadStreetCoverJSON(filepath.Join(jsonDir, "streets_cover.json.gz"), keep); err == nil {
			in.Ways = R.Ways
		}
	}
	if a, err := ReadAreasJSON(filepath.Join(jsonDir, "areas.json.gz")); err == nil {
		in.Areas = a
	}
	if p, err := ReadPadsJSON(filepath.Join(jsonDir, "pads.json.gz")); err == nil {
		in.Pads = p
	}
	if in.ExtraPads, err = ReadExtraPads(filepath.Join(buildDir, "extra_pads.json")); err != nil {
		return nil, err
	}
	if rc, err := ReadRoadCutsJSON(filepath.Join(jsonDir, "roadcuts.json.gz")); err == nil {
		in.Cuts = rc.Runs
	}
	return in, nil
}
