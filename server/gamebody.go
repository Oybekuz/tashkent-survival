package main

// Bodies of dead players: where a character dies, a body stays with everything it carried and wore, the same for everyone
// (searched like any container, id "pb:<id>"). Kept in the world table "bodies" for BODYDAYS game days.
//
// Server -> client: welcome "bodies": [body ..]; gtiles states "pb": [body ..] (the bodies on that tile);
//                   event {t:"pbody", s: id, x, y, z, v: yaw, id: account (the look), d:[things left]}; removed: d:[-1]

import (
	"fmt"
	"math"

	"tashkent/server/game"
)

const BODYDAYS = 3.0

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
}

func (b *pbody) row() msg {
	return msg{"id": b.ID, "acct": b.Acct, "name": b.Name, "x": r2(b.X), "y": r2(b.Y), "z": r2(b.Z), "yaw": r3(b.Yaw), "n": len(b.Items), "wear": b.Wear}
}

func (b *pbody) event(n float64) game.Event {
	return game.Event{T: "pbody", S: b.ID, X: r2(b.X), Y: r2(b.Y), Z: r2(b.Z), V: r3(b.Yaw), ID: b.Acct, D: []float64{n}}
}

func (w *World) loadBodies() {
	w.bodies = map[string]*pbody{}
	var l []*pbody
	w.st.getWorld("bodies", &l)
	for _, b := range l {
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

// bodyStep: old bodies are gone (every few seconds).
func (w *World) bodyStep() {
	if w.gtick%50 != 0 {
		return
	}
	for id, b := range w.bodies {
		if w.now()-b.T > BODYDAYS {
			delete(w.bodies, id)
			w.sim.Events = append(w.sim.Events, b.event(-1))
		}
	}
}
