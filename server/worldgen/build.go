package worldgen

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
)

// The world build, one stage at a time (tools/build_world.mjs runs them in order; each stage reads what the earlier ones
// wrote to world/build and public/world):
//
//	relief     map/data relief          -> relief8.npy, relief8.json
//	water      map + relief             -> water.json.gz, water_table8.npy
//	roads      map + relief             -> roads.json.gz, s3_roads_tiles.json.gz, streets_cover.json.gz, roadcuts.json.gz
//	plots      map, roads, water        -> plots.json.gz
//	green      map, roads, plots, water -> s5_street_tiles.json.gz, areas.json.gz
//	buildings  map, roads, plots, water, roadcuts, metro_exclude.json -> s8_buildings_tiles.json.gz, pads.json.gz,
//	                                       building_stats.json
//	bake       everything above         -> public/world/tiles/*.bin.gz
//	pack       stage tiles, water       -> public/world/tiles/*.json, public/world/meta.json
//	metro      map, roads, baked tiles  -> metro.json, metro_exclude.json, metro_openings.json, metro_tiles/, public/world/metro
//	aprons     packed tiles             -> the ap records of public/world/tiles/*.json
//	overview   map                      -> public/overview.json
var Stages = []string{"relief", "water", "roads", "plots", "green", "buildings", "bake", "pack", "metro", "aprons", "overview"}

// RunStage runs one stage; jobs limits the parallel workers (0: all cores).
func (w *World) RunStage(name string, jobs int) error {
	if jobs > 0 {
		runtime.GOMAXPROCS(jobs)
	}
	if name == "plots" {
		debug.SetGCPercent(400) // many short-lived small geometries: fewer collections, 25 % faster
	}
	b := func(f string) string { return filepath.Join(w.Build, f) }
	switch name {
	case "relief":
		_, err := w.Relief()
		return err
	case "water":
		m, err := LoadMap(w.Root)
		if err != nil {
			return err
		}
		out, _, err := w.Water(m)
		if err != nil {
			return err
		}
		return w.WriteWater(out)
	case "roads":
		m, err := LoadMap(w.Root)
		if err != nil {
			return err
		}
		R, err := w.Roads(m)
		if err != nil {
			return err
		}
		S := w.Streets(R)
		for _, f := range []struct {
			name string
			v    any
		}{{"roads.json.gz", R}, {"s3_roads_tiles.json.gz", S.Tiles}, {"streets_cover.json.gz", S.Cover}, {"roadcuts.json.gz", S.Cuts}} {
			if err := WriteJSON(b(f.name), f.v); err != nil {
				return err
			}
		}
		return nil
	case "plots":
		m, err := LoadMap(w.Root)
		if err != nil {
			return err
		}
		var R Roads
		if err := ReadJSON(b("roads.json.gz"), &R); err != nil {
			return err
		}
		Wt, err := w.ReadWater()
		if err != nil {
			return err
		}
		C := Classify(m, w.Log)
		out := Plots(C, &R, Wt, w.Ground, w.BoundaryRing(), w.Log)
		return WriteJSON(b("plots.json.gz"), out)
	case "green", "buildings":
		m, err := LoadMap(w.Root)
		if err != nil {
			return err
		}
		var R Roads
		var P PlotsOut
		if err := ReadJSON(b("roads.json.gz"), &R); err != nil {
			return err
		}
		if err := ReadJSON(b("plots.json.gz"), &P); err != nil {
			return err
		}
		Wt, err := w.ReadWater()
		if err != nil {
			return err
		}
		C := Classify(m, w.Log) // the same building list the plots stage numbered its houses by
		if name == "green" {
			return w.WriteGreen(w.Green(&GreenIn{Map: m, C: C, Roads: &R, Plots: &P, Water: Wt, Log: w.Log}))
		}
		var cuts RoadCuts
		if err := ReadJSON(b("roadcuts.json.gz"), &cuts); err != nil {
			return err
		}
		ex, err := ReadMetroExclude(b("metro_exclude.json"))
		if err != nil {
			return err
		}
		return w.WriteBuildings(w.Buildings(&BuildingsIn{C: C, Roads: &R, Plots: &P, Water: Wt, Cuts: &cuts, Exclude: ex, Ground: w.Ground, Log: w.Log}))
	case "bake":
		in, err := LoadBakeInJSON(w, w.Build, w.Build, nil)
		if err != nil {
			return err
		}
		n, err := NewBaker(in).Bake(filepath.Join(w.Out, "tiles"), nil, runtime.GOMAXPROCS(0), w.Log)
		if err != nil {
			return err
		}
		w.Logf("baked %d tiles", n)
		return nil
	case "pack":
		Wt, flow, _, err := ReadWaterJSON(b("water.json.gz"))
		if err != nil {
			return err
		}
		table, err := ReadNpy(b("water_table8.npy"))
		if err != nil {
			return err
		}
		pi := &PackIn{W: w, Water: Wt, Flow: flow, Table: table, Log: w.Log}
		for _, s := range []string{"s3_roads_tiles", "s5_street_tiles", "s6_objects_tiles", "s8_buildings_tiles"} {
			st, err := ReadStageTilesJSON(b(s + ".json.gz"))
			if err != nil {
				return err
			}
			pi.Stages = append(pi.Stages, st)
		}
		rc, err := ReadRoadCutsJSON(b("roadcuts.json.gz"))
		if err != nil {
			return err
		}
		pi.Foot = rc.Foot
		if pi.District, err = ReadDistricts(w.Root); err != nil {
			return err
		}
		if bs, err := os.ReadFile(b("building_stats.json")); err == nil {
			if pi.Stats, err = ParseJNode(bs); err != nil {
				return err
			}
		}
		tiles, meta, err := Pack(pi)
		if err != nil {
			return err
		}
		n, err := WritePack(w.Out, w.Tiles, tiles, meta)
		if err != nil {
			return err
		}
		w.Logf("packed %d tiles (%d bytes)", len(tiles), n)
		return nil
	case "metro":
		m, err := LoadMap(w.Root)
		if err != nil {
			return err
		}
		var R Roads
		if err := ReadJSON(b("roads.json.gz"), &R); err != nil {
			return err
		}
		return RunMetro(w, m, &R, true)
	case "aprons":
		n, err := ApronsDir(w.Out, w.Log)
		if err == nil {
			w.Logf("aprons: %d tiles written", n)
		}
		return err
	case "overview":
		return OverviewFile(w.Root, filepath.Join(w.Root, "public", "overview.json"), w.Log)
	}
	return fmt.Errorf("unknown stage %q", name)
}
