package main

// The game (index.html) over the shared world: the server simulates zombies, doors, windows, containers and checks what
// players report. Game clients connect with /ws?token=..&mode=game; world viewers (world.html) keep the protocol in world.go.
//
// Client -> server (game):
//   {t:"pos", x, y, z, yaw, pitch, cr, lt, car}   where I am (10 Hz); cr crouching, lt light on ("flash" | "candle"), car driving
//   {t:"spawn", x, y, z, occ}                      start a new character of this occupation here (only when new or dead)
//   {t:"gsub", tiles:[..]}                         send me the game state of these tiles
//   {t:"door", tile, i, open}  {t:"win", tile, i, state}  {t:"bars", tile, kind, i, n}  {t:"bash", tile, kind (door|win), i, dmg}
//   {t:"bash", kind:"built", id, dmg}               a blow on a piece players built (its planks, its glass, the piece)
//   {t:"zdmg", id, dmg, dx, dz, knock, push, head, legs, crit, gun, stab}   my blow / shot hit this zombie
//   {t:"zshove", id, dx, dz, power}
//   {t:"noise", x, z, r, kind}
//   {t:"ping", c}                                  answered with {t:"pong", c} (the ping counter)
//   {t:"cont", tile, id}                           open a container (furniture id, "z:<zombie id>" a body, "g:.." a ground pile)
//   {t:"respawn"}                                  give up the live character (a new one spawns next)
//   character actions (take, put, use, craft ...): see gamechar.go
//   {t:"build", op, ...}                           build mode (place, dismantle, door, knock): see gamebuild.go
// Server -> client (game):
//   zombies near me: a binary message, only what changed, at a rate falling with distance (zsnap.go)
//   {t:"ev", e:[event, ..]}         sounds, kills, doors, windows near me
//   {t:"zhit", id, s, type, zone, stopped}   a zombie hit me (s: "behind" | "car" | ""); the server applied the wound
//   {t:"fix", x, y, z}              the server did not accept my move: go back there
//   {t:"gtiles", states:{tile: state}}   {t:"cont", tile, id, items | busy}
import (
	"encoding/json"
	"fmt"
	"math"
	"time"

	"tashkent/server/game"
)

var zstate = map[string]int{"idle": 0, "wander": 1, "alert": 2, "chase": 3, "attack": 4, "stagger": 6, "down": 7, "rise": 8, "climb": 9, "dead": 10}
var ztype = map[string]int{"walk": 0, "fast": 1, "run": 2}

var (
	ZFAR = 150.0 // zombies sent this far (config distance.zombies; how often: zsnap.go)
)

const (
	EVR = 90.0  // events (sounds, kills) heard this far
	STR = 400.0 // door / window changes sent this far
)

// per game client
type gstate struct {
	p       *game.Player
	ch      *game.Char // nil: no live character (a new one is chosen in the menu)
	hitT    float64    // hit budget (rate limit)
	noiseT  float64
	hurtT   float64 // self-harm reports budget
	xpT     float64 // reported mechanics experience budget
	fresh   bool    // no live character: may choose a spawn point
	open    string
	openRef *contRef
	light   string
	vitT    float64
	heatT   float64 // next look for a fire / stove nearby (heatNear is not cheap)
	heatOn  bool
	shots   float64 // hits a recent shot may still land (pellets, piercing)
	shotAt  time.Time
	inCar   string    // the car this player sits in (doors were open or unlocked with its key)
	seat    int       // in that car: 0 the driver, 1.. passengers
	away    float64   // seconds the last dropped connection lasted (a car taken again may have rolled on meanwhile)
	backAt  time.Time // when it came back
	keyFor  string    // a taxi driver's car key, given once the car's tile is loaded
	keyT    float64
	lastPos time.Time
	trav    *travel          // climbing a ladder / riding a lift (gametower.go): moves are ignored until it ends
	zk      map[int64]*zsent // zombies this client was told about and what it was last sent (zsnap.go)
}

func (w *World) simStep(dt float64) {
	if w.sim == nil || len(w.gclients()) == 0 {
		w.simAcc = 0
		return
	}
	h := w.clock.Hours
	dark := 0.6
	if h > 6.5 && h < 19.5 {
		dark = 0
	} else if h > 21 || h < 5 {
		dark = 1
	}
	w.sim.Day, w.sim.Hour = w.clock.Day, h
	w.sim.Air = w.OutsideTemp()
	// fixed 0.05 s steps that keep up with real time: a tick that came late or was dropped (the loop was busy, e.g. loading a
	// tile) is made up, else the simulation clock falls behind and Accept takes a normal run for one that is too fast.
	// At most 0.3 s at once, so an overloaded server slows down instead of falling further behind.
	w.simAcc = math.Min(w.simAcc+dt, 0.3)
	for w.simAcc >= 0.05-1e-9 {
		w.sim.Step(0.05, dark)
		w.simAcc -= 0.05
	}
	w.sim.Respawn(dt * w.rate) // new zombies outside the city (server config "zombies")
	w.gtick++
	evs := w.sim.Events
	w.sim.Events = nil
	for _, c := range w.gclients() {
		p := c.g.p
		c.g.hitT = math.Min(14, c.g.hitT+1.4) // 14 hits per second sustained
		c.g.noiseT = math.Min(10, c.g.noiseT+1)
		c.g.hurtT = math.Min(5, c.g.hurtT+dt*0.5)
		c.g.xpT = math.Min(30, c.g.xpT+dt*0.33)
		w.tickChars(c, dt)
		w.travelStep(c)
		if b := w.zombieMsg(c.g, uint32(w.gtick)); b != nil { // zombies near (binary, only what changed: zsnap.go)
			w.sendRaw(c, b)
		}
		var mine []game.Event
		for _, e := range evs {
			d := math.Hypot(e.X-p.X, e.Z-p.Z)
			if d < EVR || ((e.T == "door" || e.T == "win" || e.T == "pile" || e.T == "car" || e.T == "fire" || e.T == "rainc" || e.T == "plant" || e.T == "carp" || e.T == "pbody" || e.T == "gone" || e.T == "phurt" || e.T == "bp" || e.T == "bx" || e.T == "bk" || e.T == "fall") && d < STR) {
				mine = append(mine, e)
			}
		}
		if len(mine) > 0 {
			w.send(c, msg{"t": "ev", "e": mine})
		}
	}
	if w.gtick%100 == 0 { // bodies that are gone take their loot with them
		for id := range w.corpseLoot {
			if z := w.zombie(id); z == nil || !z.Dead {
				delete(w.corpseLoot, id)
			}
		}
	}
}

func (w *World) gclients() []*client {
	out := w.gbuf[:0]
	for _, c := range w.clients {
		if c.g != nil && !c.closed {
			out = append(out, c)
		}
	}
	w.gbuf = out
	return out
}

func (w *World) gameJoin(c *client, saved bool) {
	// a ghost until the client is playing (its first move, or a new character's spawn): no zombie goes for a loading screen
	p := &game.Player{ID: c.id, Name: c.name, X: c.x, Y: c.y, Z: c.z, Yaw: c.yaw, Ghost: true}
	ch := w.st.loadChar(c.id)
	if ch != nil && ch.Dead {
		ch = nil
	}
	c.g = &gstate{p: p, ch: ch, fresh: !saved || ch == nil, hitT: 14, noiseT: 10, hurtT: 5, seat: -1}
	w.sim.AddPlayer(p)
	if t, ok := w.leftAt[c.id]; ok && time.Since(t) < 3*time.Minute {
		// back after a dropped connection: the first move may be as far as walking for that long gets (through doorways too)
		w.sim.Rejoined(p, time.Since(t).Seconds()+2)
		c.g.away, c.g.backAt = time.Since(t).Seconds()+8, time.Now() // (+ the seconds before the browser noticed)
	}
}

func (w *World) gameLeave(c *client) {
	if c.g != nil {
		w.closeContainer(c)
		w.leaveCar(c)
		w.sim.RemovePlayer(c.id)
	}
}

func str(m msg, k string) string { s, _ := m[k].(string); return s }
func boolv(m msg, k string) bool { b, _ := m[k].(bool); return b }

func (w *World) tileOf(m msg) *game.Tile { return w.sim.Map.Tiles[str(m, "tile")] }

// near: the player is within r metres (and about the same floor) of a point.
func near(p *game.Player, x, y, z, r float64) bool {
	return math.Hypot(p.X-x, p.Z-z) <= r && math.Abs(p.Y-y) < 2.6
}

func (w *World) onGameMsg(c *client, m msg) {
	g := c.g
	p := g.p
	switch m["t"] {
	case "ping": // the round trip for the ping counter (the settings' FPS / ping display)
		if v, ok := num(m, "c"); ok {
			w.send(c, msg{"t": "pong", "c": v})
		}
	case "link":
		w.linkMsg(c, m)
	case "pos":
		x, ok1 := num(m, "x")
		y, ok2 := num(m, "y")
		z, ok3 := num(m, "z")
		if !ok1 || !ok2 || !ok3 {
			return
		}
		p.Yaw, _ = num(m, "yaw")
		p.Pitch, _ = num(m, "pitch")
		lt, _ := m["lt"].(string)
		if lt != "flash" && lt != "candle" {
			lt = ""
		}
		p.Crouch, p.Light, g.light = boolv(m, "cr"), lt != "", lt
		if g.inCar != "" && w.cars[g.inCar] != nil { // in a car: where I am is where the car is (driveMsg)
			p.Ghost = false
			c.yaw, c.pitch = p.Yaw, p.Pitch
			return
		}
		if !g.fresh {
			p.Ghost = false // the client only reports moves while it is playing
		}
		if g.trav != nil { // on a ladder or in a lift: the server moves me (gametower.go)
			return
		}
		ox, oz := p.X, p.Z
		ok, cx, cy, cz := w.sim.Accept(p, x, y, z, false)
		if ok && !g.fresh {
			w.moveXP(c, math.Hypot(p.X-ox, p.Z-oz))
		}
		c.x, c.y, c.z, c.yaw, c.pitch, c.moved = p.X, p.Y, p.Z, p.Yaw, p.Pitch, true
		if !ok {
			w.send(c, msg{"t": "fix", "x": cx, "y": cy, "z": cz})
		}
	case "spawn":
		x, ok1 := num(m, "x")
		y, ok2 := num(m, "y")
		z, ok3 := num(m, "z")
		if !ok1 || !ok2 || !ok3 || !(g.fresh || p.Dead) {
			w.send(c, msg{"t": "fix", "x": p.X, "y": p.Y, "z": p.Z})
			return
		}
		tx, tz := int(math.Floor(x/game.TileSize)), int(math.Floor(z/game.TileSize))
		if !w.sim.Gen.Exists(tx, tz) {
			return
		}
		g.fresh, p.Dead, p.Ghost = false, false, false
		p.X, p.Y, p.Z = x, y, z
		w.sim.AddPlayer(p) // resets the movement check at the new place
		c.x, c.y, c.z = x, y, z
		w.closeContainer(c)
		g.ch = game.NewChar(str(m, "occ"), w.clock.Day)
		w.st.saveChar(c.id, g.ch)
		w.sendChar(c)
	case "respawn": // the live character is given up; a new one chooses a spawn point next
		p.Dead = true
		if g.ch != nil {
			if !g.ch.Dead && w.sim != nil && !g.fresh {
				w.playerBody(c, g.ch) // a character given up leaves its body (and things) where it stood
			}
			g.ch.Die("giving up")
			w.st.saveChar(c.id, g.ch)
			g.ch = nil
		}
	case "gsub":
		list, _ := m["tiles"].([]any)
		out := msg{}
		for i, v := range list {
			k, _ := v.(string)
			if i >= 100 || !tileRe.MatchString(k) {
				break
			}
			st := w.sim.States[k]
			if st == nil {
				st = w.st.LoadTileState(k)
			}
			if st != nil {
				out[k] = msg{"d": st.D, "w": st.W, "p": st.P, "g": pileList(st), "v": st.V, "b": st.B, "pb": w.bodyList(k)}
			}
		}
		if len(out) > 0 {
			w.send(c, msg{"t": "gtiles", "states": out})
		}
	case "door":
		t := w.tileOf(m)
		i, _ := num(m, "i")
		if t == nil || int(i) < 0 || int(i) >= len(t.Doors) {
			return
		}
		d := t.Doors[int(i)]
		if !near(p, d.CX, d.Y, d.CZ, 3.2) || !game.WicketFree(d) { // a wicket only in a shut, unplanked leaf
			w.send(c, msg{"t": "ev", "e": []game.Event{game.DoorEvent(d)}}) // out of reach: undo what the client showed
			return
		}
		open := boolv(m, "open")
		if open && d.Locked && boolv(m, "unlock") { // unlocked from the inside (from outside it is forced: build op "pry", gamebuild.go)
			if (p.X-d.CX)*d.NX+(p.Z-d.CZ)*d.NZ > 0 {
				w.send(c, msg{"t": "ev", "e": []game.Event{game.DoorEvent(d)}})
				return
			}
			d.Locked = false
		}
		if !w.sim.SetDoorOpen(d, open) {
			w.send(c, msg{"t": "ev", "e": []game.Event{game.DoorEvent(d)}}) // refused: tell the client the real state
		}
		w.sim.Noise(d.CX, d.CZ, 6, "door", d.Y)
	case "win":
		t := w.tileOf(m)
		i, _ := num(m, "i")
		s, _ := num(m, "state")
		if t == nil || int(i) < 0 || int(i) >= len(t.Wins) || s < 0 || s > 3 {
			return
		}
		wi := t.Wins[int(i)]
		back := func() { w.send(c, msg{"t": "ev", "e": []game.Event{game.WinEvent(wi)}}) } // refused: the real state
		if !near(p, wi.X, wi.Y0, wi.Z, 3.2) {
			back()
			return
		}
		switch {
		case s == 2 && wi.State < 2:
			w.sim.BreakWindow(wi)
		case s == 3 && wi.State == 2: // the shards knocked out of the frame
			w.sim.SetWindow(wi, 3)
		case s == 1 && wi.State == 0 && wi.Bars == 0 && wi.Lock < 2 && (wi.Lock == 0 || crng.Float64() < 0.55): // a stiff one gives about every other try
			w.sim.SetWindow(wi, 1)
		case s == 0 && wi.State == 1 && wi.Bars == 0:
			w.sim.SetWindow(wi, 0)
		default:
			back()
		}
	case "bars":
		t := w.tileOf(m)
		i, _ := num(m, "i")
		n, _ := num(m, "n")
		kind := str(m, "kind")
		if t == nil || n < 0 || n > 4 || g.ch == nil || g.ch.Dead {
			return
		}
		cur := -1
		if kind == "win" && int(i) >= 0 && int(i) < len(t.Wins) {
			cur = t.Wins[int(i)].Bars
		} else if kind == "door" && int(i) >= 0 && int(i) < len(t.Doors) {
			cur = t.Doors[int(i)].Bars
		}
		ch := g.ch
		pry := false
		for _, it := range ch.Inv {
			if game.Items[it.ID].Pry != 0 {
				pry = true
			}
		}
		if cur >= 0 && int(n) == cur-1 && !ch.Has("hammer") && !pry {
			n = float64(cur) // taking a plank off needs a hammer or a crowbar
		}
		if cur >= 0 && int(n) == cur+1 && !(ch.Has("hammer") && ch.Count("nails") >= 2 && ch.Has("plank")) {
			n = float64(cur) // no materials: the barricade stays as it is (the event below corrects the browser)
		}
		done := false
		if kind == "win" && int(i) >= 0 && int(i) < len(t.Wins) && near(p, t.Wins[int(i)].X, t.Wins[int(i)].Y0, t.Wins[int(i)].Z, 3.2) && math.Abs(n-float64(t.Wins[int(i)].Bars)) == 1 {
			w.sim.SetBars(t, "win", int(i), int(n))
			done = true
		} else if kind == "door" && int(i) >= 0 && int(i) < len(t.Doors) && near(p, t.Doors[int(i)].CX, t.Doors[int(i)].Y, t.Doors[int(i)].CZ, 3.2) && math.Abs(n-float64(t.Doors[int(i)].Bars)) == 1 && game.WicketFree(t.Doors[int(i)]) {
			w.sim.SetBars(t, "door", int(i), int(n))
			done = true
		}
		if done && int(n) > cur { // a plank nailed on
			ch.Consume("plank", 1)
			ch.Consume("nails", 2)
			ch.AddXP("carpentry", 18)
		} else if done { // a plank taken off: it can be used again
			ch.Add(game.MakeItem("plank", 1, w.clock.Day))
		}
		if done {
			w.charAfter(c)
		} else if kind == "win" && int(i) >= 0 && int(i) < len(t.Wins) {
			w.send(c, msg{"t": "ev", "e": []game.Event{game.WinEvent(t.Wins[int(i)])}})
		} else if kind == "door" && int(i) >= 0 && int(i) < len(t.Doors) {
			w.send(c, msg{"t": "ev", "e": []game.Event{game.DoorEvent(t.Doors[int(i)])}})
		}
	case "bash":
		t := w.tileOf(m)
		i, _ := num(m, "i")
		dmg, _ := num(m, "dmg")
		if (t == nil && str(m, "kind") != "built") || g.hitT < 1 {
			return
		}
		g.hitT--
		if g.ch == nil || g.ch.Dead {
			return
		}
		stl := float64(g.ch.Lv("strength"))
		capv, top := 6+stl*1.5, 75.0 // a kick or a shoulder
		armed, tool := false, "hand"
		if wp := g.ch.Weapon(); wp != nil && game.Items[wp.ID].T == "melee" {
			d := game.Items[wp.ID]
			_, hi := d.DmgRange()
			k := 0.3
			tool = "blade"
			if wp.ID == "sledgehammer" { // much more than any other weapon on doors and gates (owner, 2026-12-03)
				k, tool, top = game.SledgeDoorK, "sledge", 150
			} else if d.Chop != 0 {
				k, tool = 1.6, "chop"
			} else if d.Skill == "blunt" {
				k, tool = 0.8, "blunt"
			}
			capv, armed = hi*k*(1+stl*0.05)*1.05, true
		}
		dmg = math.Max(0, math.Min(dmg, math.Min(capv, top)))
		hit := false
		if str(m, "kind") == "door" && int(i) >= 0 && int(i) < len(t.Doors) {
			if d := t.Doors[int(i)]; near(p, d.CX, d.Y, d.CZ, 3.2) {
				w.sim.HitDoor(d, dmg, tool)
				hit = true
			}
		} else if str(m, "kind") == "built" { // a piece players built: planks, glass, the piece itself (game/builtopen.go)
			if rt := w.sim.Map.FindBuilt(str(m, "id"), p.X, p.Z); rt != nil {
				if mx, mz := rt.P.Mid(); near(p, mx, rt.P.Y, mz, 3.2) {
					w.sim.BashBuilt(rt, dmg, tool)
					hit = true
				}
			}
		} else if str(m, "kind") == "win" && int(i) >= 0 && int(i) < len(t.Wins) { // planks over a window, broken from either side
			if wi := t.Wins[int(i)]; wi.Bars > 0 && near(p, wi.X, wi.Y0, wi.Z, 3.2) {
				w.sim.HitWinBars(wi, dmg)
				hit = true
			}
		}
		if hit && armed {
			wear := 0.3
			if tool == "sledge" {
				wear = 0.8
			}
			g.ch.WearWeapon(wear, crng)
			w.charAfter(c)
		}
	case "zdmg":
		id, _ := num(m, "id")
		dmg, _ := num(m, "dmg")
		z := w.zombie(int64(id))
		if z == nil || z.Dead || g.hitT < 1 || p.Dead || p.Carry != 0 || p.CarryP != "" { // both hands hold a body: no blows
			return
		}
		g.hitT--
		d := math.Hypot(z.X-p.X, z.Z-p.Z)
		gun := boolv(m, "gun")
		reach := 3.4
		if gun {
			reach = 132
		}
		if p.InCar {
			reach = 6
		}
		if d > reach || math.Abs(z.Y-p.Y) > 2.4 || (d > 1 && !w.sim.Map.Col.LOS(p.X, p.Z, z.X, z.Z, p.Y+1.4) && !gun) {
			return
		}
		limit := w.capHit(c, z, gun, boolv(m, "stab")) // from the weapon in hand (a gun: a shot fired just before)
		if limit <= 0 {
			return
		}
		dx, _ := num(m, "dx")
		dz, _ := num(m, "dz")
		knock, _ := num(m, "knock")
		push, _ := num(m, "push")
		killed := w.sim.DamageZombie(z, math.Max(0, math.Min(dmg, limit)), game.HitOpts{DirX: clampf(dx, -1, 1), DirZ: clampf(dz, -1, 1), Knock: clampf(knock, 0, 1.5), Push: clampf(push, 0, 5),
			Head: boolv(m, "head"), Legs: boolv(m, "legs"), Gun: gun, Crit: boolv(m, "crit"), By: p})
		w.afterHit(c, gun, killed)
		w.charAfter(c)
		w.sim.Events = append(w.sim.Events, game.Event{T: "zdmg", ID: z.ID, X: z.X, Y: z.Y, Z: z.Z, V: dmg, S: str(m, "kind")})
	case "zshove":
		id, _ := num(m, "id")
		z := w.zombie(int64(id))
		if z == nil || g.hitT < 1 || math.Hypot(z.X-p.X, z.Z-p.Z) > 2.4 {
			return
		}
		g.hitT--
		dx, _ := num(m, "dx")
		dz, _ := num(m, "dz")
		pw, _ := num(m, "power")
		w.sim.Shove(z, clampf(dx, -1, 1), clampf(dz, -1, 1), clampf(pw, 0, 2))
		if g.ch != nil {
			g.ch.AddXP("strength", 0.6)
			w.charAfter(c)
		}
	case "noise":
		x, _ := num(m, "x")
		z, _ := num(m, "z")
		r, _ := num(m, "r")
		if g.noiseT < 1 || math.Hypot(x-p.X, z-p.Z) > 60 {
			return
		}
		g.noiseT--
		kind := str(m, "kind")
		max := map[string]float64{"step": 14, "door": 8, "hit": 10, "work": 20, "shout": 36, "engine": 110, "crash": 80, "gun": 90, "alarm": 170, "glass": 34, "thump": 26}[kind]
		if max == 0 {
			max = 20
		}
		w.sim.Noise(x, z, math.Min(r, max), kind, p.Y)
	case "cont":
		w.openCont(c, m)
	case "build": // build mode (gamebuild.go)
		w.buildMsg(c, m)
	case "car":
		w.carMsg(c, m)
	case "drive":
		w.driveMsg(c, m)
	case "fire":
		w.fireMsg(c, m)
	case "rainc":
		w.raincMsg(c, m)
	case "plant":
		w.plantMsg(c, m)
	case "phit":
		w.pvpHit(c, m)
	case "carry": // bodies (game/carry.go): {what: "pick", id} (a zombie's) or {what: "pick", b} (a dead player's, gamebody.go) | {what: "drop" | "throw", dx, dz}
		if w.sim == nil || p.Dead {
			return
		}
		switch str(m, "what") {
		case "pick":
			id, _ := num(m, "id")
			if b := str(m, "b"); b != "" {
				if !w.pickUpPBody(c, b) {
					w.send(c, msg{"t": "note", "text": "You cannot lift that body.", "cls": "warn"})
				}
			} else if !w.sim.PickUpBody(p, w.zombie(int64(id))) {
				w.send(c, msg{"t": "note", "text": "You cannot lift that body.", "cls": "warn"})
			}
		case "drop", "throw":
			dx, _ := num(m, "dx")
			dz, _ := num(m, "dz")
			if p.CarryP != "" {
				w.dropPBody(c, str(m, "what") == "throw", clampf(dx, -1, 1), clampf(dz, -1, 1))
			} else {
				w.sim.DropBody(p, str(m, "what") == "throw", clampf(dx, -1, 1), clampf(dz, -1, 1))
			}
		case "testbody": // tests only (GAME_TEST_GIVE=1, tools/carrytest.mjs): a body 1 m east of the player (player: 1 = a dead player's)
			if testGive && str(m, "player") != "" {
				b := &pbody{ID: fmt.Sprintf("bt%d_%d", c.id, w.gtick), Acct: c.id, Name: "test", X: p.X + 1, Y: p.Y, Z: p.Z, T: w.now(), Items: []*game.Item{}, Falling: true}
				w.bodies[b.ID] = b
				w.sim.Events = append(w.sim.Events, b.event(0))
				w.send(c, msg{"t": "testbody", "b": b.ID})
			} else if testGive {
				if z := w.sim.AddRec(game.ZombieRec{X: p.X + 1, Y: p.Y, Z: p.Z, HP: 100, Speed: 1, Type: "walk", Seed: int64(len(w.sim.Zombies)) + 77, Dead: true, Pitch: -1.5}); z != nil {
					w.send(c, msg{"t": "testbody", "id": z.ID})
				}
			}
		}
	default:
		w.charMsg(c, m)
	}
}

func clampf(v, a, b float64) float64 { return math.Max(a, math.Min(b, v)) }

func (w *World) closeContainer(c *client) {
	if c.g != nil && c.g.open != "" {
		if w.contOpen[c.g.open] == c.id {
			delete(w.contOpen, c.g.open)
		}
		c.g.open, c.g.openRef = "", nil
	}
}

func (w *World) zombie(id int64) *game.Zombie {
	for _, z := range w.sim.Zombies {
		if z.ID == id {
			return z
		}
	}
	return nil
}

// containerItems: the saved contents, rolled on the first search (server-side loot).
func (w *World) containerItems(t *game.Tile, ct *game.Container) json.RawMessage {
	st := w.sim.State(t.Key)
	if st.C == nil {
		st.C = map[string]json.RawMessage{}
	}
	if raw, ok := st.C[ct.ID]; ok {
		var items []*game.Item
		if json.Unmarshal(raw, &items) == nil {
			kept := items[:0]
			for _, it := range items {
				if it != nil && game.Items[it.ID] != nil { // items since removed from the game drop out of saved containers
					kept = append(kept, it)
				}
			}
			if len(kept) != len(items) {
				b, _ := json.Marshal(kept)
				st.C[ct.ID] = b
				w.sim.Dirty[t.Key] = true
				return b
			}
		}
		return raw
	}
	kind := 0
	if ct.B >= 0 && ct.B < len(t.Buildings) {
		kind = t.Buildings[ct.B].K
	}
	seed := uint32(hashStr(t.Key+"/"+ct.ID) ^ uint32(WORLDSEED*2654435761))
	powerOff := int(math.Min(1e4, math.Floor(w.powerFailDay(ct.X, ct.Z)))) // the district's last day with power: fridges spoil after it
	mult := 1.0
	if m, ok := game.KindMult(kind); ok {
		mult = m
	}
	items := game.RollLoot(ct.Type, kind, seed, w.clock.Day, game.LootOpts{Cold: ct.Type == "fridge" || ct.Type == "freezer", PowerOff: powerOff, Mult: mult})
	if items == nil {
		items = []*game.Item{}
	}
	b, _ := json.Marshal(items)
	st.C[ct.ID] = b
	w.sim.Dirty[t.Key] = true
	return b
}

func hashStr(s string) uint32 {
	h := uint32(2166136261)
	for i := 0; i < len(s); i++ {
		h ^= uint32(s[i])
		h *= 16777619
	}
	return h
}

// pileList: the ground piles of a tile as the browser draws them (position and how many things; contents when opened).
func pileList(st *game.TileState) []msg {
	out := []msg{}
	for id, pl := range st.G {
		out = append(out, msg{"id": id, "x": pl.X, "y": pl.Y, "z": pl.Z, "n": len(pl.Items)})
	}
	return out
}
