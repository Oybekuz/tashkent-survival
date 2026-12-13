package worldgen

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
)

// Stage 1 — relief (tools/world/s1_relief.py). SRTM 1-arc-second surface heights -> bare-ground estimate -> smooth base
// relief on an 8 m grid in game coordinates. SRTM is a surface model: in a city it carries building and tree-canopy bumps.
// A grey opening (min then max filter) removes bumps narrower than ~120 m while keeping valleys; a Gaussian then removes the
// 30 m staircase; a second, wider smoothing on the 8 m grid (~100 m) the block-sized bumps the opening leaves.
func (w *World) Relief() (*Grid, error) {
	win, rows, cols, wr0, wc0, err := Relief(w.Root)
	if err != nil {
		return nil, err
	}
	lonA, latA := Unproj(w.BX0, w.BZ0+float64(w.BNZ-1)*BCell)
	lonB, latB := Unproj(w.BX0+float64(w.BNX-1)*BCell, w.BZ0)
	r0, r1 := int((42-latB)*3600)-12, int((42-latA)*3600)+12
	c0, c1 := int((lonA-69)*3600)-12, int((lonB-69)*3600)+12
	if wr0 != r0 || wc0 != c0 || rows != r1-r0 || cols != c1-c0 {
		return nil, fmt.Errorf("map/data/relief does not match the relief grid: write map/data again")
	}
	sub := &Grid{NX: cols, NY: rows, V: win}
	op := sub.Clone()
	MinFilter(op, 5, 7, Reflect) // grey opening
	MaxFilter(op, 5, 7, Reflect)
	Gaussian(op, 2.7, 3.6, Reflect, true) // px are 31 m (lat) x 23 m (lon): ~85 m either way
	coef := SplineCoeffs(op)
	base := NewGrid(w.BNX, w.BNZ)
	for j := 0; j < w.BNZ; j++ {
		lat := Lat0 - (w.BZ0+float64(j)*BCell)/KZ
		rr := (42-lat)*3600 - float64(r0)
		for i := 0; i < w.BNX; i++ {
			lon := Lon0 + (w.BX0+float64(i)*BCell)/KX
			cc := (lon-69)*3600 - float64(c0)
			base.V[j*w.BNX+i] = f32(SplineAt(coef, rows, cols, rr, cc))
		}
	}
	Gaussian(base, 12, 12, Nearest, true)
	y0 := Bilinear(base, w.BX0, w.BZ0, BCell, 0, 0)
	lo, hi := math.Inf(1), math.Inf(-1)
	for k, v := range base.V {
		base.V[k] = f32(v - y0)
		lo, hi = math.Min(lo, base.V[k]), math.Max(hi, base.V[k])
	}
	if err := WriteNpy(filepath.Join(w.Build, "relief8.npy"), base, "<f4"); err != nil {
		return nil, err
	}
	b, _ := json.Marshal(map[string]any{"cell": BCell, "x0": w.BX0, "z0": w.BZ0, "nx": w.BNX, "nz": w.BNZ, "sea_level_of_y0": y0})
	os.WriteFile(filepath.Join(w.Build, "relief8.json"), b, 0o644)
	w.base = base
	w.Logf("base relief %dx%d y range %.2f %.2f | y=0 is %.1f m above sea level", w.BNZ, w.BNX, lo, hi, y0)
	return base, nil
}
