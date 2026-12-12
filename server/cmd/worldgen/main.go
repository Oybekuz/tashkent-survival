// The world build stages in Go (see worldgen/build.go); tools/build_world.mjs runs them in order:
//
//	worldgen [-root dir] [-jobs n] <stage>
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
		fmt.Fprintf(os.Stderr, "usage: worldgen [-root dir] [-jobs n] <stage>\nstages: %s\n", strings.Join(worldgen.Stages, " "))
	}
	flag.Parse()
	if flag.NArg() != 1 {
		flag.Usage()
		os.Exit(2)
	}
	r := *root
	if r == "" {
		r, _ = os.Getwd()
		if _, err := os.Stat(filepath.Join(r, "data", "meta.json")); err != nil {
			r = filepath.Dir(r)
		}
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
