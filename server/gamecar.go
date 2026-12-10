package main

// Cars on the server. Locks, the boot and the key in the ignition are game.CarState (kept in the state of the tile the car was
// parked on); where a car is, how fast it goes, its fuel, engine, glass, alarm and who sits in it are liveCar (kept in the
// world table "cars" once a car has moved or changed).
//
// Driving: the driver's browser simulates the car (smooth, no waiting for the network) and sends where it is 20 times a
// second; the server believes it within limits — speed for the type, how fast it can speed up (only with the engine running
// and fuel in the tank), how fast it turns, no driving through walls, on the ground — and sends the driver back ("cfix") when
// a move is impossible. Every accepted move is passed straight on to the passengers and to players near ("cm"), with the
// driver's own clock so they can play it back smoothly. Fuel, engine damage from crashes and hurt occupants are the server's.
//
// Client -> server:
//   {t:"car", id, what, seat?}  what: enter (seat "driver" | "pass") | exit | lock | unlock | tlock | tunlock | takekey | putkey |
//                               smash | start | stop | hotwire | horn | siphon | refuel | repair
//   {t:"drive", id, x, y, z, yaw, vf, st, rpm, lt, ts}     the driver's car now (vf forward speed m/s, st steering -1..1, ts ms)
// Server -> client:
//   {t:"seat", id, seat}                           where I sit (-1: refused)
//   {t:"cm", c:[id, x, y, z, yaw, vf, st, rpm, flags, ts, driver]}   a car moving (flags: 1 engine on, 2 lights, 4 alarm)
//   {t:"cfix", id, x, y, z, yaw}                   my car cannot be there: back to this
//   {t:"cst", id, on, fuel, hp, hot, glass, res}   my car's state (after start / hotwire / fuel / damage); res: what happened
//   event {t:"car", tile, s: car id, d: [doors locked, boot locked, key in ignition]}
//   event {t:"carp", s: car id, x, y, z, v: yaw, d: [fuel, hp, driver, glass]}   a car parked somewhere (or its state changed)
//   welcome "cars": [[id, x, y, z, yaw, fuel, hp, hot, glass, driver], ..] every car the server keeps

import (
	"fmt"
	"log"
	"math"
	"strconv"
	"strings"
	"time"

	"tashkent/server/game"
)

type liveCar struct {
	ID         string        `json:"id"`
	X, Y, Z    float64       `json:"-"`
	Yaw        float64       `json:"-"`
	P          [4]float64    `json:"p"` // saved position x, y, z, yaw
	Fuel       float64       `json:"fuel"`
	HP         float64       `json:"hp"`
	Hot        bool          `json:"hot,omitempty"`
	Glass      int           `json:"glass"`
	Moved      bool          `json:"moved,omitempty"`
	T          *game.CarType `json:"-"`
	roll       game.CarRoll
	VF, Steer  float64       `json:"-"`
	RPM        float64       `json:"-"`
	On, Lights bool          `json:"-"`
	Driver     int64         `json:"-"`
	seats      map[int64]int // client -> seat (0 the driver)
	last       time.Time     // last accepted move
	distBudget float64       // metres the car may still cover (token bucket: network bunching does not reject honest moves)
	accBudget  float64       // m/s it may still gain
	yawBudget  float64
	fixT       time.Time
	fixN       int  // send-backs so far for this driver: moves the browser sent before it took the last one are dropped
	stale      bool // the driver went quiet and the server stopped the car: the next move may carry the speed it really has
	alarmT     float64
	alarmB     float64
	noiseT     float64
	sentT      time.Time
	Cab        float64 `json:"-"` // cabin air, °C (cabin)
	cabAt      time.Time
	changed    bool
	skipWall   bool // the first move after a reconnect is not checked against walls or speed gain (it rolled on meanwhile)
}

// liveCar for an id: made from the parked car's roll and position the first time (the id says where it was parked).
func (w *World) car(id string) *liveCar {
	if c := w.cars[id]; c != nil {
		return c
	}
	if !carIDRe.MatchString(id) || w.sim == nil {
		return nil
	}
	tile := carTile(id)
	var x10, z10 int
	if _, err := fmt.Sscanf(id[len(tile)+2:], "%d_%d", &x10, &z10); err != nil {
		return nil
	}
	x, z := float64(x10)/10, float64(z10)/10
	yaw, found := 0.0, false
	if t := w.sim.Map.Tiles[tile]; t != nil {
		for i := 0; i+3 < len(t.Cars); i += 4 {
			if game.CarID(tile, t.Cars[i], t.Cars[i+1], t.Cars[i+3]) == id {
				yaw, found = math.Pi/2-t.Cars[i+2], true
			}
		}
		if !found {
			return nil // no such car on the map
		}
	} else {
		return nil // the tile is not loaded on the server: nobody can be near it
	}
	r := game.RollCar(id)
	c := &liveCar{ID: id, X: x, Z: z, Yaw: yaw, Fuel: r.Fuel, HP: r.HP, Glass: 3, T: r.Type, roll: r}
	c.Y = w.sim.Map.FloorAt(x, z, 50)
	c.seats = map[int64]int{}
	w.cars[id] = c
	return c
}

func (w *World) loadCars() {
	w.cars = map[string]*liveCar{}
	var l []*liveCar
	w.st.getWorld("cars", &l)
	for _, c := range l {
		r := game.RollCar(c.ID)
		c.T, c.roll, c.seats = r.Type, r, map[int64]int{}
		c.X, c.Y, c.Z, c.Yaw = c.P[0], c.P[1], c.P[2], c.P[3]
		w.cars[c.ID] = c
	}
}

func (w *World) saveCars() {
	l := []*liveCar{}
	for _, c := range w.cars {
		if c.Moved || c.changed {
			c.P = [4]float64{r2(c.X), r2(c.Y), r2(c.Z), r3(c.Yaw)}
			c.changed = true
			l = append(l, c)
		}
	}
	_ = w.st.setWorld("cars", l)
}

// carIndex: the cars the server keeps (moved or changed), for a client that joins.
func (w *World) carIndex() [][]any {
	out := [][]any{}
	for _, c := range w.cars {
		if c.Moved || c.changed {
			out = append(out, c.row())
		}
	}
	return out
}

func (c *liveCar) row() []any {
	return []any{c.ID, r2(c.X), r2(c.Y), r2(c.Z), r3(c.Yaw), math.Round(c.Fuel*10) / 10, math.Round(c.HP*10) / 10, c.Hot, c.Glass, c.Driver}
}

func (c *liveCar) parked() game.Event {
	return game.Event{T: "carp", S: c.ID, X: r2(c.X), Y: r2(c.Y), Z: r2(c.Z), V: r3(c.Yaw), D: []float64{math.Round(c.Fuel*10) / 10, math.Round(c.HP*10) / 10, float64(c.Driver), float64(c.Glass)}}
}

func (w *World) carState(cl *client, c *liveCar, res string) {
	w.send(cl, msg{"t": "cst", "id": c.ID, "on": c.On, "fuel": math.Round(c.Fuel*100) / 100, "hp": math.Round(c.HP*10) / 10, "hot": c.Hot, "glass": c.Glass, "res": res})
}

// carTile: a car id is "<tile>:c<x>_<z>" (the tile it was parked on keeps its lock state)
func carTile(id string) string {
	if i := strings.IndexByte(id, ':'); i > 0 {
		return id[:i]
	}
	return ""
}

func (g *gstate) hasCarKey(id string) bool {
	if g.ch == nil {
		return false
	}
	for _, it := range g.ch.Inv {
		if it.ID == "carkey" && it.Car == id {
			return true
		}
	}
	return false
}

func carEvent(tile, id string, cs *game.CarState, x, y, z float64) game.Event {
	return game.Event{T: "car", Tile: tile, S: id, X: x, Y: y, Z: z, D: []float64{float64(cs.L), float64(cs.T), float64(cs.K)}}
}

// leaveCar: the player gets out (or leaves the game): the seat is free; a driver leaves the car parked where it is.
func (w *World) leaveCar(cl *client) {
	g := cl.g
	if g == nil || g.inCar == "" {
		return
	}
	if c := w.cars[g.inCar]; c != nil {
		delete(c.seats, cl.id)
		if c.Driver == cl.id {
			c.Driver, c.VF, c.Steer, c.On, c.RPM = 0, 0, 0, false, 0
			w.sim.Events = append(w.sim.Events, c.parked())
		}
	}
	g.inCar, g.seat = "", -1
	g.p.InCar = false
}

func (w *World) carMsg(cl *client, m msg) {
	g, p := cl.g, cl.g.p
	id := str(m, "id")
	tile := carTile(id)
	if !carIDRe.MatchString(id) || g.ch == nil || g.ch.Dead || w.sim == nil {
		return
	}
	c := w.car(id)
	if c == nil {
		return
	}
	cs, roll := w.sim.Car(tile, id)
	inside := g.inCar == id
	key := g.hasCarKey(id)
	reach := c.T.L/2 + 3.2
	close := inside || math.Hypot(p.X-c.X, p.Z-c.Z) < reach
	ch := g.ch
	before := *cs
	what := str(m, "what")
	note := func(t, cls string) { ch.Notes = append(ch.Notes, game.Note{Text: t, Cls: cls}) }
	switch what {
	case "enter":
		seat := -1
		if roll.Wreck || !close || g.inCar != "" {
			log.Printf("car %s: %s may not get in (wreck %v, %.1f m away, in %q)", id, cl.name, roll.Wreck, math.Hypot(p.X-c.X, p.Z-c.Z), g.inCar)
			w.send(cl, msg{"t": "seat", "id": id, "seat": -1})
			break
		}
		if cs.L == 1 && key {
			cs.L = 0 // the key opens the doors
		}
		if cs.L == 0 {
			taken := map[int]bool{}
			for _, s := range c.seats {
				taken[s] = true
			}
			if str(m, "seat") != "pass" && !taken[0] {
				seat = 0
			} else {
				for s := 1; s <= int(c.T.Seats); s++ {
					if !taken[s] {
						seat = s
						break
					}
				}
			}
		}
		if seat >= 0 {
			g.inCar, g.seat = id, seat
			c.seats[cl.id] = seat
			if seat == 0 {
				c.Driver, c.last, c.distBudget, c.accBudget, c.yawBudget, c.fixN, c.stale = cl.id, time.Now(), 2, 3, 2, 0, false
				if time.Since(g.backAt) < 20*time.Second { // back after a dropped connection: the car rolled on while the browser had no server
					c.distBudget, c.yawBudget, c.skipWall = carVmax(c.T)*math.Min(g.away, 30)+5, 50, true
				}
				w.sim.Events = append(w.sim.Events, c.parked())
			}
			w.sim.Carry(p, c.X, c.Y, c.Z, 0)
			cl.x, cl.y, cl.z = c.X, c.Y, c.Z
		} else if cs.L == 0 {
			note("No free seat.", "warn")
		}
		w.send(cl, msg{"t": "seat", "id": id, "seat": seat})
		w.carState(cl, c, "")
	case "exit":
		if inside {
			w.leaveCar(cl)
		}
	case "lock", "unlock":
		if (key && close) || inside {
			cs.L = bint(what == "lock")
		}
	case "tlock", "tunlock":
		if roll.Type.Open == 0 && ((key && close) || inside) {
			cs.T = bint(what == "tlock")
		}
	case "takekey":
		if inside && g.seat == 0 && cs.K == 1 && !c.On {
			if k := game.MakeItem("carkey", 1, 0); k != nil {
				k.Car, k.Label = id, roll.Type.N
				cs.K = 0
				ch.Add(k)
			}
		}
	case "putkey":
		if inside && g.seat == 0 && cs.K == 0 {
			for _, it := range ch.Inv {
				if it.ID == "carkey" && it.Car == id {
					ch.Remove(it, 1e9)
					cs.K = 1
					break
				}
			}
		}
	case "smash":
		if !roll.Wreck && close && c.Glass > 0 {
			cs.L = 0
			c.Glass--
			c.changed = true
			w.sim.Noise(c.X, c.Z, 40, "crash", c.Y)
			if roll.Alarm == 1 {
				c.alarmT = 22
			}
			w.sim.Events = append(w.sim.Events, game.Event{T: "sound", S: "glass", X: c.X, Y: c.Y, Z: c.Z, V: 1})
		}
	case "start":
		res := "ok"
		switch {
		case !inside || g.seat != 0:
			res = "seat"
		case c.On:
		case !(cs.K == 1 || c.Hot || key):
			res = "nokey"
		case c.Fuel <= 0:
			res = "empty"
		case c.HP <= 5:
			res = "dead"
		case crng.Float64() < clampf((45-c.HP)/60, 0, 0.75):
			res = "fail"
		default:
			c.On = true
		}
		if res == "ok" || res == "fail" || res == "dead" {
			w.sim.Noise(c.X, c.Z, 30, "engine", c.Y)
		}
		w.carState(cl, c, res)
	case "stop":
		if inside && g.seat == 0 {
			c.On = false
		}
		w.carState(cl, c, "")
	case "hotwire": // after the browser's 10-second action
		res := "fail"
		if inside && g.seat == 0 && !c.Hot {
			lv := float64(ch.Lv("mechanics"))
			if lv < 1 && !ch.Has("screwdriver") {
				res = "tools"
			} else if crng.Float64() < 0.35+lv*0.13+map[bool]float64{true: 0.15}[ch.Has("screwdriver")] {
				c.Hot, c.changed, res = true, true, "ok"
				ch.AddXP("mechanics", 50)
			} else {
				ch.AddXP("mechanics", 12)
			}
		}
		w.carState(cl, c, "hot:"+res)
	case "horn":
		if inside && g.seat == 0 {
			w.sim.Noise(c.X, c.Z, 70, "alarm", c.Y)
			w.sim.Events = append(w.sim.Events, game.Event{T: "sound", S: "horn", X: c.X, Y: c.Y, Z: c.Z, V: 1})
		}
	case "siphon":
		can := gascan(ch)
		if can != nil && close && !inside && c.Fuel > 0.5 {
			u := 0.0
			if can.U != nil {
				u = *can.U
			}
			n := math.Min(10-u, math.Floor(c.Fuel))
			if n > 0 {
				v := u + n
				can.U = &v
				c.Fuel -= n
				c.changed, ch.Changed = true, true
				note(fmt.Sprintf("Siphoned %.0f L.", n), "good")
			}
		}
		w.carState(cl, c, "")
	case "refuel":
		can := gascan(ch)
		if can != nil && close && can.U != nil && *can.U > 0 && c.Fuel < c.T.Tank-0.5 {
			n := math.Min(*can.U, math.Ceil(c.T.Tank-c.Fuel))
			v := *can.U - n
			can.U = &v
			c.Fuel = math.Min(c.T.Tank, c.Fuel+n)
			c.changed, ch.Changed = true, true
			note(fmt.Sprintf("Added %.0f L. Tank: %.0f L.", n, c.Fuel), "good")
		}
		w.carState(cl, c, "")
	case "repair":
		if close && !inside && c.HP < 85 && ch.Has("wrench") && ch.Consume("spareparts", 1) {
			c.HP = math.Min(100, c.HP+30+float64(ch.Lv("mechanics"))*5)
			c.changed = true
			ch.AddXP("mechanics", 40)
			note(fmt.Sprintf("Engine at %.0f%%.", c.HP), "good")
		}
		w.carState(cl, c, "")
	}
	if *cs != before {
		w.sim.MarkDirty(tile)
		w.sim.Events = append(w.sim.Events, carEvent(tile, id, cs, c.X, c.Y, c.Z))
	} else if what != "drive" {
		w.send(cl, msg{"t": "ev", "e": []game.Event{carEvent(tile, id, cs, c.X, c.Y, c.Z)}}) // unchanged or refused: the real state
	}
	w.charAfter(cl)
}

// driveMsg: the driver reports the car. Checked against what the car can do; passed on at once to everyone near.
func (w *World) driveMsg(cl *client, m msg) {
	g := cl.g
	c := w.cars[str(m, "id")]
	if c == nil || c.Driver != cl.id || g.inCar != c.ID || g.ch == nil || g.ch.Dead {
		return
	}
	x, ok1 := num(m, "x")
	y, ok2 := num(m, "y")
	z, ok3 := num(m, "z")
	yaw, ok4 := num(m, "yaw")
	if !ok1 || !ok2 || !ok3 || !ok4 || math.IsNaN(x+y+z+yaw) {
		return
	}
	vf, _ := num(m, "vf")
	st, _ := num(m, "st")
	rpm, _ := num(m, "rpm")
	ts, _ := num(m, "ts")
	if fx, ok := num(m, "fx"); ok && int(fx) != c.fixN {
		return // sent before the browser put the car back where the last cfix said: it would only be refused again
	}
	now := time.Now()
	dt := math.Min(1, now.Sub(c.last).Seconds())
	c.last = now
	T := c.T
	vmax := carVmax(T)*1.2 + 3
	dcap, ycap := vmax*1.0+2, 3.0
	if c.skipWall { // the first move after a reconnect keeps the larger allowance it was given
		dcap, ycap = math.Max(dcap, c.distBudget), math.Max(ycap, c.yawBudget)
	}
	c.distBudget = math.Min(dcap, c.distBudget+vmax*dt)
	c.accBudget = math.Min(8, c.accBudget+(carAcc(T)*1.6+3)*dt)
	c.yawBudget = math.Min(ycap, c.yawBudget+4.5*dt)
	d := math.Hypot(x-c.X, z-c.Z)
	dyaw := math.Abs(math.Atan2(math.Sin(yaw-c.Yaw), math.Cos(yaw-c.Yaw)))
	gain := math.Abs(vf) - math.Abs(c.VF)
	stale := c.stale // the car was stopped here for silence, not by the driver: its speed is not news
	c.stale = false
	unloaded := !w.sim.Ready(x, z)
	bad := ""
	switch {
	case d > c.distBudget+0.5:
		bad = "too far"
	case math.Abs(vf) > vmax:
		bad = "too fast"
	case gain > 0.6 && !c.On && math.Abs(vf) > 2.5 && !c.skipWall && !stale:
		bad = "no engine"
	case gain > c.accBudget+1.5 && !c.skipWall && !stale: // (after a reconnect the car may still be rolling: the server had it stopped)
		bad = "speeds up too fast"
	case dyaw > c.yawBudget+0.4:
		bad = "turns too fast"
	case unloaded && !w.sim.Gen.Exists(int(math.Floor(x/game.TileSize)), int(math.Floor(z/game.TileSize))):
		bad = "off the map"
	}
	skip := c.skipWall
	c.skipWall = false
	// driving into a tile the server is still loading: the move is taken within the distance budget (the server loads tiles
	// ahead of a fast car, Sim.updateTiles), without the wall and floor checks it cannot make yet; stopping the car at the
	// edge of the loaded ground left drivers stuck there
	if bad == "" && d > 0.05 && !skip && !unloaded {
		if h := w.sim.Map.Col.Ray(c.X, c.Z, x, z, game.BlockMove, nil, c.Y+0.9); h != nil && h.Seg.Type != game.SegFurn && h.Seg.Type != game.SegRound && h.Seg.Type != game.SegCar && !(h.Seg.Type == game.SegDoor && h.Seg.Block == 0) {
			bad = "through a wall"
		}
	}
	if bad != "" {
		if now.Sub(c.fixT) > 300*time.Millisecond {
			log.Printf("car %s: %s sent back (%s): vf %.2f was %.2f, d %.1f", c.ID, cl.name, bad, vf, c.VF, d)
			c.fixT = now
			c.VF = 0
			c.fixN++
			w.send(cl, msg{"t": "cfix", "id": c.ID, "x": r2(c.X), "y": r2(c.Y), "z": r2(c.Z), "yaw": r3(c.Yaw), "why": bad, "n": c.fixN})
		}
		return
	}
	c.distBudget -= d
	c.yawBudget -= dyaw
	if gain > 0 && !skip { // (the first move after a reconnect is taken as it is)
		c.accBudget -= gain
	}
	// on the ground: the server's floor wins when the browser's height is far off
	if !unloaded {
		if fy := w.sim.Map.FloorAt(x, z, c.Y+1.0); math.Abs(y-fy) > 1.6 {
			y = fy
		}
	}
	// a crash: speed lost much faster than brakes can
	drop := math.Abs(c.VF) - math.Abs(vf)
	if imp := drop - 14*math.Max(dt, 0.05); math.Abs(c.VF) > 4 && imp > 4 {
		w.carCrash(c, imp)
	}
	if c.On { // fuel by distance (and idling), as the browser does
		c.Fuel = math.Max(0, c.Fuel-d*0.00028*(T.Tank/45)*0.95-dt*0.0006)
		if c.Fuel <= 0 {
			c.On = false
			w.carState(cl, c, "empty")
		}
	}
	c.X, c.Y, c.Z, c.Yaw, c.VF, c.Steer, c.RPM = x, y, z, yaw, vf, clampf(st, -1, 1), clampf(rpm, 0, 1.2)
	c.Lights = boolv(m, "lt")
	if d > 0.01 {
		c.Moved = true
	}
	// driver and passengers go with the car
	for id := range c.seats {
		if o := w.clients[id]; o != nil && o.g != nil {
			w.sim.Carry(o.g.p, x, y, z, math.Abs(vf))
			o.x, o.y, o.z, o.moved = x, y, z, true
		}
	}
	// everyone near sees it move (the driver's clock lets them play it back smoothly)
	fl := 0
	if c.On {
		fl |= 1
	}
	if c.Lights {
		fl |= 2
	}
	if c.alarmT > 0 {
		fl |= 4
	}
	row := []any{c.ID, r2(x), r2(y), r2(z), r3(yaw), math.Round(vf*100) / 100, math.Round(c.Steer*100) / 100, math.Round(c.RPM*100) / 100, fl, ts, cl.id}
	b := enc(msg{"t": "cm", "c": row})
	for _, o := range w.clients {
		if o == cl || o.closed || o.g == nil || math.Hypot(o.x-x, o.z-z) > VIEW {
			continue
		}
		select {
		case o.out <- b:
		default:
			o.closed = true
			close(o.out)
		}
	}
	if now.Sub(c.sentT) > 2*time.Second { // the driver's fuel and engine as the server has them
		c.sentT = now
		w.carState(cl, c, "")
	}
}

func (w *World) carCrash(c *liveCar, imp float64) {
	c.HP = math.Max(0, c.HP-imp*0.9*c.T.DmgMult())
	c.changed = true
	w.sim.Noise(c.X, c.Z, 30+imp*3, "crash", c.Y)
	if c.HP <= 0 {
		c.On = false
	}
	for id := range c.seats {
		o := w.clients[id]
		if o == nil || o.g == nil || o.g.ch == nil || o.g.ch.Dead {
			continue
		}
		if imp > 13 {
			ch := o.g.ch
			if crng.Float64() < 0.5 {
				zone := "torso"
				if crng.Float64() < 0.5 {
					zone = "head"
				}
				j := "laceration"
				if imp > 20 {
					j = "deep"
				}
				ch.Injure(j, zone, crng)
			}
			ch.Hurt((imp-11)*2.2, "a car crash")
			o.g.vitT = 0
			w.charAfter(o)
		}
		if c.Driver == id {
			w.carState(o, c, "crash")
		}
	}
}

// carHitByZombie: a zombie went for a player sitting in a car. The car takes it while it has glass (true); with the glass
// gone, now and then the bite gets through (false: the character takes the hit).
func (w *World) carHitByZombie(cl *client) bool {
	c := w.cars[cl.g.inCar]
	if c == nil {
		return false
	}
	c.HP = math.Max(0, c.HP-0.8*c.T.DmgMult())
	c.changed = true
	if c.Glass > 0 {
		if crng.Float64() < 0.3*c.T.DmgMult() {
			c.Glass--
			w.sim.Events = append(w.sim.Events, game.Event{T: "sound", S: "glass", X: c.X, Y: c.Y, Z: c.Z, V: 0.7})
		}
		return true
	}
	return crng.Float64() >= 0.45
}

// carStep: alarms, engine noise, drivers who stopped sending (every tick).
func (w *World) carStep(dt float64) {
	if w.sim == nil {
		return
	}
	w.syncCarSegs()
	now := time.Now()
	for _, c := range w.cars {
		if c.alarmT > 0 {
			c.alarmT -= dt
			if c.alarmB -= dt; c.alarmB <= 0 {
				c.alarmB = 0.5
				w.sim.Noise(c.X, c.Z, 130, "alarm", c.Y)
				w.sim.Events = append(w.sim.Events, game.Event{T: "sound", S: "locked", X: c.X, Y: c.Y, Z: c.Z, V: 3})
			}
		}
		if c.On && c.Driver != 0 { // a running engine draws the infected: idling ~40 m, flat out ~110 m
			if c.noiseT -= dt; c.noiseT <= 0 {
				c.noiseT = 0.4
				w.sim.Noise(c.X, c.Z, math.Min(110, 40+math.Abs(c.VF)*2.8+c.RPM*12), "engine", c.Y)
			}
			c.Fuel = math.Max(0, c.Fuel-dt*0.0006)
		}
		if c.Driver != 0 {
			if o := w.clients[c.Driver]; o == nil || o.g == nil || o.g.inCar != c.ID {
				c.Driver, c.VF, c.On = 0, 0, false // the driver is gone
				w.sim.Events = append(w.sim.Events, c.parked())
			} else if now.Sub(c.last) > 3*time.Second && c.VF != 0 {
				c.VF, c.stale = 0, true // no news from the driver: the car stands
			}
		}
		for id := range c.seats {
			if o := w.clients[id]; o == nil || o.g == nil || o.g.inCar != c.ID {
				delete(c.seats, id)
			}
		}
	}
}

func gascan(ch *game.Char) *game.Item {
	for _, it := range ch.Inv {
		if it.ID == "gascan" {
			return it
		}
	}
	return nil
}

func carVmax(t *game.CarType) float64 {
	if t.Vmax > 0 {
		return t.Vmax
	}
	return 32
}
func carAcc(t *game.CarType) float64 {
	if t.Acc > 0 {
		return t.Acc
	}
	return 6
}

func tileXZ(k string) (int, int) {
	var x, z int
	parts := strings.Split(k, "_")
	if len(parts) == 2 {
		x, _ = strconv.Atoi(parts[0])
		z, _ = strconv.Atoi(parts[1])
	}
	return x, z
}

func bint(b bool) int {
	if b {
		return 1
	}
	return 0
}

// ---------------------------------------------------------------------------------------------------- cars block zombies
// Every car on a tile the server has loaded is a capsule in the server's collision (game.SegCar): zombies walk around it and
// press against it. Parked cars get one when their tile loads; cars that moved follow their position.
type carSegs struct {
	seg  map[string]*game.Seg
	tile map[string][]string // tile -> parked car ids put in for it
	at   map[string][3]float64
}

func (w *World) syncCarSegs() {
	if w.sim == nil {
		return
	}
	cs := w.csegs
	if cs == nil {
		cs = &carSegs{seg: map[string]*game.Seg{}, tile: map[string][]string{}, at: map[string][3]float64{}}
		w.csegs = cs
	}
	col := w.sim.Map.Col
	drop := func(id string) {
		if s := cs.seg[id]; s != nil {
			col.Remove(s)
			delete(cs.seg, id)
			delete(cs.at, id)
		}
	}
	place := func(id string, x, y, z, yaw float64, t *game.CarType) {
		if p, ok := cs.at[id]; ok && p == [3]float64{x, z, yaw} {
			return
		}
		drop(id)
		h, fx, fz := t.L/2-t.W/2, math.Sin(yaw), math.Cos(yaw)
		s := &game.Seg{X0: x - fx*h, Z0: z - fz*h, X1: x + fx*h, Z1: z + fz*h, Y0: y, Y1: y + 1.6, Type: game.SegCar, Block: game.BlockMove, R: t.W / 2, Owner: id}
		col.Add(s)
		cs.seg[id], cs.at[id] = s, [3]float64{x, z, yaw}
	}
	// tiles that went away: their parked cars go too
	for tk, ids := range cs.tile {
		if w.sim.Map.Tiles[tk] == nil {
			for _, id := range ids {
				if w.cars[id] == nil {
					drop(id)
				}
			}
			delete(cs.tile, tk)
		}
	}
	// new tiles: their parked cars (where they are now, if they moved)
	for tk, t := range w.sim.Map.Tiles {
		if _, ok := cs.tile[tk]; ok {
			continue
		}
		ids := []string{}
		for i := 0; i+3 < len(t.Cars); i += 4 {
			id := game.CarID(tk, t.Cars[i], t.Cars[i+1], t.Cars[i+3])
			ids = append(ids, id)
			if w.cars[id] == nil {
				r := game.RollCar(id)
				place(id, t.Cars[i], w.sim.Map.FloorAt(t.Cars[i], t.Cars[i+1], 50), t.Cars[i+1], math.Pi/2-t.Cars[i+2], r.Type)
			}
		}
		cs.tile[tk] = ids
	}
	// cars the server keeps: follow them; none where the server has no tile
	for id, c := range w.cars {
		if w.sim.Map.TileAt(c.X, c.Z) == nil {
			drop(id)
			continue
		}
		place(id, c.X, c.Y, c.Z, c.Yaw, c.T)
	}
}

// cabin: the car's cabin air now, brought up to date since it was last asked (players in the car ask every tick). Broken
// windows let the cold in; the heater runs with the engine; a parked car warms in the sun on a clear day.
func (w *World) cabin(c *liveCar) float64 {
	now, out := time.Now(), w.OutsideTemp()
	if c.cabAt.IsZero() {
		c.Cab, c.cabAt = out, now
		return out
	}
	gh := now.Sub(c.cabAt).Seconds() * w.rate
	c.cabAt = now
	ins := 0.5
	if c.T != nil {
		ins = c.T.Ins
	}
	ins *= 0.4 + 0.6*float64(c.Glass)/3
	sun := 0.0
	if h := w.clock.Hours; !c.On && w.env != nil && w.env.weather == "clear" && h > 9 && h < 17 {
		sun = 8
	}
	c.Cab = game.CabinStep(c.Cab, out, ins, c.On && c.Fuel > 0, sun, gh)
	return c.Cab
}
