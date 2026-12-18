package main

// Bodies of dead players: where a character dies, a body stays with everything it carried and wore, the same for everyone
// (searched like any container, id "pb:<id>"). Kept in the world table "bodies" for players.bodyDays game days (config; 0 =
// for ever, the default). Players carry and throw them like zombies' bodies (game/carry.go): {t:"carry", what:"pick", b: id}.
//
// Server -> client: welcome "bodies": [body ..]; gtiles states "pb": [body ..] (the bodies on that tile);
//                   event {t:"pbody", s: id, x, y, z, v: yaw, id: account (the look), d:[things left, carrier or 0]}
//                   (also 10 times a second while it is carried or flies); removed: d:[-1]

import (
	"fmt"
	"math"

	"tashkent/server/game"
)

var bodyDays = 0.0 // game days a body stays (config players.bodyDays); 0 = for ever

type pbody struct {
	ID    string       `json:"id"`
	Acct  int64        `json:"acct"` // whose body (its clothes and face: playerLook(acct))
	Name  string       `json:"name"`
	X     float64      `json:"x"`
	Y     float64      `json:"y"`
	Z     float64      `json:"z"`
	Yaw   float64      `json:"yaw"`
	T     float64      `json:"t"` // game time of death
	Items []*game.Item `json:"items"`
	Wear  string       `json:"wear,omitempty"` // what it wore when it died (wearKey): it is drawn in those clothes

	CarriedBy  int64   `json:"-"` // the player carrying it (account id), 0 = none
	Vx, Vy, Vz float64 `json:"-"` // put down or thrown: sliding / falling (Sim.SlideFall)
	Falling    bool    `json:"-"`
}

func (b *pbody) row() msg {
	return msg{"id": b.ID, "acct": b.Acct, "name": b.Name, "x": r2(b.X), "y": r2(b.Y), "z": r2(b.Z), "yaw": r3(b.Yaw), "n": len(b.Items), "wear": b.Wear}
}

func (b *pbody) event(n float64) game.Event {
	return game.Event{T: "pbody", S: b.ID, X: r2(b.X), Y: r2(b.Y), Z: r2(b.Z), V: r3(b.Yaw), ID: b.Acct, D: []float64{n, float64(b.CarriedBy)}}
}

func (w *World) loadBodies() {
	w.bodies = map[string]*pbody{}
	var l []*pbody
	w.st.getWorld("bodies", &l)
	for _, b := range l {
		b.Falling = true // saved while carried or in the air: it settles on the floor under it
		w.bodies[b.ID] = b
	}
}

func (w *World) saveBodies() {
	l := make([]*pbody, 0, len(w.bodies))
	for _, b := range w.bodies {
		l = append(l, b)
	}
	_ = w.st.setWorld("bodies", l)
}

func (w *World) bodyList(tile string) []msg {
	out := []msg{}
	for _, b := range w.bodies {
		if tile == "" || game.TileKey(int(math.Floor(b.X/game.TileSize)), int(math.Floor(b.Z/game.TileSize))) == tile {
			out = append(out, b.row())
		}
	}
	return out
}

// playerBody: a character died here; its things stay on the body.
func (w *World) playerBody(c *client, ch *game.Char) {
	p := c.g.p
	items := append([]*game.Item(nil), ch.Inv...)
	wear := c.wearKey()
	ch.Inv = []*game.Item{}
	ch.Worn = map[string]int64{}
	ch.Primary = 0
	b := &pbody{ID: fmt.Sprintf("b%d_%d", c.id, int64(w.now()*1e5)), Acct: c.id, Name: c.name, X: p.X, Y: p.Y, Z: p.Z, Yaw: p.Yaw, T: w.now(), Items: items, Wear: wear}
	if w.sim != nil {
		b.Y = w.sim.Map.FloorAt(p.X, p.Z, p.Y+0.5)
	}
	w.bodies[b.ID] = b
	w.sim.Events = append(w.sim.Events, b.event(float64(len(items))))
}

// bodyStep: carried bodies follow their carriers, put down and thrown ones slide and fall (every tick); old bodies are gone
// (every few seconds, when players.bodyDays is set).
func (w *World) bodyStep(dt float64) {
	for _, b := range w.bodies {
		if b.CarriedBy != 0 {
			c := w.clients[b.CarriedBy]
			if c == nil || c.g == nil || c.g.p == nil || c.g.p.Dead || c.g.p.InCar || c.g.p.CarryP != b.ID {
				if c != nil && c.g != nil && c.g.p != nil && c.g.p.CarryP == b.ID {
					c.g.p.CarryP = ""
				}
				w.releaseBody(b, b.X, b.Y-game.CarryY, b.Z)
			} else {
				p := c.g.p
				b.X, b.Y, b.Z, b.Yaw = p.X, p.Y+game.CarryY, p.Z, p.Yaw+math.Pi/2
				w.sim.Events = append(w.sim.Events, b.event(float64(len(b.Items))))
				continue
			}
		}
		if b.Falling || math.Abs(b.Vx)+math.Abs(b.Vz) > 0.05 {
			if hard, fy := w.sim.SlideFall(&b.X, &b.Y, &b.Z, &b.Vx, &b.Vy, &b.Vz, &b.Falling, 0.3, dt); hard {
				w.sim.Events = append(w.sim.Events, game.Event{T: "thud", X: b.X, Y: fy, Z: b.Z})
			}
			w.sim.Events = append(w.sim.Events, b.event(float64(len(b.Items))))
		}
	}
	if w.gtick%50 != 0 || bodyDays <= 0 {
		return
	}
	for id, b := range w.bodies {
		if w.now()-b.T > bodyDays && b.CarriedBy == 0 {
			delete(w.bodies, id)
			w.sim.Events = append(w.sim.Events, b.event(-1))
		}
	}
}

// pickUpPBody: c lifts the dead player's body id onto the shoulders; false if it cannot.
func (w *World) pickUpPBody(c *client, id string) bool {
	p, b := c.g.p, w.bodies[id]
	if b == nil || p.Dead || p.Ghost || p.InCar || p.Carry != 0 || p.CarryP != "" || b.CarriedBy != 0 {
		return false
	}
	if math.Hypot(b.X-p.X, b.Z-p.Z) > game.CarryReach || math.Abs(b.Y-p.Y) > 1.6 {
		return false
	}
	p.CarryP, b.CarriedBy = b.ID, c.id
	b.Vx, b.Vy, b.Vz, b.Falling = 0, 0, 0, false
	b.X, b.Y, b.Z, b.Yaw = p.X, p.Y+game.CarryY, p.Z, p.Yaw+math.Pi/2
	w.sim.Events = append(w.sim.Events, b.event(float64(len(b.Items))))
	return true
}

// dropPBody: c puts the body it carries down in front, or throws it, toward (dx, dz).
func (w *World) dropPBody(c *client, throw bool, dx, dz float64) {
	p := c.g.p
	b := w.bodies[p.CarryP]
	p.CarryP = ""
	if b == nil || b.CarriedBy != c.id {
		return
	}
	l := math.Hypot(dx, dz)
	if l < 1e-6 {
		dx, dz, l = 0, 1, 1
	}
	dx, dz = dx/l, dz/l
	w.releaseBody(b, p.X, p.Y, p.Z)
	b.X, b.Z = w.sim.OutFront(b.X, b.Y, b.Z, dx, dz)
	b.Yaw = math.Atan2(dx, dz) + math.Pi/2
	if throw {
		b.Vx, b.Vz, b.Vy = dx*game.ThrowSpeed, dz*game.ThrowSpeed, game.ThrowUp
	}
}

// releaseBody: the body leaves the carrier's shoulders, the carrier's feet at (x, y, z); it falls from there.
func (w *World) releaseBody(b *pbody, x, y, z float64) {
	b.CarriedBy = 0
	b.X, b.Y, b.Z = x, y+game.CarryY, z
	b.Vx, b.Vy, b.Vz, b.Falling = 0, 0, 0, true
	w.sim.Events = append(w.sim.Events, b.event(float64(len(b.Items))))
}
