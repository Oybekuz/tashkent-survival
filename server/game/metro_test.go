package game

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"testing"
)

// A made-up tile: flat ground at 0, a station platform 15 m under it (60 x 8 m) with ten station points, a tunnel walkway with
// four tunnel points, and street points up top.
func metroTile(s *Sim) *Tile {
	f := &TileFile{V: 1, Tx: 0, Tz: 0, Pop: 120}
	f.Surfs = []float64{100, 100, 1, 0, 30, 4, -15, 0, 0, 160, 100, 1, 0, 30, 1, -15.5, 0, 0}
	for i := 0; i < 10; i++ {
		f.Zmet = append(f.Zmet, 75+float64(i)*5.5, -15, 100, 1)
	}
	for i := 0; i < 4; i++ {
		f.Zmet = append(f.Zmet, 140+float64(i)*12, -15.5, 100, 2)
	}
	for i := 0; i < 40; i++ {
		f.Zout = append(f.Zout, 20+float64(i%8)*25, 180+float64(i/8)*12)
	}
	return s.Map.Load(f, &Terrain{H: make([]float32, terrNA*terrNA)}, s.State("0_0"))
}

func countMetro(s *Sim) (alive, soldiers int) {
	mil, _ := VariantIndex("military")
	for _, z := range s.Zombies {
		if !z.Dead && z.Y < -10 {
			alive++
			if z.Var == mil {
				soldiers++
			}
		}
	}
	return
}

// The first population fills the metro: every station point at least one, tunnels some; a share of them soldiers.
func TestMetroFirstPopulation(t *testing.T) {
	total, mil := 0, 0
	for seed := int64(1); seed <= 40; seed++ {
		s := NewSim("../..", nil, seed, &memStore{map[string]*TileState{}, map[string][]ZombieRec{}})
		s.Hour = 12
		s.spawnTile(metroTile(s))
		n, m := countMetro(s)
		if n < 10 {
			t.Fatalf("seed %d: %d metro zombies, want at least one per station point (10)", seed, n)
		}
		for _, z := range s.Zombies {
			if z.Y < -10 && !z.Metro {
				t.Fatalf("a metro zombie without the Metro flag")
			}
		}
		total, mil = total+n, mil+m
	}
	avg := float64(total) / 40
	t.Logf("metro zombies per tile (10 station + 4 tunnel points): %.1f, soldiers %.0f%%", avg, 100*float64(mil)/float64(total))
	if avg < 16 || avg > 23 {
		t.Errorf("average %.1f metro zombies, expected about 10 x 1.75 + 4 x 0.43 = 19.2", avg)
	}
	if f := float64(mil) / float64(total); f < 0.2 || f > 0.45 {
		t.Errorf("soldier share %.2f, expected about 0.32", f)
	}
}

// Cleared stays cleared: killing the metro's zombies, leaving and coming back, respawns and migrants arriving (records with an
// unknown height, right above the platform) never put a zombie down there again; its own saved zombies stay put and migration
// leaves them alone.
func TestMetroNoRespawn(t *testing.T) {
	st := &memStore{map[string]*TileState{}, map[string][]ZombieRec{}}
	s := NewSim("../..", nil, 7, st)
	s.Hour = 12
	tl := metroTile(s)
	s.spawnTile(tl)
	if n, _ := countMetro(s); n == 0 {
		t.Fatal("no metro zombies at all")
	}
	var keep *Zombie // one survives
	for _, z := range s.Zombies {
		if z.Metro && keep == nil {
			keep = z
		} else if z.Y < -10 {
			s.KillZombie(z, HitOpts{})
		}
	}
	s.dropTile(tl.Key)
	nm := 0
	for _, r := range st.pop[tl.Key] {
		switch {
		case r.Dead:
		case r.M:
			nm++
			if !r.Stays() {
				t.Error("migration would move a metro record (and put it back on the street)")
			}
		case r.Stays():
			t.Error("a street zombie that never migrates")
		}
	}
	if nm != 1 {
		t.Fatalf("%d live metro records saved, want 1", nm)
	}
	st.pop[MigrantKey(tl.Key)] = []ZombieRec{{X: 90, Z: 100, Y: YUnknown, HP: 100, Speed: 1, Type: "walk", Seed: 5}, {X: 150, Z: 100, Y: YUnknown, HP: 100, Speed: 1, Type: "walk", Seed: 6}}
	for visit := 0; visit < 3; visit++ {
		tl = metroTile(s)
		s.spawnTile(tl)
		if n, _ := countMetro(s); n != 1 {
			t.Fatalf("visit %d: %d live zombies in the metro, want only the one that was left", visit, n)
		}
		s.Mig = Migration{Respawn: true, PerHour: 50, Outside: func(x, z float64) bool { return true }} // every tile counts as outskirts
		for h := 0; h < 50; h++ {
			s.Respawn(1)
		}
		if n, _ := countMetro(s); n != 1 {
			t.Fatalf("visit %d: respawns put zombies into the metro (%d there)", visit, n)
		}
		s.dropTile(tl.Key)
	}
	if st.st[tl.Key] == nil || !st.st[tl.Key].M {
		t.Error("the tile does not remember its metro population")
	}
	// a street zombie that follows someone down counts as one of the metro's from then on (saved with M: it stays down there)
	tl = metroTile(s)
	s.spawnTile(tl)
	if !s.inMetro(s.makeZombie(100, 100, -15, s.rng, false)) {
		t.Error("a zombie on the platform is not counted as in the metro")
	}
	if s.inMetro(s.makeZombie(40, 180, 0, s.rng, false)) {
		t.Error("a street zombie counted as in the metro")
	}
}

// A world saved before the metro had zombies gets them once on the next visit, then never again.
func TestMetroOldWorldOnce(t *testing.T) {
	st := &memStore{map[string]*TileState{}, map[string][]ZombieRec{"0_0": {{X: 40, Y: 0, Z: 180, HP: 90, Speed: 1, Type: "walk", Seed: 3}}}}
	s := NewSim("../..", nil, 7, st)
	s.Hour = 12
	tl := metroTile(s)
	s.spawnTile(tl)
	if n, _ := countMetro(s); n < 10 {
		t.Fatalf("old world: %d metro zombies on the first visit since the update", n)
	}
	for _, z := range s.Zombies {
		if z.Y < -10 {
			s.KillZombie(z, HitOpts{})
		}
	}
	s.dropTile(tl.Key)
	s.spawnTile(metroTile(s))
	if n, _ := countMetro(s); n != 0 {
		t.Fatalf("cleared metro got %d zombies again", n)
	}
}

// Soldiers' bodies: a gun on about 40 % (mostly pistols and AKs) and kit from corpse_military; ordinary bodies never carry a gun
// this way.
func TestMilitaryCorpseLoot(t *testing.T) {
	mil, ok := VariantIndex("military")
	if !ok {
		t.Fatal("no military variant")
	}
	guns, ammo, med := map[string]int{}, 0, 0
	const N = 6000
	for i := 0; i < N; i++ {
		z := &Zombie{Seed: int64(i*7919 + 13), Var: mil, Look: i * 31 % 100000}
		got := map[string]bool{}
		for _, it := range CorpseLoot(z, 3) {
			got[it.ID] = true
			if Items[it.ID].T == "gun" {
				guns[it.ID]++
				if it.M == nil || *it.M < 0 || *it.M > Items[it.ID].Mag {
					t.Fatalf("bad magazine on %s", it.ID)
				}
			}
		}
		if got["a9"] || got["a762"] || got["a12"] {
			ammo++
		}
		if got["bandage"] || got["painkillers"] || got["disinfectant"] {
			med++
		}
	}
	n := 0
	for _, c := range guns {
		n += c
	}
	share := float64(n) / N
	t.Logf("soldier bodies: gun %.1f%% (pm %d, ak %d, shotgun %d, rifle %d), ammunition %.0f%%, medicine %.0f%%", share*100, guns["pm"], guns["ak"], guns["shotgun"], guns["rifle"], 100*float64(ammo)/N, 100*float64(med)/N)
	if share < 0.37 || share > 0.43 {
		t.Errorf("gun share %.3f, want 0.40", share)
	}
	if guns["pm"] < guns["ak"] || guns["ak"] < guns["shotgun"]+guns["rifle"] {
		t.Errorf("mostly pistols and AKs: %v", guns)
	}
	if a := float64(ammo) / N; a < 0.4 || a > 0.85 {
		t.Errorf("ammunition on %.2f of soldiers", a)
	}
	tee, _ := VariantIndex("tee")
	for i := 0; i < 2000; i++ {
		for _, it := range CorpseLoot(&Zombie{Seed: int64(i), Var: tee}, 3) {
			if Items[it.ID].T == "gun" {
				t.Fatal("an ordinary body with a gun")
			}
		}
	}
}

// The fire board: each tool by its own chance, never two fire axes.
func TestFireBoardLoot(t *testing.T) {
	cnt := map[string]int{}
	const N = 4000
	for i := 0; i < N; i++ {
		axes := 0
		for _, it := range RollLoot("fireboard", 7, uint32(i)*2654435761, 1, LootOpts{Mult: 1.2}) {
			cnt[it.ID]++
			if it.ID == "fireaxe" {
				axes++
			}
		}
		if axes > 1 {
			t.Fatal("two fire axes on one board")
		}
	}
	t.Logf("fire boards: %v of %d", cnt, N)
	if f := float64(cnt["fireaxe"]) / N; math.Abs(f-0.8) > 0.03 {
		t.Errorf("fire axe on %.2f of boards", f)
	}
	if cnt["bucket"] == 0 || cnt["crowbar"] == 0 || cnt["shovel"] == 0 {
		t.Errorf("missing tools: %v", cnt)
	}
}

// METROTILES=<server tile cache folder> go test ./game -run TestMetroRealTiles -v, on generated tiles (node tools/gamegen.mjs
// <tx,tz> ... --dir <folder>): the metro points stand free on the metro's floors and the first population fills the stations.
func TestMetroRealTiles(t *testing.T) {
	dir := os.Getenv("METROTILES")
	if dir == "" {
		t.Skip("METROTILES=<server tile cache folder> runs it on generated tiles")
	}
	files, _ := filepath.Glob(filepath.Join(dir, "*.json.gz"))
	s := NewSim("../..", nil, 1, &memStore{map[string]*TileState{}, map[string][]ZombieRec{}})
	s.Hour = 12
	var tiles []*Tile
	for _, fn := range files {
		raw, err := readGz(fn)
		if err != nil {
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
		if tl := s.Map.Load(&f, terr, nil); len(tl.Zmet) > 0 {
			tiles = append(tiles, tl)
		}
	}
	if len(tiles) == 0 {
		t.Skip("no metro tile in " + dir)
	}
	mil, _ := VariantIndex("military")
	for _, tl := range tiles {
		n0 := len(s.Zombies)
		free, pts, st := 0, 0, 0
		for i := 0; i+3 < len(tl.Zmet); i += 4 {
			pts++
			x, y, z := tl.Zmet[i], tl.Zmet[i+1], tl.Zmet[i+2]
			if tl.Zmet[i+3] == 1 {
				st++
			}
			fr := false
			for a := 0.0; a < 6.3 && !fr; a += 0.8 { // the point or a spot within 0.3 m (spawnMetro looks that far)
				fr = s.Map.Col.Free(x+math.Cos(a)*0.15, z+math.Sin(a)*0.15, 0.36, y)
			}
			if fr && math.Abs(s.Map.FloorAt(x, z, y+0.2)-y) < 0.6 {
				free++
			} else if os.Getenv("METROPTS") != "" {
				t.Logf("  not free: %.2f %.2f %.2f kind %v floor %.2f", x, y, z, tl.Zmet[i+3], s.Map.FloorAt(x, z, y+0.2))
			}
		}
		s.spawnTile(tl)
		metro, soldiers, surf := 0, 0, 0
		for _, zb := range s.Zombies[n0:] {
			if zb.Metro {
				metro++
				if zb.Var == mil {
					soldiers++
				}
			} else {
				surf++
			}
		}
		t.Logf("%s: points %d (station %d), free on a floor %d; zombies: metro %d (soldiers %d), street %d", tl.Key, pts, st, free, metro, soldiers, surf)
		if free < pts*8/10 {
			t.Errorf("%s: only %d of %d metro points are free floor", tl.Key, free, pts)
		}
		if st > 0 && metro < st {
			t.Errorf("%s: %d metro zombies for %d station points", tl.Key, metro, st)
		}
	}
	for i := 0; i < 3000; i++ { // five minutes: they stay down there
		s.updateZombies(0.1, 0)
	}
	up, all := 0, 0
	for _, zb := range s.Zombies {
		if zb.Metro && !zb.Dead {
			all++
			if g, ok := s.Map.Ground(zb.X, zb.Z); ok && zb.Y > g-2 {
				up++
			}
		}
	}
	t.Logf("after 5 minutes: %d of the metro's %d zombies up on the street", up, all)
}
