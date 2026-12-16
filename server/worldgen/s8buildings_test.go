package worldgen

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"runtime/pprof"
	"testing"
	"time"
)

// Stage 8 against the Python build: building and plot records per tile, pads, building_stats.json.
func TestBuildingsAgainstPython(t *testing.T) {
	if os.Getenv("PYREF") == "" {
		t.Skip("buildings differ from the Python build by design since overlapping buildings are resolved (2026-12-16); PYREF=1 to compare anyway")
	}
	in := s58Load(t)
	ref := s58RefTiles(t, "s8_buildings_tiles")
	ex, err := ReadMetroExclude(s58Ref + "/build/metro_exclude.json")
	must(err)
	if f := os.Getenv("S58_PROF"); f != "" {
		pf, _ := os.Create(f)
		pprof.StartCPUProfile(pf)
		defer pprof.StopCPUProfile()
	}
	t0 := time.Now()
	o := in.W.Buildings(&BuildingsIn{C: in.C, Roads: in.R, Plots: in.Plots, Arch: in.Arch, Water: in.Wt, Cuts: in.Cuts, Exclude: ex,
		Log: func(a ...any) { t.Log(a...) }})
	t.Logf("stage 8 in %.1fs", time.Since(t0).Seconds())
	dir := t.TempDir()
	w2 := *in.W
	w2.Build = dir
	must(w2.WriteBuildings(o))
	got, err := ReadStageTilesJSON(dir + "/s8_buildings_tiles.json.gz")
	must(err)
	sameOrder := len(got.Tiles) == len(ref.Tiles)
	for i := range got.Tiles {
		if !sameOrder || got.Tiles[i] != ref.Tiles[i] {
			sameOrder = false
			break
		}
	}
	t.Logf("tiles: go %d python %d, same order %v", len(got.Tiles), len(ref.Tiles), sameOrder)
	// records by stable id (b / bi, hp / hi), the string tables resolved
	type rec struct {
		v  []any
		bs []any
	}
	recs := func(st *StageTiles, rk, ik string) map[string]rec {
		m := map[string]rec{}
		for _, k := range st.Tiles {
			d := st.Recs[k]
			if d.Vals[rk] == nil {
				continue
			}
			var rs [][]any
			var ids []string
			var bs []any
			must(json.Unmarshal(d.Vals[rk], &rs))
			must(json.Unmarshal(d.Vals[ik], &ids))
			if d.Vals["bs"] != nil {
				must(json.Unmarshal(d.Vals["bs"], &bs))
			}
			for i, id := range ids {
				m[id] = rec{rs[i], bs}
			}
		}
		return m
	}
	fieldNames := []string{"x", "z", "y", "ang", "nx", "nz", "levels", "seed", "flags", "kind", "struct", "runs", "landmark", "info"}
	for _, kk := range [][2]string{{"b", "bi"}, {"hp", "hi"}} {
		g, r := recs(got, kk[0], kk[1]), recs(ref, kk[0], kk[1])
		same, missing := 0, 0
		diff := map[string]int{}
		ex := map[string]string{}
		for id, rr := range r {
			gr, ok := g[id]
			if !ok {
				missing++
				continue
			}
			eq := true
			for i := 0; i < max(len(gr.v), len(rr.v)); i++ {
				var a, b any
				if i < len(gr.v) {
					a = gr.v[i]
				}
				if i < len(rr.v) {
					b = rr.v[i]
				}
				name := fmt.Sprint(i)
				if kk[0] == "b" && i < len(fieldNames) {
					name = fieldNames[i]
				}
				if kk[0] == "b" && i == 13 { // info: compare the strings, not the table indices
					a, b = s8Resolve(a, gr.bs), s8Resolve(b, rr.bs)
				}
				if fmt.Sprint(a) != fmt.Sprint(b) {
					eq = false
					diff[name]++
					if ex[name] == "" {
						ex[name] = fmt.Sprintf("%s: %v | %v", id, a, b)
					}
				}
			}
			if eq {
				same++
			}
		}
		t.Logf("%s: go %d python %d, identical %d (%.3f %%), missing in go %d; fields differing %v", kk[0], len(g), len(r), same,
			100*float64(same)/math.Max(1, float64(len(r))), missing, diff)
		for f, e := range ex {
			t.Logf("   %s e.g. %s", f, e)
		}
		if float64(same) < 0.99*float64(len(r)) {
			t.Errorf("%s records differ", kk[0])
		}
	}
	// pads
	rp, err := ReadPadsJSON(s58Ref + "/json/pads.json.gz")
	must(err)
	gp, err := ReadPadsJSON(dir + "/pads.json.gz")
	must(err)
	sameP := 0
	for i := range gp {
		if i < len(rp) && math.Abs(gp[i].Y-rp[i].Y) < 1e-6 && math.Abs(gp[i].P.Area()-rp[i].P.Area()) < 1e-6 {
			sameP++
		}
	}
	t.Logf("pads: go %d python %d, same footprint area and height in the same place %d", len(gp), len(rp), sameP)
	if len(gp) != len(rp) || sameP < len(rp)*999/1000 {
		t.Errorf("pads differ")
	}
	// the tile file against the Python dump, byte for byte
	same := bytes.Equal(s58Gunzip(dir+"/s8_buildings_tiles.json.gz"), s58Gunzip(s58Ref+"/json/s8_buildings_tiles.json.gz"))
	t.Logf("s8_buildings_tiles.json identical to the Python dump: %v", same)
	if !same {
		t.Error("s8_buildings_tiles differs")
	}
	// building_stats.json byte for byte
	a, _ := os.ReadFile(dir + "/building_stats.json")
	b, _ := os.ReadFile(s58Ref + "/build/building_stats.json")
	t.Logf("building_stats.json identical: %v", bytes.Equal(a, b))
	if !bytes.Equal(a, b) {
		t.Logf("go:\n%s", a)
		t.Error("building_stats.json differs")
	}
}

// s8Resolve: an info list with its string-table indices replaced by the strings.
func s8Resolve(v any, bs []any) string {
	l, ok := v.([]any)
	if !ok {
		return fmt.Sprint(v)
	}
	out := ""
	for _, x := range l {
		i := int(x.(float64))
		if i < len(bs) {
			out += fmt.Sprint(bs[i]) + "|"
		} else {
			out += "?|"
		}
	}
	return out
}
