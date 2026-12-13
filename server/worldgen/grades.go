package worldgen

import (
	"fmt"
	"io"
	"math"
	"path/filepath"
	"sort"
)

// CheckGrades: roads steeper than limit after stage 3 (world/build/roads.json.gz): height steps at bridge ends, ramps that do
// not meet, tunnel mouths. Prints the worst count places with map coordinates so they can be looked at.
func (w *World) CheckGrades(limit float64, count int, out io.Writer) error {
	var R Roads
	if err := ReadJSON(filepath.Join(w.Build, "roads.json.gz"), &R); err != nil {
		return err
	}
	type bad struct {
		g      float64
		id     string
		cls    int
		kind   string
		x, z   float64
		y0, y1 float64
	}
	var bs []bad
	for _, wy := range R.Ways {
		if wy.Cls == CSteps || len(wy.D) < 2 {
			continue
		}
		bi, bg := 0, -1.0
		for i := 0; i+1 < len(wy.D); i++ {
			L := math.Hypot(wy.D[i+1].X-wy.D[i].X, wy.D[i+1].Y-wy.D[i].Y)
			if g := math.Abs(wy.Y[i+1]-wy.Y[i]) / math.Max(L, 0.5); g > bg {
				bi, bg = i, g
			}
		}
		if bg > limit {
			kind := "road"
			if wy.Bridge {
				kind = "bridge"
			} else if wy.Under {
				kind = "tunnel"
			}
			bs = append(bs, bad{bg, wy.ID.String(), wy.Cls, kind, (wy.D[bi].X + wy.D[bi+1].X) / 2, (wy.D[bi].Y + wy.D[bi+1].Y) / 2, wy.Y[bi], wy.Y[bi+1]})
		}
	}
	sort.SliceStable(bs, func(i, j int) bool { return bs[i].g > bs[j].g })
	fmt.Fprintf(out, "%d ways steeper than %.0f%% (stairs excluded)\n", len(bs), limit*100)
	for _, b := range bs[:min(count, len(bs))] {
		lon, lat := Unproj(b.x, b.z)
		fmt.Fprintf(out, "  %4.0f%%  w%-11s cls %-2d %-6s x %8.0f z %8.0f  y %7.2f -> %7.2f   %.6f,%.6f\n", b.g*100, b.id, b.cls, b.kind, b.x, b.z, b.y0, b.y1, lat, lon)
	}
	return nil
}
