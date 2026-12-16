package game

import (
	"math"
	"math/rand"
)

// The infected, server side: a port of the AI in public/src/zombies.js (senses, steering, routes through doors, windows, stairs and
// rooms, thumping, attacks). The browser only draws what the server sends. Differences from the single-player code: every
// zombie picks its target among all players, and heights follow GameWorld.floorAt here instead of in the renderer.

type via struct {
	Kind string // door, win, pass, stair, wp
	X, Z float64
	I    int
	Tile *Tile
	Sgn  float64
	T    float64
	Next *via
}
type avoidT struct{ Dx, Dz, T float64 }
type thumpT struct {
	Seg *Seg
	T   float64
}
type climbT struct{ T, X0, Z0, X1, Z1 float64 }

// bite: how close (m, centre to centre) a zombie gets before it lunges to bite; a weapon reaches further
const bite = 0.85

type Zombie struct {
	ID                    int64
	X, Y, Z, Yaw          float64
	R, H, Wide            float64
	HP, Speed             float64
	Type, State           string
	T, Think, Phase       float64
	Aware, Sees, Heard    bool
	Mem                   float64
	Tx, Tz, Ty            float64 // target point; Ty NaN = floor unknown
	Vx, Vz, Lx, Lz, Stuck float64
	Avoid                 *avoidT
	AvoidSide             float64
	Via                   *via
	Thump                 *thumpT
	Climb                 *climbT
	HitSeg                *Seg
	AtkCool               float64
	Police                bool
	Seed                  int64
	Groan                 float64
	Bld                   *Building
	BldT                  float64
	Dead                  bool
	CorpseT               float64
	Target                *Player
	Pitch                 float64 // lying direction for clients: 1.5 on the back, -1.5 on the face
	Look                  int     // appearance seed for clients
	Var                   int     // what it wears: index into ZombieVariants (PickVariant, from the seed)
	DriftA                float64 // heading of its slow wandering (Migration.Drift)
	Metro                 bool    // one of the metro's own (first population from Tile.Zmet): never walks off into unloaded ground
	left                  bool    // walked off the simulated ground (removed on the next step)
}

// Migration: new zombies appear only outside the city (Outside), out of sight of every player, PerHour per outskirts tile
// per game hour, while the world is under MaxZombies; with Drift, wandering zombies in the open slowly head somewhere, each
// in its own direction that turns little by little (and back when it reaches ground the server has not loaded).
type Migration struct {
	Respawn bool
	PerHour float64
	Drift   bool
	Outside func(x, z float64) bool
	CX, CZ  float64 // the city centre: drifting turns toward it by Pull (0..1) each time a zombie picks where to go
	Pull    float64
	Leave   bool // a wanderer reaching ground the server has not loaded walks on into it (kept as a saved record there)
}

// YUnknown: the height of a record that moved while its ground was not loaded (found when it is).
const YUnknown = -9999.0

// MigrantKey: where zombies that walked into a tile nobody has visited yet wait (the tile's own first population still comes).
func MigrantKey(k string) string { return "m:" + k }

// TurnDrift: a heading after one more step of wandering: a little random; outside the city also pulled toward its centre
// (so the infected from the outskirts come in, then spread through the streets instead of piling up in one place).
func (m *Migration) TurnDrift(a, x, z float64, rnd *rand.Rand) float64 {
	a += (rnd.Float64() - 0.5) * 0.5
	if m.Pull > 0 && m.Outside != nil && m.Outside(x, z) { // outside the city: drawn toward it; inside, they just wander
		a += angDiff(math.Atan2(m.CZ-z, m.CX-x), a) * m.Pull
	}
	return a
}

// AddRec puts a saved zombie into the simulation (a record that walked in from an unloaded tile, or came back with its tile);
// one standing in a wall moves to the nearest street spot of its tile.
func (s *Sim) AddRec(r ZombieRec) *Zombie {
	if len(s.Zombies) >= MaxZombies {
		return nil
	}
	if r.Y <= YUnknown {
		r.Y = s.Map.SpawnFloor(r.X, r.Z)
	}
	if !r.Dead && r.M { // one of the metro's: if it stands in a wall now, to the nearest metro point of its tile (never up to the street)
		if t := s.Map.TileAt(r.X, r.Z); t != nil && !s.Map.Col.Free(r.X, r.Z, 0.36, r.Y) {
			best := 1e18
			for j := 0; j+3 < len(t.Zmet); j += 4 {
				if d := math.Hypot(t.Zmet[j]-r.X, t.Zmet[j+2]-r.Z) + math.Abs(t.Zmet[j+1]-r.Y)*3; d < best {
					best, r.X, r.Y, r.Z = d, t.Zmet[j], t.Zmet[j+1], t.Zmet[j+2]
				}
			}
		}
	} else if !r.Dead {
		if t := s.Map.TileAt(r.X, r.Z); t != nil && !s.Map.Col.Free(r.X, r.Z, 0.36, r.Y) && len(t.Zout) >= 2 {
			best := 1e18
			for j := 0; j+1 < len(t.Zout); j += 2 {
				if d := math.Hypot(t.Zout[j]-r.X, t.Zout[j+1]-r.Z); d < best {
					best, r.X, r.Z = d, t.Zout[j], t.Zout[j+1]
				}
			}
			r.Y = s.Map.SpawnFloor(r.X, r.Z)
		}
	}
	zb := s.makeZombie(r.X, r.Z, r.Y, s.rng, r.Police)
	zb.HP, zb.Speed, zb.Type, zb.Seed = r.HP, r.Speed, r.Type, r.Seed
	zb.Look = int(zb.Seed % 100000)
	zb.Var = PickVariant(zb.Seed, zb.Police)
	if r.V > 0 && r.V <= len(ZombieVariants) {
		zb.Var = r.V - 1 // what it was given where it first turned up (PickVariantAt)
	}
	if r.Drift != 0 {
		zb.DriftA = r.Drift
	}
	zb.Metro = r.M
	if r.Dead {
		zb.Dead, zb.State, zb.Yaw, zb.Pitch, zb.CorpseT, zb.HP = true, "dead", r.Yaw, r.Pitch, r.CT, 0
	}
	return zb
}

// inMetro: a zombie of the metro (born there) or one standing underground now (below the terrain: a tunnel, a station, an
// underpass). Saved with the flag, it stays where it is while its tile is unloaded: migration never moves it (moving puts a record
// back on the street) and nothing new is ever put down there, so a cleared station stays cleared.
func (s *Sim) inMetro(z *Zombie) bool {
	if z.Metro {
		return true
	}
	g, ok := s.Map.Ground(z.X, z.Z)
	return ok && z.Y < g-2.5
}

// leave: the zombie walks off the simulated ground into tile k (saved there; it moves on in the background).
func (s *Sim) leave(z *Zombie, k string) {
	r := ZombieRec{z.X, z.Y, z.Z, z.HP, z.Speed, z.Type, z.Police, z.Seed, z.DriftA, false, z.Yaw, 0, 0, z.Var + 1, s.inMetro(z)}
	if pop := s.store.LoadPop(k); pop != nil {
		s.store.SavePop(k, append(pop, r))
	} else {
		s.store.SavePop(MigrantKey(k), append(s.store.LoadPop(MigrantKey(k)), r))
	}
	z.left = true
}

// Respawn: called with the game hours that passed.
func (s *Sim) Respawn(hours float64) {
	m := s.Mig
	if !m.Respawn || m.Outside == nil || m.PerHour <= 0 || len(s.Zombies) >= MaxZombies {
		return
	}
	var out []*Tile
	for _, t := range s.Map.Tiles {
		if len(t.Zout) >= 2 && m.Outside(t.Zout[0], t.Zout[1]) {
			out = append(out, t)
		}
	}
	if len(out) == 0 {
		return
	}
	s.respAcc += hours * m.PerHour * float64(len(out))
	for ; s.respAcc >= 1; s.respAcc-- {
		t := out[s.rng.Intn(len(out))]
		n := 0
		for _, z := range s.Zombies {
			if !z.Dead && int(math.Floor(z.X/TileSize)) == t.Tx && int(math.Floor(z.Z/TileSize)) == t.Tz {
				n++
			}
		}
		if float64(n) >= MaxPerTile*math.Max(0.2, s.Density) {
			continue
		}
		for try := 0; try < 6; try++ {
			j := s.rng.Intn(len(t.Zout)/2) * 2
			x, z := t.Zout[j]+(s.rng.Float64()-0.5)*2, t.Zout[j+1]+(s.rng.Float64()-0.5)*2
			if !m.Outside(x, z) {
				continue
			}
			seen := false
			for _, p := range s.Players {
				if math.Hypot(x-p.X, z-p.Z) < 90 {
					seen = true
				}
			}
			y := s.Map.SpawnFloor(x, z)
			if seen || !s.Map.Col.Free(x, z, 0.36, y) {
				continue
			}
			zb := s.makeZombie(x, z, y, s.rng, false)
			zb.State, zb.T = "idle", s.rng.Float64()*4
			zb.DriftA = math.Atan2(m.CZ-z, m.CX-x) + (s.rng.Float64()-0.5)*1.2 // roughly toward the city
			break
		}
	}
}

func angDiff(a, b float64) float64 {
	d := math.Mod(a-b, math.Pi*2)
	if d > math.Pi {
		d -= math.Pi * 2
	}
	if d < -math.Pi {
		d += math.Pi * 2
	}
	return d
}
func clamp(v, a, b float64) float64 { return math.Max(a, math.Min(b, v)) }
func lerp(a, b, k float64) float64  { return a + (b-a)*k }

func (z *Zombie) facingAwayDir(dx, dz float64) bool {
	return math.Sin(z.Yaw)*dx+math.Cos(z.Yaw)*dz > 0.3
}

// ---------------------------------------------------------------------------------------------------- spawning
func (s *Sim) makeZombie(x, z, y float64, rnd *rand.Rand, police bool) *Zombie {
	day := float64(s.Day)
	r := rnd.Float64()
	typ := "walk"
	if r < 0.06+math.Min(0.1, day*0.004) {
		typ = "run"
	} else if r < 0.3 {
		typ = "fast"
	}
	sp := 0.85 + rnd.Float64()*0.45
	if typ == "run" {
		sp = 4.3 + rnd.Float64()*0.8
	} else if typ == "fast" {
		sp = 1.7 + rnd.Float64()*0.5
	}
	s.nextZID++
	zb := &Zombie{ID: s.nextZID, X: x, Z: z, Y: y, Yaw: rnd.Float64() * 6.28, R: 0.34, H: 1.62 + rnd.Float64()*0.22, Wide: 0.9 + rnd.Float64()*0.3,
		HP: (70 + rnd.Float64()*60) * (1 + math.Min(0.5, day*0.012)), Type: typ, Speed: sp, State: "wander", T: rnd.Float64() * 3, Think: rnd.Float64() * 0.4,
		Phase: rnd.Float64() * 6, Tx: x, Tz: z, Ty: math.NaN(), Lx: x, Lz: z, Police: police, Seed: rnd.Int63n(1e9), Groan: 2 + rnd.Float64()*14}
	if rnd.Float64() < 0.5 {
		zb.State = "idle"
	}
	zb.Look = int(zb.Seed % 100000)
	zb.Var = PickVariant(zb.Seed, zb.Police)
	zb.DriftA = float64(zb.Seed%6283) / 1000 // its own direction (from its seed: no extra random numbers, parity with the browser)
	if police {
		zb.HP *= 1.2
	}
	s.Zombies = append(s.Zombies, zb)
	return zb
}

func (s *Sim) safeRadius() float64 {
	if s.Day == 0 && s.Hour < 10 {
		return 34
	}
	return 20
}

func (s *Sim) spawnTile(t *Tile) {
	// zombies that wandered in while nobody was here
	if mig := s.store.LoadPop(MigrantKey(t.Key)); len(mig) > 0 {
		for _, r := range mig {
			s.AddRec(r)
		}
		s.store.SavePop(MigrantKey(t.Key), []ZombieRec{})
	}
	if pop := s.store.LoadPop(t.Key); pop != nil || s.spawned[t.Key] { // visited before: the same zombies (and bodies) come back
		for _, r := range pop {
			s.AddRec(r)
		}
		s.spawnMetro(t) // (a world saved before the metro had its own zombies gets them once)
		return
	}
	s.spawned[t.Key] = true
	st := s.State(t.Key)
	rnd := rand.New(rand.NewSource(int64(t.Tx*73856093^t.Tz*19349663) ^ s.Seed ^ int64(s.Day)))
	n := int(math.Round((2 + math.Min(150, t.Pop)*0.15) * (1 + math.Min(1.2, float64(s.Day)*0.035))))
	n = int(clamp(math.Round(float64(n)*s.Density), 0, MaxPerTile*math.Max(1, s.Density)))
	n = int(math.Max(math.Round(float64(n)*0.15), float64(n-st.K)))
	safe := s.safeRadius()
	for k := 0; k < n; k++ {
		if len(s.Zombies) >= MaxZombies {
			break
		}
		var x, z, zy float64
		police, haveY, kind, inside := false, false, "", false
		if len(t.Zin) > 0 && rnd.Float64() < 0.36 {
			j := rnd.Intn(len(t.Zin)/3) * 3
			x, z = t.Zin[j], t.Zin[j+1]
			if bi := int(t.Zin[j+2]); bi >= 0 && bi < len(t.Buildings) {
				b := t.Buildings[bi]
				zy, haveY = s.Map.FloorAt(x, z, b.Base+0.1), true
				police = b.Kind == "POLICE" && rnd.Float64() < 0.6
				kind, inside = b.Kind, true
			}
		} else if len(t.Zout) > 0 {
			j := rnd.Intn(len(t.Zout)/2) * 2
			x, z = t.Zout[j]+(rnd.Float64()-0.5)*2, t.Zout[j+1]+(rnd.Float64()-0.5)*2
			kind = t.kindNear(x, z, 12)
		} else {
			continue
		}
		near := false
		for _, p := range s.Players {
			if math.Hypot(x-p.X, z-p.Z) < safe {
				near = true
			}
		}
		if near {
			continue
		}
		if !haveY {
			zy = s.Map.SpawnFloor(x, z)
		}
		if !s.Map.Col.Free(x, z, 0.36, zy) {
			continue
		}
		zb := s.makeZombie(x, z, zy, rnd, police)
		zb.Var = PickVariantAt(zb.Seed, zb.Police, kind, inside)
	}
	s.spawnMetro(t)
	// an event scene (public/src/events.js): ambulances with medical staff, a Guard checkpoint, a chemical cordon, a fire crew
	for i := 0; i+2 < len(t.Zev); i += 3 {
		if len(s.Zombies) >= MaxZombies {
			break
		}
		x, z, v := t.Zev[i], t.Zev[i+1], int(t.Zev[i+2])
		y := s.Map.SpawnFloor(x, z)
		if v < 0 || v >= len(ZombieVariants) || !s.Map.Col.Free(x, z, 0.36, y) {
			continue
		}
		near := false
		for _, p := range s.Players {
			if math.Hypot(x-p.X, z-p.Z) < safe {
				near = true
			}
		}
		if near {
			continue
		}
		zb := s.makeZombie(x, z, y, rnd, ZombieVariants[v].ID == "police")
		zb.Var = v
		zb.State, zb.T = "idle", rnd.Float64()*4
	}
}

// Metro zombies (owner, 2026-11-26 and 2026-12-16: "initial world generation spawn zombies in metro. There must be military
// zombies with guns ... When player cleared out zombies in metro, they don't spawn again"): the stations are infested and the
// tunnels hold a fair number, a share of them soldiers who sheltered down there (MetroVariant: their bodies carry guns, ammunition
// and kit, see CorpseLoot). This runs once per tile ever (TileState.M); afterwards only the saved zombies come back, migration
// never moves them (ZombieRec.M) and respawns and migrants only ever use the surface, so a cleared metro stays cleared.
const (
	MetroStation1 = 0.55 // a station point: one zombie always, a second at this chance, a third at MetroStation2
	MetroStation2 = 0.2
	MetroTunnel1  = 0.35 // a tunnel point: one zombie at this chance, a second at MetroTunnel2
	MetroTunnel2  = 0.08
)

func (s *Sim) spawnMetro(t *Tile) {
	if len(t.Zmet) < 4 {
		return
	}
	st := s.State(t.Key)
	if st.M {
		return
	}
	st.M = true
	s.dirty(t.Key)
	rnd := rand.New(rand.NewSource(int64(t.Tx*73856093^t.Tz*19349663) ^ s.Seed ^ 0x6d6574726f))
	safe := s.safeRadius()
	dens := math.Min(2, s.Density)
	for i := 0; i+3 < len(t.Zmet); i += 4 {
		if len(s.Zombies) >= MaxZombies {
			break
		}
		x, y, z, kind := t.Zmet[i], t.Zmet[i+1], t.Zmet[i+2], t.Zmet[i+3]
		n, r := 0.0, rnd.Float64()
		if kind == 1 {
			n = 1
			if r < MetroStation1 {
				n++
			}
			if r < MetroStation2 {
				n++
			}
		} else if r < MetroTunnel1 {
			n = 1
			if r < MetroTunnel2 {
				n++
			}
		}
		n *= dens
		k := int(n)
		if rnd.Float64() < n-float64(k) {
			k++
		}
		for j := 0; j < k; j++ {
			zx, zz, ok := x, z, false
			for _, a := range []float64{1.6, 0.8, 0.3} { // a spot near the point (narrow passages, platform edges: closer in)
				zx, zz = x+(rnd.Float64()-0.5)*a, z+(rnd.Float64()-0.5)*a
				if ok = s.Map.Col.Free(zx, zz, 0.36, y); ok {
					break
				}
			}
			near := false
			for _, p := range s.Players {
				if math.Hypot(zx-p.X, zz-p.Z) < safe {
					near = true
				}
			}
			if near || !ok {
				continue
			}
			zb := s.makeZombie(zx, zz, y, rnd, false)
			zb.Metro = true
			zb.Var = MetroVariant(zb.Seed, kind != 1)
		}
	}
}

// ---------------------------------------------------------------------------------------------------- reactions
// Noise: zombies within r hear it. y: the floor it came from (NaN: work it out from the nearest player, else unknown).
func (s *Sim) Noise(x, z, r float64, kind string, y float64) {
	if r <= 0 {
		return
	}
	if math.IsNaN(y) {
		for _, p := range s.Players {
			if math.Hypot(x-p.X, z-p.Z) < 4 {
				y = p.Y
			}
		}
	}
	loud := kind == "gun" || kind == "crash" || kind == "alarm"
	for _, zb := range s.near(x, z, r) {
		if zb.Dead || zb.State == "down" {
			continue
		}
		d := math.Hypot(zb.X-x, zb.Z-z)
		if d > r || (zb.Aware && zb.Mem > 4 && !loud) || (zb.State == "chase" && zb.Sees) || (zb.Thump != nil && zb.Aware && !loud) {
			continue
		}
		j := 1.2
		if loud {
			j = math.Min(14, d*0.12)
		}
		zb.Tx, zb.Tz = x+(s.rng.Float64()-0.5)*j*2, z+(s.rng.Float64()-0.5)*j*2
		zb.State = "alert"
		zb.Mem = 9
		if loud {
			zb.Mem = 28
		}
		zb.Via, zb.Heard = nil, true
		if !math.IsNaN(y) || !zb.Aware {
			zb.Ty = y
		}
		if zb.Think > 0.3 {
			zb.Think = s.rng.Float64() * 0.3
		}
	}
}

// HitOpts: how a player's blow or shot lands (game.zombies.damage options).
type HitOpts struct {
	DirX, DirZ, Push, Knock float64
	Head, Legs, Gun, Crit   bool
	By                      *Player
}

// DamageZombie applies a hit; true when it killed.
func (s *Sim) DamageZombie(z *Zombie, dmg float64, o HitOpts) bool {
	if z.Dead {
		return false
	}
	z.HP -= dmg
	z.Aware, z.Mem = true, 12
	if o.By != nil {
		z.Tx, z.Tz, z.Ty, z.Target = o.By.X, o.By.Z, o.By.Y, o.By
	}
	push := o.Push
	if push == 0 {
		push = 1
	}
	if z.State != "down" && z.State != "rise" {
		z.Vx += o.DirX * push * 3.2
		z.Vz += o.DirZ * push * 3.2
	}
	if z.HP <= 0 {
		s.KillZombie(z, o)
		return true
	}
	if z.State == "down" || z.State == "rise" {
		z.T = math.Min(z.T, 0.2)
		z.State = "down"
		return false
	}
	kd := o.Knock
	if o.Legs {
		kd += 0.45
	}
	if z.State == "stagger" {
		kd += 0.2
	}
	if s.rng.Float64() < kd {
		s.knockDown(z, o.DirX, o.DirZ)
	} else {
		z.State, z.T, z.Thump = "stagger", 0.3+s.rng.Float64()*0.3, nil
	}
	return false
}

func (s *Sim) knockDown(z *Zombie, dx, dz float64) {
	z.State, z.T, z.Thump, z.Via = "down", 1.8+s.rng.Float64()*2.2, nil, nil
	z.Pitch = -1.5
	if z.facingAwayDir(dx, dz) {
		z.Pitch = 1.5
	}
	s.emit(Event{T: "sound", S: "bodyfall", X: z.X, Y: z.Y, Z: z.Z, V: 0.7})
}

// Shove: a push with the arms or a kick.
func (s *Sim) Shove(z *Zombie, dx, dz, power float64) {
	if z.Dead {
		return
	}
	z.Aware, z.Mem = true, 10
	z.Vx += dx * 6.5 * power
	z.Vz += dz * 6.5 * power
	if z.State == "stagger" || z.facingAwayDir(dx, dz) || s.rng.Float64() < 0.2*power {
		s.knockDown(z, dx, dz)
	} else {
		z.State, z.T, z.Thump = "stagger", 0.75, nil
	}
}

func (s *Sim) KillZombie(z *Zombie, o HitOpts) {
	z.Dead, z.State, z.Aware, z.Thump = true, "dead", false, nil
	if math.Abs(z.Pitch) < 0.5 {
		z.Pitch = -1.5
		if z.facingAwayDir(o.DirX, o.DirZ) {
			z.Pitch = 1.5
		}
	}
	z.Vx += o.DirX * 2.5
	z.Vz += o.DirZ * 2.5
	z.CorpseT = 0
	snd := "bodyfall"
	if o.Head {
		snd = "headshot"
	}
	s.emit(Event{T: "kill", S: snd, X: z.X, Y: z.Y, Z: z.Z, ID: z.ID})
	if t := s.Map.TileAt(z.X, z.Z); t != nil {
		s.State(t.Key).K++
		s.dirty(t.Key)
	}
	n, oldest := 0, (*Zombie)(nil)
	for _, c := range s.Zombies {
		if c.Dead {
			n++
			if oldest == nil || c.CorpseT > oldest.CorpseT {
				oldest = c
			}
		}
	}
	if n > MaxCorpses && oldest != nil {
		oldest.CorpseT = 1e9
	}
}

func (s *Sim) alertNeighbours(z *Zombie, p *Player) {
	for _, o := range s.near(z.X, z.Z, 11) {
		if o == z || o.Dead || o.Aware || o.State == "down" || math.Hypot(o.X-z.X, o.Z-z.Z) >= 11 {
			continue
		}
		o.State, o.Mem, o.Tx, o.Tz, o.Ty = "alert", 8, p.X, p.Z, p.Y
	}
}

// ---------------------------------------------------------------------------------------------------- spatial grid
func gkey(x, z float64) int64 {
	return int64(math.Floor(x/4))*73856093 ^ int64(math.Floor(z/4))*19349663
}

func (s *Sim) near(x, z, r float64) []*Zombie {
	var out []*Zombie
	for cz := math.Floor((z - r) / 4); cz <= math.Floor((z+r)/4); cz++ {
		for cx := math.Floor((x - r) / 4); cx <= math.Floor((x+r)/4); cx++ {
			for _, zb := range s.grid[int64(cx)*73856093^int64(cz)*19349663] {
				if math.Abs(zb.X-x) <= r+1 && math.Abs(zb.Z-z) <= r+1 {
					out = append(out, zb)
				}
			}
		}
	}
	return out
}

// ---------------------------------------------------------------------------------------------------- update
func (s *Sim) updateZombies(dt, dark float64) {
	s.live = s.live[:0] // the players zombies can go for, listed once per step (targetFor runs for every zombie)
	for _, p := range s.Players {
		if !p.Dead && !p.Ghost {
			s.live = append(s.live, p)
		}
	}
	for k := range s.grid {
		delete(s.grid, k)
	}
	for _, z := range s.Zombies {
		k := gkey(z.X, z.Z)
		s.grid[k] = append(s.grid[k], z)
	}
	s.groanT -= dt
	for _, p := range s.Players {
		if p.atkWin -= dt; p.atkWin <= 0 {
			p.atkWin, p.atkN = 0.9, 0
		}
	}
	col := s.Map.Col
	out := s.Zombies[:0]
	for _, z := range s.Zombies {
		if z.left {
			continue
		}
		if z.Dead {
			z.CorpseT += dt
			if math.Abs(z.Vx)+math.Abs(z.Vz) > 0.05 {
				b := Body{z.X, z.Y, z.Z}
				col.Move(&b, z.R, z.Vx*dt, z.Vz*dt, nil)
				z.X, z.Z = b.X, b.Z
				k := 1 - clamp(dt*7, 0, 1)
				z.Vx *= k
				z.Vz *= k
			}
			if z.CorpseT > 600 {
				s.emit(Event{T: "gone", ID: z.ID, X: z.X, Y: z.Y, Z: z.Z})
				continue
			}
			out = append(out, z)
			continue
		}
		out = append(out, z)
		s.updateZombie(z, dt, dark)
	}
	for i := len(out); i < len(s.Zombies); i++ {
		s.Zombies[i] = nil
	}
	s.Zombies = out
	s.separate()
	// heights: walk up steps, drop down (gravity-limited)
	for _, z := range s.Zombies {
		if z.Dead || z.State == "climb" {
			continue
		}
		fy := s.Map.FloorAt(z.X, z.Z, z.Y)
		if fy < z.Y-0.05 {
			z.Y = math.Max(fy, z.Y-dt*6)
		} else {
			z.Y = fy
		}
	}
}

func (s *Sim) targetFor(z *Zombie, dark float64) (*Player, float64, float64) {
	var best *Player
	bd := 1e18 // squared until the end
	for _, p := range s.live {
		if p.Dead { // killed earlier this step
			continue
		}
		if dx, dz := p.X-z.X, p.Z-z.Z; dx*dx+dz*dz < bd {
			bd, best = dx*dx+dz*dz, p
		}
	}
	if best != nil {
		bd = math.Sqrt(bd)
	} else {
		bd = 1e9
	}
	if z.Target != nil && !z.Target.Dead && !z.Target.Ghost && s.Players[z.Target.ID] == z.Target {
		d := math.Hypot(z.Target.X-z.X, z.Target.Z-z.Z)
		if d < bd+3 { // keep chasing the one it was after unless someone is clearly closer
			return z.Target, d, 0
		}
	}
	return best, bd, 0
}

func sightFor(p *Player, dark, fog float64) float64 {
	sight := lerp(26, 10, dark)
	if p.Crouch {
		sight *= 0.6
	}
	if p.Light && dark > 0.4 {
		sight = math.Max(sight, 24)
	}
	if p.InCar {
		sight = 34
	}
	return sight
}

func (s *Sim) updateZombie(z *Zombie, dt, dark float64) {
	col := s.Map.Col
	P, d, _ := s.targetFor(z, dark)
	px, pz, py := z.X+1e6, z.Z+1e6, z.Y
	if P != nil {
		px, pz, py = P.X, P.Z, P.Y
	}
	dx, dz := px-z.X, pz-z.Z
	z.T -= dt
	z.AtkCool -= dt * s.coldK(z)
	body := Body{z.X, z.Y, z.Z}
	move := func(mx, mz float64) *Seg {
		body.X, body.Y, body.Z = z.X, z.Y, z.Z
		h := col.Move(&body, z.R, mx, mz, nil)
		z.X, z.Z = body.X, body.Z
		return h
	}
	if math.Abs(z.Vx)+math.Abs(z.Vz) > 0.05 {
		move(z.Vx*dt, z.Vz*dt)
		k := 1 - clamp(dt*6, 0, 1)
		z.Vx *= k
		z.Vz *= k
	}
	switch z.State {
	case "down":
		if z.T <= 0 {
			z.State, z.T = "rise", 1.1
		}
		return
	case "rise":
		if z.T <= 0 {
			z.State, z.Pitch = "wander", 0
			if z.Aware {
				z.State = "chase"
			}
		}
		return
	case "stagger":
		if z.T <= 0 {
			z.State = "wander"
			if z.Aware {
				z.State = "chase"
			}
		}
		return
	case "climb":
		c := z.Climb
		c.T += dt / 1.5
		k := clamp(c.T, 0, 1)
		z.X, z.Z = lerp(c.X0, c.X1, k), lerp(c.Z0, c.Z1, k)
		if k >= 1 {
			z.State, z.Climb, z.Via = "chase", nil, nil
			z.Y = s.Map.FloorAt(z.X, z.Z, z.Y+0.6)
		}
		return
	}
	// --- thinking
	z.Think -= dt
	if z.Think <= 0 {
		if d < 30 {
			z.Think = 0.16 + s.rng.Float64()*0.1
		} else {
			z.Think = 0.4 + s.rng.Float64()*0.3
		}
		z.Sees = false
		if P != nil && d < sightFor(P, dark, 0) {
			facing := math.Abs(angDiff(math.Atan2(dx, dz), z.Yaw)) < 1.5 || d < 3.2 || z.Aware
			if facing && math.Abs(z.Y-py) < 2.2 && (d < 1.2 || col.LOS(z.X, z.Z, px, pz, z.Y+1.5)) {
				z.Sees = true
			}
		}
		if z.Sees {
			if !z.Aware && s.groanT <= 0 {
				s.emit(Event{T: "sound", S: "snarl", X: z.X, Y: z.Y + 1.5, Z: z.Z, V: 0.9})
				s.groanT = 0.35
				s.alertNeighbours(z, P)
			}
			z.Aware, z.Mem, z.Tx, z.Tz, z.Ty, z.Target = true, 9, px, pz, py, P
			if z.State != "attack" {
				z.State = "chase"
			}
		} else if z.Aware && P != nil && d < 22 && z.Bld != nil && P.Indoor == z.Bld && math.Abs(py-z.Y) > 1.5 && (P.Speed > 1.2 || d < 6) {
			z.Tx, z.Tz, z.Ty, z.Mem = px, pz, py, math.Max(z.Mem, 6) // footsteps through the floor
			if z.Thump == nil {
				z.State = "chase"
			}
		} else if z.Aware {
			z.Mem -= z.Think
			if z.Mem <= 0 {
				z.Aware, z.State, z.T, z.Via, z.Thump, z.Target = false, "wander", 0, nil, nil, nil
			}
		} else if z.State == "alert" {
			z.Mem -= z.Think
			if z.Mem <= 0 || math.Hypot(z.Tx-z.X, z.Tz-z.Z) < 1.2 {
				z.State, z.T, z.Thump, z.Via = "wander", 1+s.rng.Float64()*3, nil, nil
			}
		}
		if z.State == "idle" && z.T <= 0 {
			z.State, z.T = "wander", 3+s.rng.Float64()*6
			a, r := s.rng.Float64()*6.28, 2+s.rng.Float64()*7
			if s.Mig.Drift && z.Bld == nil { // in the open: a few metres on along its own heading, which turns a little each time
				r = 3 + s.rng.Float64()*5
				z.T = 5 + s.rng.Float64()*5
				z.DriftA = s.Mig.TurnDrift(z.DriftA, z.X, z.Z, s.rng)
				a = z.DriftA + (s.rng.Float64()-0.5)*0.9
				if ex, ez := z.X+math.Cos(a)*(r+12), z.Z+math.Sin(a)*(r+12); s.Map.TileAt(ex, ez) == nil { // the edge of the simulated ground
					tx, tz := int(math.Floor(ex/TileSize)), int(math.Floor(ez/TileSize))
					if s.Mig.Leave && !z.Aware && s.Gen != nil && s.Gen.Exists(tx, tz) && !s.inMetro(z) { // (the metro's own stay down there)
						s.leave(z, TileKey(tx, tz)) // on into the unloaded map
					} else {
						z.DriftA += math.Pi // the end of the world: turn back
						a = z.DriftA
					}
				}
			}
			z.Tx, z.Tz = z.X+math.Cos(a)*r, z.Z+math.Sin(a)*r
		} else if z.State == "wander" && (z.T <= 0 || math.Hypot(z.Tx-z.X, z.Tz-z.Z) < 0.8) {
			z.State, z.T = "idle", 2+s.rng.Float64()*9
		}
		// stuck detection -> sidestep along the obstacle, or route through an opening
		moved := math.Hypot(z.X-z.Lx, z.Z-z.Lz)
		z.Lx, z.Lz = z.X, z.Z
		moving := z.State == "chase" || z.State == "alert" || z.State == "wander"
		if moving && moved < z.Speed*z.Think*0.3 {
			z.Stuck += z.Think
		} else {
			z.Stuck = math.Max(0, z.Stuck-z.Think*2)
		}
		if (z.State == "chase" || z.State == "alert") && z.Via == nil && z.Thump == nil {
			if z.BldT -= z.Think; z.BldT <= 0 {
				z.Bld, z.BldT = s.Map.BuildingAt(z.X, z.Z), 0.8
			}
			otherFloor := !math.IsNaN(z.Ty) && math.Abs(z.Ty-z.Y) > 1.5
			if otherFloor && z.Bld != nil && len(z.Bld.Stairs) > 0 {
				s.routeStairs(z, z.Bld)
			} else {
				var tb *Building
				if z.State == "chase" && z.Sees && P != nil {
					tb = P.Indoor
				} else {
					tb = s.Map.BuildingAt(z.Tx, z.Tz)
				}
				if z.Stuck > 0.25 && z.Bld != nil && tb == z.Bld {
					s.routeInside(z, z.Bld, z.Tx, z.Tz)
				} else if z.Bld != tb && (z.Bld != nil || tb != nil) && z.Stuck > 0.25 {
					b := z.Bld
					if b == nil {
						b = tb
					}
					s.routeVia(z, b)
				}
			}
		}
		if z.Stuck > 0.5 && moving && z.Thump == nil {
			if z.State == "wander" {
				z.State, z.T, z.Stuck = "idle", 1+s.rng.Float64()*3, 0
			} else if z.Avoid == nil && z.HitSeg != nil {
				sg := z.HitSeg
				ex, ez := sg.X1()-sg.X0(), sg.Z1()-sg.Z0()
				l := math.Hypot(ex, ez)
				sgn := z.AvoidSide
				if sgn == 0 {
					sgn = 1
					if s.rng.Float64() < 0.5 {
						sgn = -1
					}
				}
				z.AvoidSide = sgn
				if l > 0.01 {
					z.Avoid = &avoidT{ex / l * sgn, ez / l * sgn, 0.8 + s.rng.Float64()*1.2}
				} else {
					dd := math.Max(d, 1e-3)
					z.Avoid = &avoidT{-dz / dd * sgn, dx / dd * sgn, 0.7}
				}
				if z.Stuck > 2.5 {
					z.AvoidSide, z.Stuck = -sgn, 0.5
				}
			}
		}
	}
	// --- groans
	if z.Groan -= dt; z.Groan <= 0 {
		z.Groan = 7 + s.rng.Float64()*12
		if z.Aware {
			z.Groan = 2.5 + s.rng.Float64()*12
		}
		if d < 55 && s.groanT <= 0 {
			v := 0.5
			if z.Aware {
				v = 0.8
			}
			s.emit(Event{T: "sound", S: "groan", X: z.X, Y: z.Y + 1.5, Z: z.Z, V: v, ID: z.ID})
			s.groanT = 0.3
		}
	}
	// --- thumping on a door / window
	if z.Thump != nil {
		s.doThump(z, dt)
		return
	}
	// --- attack: it has to get right up to the player to grab and bite (bite: centre to centre, the two bodies nearly touch);
	// a weapon reaches further (items.js range + the zombie's radius), so a player who keeps the distance hits first.
	// Away from the car the bite lands only if the player is still within bite+0.2 when the lunge ends.
	if z.State == "attack" {
		z.Yaw += angDiff(math.Atan2(dx, dz), z.Yaw) * clamp(dt*8, 0, 1)
		if z.T <= 0 {
			z.State, z.AtkCool = "chase", 1.3+s.rng.Float64()*0.9
			if P != nil {
				dodge := 0.05
				if P.Speed > 4 {
					dodge = 0.45
				} else if P.Speed > 2 {
					dodge = 0.25
				}
				if P.atkN > 1 {
					dodge += 0.5
				}
				if d < bite+0.2 && math.Abs(z.Y-P.Y) < 1.2 && s.rng.Float64() > dodge && (d < 0.75 || col.LOS(z.X, z.Z, px, pz, z.Y+1.5)) {
					P.atkN++
					behind := math.Abs(angDiff(math.Atan2(-dx, -dz), math.Atan2(-math.Sin(P.Yaw), -math.Cos(P.Yaw)))) > 2.0
					e := Event{T: "zhit", ID: z.ID, X: z.X, Y: z.Y, Z: z.Z}
					if behind {
						e.S = "behind"
					}
					if P.InCar {
						e.S = "car"
					}
					P.Hits = append(P.Hits, e)
				}
			}
		}
		return
	}
	reach := bite
	if P != nil && P.InCar {
		reach += 1.4
	}
	if z.State == "chase" && z.Sees && d < reach && z.AtkCool <= 0 && P != nil {
		z.State, z.T = "attack", 0.48
		s.emit(Event{T: "sound", S: "snarl", X: z.X, Y: z.Y + 1.5, Z: z.Z, V: 0.6, ID: z.ID})
		return
	}
	// --- movement
	var gx, gz, sp float64
	switch z.State {
	case "chase":
		sp = z.Speed
		gx, gz = z.Tx, z.Tz
		if z.Sees {
			gx, gz = px, pz
		} else {
			sp *= 0.85
		}
	case "alert":
		sp, gx, gz = z.Speed*0.8, z.Tx, z.Tz
	case "wander":
		sp, gx, gz = math.Min(z.Speed, 1.1)*0.55, z.Tx, z.Tz
	}
	sp *= s.coldK(z)
	if sp > 0 {
		if v := z.Via; v != nil {
			gx, gz = v.X, v.Z
			if math.Hypot(v.X-z.X, v.Z-z.Z) < 0.55 {
				s.arriveVia(z)
				if z.Thump != nil || z.State == "climb" {
					return
				}
			}
			if z.Via == v {
				if v.T -= dt; v.T <= 0 {
					z.Via = nil
				}
			}
		}
		mx, mz := gx-z.X, gz-z.Z
		if ml := math.Hypot(mx, mz); ml > 0.15 {
			mx /= ml
			mz /= ml
			if a := z.Avoid; a != nil {
				a.T -= dt
				mx, mz = a.Dx*0.9+mx*0.3, a.Dz*0.9+mz*0.3
				l := math.Hypot(mx, mz)
				mx /= l
				mz /= l
				if a.T <= 0 {
					z.Avoid = nil
				}
			}
			hit := move(mx*sp*dt, mz*sp*dt)
			if hit != nil {
				z.HitSeg = hit
				if (hit.Type == SegDoor || hit.Type == SegWindow || ThumpsBuilt(hit)) && (z.State == "chase" || z.State == "alert") {
					ex, ez := hit.X1()-hit.X0(), hit.Z1()-hit.Z0()
					cx, cz := (hit.X0()+hit.X1())/2, (hit.Z0()+hit.Z1())/2
					side, mine := (gx-cx)*-ez+(gz-cz)*ex, (z.X-cx)*-ez+(z.Z-cz)*ex
					if side*mine < 0 {
						s.startThump(z, hit)
					}
				}
			} else if z.Stuck < 0.2 {
				z.HitSeg = nil
			}
			z.Yaw += angDiff(math.Atan2(mx, mz), z.Yaw) * clamp(dt*6, 0, 1)
			z.Phase += dt * sp * 3.4
		}
	}
	// keep off the player it touches
	if P != nil && d < 0.62 && !P.InCar {
		k := (0.62 - d) / math.Max(d, 1e-3)
		move(-dx*k, -dz*k)
	}
}

func (s *Sim) separate() {
	col := s.Map.Col
	for _, cell := range s.grid {
		for i := 0; i < len(cell); i++ {
			a := cell[i]
			if a.Dead || a.State == "down" || a.State == "climb" {
				continue
			}
			for j := i + 1; j < len(cell); j++ {
				b := cell[j]
				if b.Dead || b.State == "down" || b.State == "climb" || math.Abs(a.Y-b.Y) > 1.5 {
					continue
				}
				dx, dz := b.X-a.X, b.Z-a.Z
				d2 := dx*dx + dz*dz
				if d2 > 0.42 || d2 < 1e-6 {
					continue
				}
				d := math.Sqrt(d2)
				k := (0.65 - d) / d * 0.25
				body := Body{a.X, a.Y, a.Z}
				col.Move(&body, a.R, -dx*k, -dz*k, nil)
				a.X, a.Z = body.X, body.Z
				body = Body{b.X, b.Y, b.Z}
				col.Move(&body, b.R, dx*k, dz*k, nil)
				b.X, b.Z = body.X, body.Z
			}
		}
	}
}

// ---------------------------------------------------------------------------------------------------- routes
func chain(pts [][2]float64, last *via) *via {
	v := last
	for k := len(pts) - 1; k >= 0; k-- {
		if last != nil && k == len(pts)-1 {
			continue
		}
		v = &via{Kind: "wp", X: pts[k][0], Z: pts[k][1], T: 8, Next: v}
	}
	return v
}

func pathLen(x, z float64, pts [][2]float64) float64 {
	l := 0.0
	for _, p := range pts {
		l += math.Hypot(p[0]-x, p[1]-z)
		x, z = p[0], p[1]
	}
	return l
}

// routeStairs: to the flight that leads toward the target's floor (shortest walk on this floor), then along it.
func (s *Sim) routeStairs(z *Zombie, b *Building) {
	up := z.Ty > z.Y
	type cand struct {
		st             Stair
		dx, dz, ax, az float64
		e              float64
		pts            [][2]float64
	}
	var cs []cand
	for _, st := range b.Stairs {
		sy := st.Ty
		if up {
			sy = st.By
		}
		if math.Abs(sy-z.Y) > 0.7 {
			continue
		}
		k := -1.0
		x0, z0 := st.Tx, st.Tz
		if up {
			k, x0, z0 = 1, st.Bx, st.Bz
		}
		dx, dz := st.Dx*k, st.Dz*k
		ax, az := x0-dx*0.6, z0-dz*0.6
		cs = append(cs, cand{st, dx, dz, ax, az, math.Hypot(ax-z.X, az-z.Z), nil})
	}
	if len(cs) == 0 {
		return
	}
	for i := 1; i < len(cs); i++ { // nearest first (insertion sort, few flights)
		for j := i; j > 0 && cs[j].e < cs[j-1].e; j-- {
			cs[j], cs[j-1] = cs[j-1], cs[j]
		}
	}
	best, bl := -1, 1e9
	for i := 0; i < len(cs) && i < 4; i++ {
		if pts := s.Map.NavPath(b, z.Y, z.X, z.Z, cs[i].ax, cs[i].az); pts != nil {
			if l := pathLen(z.X, z.Z, pts); l < bl {
				bl, best = l, i
				cs[i].pts = pts
			}
		}
	}
	c := cs[0]
	if best >= 0 {
		c = cs[best]
	}
	ex, ez := c.st.Tx, c.st.Tz
	if !up {
		ex, ez = c.st.Bx, c.st.Bz
	}
	stair := &via{Kind: "stair", X: c.ax, Z: c.az, T: 16, Next: &via{Kind: "pass", X: ex + c.dx*0.9, Z: ez + c.dz*0.9, T: 6}}
	if best >= 0 {
		z.Via = chain(c.pts, stair)
	} else {
		z.Via = stair
	}
	z.Avoid, z.Stuck = nil, 0
}

func (s *Sim) routeInside(z *Zombie, b *Building, x, q float64) {
	pts := s.Map.NavPath(b, z.Y, z.X, z.Z, x, q)
	if len(pts) == 0 {
		return
	}
	z.Via, z.Avoid, z.Stuck = chain(pts, nil), nil, 0
}

// routeVia: a door or window of building b to get in (or out).
func (s *Sim) routeVia(z *Zombie, b *Building) {
	t := b.Tile
	var best *via
	bs := 1e9
	consider := func(kind string, i int, x, q, nx, nz float64, openNow bool, bars int) {
		sc := math.Hypot(x-z.X, q-z.Z) + math.Hypot(x-z.Tx, q-z.Tz)*0.7
		if openNow {
			sc -= 6
		}
		sc += float64(bars) * 3
		if sc < bs {
			bs = sc
			best = &via{Kind: kind, I: i, X: x, Z: q, Tile: t, Sgn: nx, T: nz} // nx / nz parked here, fixed below
		}
	}
	for _, i := range b.Doors {
		d := t.Doors[i]
		if d.Outside && math.Abs(d.Y-z.Y) < 1.7 {
			consider("door", i, d.CX, d.CZ, d.NX, d.NZ, !DoorBlocks(d), d.Bars)
		}
	}
	for _, i := range b.Wins {
		w := t.Wins[i]
		if !w.Grille && w.Y0-z.Y < 1.6 && w.Y0-z.Y > -0.5 { // never through a grille
			consider("win", i, w.X, w.Z, w.NX, w.NZ, w.State != 0 && w.Bars == 0, w.Bars)
		}
	}
	if best == nil {
		return
	}
	nx, nz := best.Sgn, best.T
	sgn := 1.0
	inside := z.Bld != nil
	if inside {
		sgn = -1
	}
	v := &via{Kind: best.Kind, I: best.I, X: best.X + nx*0.75*sgn, Z: best.Z + nz*0.75*sgn, Tile: t, Sgn: sgn, T: 14}
	if inside {
		if pts := s.Map.NavPath(b, z.Y, z.X, z.Z, v.X, v.Z); pts != nil {
			z.Via = chain(pts, v)
		} else {
			z.Via = v
		}
	} else {
		z.Via = v
	}
	z.Avoid, z.Stuck = nil, 0
}

func (s *Sim) arriveVia(z *Zombie) {
	v := z.Via
	switch v.Kind {
	case "stair", "wp":
		z.Via = v.Next
		return
	case "door":
		d := v.Tile.Doors[v.I]
		if !DoorBlocks(d) {
			z.Via = &via{Kind: "pass", X: d.CX - d.NX*1.1*v.Sgn, Z: d.CZ - d.NZ*1.1*v.Sgn, T: 3}
			return
		}
		s.startThump(z, d.Seg)
	case "win":
		w := v.Tile.Wins[v.I]
		if w.State != 0 && w.Bars == 0 {
			z.State, z.Climb = "climb", &climbT{0, z.X, z.Z, w.X - w.NX*0.9*v.Sgn, w.Z - w.NZ*0.9*v.Sgn}
			s.emit(Event{T: "sound", S: "climb", X: z.X, Y: z.Y + 1, Z: z.Z, V: 0.6})
			return
		}
		s.startThump(z, w.Seg)
	default:
		z.Via = nil
	}
}

func (s *Sim) startThump(z *Zombie, sg *Seg) {
	z.Thump = &thumpT{sg, 0.3 + s.rng.Float64()*0.5}
	z.Via, z.Avoid = nil, nil
}

func (s *Sim) doThump(z *Zombie, dt float64) {
	th := z.Thump
	sg := th.Seg
	if sg.Tile == nil || (!z.Aware && z.State != "alert") || s.Map.Tiles[sg.Tile.Key] != sg.Tile {
		z.Thump = nil
		return
	}
	cx, cz := (sg.X0()+sg.X1())/2, (sg.Z0()+sg.Z1())/2
	z.Yaw += angDiff(math.Atan2(cx-z.X, cz-z.Z), z.Yaw) * clamp(dt*6, 0, 1)
	if math.Hypot(cx-z.X, cz-z.Z) > 1.7 {
		z.Thump = nil
		return
	}
	z.Phase += dt * 6
	if th.T -= dt; th.T > 0 {
		return
	}
	th.T = 0.75 + s.rng.Float64()*0.5
	if rt, ok := sg.Owner().(*BuiltRT); ok { // a piece players built (build.go)
		if !ThumpsBuilt(sg) || (rt.P.K == "door" && rt.P.Open && rt.P.Bars == 0) {
			z.Thump = nil
			return
		}
		if climb, x, zz := s.zombieOnBuilt(rt, z.X, z.Z); climb { // an open or broken built window: through it
			z.Thump = nil
			z.State, z.Climb = "climb", &climbT{0, z.X, z.Z, x, zz}
			s.emit(Event{T: "sound", S: "climb", X: z.X, Y: z.Y + 1, Z: z.Z, V: 0.6})
		}
		return
	}
	if sg.Type == SegDoor {
		d := sg.Owner().(*Door)
		if !DoorBlocks(d) {
			sgn := math.Copysign(1, (z.X-d.CX)*d.NX+(z.Z-d.CZ)*d.NZ)
			z.Thump = nil
			z.Via = &via{Kind: "pass", X: d.CX - d.NX*1.1*sgn, Z: d.CZ - d.NZ*1.1*sgn, T: 3}
			return
		}
		s.HitDoor(d, 5+s.rng.Float64()*6, "zombie")
		return
	}
	w := sg.Owner().(*Window)
	side := math.Copysign(1, (z.X-w.X)*w.NX+(z.Z-w.Z)*w.NZ)
	if w.Bars > 0 {
		s.hitWinBars(w, 7+s.rng.Float64()*6)
	} else if w.State == 0 {
		if s.rng.Float64() < 0.55 {
			s.BreakWindow(w)
		} else {
			s.emit(Event{T: "sound", S: "thump", X: w.X, Y: w.Y0, Z: w.Z, V: 0.6})
			s.Noise(w.X, w.Z, 14, "thump", math.NaN())
		}
	} else {
		z.Thump = nil
		z.State, z.Climb = "climb", &climbT{0, z.X, z.Z, w.X - w.NX*0.9*side, w.Z - w.NZ*0.9*side}
		s.emit(Event{T: "sound", S: "climb", X: z.X, Y: z.Y + 1, Z: z.Z, V: 0.6})
	}
}

// coldK: how much of its speed a zombie keeps in the cold. Below +5 °C most of them stiffen, down to 55 % at -15 °C (a building
// keeps some of the cold out); one in five (by its seed) does not care.
func (s *Sim) coldK(z *Zombie) float64 {
	if s.Air >= 5 || z.Seed%5 == 0 {
		return 1
	}
	air := ShelterAir(s.Air, z.Bld != nil, false)
	return 1 - 0.45*math.Max(0, math.Min(1, (5-air)/20))
}

// kindNear: the kind of the building whose outline (bounding box) is within d metres of x, z on this tile ("" none; the nearest).
func (t *Tile) kindNear(x, z, d float64) string {
	best, kind := d, ""
	for _, b := range t.Buildings {
		dx := math.Max(0, math.Max(b.MinX-x, x-b.MaxX))
		dz := math.Max(0, math.Max(b.MinZ-z, z-b.MaxZ))
		if e := math.Hypot(dx, dz); e < best {
			best, kind = e, b.Kind
		}
	}
	return kind
}
