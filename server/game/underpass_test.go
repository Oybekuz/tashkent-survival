package game

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Walking (or driving) on the street over a metro entrance's underpass must keep you on the street: the corridor 4 m below
// is a floor "inside a building" (the cut and the corridors are building records so the stairs work like a basement), but
// it is not the floor of someone standing on the pavement above it.
//
//	UNDERPASS=../../data/gamedata/s<seed>-... go test ./game/ -run TestNoFallIntoUnderpass -v
func TestNoFallIntoUnderpass(t *testing.T) {
	dir := os.Getenv("UNDERPASS")
	if dir == "" {
		t.Skip("UNDERPASS=<server tile cache folder> runs it on generated tiles")
	}
	files, _ := filepath.Glob(filepath.Join(dir, "*.json.gz"))
	s := NewSim("../..", nil, 1, &memStore{map[string]*TileState{}, map[string][]ZombieRec{}})
	var withEntrances []*Tile
	for _, fn := range files {
		raw, err := readGz(fn)
		if err != nil || !strings.Contains(string(raw), `"mentry`) {
			continue
		}
		var f TileFile
		if json.Unmarshal(raw, &f) != nil {
			continue
		}
		var tx, tz int
		if _, err := fmt.Sscanf(filepath.Base(fn), "%d_%d.json.gz", &tx, &tz); err != nil {
			continue
		}
		terr, _ := LoadTerrain("../..", tx, tz)
		withEntrances = append(withEntrances, s.Map.Load(&f, terr, nil))
	}
	if len(withEntrances) == 0 {
		t.Skip("no tile with a metro entrance in " + dir)
	}
	checked, bad := 0, 0
	for _, tl := range withEntrances {
		for _, b := range tl.Buildings {
			if !strings.HasPrefix(b.ID, "mentry") {
				continue
			}
			for j := 0; j < b.Nz; j++ {
				for i := 0; i < b.Nx; i++ {
					if !b.Mask[i+j*b.Nx] {
						continue
					}
					lx, lz := (float64(i)+0.5)*1.5-float64(b.Nx)*0.75, (float64(j)+0.5)*1.5-float64(b.Nz)*0.75
					x, z := b.Cx+lx*b.Ux-lz*b.Uz, b.Cz+lx*b.Uz+lz*b.Ux
					g, ok := s.Map.Ground(x, z)
					if !ok {
						continue
					}
					checked++
					if fy := s.Map.FloorAt(x, z, g); fy < g-1.5 {
						if bad < 12 {
							t.Logf("%s: on the street at (%.1f, %.1f) ground %.2f, floor %.2f", b.ID, x, z, g, fy)
						}
						bad++
					}
				}
			}
		}
	}
	// ... and the stairs still lead down: walk each entrance's cut from 1 m in front of its head down its middle (the cut's
	// local +z end is the street side), taking the floor under the feet at every 10 cm
	walks, stuck := 0, 0
	for _, tl := range withEntrances {
		for _, b := range tl.Buildings {
			if !strings.HasPrefix(b.ID, "mentry") || strings.ContainsAny(b.ID[6:], "rn") {
				continue
			}
			at := func(lz float64) (float64, float64) { return b.Cx - lz*b.Uz, b.Cz + lz*b.Ux }
			x, z := at(float64(b.Nz)*0.75 + 1)
			y, ok := s.Map.Ground(x, z)
			if !ok {
				continue
			}
			g0 := y
			for lz := float64(b.Nz)*0.75 + 1; lz > -float64(b.Nz)*0.75+0.4; lz -= 0.1 {
				x, z = at(lz)
				y = s.Map.FloorAt(x, z, y)
			}
			walks++
			if y > g0-2.5 {
				stuck++
				t.Logf("%s: the walk down its stair ends at %.2f, the street is at %.2f", b.ID, y, g0)
			}
		}
	}
	t.Logf("%d entrance stairs walked down, %d do not lead down", walks, stuck)
	if stuck > 0 {
		t.Fail()
	}
	t.Logf("%d street points over entrances and underpasses, %d drop into them", checked, bad)
	if bad > 0 {
		t.Fail()
	}
}
