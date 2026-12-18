package game

import (
	"encoding/json"
	"fmt"
	"log"
	"math"
	"math/rand"
)

// Sim is the authoritative simulation: tiles near players are active (loaded, zombies spawned and simulated); everything
// players change goes through it. One goroutine (the server's world loop) calls every method.

var (
	ActiveRing = 1    // tiles within this many tiles of a player are simulated (3 x 3); server config distance.simulationTiles
	MaxZombies = 4000 // in the whole world; server config zombies.max
)

const (
	MaxPerTile = 46
	// walking: sprinting reaches ~8.4 m/s with top fitness and running shoes; the bucket holds a little over a second of it
	walkMaxSpeed  = 9.0
	walkBudgetCap = 9.0*1.2 + 1.0
)

// Player as the simulation sees it. Position comes from the client (checked by Accept), the rest is server state.
type Player struct {
	ID                  int64
	Name                string
	X, Y, Z, Yaw, Pitch float64
	Speed               float64 // metres per second, measured by the server
	Crouch, Light       bool
	InCar               bool
	Dead, Ghost         bool // Ghost: connected but not in the world yet (loading screen): zombies ignore them
	Indoor              *Building
	Hits                []Event // zombie hits this player must apply (sent then cleared)
	lastX, lastZ, lastY float64
	lastT               float64
	aheadX, aheadZ      float64 // where a fast car will be in a few seconds: tiles there load early (updateTiles)
	moveBudget          float64 // metres the player may still walk (token bucket over the server clock, Accept)
	lastOver            float64 // when this player last climbed over a wall (Accept)
	atkWin              float64 // zombie attacks on this player: only a few can land in a short window
	atkN                int
	spawnedAt           float64
	Corrections         int
	rejoin              bool    // the first move after a reconnect (Rejoined)
	Crush               float64 // falling pieces landed on this player (the world applies it as a wound)
	Carry               int64   // the body (zombie id) this player carries (carry.go)
	CarryP              string  // the dead player's body it carries (its id; server/gamebody.go)
}

// Event: something clients near (X, Z) should hear or see.
type Event struct {
	T    string    `json:"t"`
	X    float64   `json:"x"`
	Y    float64   `json:"y"`
	Z    float64   `json:"z"`
	V    float64   `json:"v,omitempty"`  // volume / amount
	ID   int64     `json:"id,omitempty"` // zombie / player concerned
	Tile string    `json:"tile,omitempty"`
	I    int       `json:"i,omitempty"` // door / window index on that tile
	S    string    `json:"s,omitempty"` // extra (door id, kind ...)
	D    []float64 `json:"d,omitempty"` // door: open, locked, hp, bars, broken; window: state, bars
	B    *Built    `json:"b,omitempty"` // a built piece (build.go: "bp")
}

// Store is where the simulation keeps what must survive restarts (implemented by the server's database).
type Store interface {
	LoadTileState(key string) *TileState
	SaveTileState(key string, st *TileState)
	LoadPop(key string) []ZombieRec
	SavePop(key string, z []ZombieRec)
}

type tileLoad struct {
	key  string
	file *TileFile
	terr *Terrain
	err  error
}

type Sim struct {
	live    []*Player // updateZombies: the players alive and in the world this step
	Map     *Map
	Gen     *Gen
	Root    string
	Seed    int64
	Day     int
	Hour    float64
	Air     float64 // outside air, °C: most zombies slow down in the cold (Zombie.Cold)
	Players map[int64]*Player
	Zombies []*Zombie
	Events  []Event
	States  map[string]*TileState
	Dirty   map[string]bool
	store   Store
	rng     *rand.Rand
	loading map[string]bool
	loaded  chan tileLoad
	nextZID int64
	grid    map[int64][]*Zombie
	groanT  float64
	clock   float64
	spawned map[string]bool
	Density float64   // zombies a tile gets on its first visit (1 = normal); server config zombies.density
	Mig     Migration // respawning outside the city and drifting (server config "zombies")
	respAcc float64
	wakeQ   []supWake // support.go: pieces to check (what a removal held)
	wakeSet map[supRef]bool
	crashes [][4]float64
}

func NewSim(root string, gen *Gen, seed int64, st Store) *Sim {
	return &Sim{Air: 15, Map: NewMap(), Gen: gen, Root: root, Seed: seed, Players: map[int64]*Player{}, States: map[string]*TileState{}, Dirty: map[string]bool{},
		store: st, rng: rand.New(rand.NewSource(seed ^ 0x5eed)), loading: map[string]bool{}, loaded: make(chan tileLoad, 256), grid: map[int64][]*Zombie{}, spawned: map[string]bool{}, Density: 1}
}

func (s *Sim) emit(e Event) { s.Events = append(s.Events, e) }

// State of a tile (loaded from the store on first use).
func (s *Sim) State(k string) *TileState {
	st := s.States[k]
	if st == nil {
		st = s.store.LoadTileState(k)
		if st == nil {
			st = &TileState{}
		}
		s.States[k] = st
	}
	return st
}
func (s *Sim) dirty(k string) { s.Dirty[k] = true }

// ---------------------------------------------------------------------------------------------------- tiles
// Step: one simulation step. dt seconds; dark: 0 day .. 1 night (sight range).
func (s *Sim) Step(dt, dark float64) {
	s.clock += dt
	// finished tile loads
	for more := true; more; {
		select {
		case l := <-s.loaded:
			delete(s.loading, l.key)
			if l.err != nil {
				log.Printf("tile %s: %v", l.key, l.err)
				continue
			}
			if !s.wanted(l.key) {
				continue
			}
			t := s.Map.Load(l.file, l.terr, s.State(l.key))
			s.spawnTile(t)
		default:
			more = false
		}
	}
	s.updateTiles()
	s.updateZombies(dt, dark)
	s.supportStep()
}

func (s *Sim) wanted(k string) bool {
	var tx, tz int
	fmt.Sscanf(k, "%d_%d", &tx, &tz)
	for _, p := range s.Players {
		px, pz := int(math.Floor(p.X/TileSize)), int(math.Floor(p.Z/TileSize))
		if abs(tx-px) <= ActiveRing+1 && abs(tz-pz) <= ActiveRing+1 { // one tile of hysteresis
			return true
		}
		if p.InCar {
			ax, az := int(math.Floor(p.aheadX/TileSize)), int(math.Floor(p.aheadZ/TileSize))
			if abs(tx-ax) <= ActiveRing && abs(tz-az) <= ActiveRing {
				return true
			}
		}
	}
	return false
}

func abs(a int) int {
	if a < 0 {
		return -a
	}
	return a
}

// updateTiles loads the tiles players need and unloads (saving their zombies) the ones nobody is near.
func (s *Sim) updateTiles() {
	for _, p := range s.Players {
		for _, c := range s.tileCentres(p) {
			s.loadAround(c[0], c[1])
		}
	}
	for k := range s.Map.Tiles {
		if !s.wanted(k) {
			s.dropTile(k)
		}
	}
}

// tileCentres: the tiles a player needs the ring around: where they are, and for a fast car also where it is heading.
func (s *Sim) tileCentres(p *Player) [][2]int {
	px, pz := int(math.Floor(p.X/TileSize)), int(math.Floor(p.Z/TileSize))
	out := [][2]int{{px, pz}}
	if p.InCar {
		if ax, az := int(math.Floor(p.aheadX/TileSize)), int(math.Floor(p.aheadZ/TileSize)); ax != px || az != pz {
			out = append(out, [2]int{ax, az})
		}
	}
	return out
}

func (s *Sim) loadAround(px, pz int) {
	for dz := -ActiveRing; dz <= ActiveRing; dz++ {
		for dx := -ActiveRing; dx <= ActiveRing; dx++ {
			tx, tz := px+dx, pz+dz
			k := TileKey(tx, tz)
			if s.Map.Tiles[k] != nil || s.loading[k] || !s.Gen.Exists(tx, tz) {
				continue
			}
			s.loading[k] = true
			go func(k string, tx, tz int) {
				f, err := s.Gen.Load(tx, tz)
				var terr *Terrain
				if err == nil {
					terr, err = LoadTerrain(s.Root, tx, tz)
				}
				s.loaded <- tileLoad{k, f, terr, err}
			}(k, tx, tz)
		}
	}
}

// Loading: is the tile being loaded right now?
func (s *Sim) Loading(k string) bool { return s.loading[k] }

// Ready: is the tile under (x, z) loaded?
func (s *Sim) Ready(x, z float64) bool { return s.Map.TileAt(x, z) != nil }

// ---------------------------------------------------------------------------------------------------- players
func (s *Sim) AddPlayer(p *Player) {
	s.Players[p.ID] = p
	p.lastX, p.lastY, p.lastZ, p.lastT = p.X, p.Y, p.Z, s.clock
	p.moveBudget = walkBudgetCap
	p.spawnedAt = s.clock
}
func (s *Sim) RemovePlayer(id int64) { delete(s.Players, id) }

// Rejoined: the player was away (a dropped connection) for this many seconds: its next reported move may cover that much
// walking, and the browser walked it without the server, so it is not checked against walls once.
func (s *Sim) Rejoined(p *Player, away float64) {
	p.lastT = s.clock - math.Min(away, 30)
	p.moveBudget = walkMaxSpeed*math.Min(away, 30) + walkBudgetCap
	p.rejoin = true
}

// Place puts a player somewhere the server moved them itself (the end of a ladder, a lift stop): no walking check.
func (s *Sim) Place(p *Player, x, y, z float64) {
	p.X, p.Y, p.Z, p.Speed, p.InCar = x, y, z, 0, false
	p.lastX, p.lastY, p.lastZ, p.lastT = x, y, z, s.clock
	p.moveBudget = walkBudgetCap
}

// Carry moves a player with a car the server accepted (driver and passengers): no walking check, the car was checked.
func (s *Sim) Carry(p *Player, x, y, z, speed float64) {
	if dx, dz := x-p.X, z-p.Z; speed > 6 && math.Hypot(dx, dz) > 0.05 {
		l, ahead := math.Hypot(dx, dz), math.Min(200, speed*8)
		p.aheadX, p.aheadZ = x+dx/l*ahead, z+dz/l*ahead
	} else {
		p.aheadX, p.aheadZ = x, z
	}
	p.X, p.Y, p.Z, p.Speed, p.InCar = x, y, z, speed, true
	p.lastX, p.lastY, p.lastZ, p.lastT = x, y, z, s.clock
	p.moveBudget = walkBudgetCap
	p.Indoor = nil
}

// Accept checks a position the client reports. The client moves smoothly on its own; the server rejects what is impossible
// (too fast, through a wall, floating) and returns the corrected position the client must jump back to (ok = false).
func (s *Sim) Accept(p *Player, x, y, z float64, inCar bool) (ok bool, cx, cy, cz float64) {
	// Speed: a token bucket over the server clock. The clock moves in 100 ms ticks and reports arrive bunched (a long frame in
	// the browser, network jitter), so judging each report by the time since the last one sent honest sprinters back; the
	// bucket holds about a second of running and refills at the top speed, so the average stays capped.
	dt := math.Max(0, s.clock-p.lastT)
	d := math.Hypot(x-p.lastX, z-p.lastZ)
	maxSpeed, cap := walkMaxSpeed, walkBudgetCap
	if inCar || p.InCar {
		maxSpeed, cap = 40, 40+1.5
	}
	if p.rejoin {
		cap = math.Max(cap, p.moveBudget)
	}
	p.moveBudget = math.Min(cap, p.moveBudget+maxSpeed*dt)
	p.lastT = s.clock
	reject := func() (bool, float64, float64, float64) {
		p.Corrections++
		p.X, p.Y, p.Z = p.lastX, p.lastY, p.lastZ
		return false, p.lastX, p.lastY, p.lastZ
	}
	if !s.Ready(x, z) {
		return reject() // not loaded on the server yet: stay put until it is
	}
	if d > p.moveBudget+0.3 {
		return reject()
	}
	rejoin := p.rejoin
	p.rejoin = false
	if !inCar && d > 0.05 && !rejoin {
		// walls: the straight move must not cross a blocking segment at the body's height
		if h := s.Map.Col.Ray(p.lastX, p.lastZ, x, z, BlockMove, nil, p.lastY+1.0); h != nil && h.Seg.Type != SegFurn && h.Seg.Type != SegRound && h.Seg.Type != SegCar {
			if h.Seg.Type != SegDoor || h.Seg.Block != 0 {
				// climbing over a wall no higher than ~2.5 m above the feet (yard walls, fences): one short hop, at most once a
				// second (the client takes about a second to get over), onto a floor with room over the wall and to stand there
				// (climb.go: never into a roof or under the next floor)
				top := math.Max(h.Seg.Y0(), h.Seg.Y1())
				if (h.Seg.Type == SegWall || h.Seg.Type == SegWindow) && d <= 1.8 && s.windowPass(h.X, h.Z, p.lastY) {
					// climbing through an open, broken or cleared window (the client's scripted climb)
				} else if h.Seg.Type != SegWall || top > p.lastY+2.55 || d > 1.8 || s.clock-p.lastOver < 0.8 || !s.Map.overWall(h.Seg, p.lastX, p.lastZ, p.lastY, h.X, h.Z) {
					return reject()
				} else {
					p.lastOver = s.clock
				}
			}
		}
	}
	if !inCar {
		fy := s.Map.FloorAt(x, z, y+0.3)
		if y > fy+3.0 && s.clock-p.spawnedAt > 3 { // well above any floor: allowed only while falling (the next reports must come down)
			if y >= p.lastY-0.05 {
				return reject()
			}
		}
	}
	p.moveBudget -= d
	p.Speed = d / math.Max(0.1, dt) // (two reports in one tick: not twice the speed)
	p.X, p.Y, p.Z = x, y, z
	p.lastX, p.lastY, p.lastZ, p.lastT = x, y, z, s.clock
	p.InCar = inCar
	p.Indoor = s.Map.BuildingAt(x, z)
	return true, x, y, z
}

// ---------------------------------------------------------------------------------------------------- doors / windows
func (s *Sim) saveDoor(d *Door) {
	st := s.State(d.Tile.Key)
	if st.D == nil {
		st.D = map[string][5]float64{}
	}
	st.D[d.ID] = [5]float64{b2f(d.Open), b2f(d.Locked), math.Round(d.HP), float64(d.Bars), b2f(d.Broken)}
	s.dirty(d.Tile.Key)
}
func (s *Sim) saveWin(w *Window) {
	st := s.State(w.Tile.Key)
	if st.W == nil {
		st.W = map[string][2]float64{}
	}
	st.W[w.ID] = [2]float64{float64(w.State), float64(w.Bars)}
	s.dirty(w.Tile.Key)
}
func b2f(b bool) float64 {
	if b {
		return 1
	}
	return 0
}

func (s *Sim) doorEvent(t string, d *Door) {
	s.emit(DoorEvent(d))
}

// SetDoorOpen: a player opens / closes a door (not locked, not broken, not barricaded; a wicket only in a shut, whole, unplanked
// leaf). A gate leaf carries its wicket open or shut as it is.
func (s *Sim) SetDoorOpen(d *Door, open bool) bool {
	if d.Broken || d.Bars > 0 || (open && d.Locked) || d.Open == open || !WicketFree(d) {
		return false
	}
	d.Open = open
	s.afterDoor(d)
	s.saveDoor(d)
	s.doorEvent("door", d)
	return true
}

func (s *Sim) BreakDoor(d *Door) {
	d.Broken, d.Open, d.Bars, d.Locked = true, true, 0, false
	s.saveDoor(d)
	s.doorEvent("door", d)
	s.afterDoor(d)
	s.emit(Event{T: "sound", S: "woodBreak", X: d.CX, Y: d.Y + 1, Z: d.CZ, V: 1})
	s.Noise(d.CX, d.CZ, 30, "crash", math.NaN())
}

// HitDoor: damage from a zombie or a player (game.hitDoor). tool: "zombie" or the player's blow (doors.go DoorBlow); planks take the
// blow as it is, the leaf by its material (owner, 2026-12-03).
func (s *Sim) HitDoor(d *Door, dmg float64, tool string) {
	if !WicketFree(d) { // a wicket: blows land on the planks across its leaf, or on nothing while the leaf is open
		if p := d.Parent; !p.Open && !p.Broken && p.Bars > 0 {
			s.hitDoorBars(p, dmg)
		}
		return
	}
	if d.Broken || d.Open {
		return
	}
	if d.Bars > 0 {
		s.hitDoorBars(d, dmg)
		return
	}
	byPlayer := tool != "zombie"
	d.HP -= DoorBlow(d.Kind, tool, dmg)
	vol, r := 0.75, 16.0
	if byPlayer {
		vol, r = 0.9, 24
	}
	s.emit(Event{T: "sound", S: "thump", X: d.CX, Y: d.Y + 1.2, Z: d.CZ, V: vol})
	s.Noise(d.CX, d.CZ, r, "thump", math.NaN())
	if d.HP <= 0 {
		s.BreakDoor(d)
	} else {
		s.saveDoor(d)
	}
}

func (s *Sim) hitDoorBars(d *Door, dmg float64) {
	if d.BarHP <= 0 {
		d.BarHP = float64(d.Bars) * 70
	}
	d.BarHP -= dmg
	s.emit(Event{T: "sound", S: "thump", X: d.CX, Y: d.Y + 1.2, Z: d.CZ, V: 0.8})
	s.Noise(d.CX, d.CZ, 16, "thump", math.NaN())
	if left := int(math.Max(0, math.Ceil(d.BarHP/70))); left < d.Bars {
		d.Bars = left
		s.afterDoor(d)
		s.saveDoor(d)
		s.doorEvent("door", d)
		s.emit(Event{T: "sound", S: "woodBreak", X: d.CX, Y: d.Y + 1.4, Z: d.CZ, V: 0.7})
	}
}

func (s *Sim) SetWindow(w *Window, state int) {
	w.State = state
	s.saveWin(w)
	s.emit(WinEvent(w))
}

// windowPass: is (hx, hz), where a move meets a wall, inside the opening of a window that is open, broken or cleared, with no
// planks across it, at a height a body with feet at y can climb through? (The window's point is on the wall's outer face,
// the wall's segment runs along its middle: both count as the window's plane.)
// A building's windows are kept with the tile it stands in, and a building can reach over the tile's edge: look in the tiles
// around the point too.
func (s *Sim) windowPass(hx, hz, y float64) bool {
	tx, tz := int(math.Floor(hx/TileSize)), int(math.Floor(hz/TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			t := s.Map.Tiles[TileKey(tx+dx, tz+dz)]
			if t == nil {
				continue
			}
			if s.builtWindowPass(t, hx, hz, y) { // a window players built (builtopen.go)
				return true
			}
			for _, w := range t.Wins {
				if w.State == 0 || w.Bars > 0 || w.Grille || math.Abs(w.X-hx) > 2 || math.Abs(w.Z-hz) > 2 {
					continue
				}
				across, along := (hx-w.X)*w.NX+(hz-w.Z)*w.NZ, (hx-w.X)*w.NZ-(hz-w.Z)*w.NX
				if math.Abs(across) < 0.45 && math.Abs(along) < w.W/2+0.3 && y <= w.Y1 && y+2.0 >= w.Y0 {
					return true
				}
			}
		}
	}
	return false
}

// DoorEvent / WinEvent: the full state of a door / window, for clients.
func DoorEvent(d *Door) Event {
	return Event{T: "door", X: d.CX, Y: d.Y, Z: d.CZ, Tile: d.Tile.Key, I: d.Idx, S: d.ID, D: []float64{b2f(d.Open), b2f(d.Locked), math.Round(d.HP), float64(d.Bars), b2f(d.Broken)}}
}
func WinEvent(w *Window) Event {
	return Event{T: "win", X: w.X, Y: w.Y0, Z: w.Z, Tile: w.Tile.Key, I: w.Idx, S: w.ID, D: []float64{float64(w.State), float64(w.Bars)}}
}

func (s *Sim) BreakWindow(w *Window) {
	if w.State >= 2 {
		return
	}
	s.SetWindow(w, 2)
	s.emit(Event{T: "sound", S: "glass", X: w.X, Y: (w.Y0 + w.Y1) / 2, Z: w.Z, V: 1})
	s.Noise(w.X, w.Z, 32, "glass", math.NaN())
}

// HitWinBars: a player's blow on the planks over a window.
func (s *Sim) HitWinBars(w *Window, dmg float64) { s.hitWinBars(w, dmg) }

func (s *Sim) hitWinBars(w *Window, dmg float64) {
	if w.BarHP <= 0 {
		w.BarHP = float64(w.Bars) * 70
	}
	w.BarHP -= dmg
	s.emit(Event{T: "sound", S: "thump", X: w.X, Y: w.Y0, Z: w.Z, V: 0.8})
	s.Noise(w.X, w.Z, 16, "thump", math.NaN())
	if left := int(math.Max(0, math.Ceil(w.BarHP/70))); left < w.Bars {
		s.SetBars(w.Tile, "win", w.Idx, left)
		s.emit(Event{T: "sound", S: "woodBreak", X: w.X, Y: w.Y0 + 0.5, Z: w.Z, V: 0.7})
	}
}

// SetBars: planks nailed over a door or window (0..4).
func (s *Sim) SetBars(t *Tile, kind string, i, bars int) {
	if kind == "win" {
		w := t.Wins[i]
		w.Bars = bars
		w.Seg.Block = 1
		if bars >= 2 {
			w.Seg.Block |= 2
		}
		s.saveWin(w)
		s.emit(WinEvent(w))
		return
	}
	d := t.Doors[i]
	d.Bars = bars
	s.afterDoor(d)
	s.saveDoor(d)
	s.doorEvent("door", d)
}

// ---------------------------------------------------------------------------------------------------- persistence helpers
type ZombieRec struct {
	X, Y, Z, HP, Speed float64
	Type               string
	Police             bool
	Seed               int64
	Drift              float64 `json:",omitempty"` // heading of its slow wandering
	Dead               bool    `json:",omitempty"` // a body: where it lies stays the same for everyone
	Yaw, Pitch, CT     float64 `json:",omitempty"`
	V                  int     `json:",omitempty"` // what it wears: variant + 1 (0: from the seed)
	M                  bool    `json:",omitempty"` // in the metro (born there or underground when saved): stays where it is while unloaded
}

// Stays: a record migration leaves where it is (a body, or one of the metro's: moving it would put it back on the street).
func (r ZombieRec) Stays() bool { return r.Dead || r.M }

// popOf: the zombies (and bodies) standing on a tile, as saved.
func (s *Sim) popOf(t *Tile) []ZombieRec {
	keep := []ZombieRec{}
	for _, z := range s.Zombies {
		if int(math.Floor(z.X/TileSize)) == t.Tx && int(math.Floor(z.Z/TileSize)) == t.Tz && (!z.Dead || z.CorpseT < corpseGone && (CorpseLife <= 0 || z.CorpseT < CorpseLife)) {
			keep = append(keep, ZombieRec{z.X, z.Y, z.Z, z.HP, z.Speed, z.Type, z.Police, z.Seed, z.DriftA, z.Dead, z.Yaw, z.Pitch, z.CorpseT, z.Var + 1, s.inMetro(z)})
		}
	}
	return keep
}

func (s *Sim) dropTile(k string) {
	t := s.Map.Tiles[k]
	if t == nil {
		return
	}
	keep := s.popOf(t)
	out := s.Zombies[:0]
	for _, z := range s.Zombies {
		if int(math.Floor(z.X/TileSize)) == t.Tx && int(math.Floor(z.Z/TileSize)) == t.Tz {
			continue
		}
		out = append(out, z)
	}
	for i := len(out); i < len(s.Zombies); i++ {
		s.Zombies[i] = nil
	}
	s.Zombies = out
	s.store.SavePop(k, keep)
	s.spawned[k] = true
	if s.Dirty[k] {
		s.store.SaveTileState(k, s.State(k))
		delete(s.Dirty, k)
	}
	s.Map.Unload(k)
	delete(s.States, k)
}

// Save writes every changed tile state.
func (s *Sim) Save() {
	for k, t := range s.Map.Tiles { // the zombies of loaded tiles too: a restart must not bring cleared streets back to life
		if s.spawned[k] {
			s.store.SavePop(k, s.popOf(t))
		}
	}
	for k := range s.Dirty {
		s.store.SaveTileState(k, s.State(k))
	}
	s.Dirty = map[string]bool{}
}

func (st *TileState) JSON() []byte { b, _ := json.Marshal(st); return b }
