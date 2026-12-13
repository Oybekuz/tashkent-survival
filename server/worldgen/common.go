package worldgen

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"time"
)

// Shared definitions of the world build (tools/world/common.py). Game coordinates: metres, x east, z south (Pt.Y), origin at
// the Amir Timur statue. Tiles are 256 m.

const (
	Lat0, Lon0 = 41.31115, 69.27970
	T          = 256.0
	BCell      = 8.0 // coarse base raster (relief8.npy): 8 m cells, one tile of margin all round
	FCell      = 2.0 // fine raster baked into the tiles: 2 m, 129 x 129 samples per tile
	FN         = 129
)

var (
	KX = 111320.0 * math.Cos(Lat0*math.Pi/180)
	KZ = 110540.0
)

func Proj(lon, lat float64) Pt               { return Pt{(lon - Lon0) * KX, -(lat - Lat0) * KZ} }
func ProjLL(p LL) Pt                         { return Proj(p[0], p[1]) }
func Unproj(x, z float64) (float64, float64) { return Lon0 + x/KX, Lat0 - z/KZ }
func ProjAll(ps []LL) []Pt {
	out := make([]Pt, len(ps))
	for i, p := range ps {
		out[i] = ProjLL(p)
	}
	return out
}

// World: the paths and the tile list of data/meta.json.
type World struct {
	Root, Build, Out string // project root, world/build, public/world
	Tiles            [][2]int
	TX0, TX1         int
	TZ0, TZ1         int
	Boundary         []float64 // flat x, z ring of the playable area
	BX0, BZ0         float64   // base raster origin
	BNX, BNZ         int
	t0               time.Time
	base             *Grid
}

func NewWorld(root string) (*World, error) {
	w := &World{Root: root, Build: filepath.Join(root, "world", "build"), Out: filepath.Join(root, "public", "world"), t0: time.Now()}
	b, err := os.ReadFile(filepath.Join(root, "data", "meta.json"))
	if err != nil {
		return nil, err
	}
	var meta struct {
		Tiles    [][2]int  `json:"tiles"`
		Boundary []float64 `json:"boundary"`
	}
	if err := json.Unmarshal(b, &meta); err != nil {
		return nil, err
	}
	w.Tiles, w.Boundary = meta.Tiles, meta.Boundary
	w.TX0, w.TZ0, w.TX1, w.TZ1 = math.MaxInt, math.MaxInt, math.MinInt, math.MinInt
	for _, t := range w.Tiles {
		w.TX0, w.TX1 = min(w.TX0, t[0]), max(w.TX1, t[0])
		w.TZ0, w.TZ1 = min(w.TZ0, t[1]), max(w.TZ1, t[1])
	}
	w.BX0, w.BZ0 = float64(w.TX0-1)*T, float64(w.TZ0-1)*T
	w.BNX = int(float64(w.TX1-w.TX0+3)*T/BCell) + 1
	w.BNZ = int(float64(w.TZ1-w.TZ0+3)*T/BCell) + 1
	os.MkdirAll(w.Build, 0o755)
	os.MkdirAll(w.Out, 0o755)
	return w, nil
}

// Log: a progress line with the seconds since the start (as common.log).
func (w *World) Log(a ...any) {
	fmt.Printf("[%6.1fs] %s\n", time.Since(w.t0).Seconds(), fmt.Sprint(a...))
}
func (w *World) Logf(f string, a ...any) { w.Log(fmt.Sprintf(f, a...)) }

// BoundaryRing: the playable area as a ring.
func (w *World) BoundaryRing() Ring {
	r := Ring{}
	for i := 0; i+1 < len(w.Boundary); i += 2 {
		r = append(r, Pt{w.Boundary[i], w.Boundary[i+1]})
	}
	if len(r) > 1 && r[0] == r[len(r)-1] {
		r = r[:len(r)-1]
	}
	return r
}

// Bilinear: sample g (row = z) at a world position, clamped to the grid as common.bilinear.
func Bilinear(g *Grid, x0, z0, cell, x, z float64) float64 {
	fx := math.Min(math.Max((x-x0)/cell, 0), float64(g.NX)-1.001)
	fz := math.Min(math.Max((z-z0)/cell, 0), float64(g.NY)-1.001)
	ix, iz := int(math.Floor(fx)), int(math.Floor(fz))
	ax, az := fx-float64(ix), fz-float64(iz)
	return g.At(ix, iz)*(1-ax)*(1-az) + g.At(ix+1, iz)*ax*(1-az) + g.At(ix, iz+1)*(1-ax)*az + g.At(ix+1, iz+1)*ax*az
}

// BaseRelief: world/build/relief8.npy (natural ground before any carving), loaded once.
func (w *World) BaseRelief() *Grid {
	if w.base == nil {
		g, err := ReadNpy(filepath.Join(w.Build, "relief8.npy"))
		must(err)
		w.base = g
	}
	return w.base
}

// Ground: natural ground height at a world position.
func (w *World) Ground(x, z float64) float64 {
	return Bilinear(w.BaseRelief(), w.BX0, w.BZ0, BCell, x, z)
}
