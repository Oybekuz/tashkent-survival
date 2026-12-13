package main

// Zombies move while nobody is near. The server takes tiles that hold saved zombies, a few at a time at random, and moves
// those zombies on by the game time since the tile's last turn: each along its own heading (Migration.TurnDrift: a little
// random, pulled toward the city centre), across into the next tile when they get there. New zombies also appear on unloaded
// outskirts tiles. So the infected that come from outside the city slowly flow toward the centre, and a cleared street fills
// again only if something walks in. Server config "zombies": migrate, metresPerHour, pull, tilesPerSecond, worldMax,
// respawnOutsidePerHour.
//
// Saved records live in game_pop: "<tile>" (a tile visited before) or "m:<tile>" (migrants waiting in a tile nobody has
// visited yet: its own first population still comes when someone does, see Sim.spawnTile).

import (
	"math"
	"math/rand"
	"os"
	"path/filepath"
	"strings"

	"tashkent/server/game"
)

type migrator struct {
	tiles   []string           // every tile of the map
	pop     map[string]int     // tile -> zombies saved there (both keys folded into the tile)
	keys    []string           // tiles in pop (random picks)
	last    map[string]float64 // game time of a tile's last move
	start   float64
	acc     float64
	racc    float64
	total   int
	outside map[string]bool // tile -> outskirts (cached district lookups)
	rnd     *rand.Rand
}

func (w *World) initMigration(root string) {
	m := &migrator{pop: map[string]int{}, last: map[string]float64{}, outside: map[string]bool{}, rnd: rand.New(rand.NewSource(7)), start: w.now()}
	if ents, err := os.ReadDir(filepath.Join(root, "public", "world", "tiles")); err == nil {
		for _, e := range ents {
			if n := e.Name(); strings.HasSuffix(n, ".json") && tileRe.MatchString(strings.TrimSuffix(n, ".json")) {
				m.tiles = append(m.tiles, strings.TrimSuffix(n, ".json"))
			}
		}
	}
	for k, n := range w.st.PopCounts() {
		m.add(strings.TrimPrefix(k, "m:"), n)
	}
	w.st.popHook = func(k string) { // tiles that get saved zombies later (a tile unloaded, a save)
		if k = strings.TrimPrefix(k, "m:"); m.pop[k] == 0 {
			if _, ok := m.pop[k]; !ok {
				m.add(k, 0)
			}
		}
	}
	w.mig = m
}

func (m *migrator) add(k string, n int) {
	if _, ok := m.pop[k]; !ok {
		m.keys = append(m.keys, k)
	}
	m.pop[k] += n
	m.total += n
}

func (w *World) isOutside(k string) bool {
	m := w.mig
	if v, ok := m.outside[k]; ok {
		return v
	}
	tx, tz := tileXZ(k)
	c := game.TileSize / 2
	v := w.env != nil && w.env.dist.At(float64(tx)*game.TileSize+c, float64(tz)*game.TileSize+c) == 0
	m.outside[k] = v
	return v
}

// migrateStep: every tick (dt real seconds).
func (w *World) migrateStep(dt float64) {
	m, c := w.mig, w.env
	if m == nil || c == nil || w.sim == nil || !c.conf.Zombies.Migrate {
		return
	}
	z := c.conf.Zombies
	m.acc += dt * clampf(z.TilesPerSecond, 0, 200)
	for ; m.acc >= 1 && len(m.keys) > 0; m.acc-- {
		k := m.keys[m.rnd.Intn(len(m.keys))]
		if w.sim.Map.Tiles[k] != nil || w.sim.Loading(k) {
			continue // simulated for real right now
		}
		w.moveTile(k)
	}
	// new ones on the outskirts nobody is watching
	m.racc += dt * w.rate * clampf(z.RespawnOutside, 0, 10000)
	for ; m.racc >= 1 && len(m.tiles) > 0; m.racc-- {
		if m.total >= z.WorldMax {
			m.racc = 0
			break
		}
		for try := 0; try < 8; try++ {
			k := m.tiles[m.rnd.Intn(len(m.tiles))]
			if w.sim.Map.Tiles[k] != nil || !w.isOutside(k) {
				continue
			}
			tx, tz := tileXZ(k)
			x, zz := (float64(tx)+0.1+m.rnd.Float64()*0.8)*game.TileSize, (float64(tz)+0.1+m.rnd.Float64()*0.8)*game.TileSize
			r := game.ZombieRec{X: x, Z: zz, Y: game.YUnknown, HP: 70 + m.rnd.Float64()*60, Speed: 0.85 + m.rnd.Float64()*0.45, Type: "walk", Seed: m.rnd.Int63n(1e9),
				Drift: math.Atan2(w.sim.Mig.CZ-zz, w.sim.Mig.CX-x) + (m.rnd.Float64()-0.5)*1.2}
			if m.rnd.Float64() < 0.25 {
				r.Type, r.Speed = "fast", 1.7+m.rnd.Float64()*0.5
			}
			w.putRecs(k, []game.ZombieRec{r})
			m.add(k, 1)
			break
		}
	}
}

// moveTile: the zombies saved on tile k walk on for the time since its last turn.
func (w *World) moveTile(k string) {
	m, z := w.mig, w.env.conf.Zombies
	now := w.now()
	since, ok := m.last[k]
	if !ok {
		since = m.start
	}
	m.last[k] = now
	hours := math.Min(48, (now-since)*24)
	if hours <= 0.01 {
		return
	}
	main, mig := w.st.LoadPop(k), w.st.LoadPop(game.MigrantKey(k))
	if len(main) == 0 && len(mig) == 0 {
		return
	}
	stay := map[string][]game.ZombieRec{} // "" = stays on k
	mig2 := &w.sim.Mig
	for _, r := range append(append([]game.ZombieRec(nil), main...), mig...) {
		if r.Stays() { // bodies, and the metro's zombies
			stay[""] = append(stay[""], r)
			continue
		}
		x0, z0 := r.X, r.Z
		dist := z.MetresPerHour * hours * (0.6 + m.rnd.Float64()*0.8)
		for moved := 0.0; moved < dist; moved += 20 { // in steps, turning as it goes
			r.Drift = mig2.TurnDrift(r.Drift, r.X, r.Z, m.rnd)
			step := math.Min(20, dist-moved)
			nx, nz := r.X+math.Cos(r.Drift)*step, r.Z+math.Sin(r.Drift)*step
			tx, tz := int(math.Floor(nx/game.TileSize)), int(math.Floor(nz/game.TileSize))
			if !w.sim.Gen.Exists(tx, tz) { // the edge of the map: turn round
				r.Drift += math.Pi
				continue
			}
			r.X, r.Z = nx, nz
		}
		r.Y = game.YUnknown
		dk := game.TileKey(int(math.Floor(r.X/game.TileSize)), int(math.Floor(r.Z/game.TileSize)))
		full := dk != k && m.pop[dk]+len(stay[dk]) >= w.tileCap(dk) // a crowded tile turns newcomers aside: they spread out
		if full {
			r.X, r.Z = x0, z0
			r.Drift += math.Pi / 2 * float64(1-2*m.rnd.Intn(2))
		}
		if dk == k || full || (w.sim.Map.Tiles[dk] != nil && w.seenBy(r.X, r.Z, 90)) { // (not into sight of a player)
			stay[""] = append(stay[""], r)
		} else {
			stay[dk] = append(stay[dk], r)
		}
	}
	// what stays: back where it was kept (a visited tile keeps its own list)
	if main != nil {
		w.st.SavePop(k, nonNil(stay[""]))
		if len(mig) > 0 {
			w.st.SavePop(game.MigrantKey(k), []game.ZombieRec{})
		}
	} else {
		w.st.SavePop(game.MigrantKey(k), nonNil(stay[""]))
	}
	left := 0
	for dk, l := range stay {
		if dk == "" {
			continue
		}
		left += len(l)
		w.putRecs(dk, l)
		m.add(dk, len(l))
	}
	m.pop[k] -= left
	m.total -= left
}

// putRecs: zombies arrive on tile k: into the simulation if it is loaded, else into its saved list.
func (w *World) putRecs(k string, l []game.ZombieRec) {
	if w.sim.Map.Tiles[k] != nil {
		for _, r := range l {
			w.sim.AddRec(r)
		}
		return
	}
	if pop := w.st.LoadPop(k); pop != nil {
		w.st.SavePop(k, append(pop, l...))
	} else {
		w.st.SavePop(game.MigrantKey(k), append(w.st.LoadPop(game.MigrantKey(k)), l...))
	}
}

// tileCap: how many zombies a tile takes in from migration (its own first population can be bigger; loaded tiles count
// the simulated ones).
func (w *World) tileCap(k string) int {
	c := int(float64(game.MaxPerTile) * math.Max(0.2, w.sim.Density))
	if t := w.sim.Map.Tiles[k]; t != nil {
		n := 0
		for _, z := range w.sim.Zombies {
			if !z.Dead && int(math.Floor(z.X/game.TileSize)) == t.Tx && int(math.Floor(z.Z/game.TileSize)) == t.Tz {
				n++
			}
		}
		return c - n + w.mig.pop[k]
	}
	return c
}

func (w *World) seenBy(x, z, r float64) bool {
	for _, p := range w.sim.Players {
		if math.Hypot(x-p.X, z-p.Z) < r {
			return true
		}
	}
	return false
}

func nonNil(l []game.ZombieRec) []game.ZombieRec {
	if l == nil {
		return []game.ZombieRec{}
	}
	return l
}
