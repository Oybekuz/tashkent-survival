// The world build stages in Go (see worldgen/build.go); tools/build_world.mjs runs them in order:
//
//	worldgen [-root dir] [-jobs n] <stage>
//	worldgen patches            validate map/patches and show what each patch touches
//	worldgen patches --digest   print the checksum of all patches (part of the world's source hash)
//	worldgen grades [limit] [count]   roads steeper than limit (default 0.12) after the roads stage: the worst count (40)
//	worldgen extract <file.osm.pbf>   write map/data again from a raw OpenStreetMap extract and tools/dem/N41E069.hgt
//	                                  (only on purpose: a newer extract is a new world)
package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"tashkent/server/worldgen"
)

func main() {
	root := flag.String("root", "", "project root (default: the folder above server/ or the current folder)")
	jobs := flag.Int("jobs", 0, "parallel workers (0: all cores)")
	flag.Usage = func() {
		fmt.Fprintf(os.Stderr, "usage: worldgen [-root dir] [-jobs n] <stage>   or   worldgen patches [--digest]\nstages: %s\n", strings.Join(worldgen.Stages, " "))
	}
	flag.Parse()
	r := *root
	if r == "" {
		r, _ = os.Getwd()
		if _, err := os.Stat(filepath.Join(r, "data", "meta.json")); err != nil {
			r = filepath.Dir(r)
		}
	}
	if flag.Arg(0) == "patches" {
		if flag.Arg(1) == "--digest" {
			P, err := worldgen.LoadPatches(worldgen.PatchDir(r))
			if err != nil {
				fmt.Println("PATCH ERROR:", err)
				os.Exit(1)
			}
			fmt.Println(worldgen.PatchDigest(P))
			return
		}
		bad, err := worldgen.CheckPatches(r, os.Stdout)
		if err != nil {
			fmt.Println("PATCH ERROR:", err)
			os.Exit(1)
		}
		if bad > 0 {
			os.Exit(1)
		}
		return
	}
	if flag.Arg(0) == "grades" {
		limit, count := 0.12, 40
		if flag.NArg() > 1 {
			fmt.Sscan(flag.Arg(1), &limit)
		}
		if flag.NArg() > 2 {
			fmt.Sscan(flag.Arg(2), &count)
		}
		w, err := worldgen.NewWorld(r)
		if err == nil {
			err = w.CheckGrades(limit, count, os.Stdout)
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "worldgen:", err)
			os.Exit(1)
		}
		return
	}
	if flag.Arg(0) == "extract" && flag.NArg() == 2 {
		w, err := worldgen.NewWorld(r)
		if err == nil {
			var F *worldgen.Features
			if F, err = worldgen.Extract(flag.Arg(1), w.Log); err == nil {
				err = w.WriteMapData(F)
			}
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "worldgen:", err)
			os.Exit(1)
		}
		return
	}
	if flag.NArg() != 1 {
		flag.Usage()
		os.Exit(2)
	}
	w, err := worldgen.NewWorld(r)
	if err != nil {
		fmt.Fprintln(os.Stderr, "worldgen:", err)
		os.Exit(1)
	}
	if err := w.RunStage(flag.Arg(0), *jobs); err != nil {
		fmt.Fprintln(os.Stderr, "worldgen:", err)
		os.Exit(1)
	}
}
