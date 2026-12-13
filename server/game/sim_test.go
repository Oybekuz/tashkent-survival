package game

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"testing"
)

type memStore struct {
	st  map[string]*TileState
	pop map[string][]ZombieRec
}

func (m *memStore) LoadTileState(k string) *TileState     { return m.st[k] }
func (m *memStore) SaveTileState(k string, st *TileState) { m.st[k] = st }
func (m *memStore) LoadPop(k string) []ZombieRec          { return m.pop[k] }
func (m *memStore) SavePop(k string, z []ZombieRec)       { m.pop[k] = z }

// a Sim with the parity fixture's tiles loaded directly (no generator)
func readFile(p string) ([]byte, error) { return os.ReadFile(p) }

func fixtureSim(t *testing.T) *Sim {
	var fx struct {
		Seed  int64
		Tiles [][2]int
	}
	b, err := readFile("testdata/parity.json")
	if err != nil {
		t.Skip("no fixture: node tools/tests/parity_fixture.mjs")
	}
	json.Unmarshal(b, &fx)
	s := NewSim("../..", nil, fx.Seed, &memStore{map[string]*TileState{}, map[string][]ZombieRec{}})
	for _, tz := range fx.Tiles {
		raw, err := readGz(filepath.Join("testdata", "tiles", fmt.Sprintf("%d_%d.json.gz", tz[0], tz[1])))
		if err != nil {
			t.Fatal(err)
		}
		var f TileFile
		json.Unmarshal(raw, &f)
		terr, _ := LoadTerrain("../..", tz[0], tz[1])
		s.Map.Load(&f, terr, nil)
	}
	return s
}

// free spot on the floor at height y near (x0, z0), inside a building, at least `away` from (ax, az)
func spot(s *Sim, x0, z0, y float64, ax, az, away float64) (float64, float64, float64, bool) {
	for r := 1.5; r < 7; r += 0.75 {
		for a := 0.0; a < 6.28; a += 0.5 {
			x, z := x0+math.Cos(a)*r, z0+math.Sin(a)*r
			fy := s.Map.FloorAt(x, z, y+0.2)
			if math.Abs(fy-y) < 0.15 && s.Map.Col.Free(x, z, 0.4, fy) && s.Map.BuildingAt(x, z) != nil && math.Hypot(x-ax, z-az) > away {
				return x, z, fy, true
			}
		}
	}
	return 0, 0, 0, false
}

// Zombies follow a player up and down stairs (on the server simulation; replaces the deleted browser test zstairs.mjs).
func TestZombieStairs(t *testing.T) {
	s := fixtureSim(t)
	type c struct {
		b  *Building
		st Stair
	}
	var cs []c
	for _, tl := range s.Map.Tiles {
		for _, b := range tl.Buildings {
			for _, st := range b.Stairs {
				if st.Ty-st.By > 2 {
					cs = append(cs, c{b, st})
					break
				}
			}
		}
	}
	sort.Slice(cs, func(i, j int) bool { return cs[i].b.Tile.Key+cs[i].b.ID < cs[j].b.Tile.Key+cs[j].b.ID })
	pass, n := 0, 0
	for i, k := range cs {
		if n >= 16 {
			break
		}
		st := k.st
		up := i%2 == 0
		tx, tz, ty, ok1 := spot(s, st.Tx+st.Dx*1.2, st.Tz+st.Dz*1.2, st.Ty, 0, 0, 0)
		bx, bz, by, ok2 := spot(s, st.Bx-st.Dx*1.5, st.Bz-st.Dz*1.5, st.By, st.Bx, st.Bz, 2.5)
		if !ok1 || !ok2 {
			continue
		}
		n++
		p := &Player{ID: 1, X: tx, Y: ty, Z: tz, Ghost: false}
		zx, zy, zz := bx, by, bz
		if !up {
			p.X, p.Y, p.Z, zx, zy, zz = bx, by, bz, tx, ty, tz
		}
		s.Players = map[int64]*Player{1: p}
		p.Indoor = s.Map.BuildingAt(p.X, p.Z)
		s.Zombies = nil
		zb := s.makeZombie(zx, zz, zy, s.rng, false)
		zb.Aware, zb.Mem, zb.State, zb.Tx, zb.Tz, zb.Ty, zb.Speed, zb.Target = true, 30, "chase", p.X, p.Z, p.Y, 1.6, p
		reached := false
		for step := 0; step < 600 && !reached; step++ { // 30 s at 20 Hz
			s.updateZombies(0.05, 0)
			p.Hits = nil
			if math.Abs(zb.Y-p.Y) < 0.4 && math.Hypot(zb.X-p.X, zb.Z-p.Z) < 3 {
				reached = true
			}
		}
		dir := "down"
		if up {
			dir = "up"
		}
		if reached {
			pass++
		} else {
			t.Logf("%s/%s %s: zombie ended at y %.2f (player %.2f), state %s", k.b.Tile.Key, k.b.ID, dir, zb.Y, p.Y, zb.State)
		}
	}
	t.Logf("zombies reached the player in %d of %d buildings", pass, n)
	if n == 0 || float64(pass) < 0.85*float64(n) {
		t.Fatalf("too few: %d of %d", pass, n)
	}
}
