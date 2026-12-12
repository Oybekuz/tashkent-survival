package worldgen

import (
	"fmt"
	"math"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// Stage 2 — rivers, canals, ditches, lakes, pools (tools/world/s2_water.py). Reads OSM waterway lines and water areas,
// builds non-overlapping water polygons with a class and a surface level rule, and a smooth "water table" raster the
// flowing water follows. Flowing water: surface = water_table(x, z) - bank depth of its class, where water_table is the
// lowest ground within ~45 m, smoothed. Still water: one level per polygon.

// FlowClasses: class -> name, bank depth below the water table, water depth, bank run per metre of rise.
var FlowClasses = map[int]struct {
	Name             string
	Bank, Depth, Run float64
}{3: {"big", 2.6, 1.8, 1.5}, 2: {"mid", 1.7, 1.2, 1.3}, 1: {"small", 1.0, 0.6, 1.2}, 0: {"ditch", 0.45, 0.25, 1.0}}

// StillKinds: freeboard, depth, bank run.
var StillKinds = map[string][3]float64{"lake": {0.5, 1.6, 2.0}, "pond": {0.4, 1.0, 1.6}, "basin": {0.6, 1.5, 1.0}, "pool": {0.12, 1.5, 0.0}}

type WaterOut struct {
	G     Poly
	Kind  string
	Cls   int     // flowing water
	Level float64 // still water
}

func flowClass(w float64) int {
	switch {
	case w >= 15:
		return 3
	case w >= 6:
		return 2
	case w >= 3:
		return 1
	}
	return 0
}

func (w *World) Water(m *Map) ([]*WaterOut, *Grid, error) {
	region := Box{w.BX0, w.BZ0, w.BX0 + float64(w.BNX-1)*BCell, w.BZ0 + float64(w.BNZ-1)*BCell}
	regionM := mp(region.Ring())
	G := w.BaseRelief()
	table := G.Clone()
	MinFilter(table, 11, 11, Reflect)
	Gaussian(table, 4, 4, Reflect, true)
	if err := WriteNpy(filepath.Join(w.Build, "water_table8.npy"), table, "<f4"); err != nil {
		return nil, nil, err
	}
	drop := 0.0
	for i := range G.V {
		drop += G.V[i] - table.V[i]
	}
	w.Logf("water table: mean drop below ground %.2f m", drop/float64(len(G.V)))

	flow := map[int]MPoly{}
	var still []struct {
		g    MPoly
		kind string
	}
	var fountains []MPoly
	defW := map[string]float64{"river": 30, "canal": 9, "stream": 3.2, "drain": 2.4, "ditch": 1.4}
	nline := 0
	for _, l := range m.Lines {
		ww := l.Tags["waterway"]
		dw, ok := defW[ww]
		if !ok {
			continue
		}
		if tn, ok := l.Tags["tunnel"]; ok && tn != "no" { // culverts and covered sections: no open water
			continue
		}
		ls := Line(ProjAll(l.Pts))
		if !LinePolyIntersects(ls, Poly{region.Ring()}) {
			continue
		}
		wd := 0.0
		if f := strings.Fields(l.Tags["width"]); len(f) > 0 {
			if v, err := strconv.ParseFloat(strings.ReplaceAll(f[0], ",", "."), 64); err == nil && !math.IsNaN(v) {
				wd = v
			}
		}
		if wd == 0 {
			wd = dw
		}
		wd = math.Max(1.2, math.Min(wd, 70))
		cls := flowClass(wd)
		drawW := wd
		if cls == 0 {
			drawW = math.Max(wd, 3.0) // a ditch narrower than the 2 m terrain grid cannot be carved
		}
		cap := CapFlat
		if wd > 4 {
			cap = CapRound
		}
		g := ls.Buffer(drawW/2, BufferOpt{QuadSegs: 3, Cap: cap})
		if len(g) > 0 {
			flow[cls] = append(flow[cls], g...)
			nline++
		}
	}
	narea := 0
	for _, a := range m.Areas {
		t := a.Tags
		na, lu, le, am, wt := t["natural"], t["landuse"], t["leisure"], t["amenity"], t["water"]
		kind := ""
		switch {
		case am == "fountain":
			kind = "fountain"
		case le == "swimming_pool":
			kind = "pool"
		case na == "water" || lu == "reservoir" || lu == "basin" || t["waterway"] == "riverbank" || t["waterway"] == "dock":
			switch {
			case in(wt, "river", "canal", "stream") || t["waterway"] == "riverbank":
				kind = "flow"
			case in(wt, "wastewater", "basin", "reservoir") || lu == "reservoir" || lu == "basin":
				kind = "basin"
			case in(wt, "pond", "reflecting_pool"):
				kind = "pond"
			default:
				kind = "lake"
			}
		}
		if kind == "" {
			continue
		}
		for _, ar := range a.Rings {
			r := ringOfLL(ar.Outer)
			if len(r) < 3 {
				continue
			}
			p := Poly{r}
			for _, h := range ar.Holes {
				if hr := ringOfLL(h); len(hr) >= 3 {
					p = append(p, hr)
				}
			}
			g := MPoly{p}
			if !polyValid(p) {
				g = MakeValid(g)
			}
			if len(g) == 0 || g.Area() < 4 || len(Intersection(g, regionM)) == 0 {
				continue
			}
			narea++
			if kind == "fountain" {
				fountains = append(fountains, g)
				continue
			}
			ar, ln := g.Area(), mpolyLength(g)
			if kind == "flow" {
				wdt := 2.0 * ar / math.Max(1, ln) // mean width of a long thin polygon
				c := flowClass(wdt * 1.6)
				flow[c] = append(flow[c], g...)
			} else if kind == "lake" && ar > 300 && ln*ln/ar > 120 { // an unnamed "lake" that is long and thin is a canal
				c := flowClass(3.2 * ar / ln)
				flow[c] = append(flow[c], g...)
			} else {
				k := kind
				if !(ar > 60 || kind == "pool") {
					k = "pond"
				}
				still = append(still, struct {
					g    MPoly
					kind string
				}{g, k})
			}
		}
	}
	w.Logf("water lines %d water areas %d | flow pieces %d/%d/%d/%d still %d fountains %d", nline, narea, len(flow[0]), len(flow[1]), len(flow[2]), len(flow[3]), len(still), len(fountains))
	parts := func(g MPoly) []Poly {
		if len(g) == 1 {
			return []Poly{g[0]}
		}
		var out []Poly
		for _, p := range g {
			if p.Area() > 1 {
				out = append(out, p)
			}
		}
		return out
	}
	var stillAll MPoly
	for _, s := range still {
		stillAll = append(stillAll, s.g...)
	}
	taken := Union(stillAll)
	var out []*WaterOut
	for _, cls := range []int{3, 2, 1, 0} {
		u := Intersection(Difference(Union(flow[cls]), taken), regionM)
		taken = Union(taken, u)
		for _, p := range parts(u) {
			out = append(out, &WaterOut{G: p, Kind: "flow", Cls: cls})
		}
		w.Logf("  flow class %s km2 %.3f", FlowClasses[cls].Name, u.Area()/1e6)
	}
	// still water: resolve overlaps (pools inside lakes etc.) by keeping the smaller one on top
	sort.SliceStable(still, func(a, b int) bool { return still[a].g.Area() < still[b].g.Area() })
	var used MPoly
	for _, s := range still {
		g2 := Intersection(Difference(s.g, used), regionM)
		for _, p := range parts(g2) {
			lo := math.Inf(1)
			for _, q := range p[0] {
				lo = math.Min(lo, w.Ground(q.X, q.Y))
			}
			out = append(out, &WaterOut{G: p, Kind: s.kind, Level: lo - StillKinds[s.kind][0]})
		}
		used = Union(used, s.g)
	}
	for _, g := range fountains {
		for _, p := range g {
			out = append(out, &WaterOut{G: p, Kind: "fountain"})
		}
	}
	kc := map[string]int{}
	tot := 0.0
	for _, o := range out {
		kc[o.Kind]++
		tot += o.G.Area()
	}
	w.Log(fmt.Sprintf("water bodies %v total km2 %.2f", kc, tot/1e6))
	return out, table, nil
}

// polyValid: every ring simple and the holes inside the outer ring (enough for map polygons).
func polyValid(p Poly) bool {
	for _, r := range p {
		if !r.IsSimple() {
			return false
		}
	}
	for _, h := range p[1:] {
		for _, q := range h {
			if !inRing(p[0], q) {
				return false
			}
		}
	}
	return true
}

func mpolyLength(m MPoly) float64 {
	l := 0.0
	for _, p := range m {
		l += p.Length()
	}
	return l
}

// WriteWater: world/build/water.json.gz in the neutral form (as water.pkl: water, FLOW, STILL).
func (w *World) WriteWater(out []*WaterOut) error {
	var ws []map[string]any
	for _, o := range out {
		e := map[string]any{"g": GPoly(o.G), "kind": o.Kind}
		if o.Kind == "flow" {
			e["cls"] = o.Cls
		} else if o.Kind != "fountain" {
			e["level"] = o.Level
		}
		ws = append(ws, e)
	}
	flow := KV[int, []any]{}
	for _, c := range []int{3, 2, 1, 0} {
		f := FlowClasses[c]
		flow.KV = append(flow.KV, struct {
			K int
			V []any
		}{c, []any{f.Name, f.Bank, f.Depth, f.Run}})
	}
	still := map[string][3]float64{}
	for k, v := range StillKinds {
		still[k] = v
	}
	return WriteJSON(filepath.Join(w.Build, "water.json.gz"), map[string]any{"water": ws, "FLOW": flow, "STILL": still})
}

// ReadWater: the water bodies written by WriteWater (or dumped from Python).
func (w *World) ReadWater() (*Water, error) {
	var Wt Water
	err := ReadJSON(filepath.Join(w.Build, "water.json.gz"), &Wt)
	return &Wt, err
}
