package main

// Campfires on the server: laid from a kit, lit with a lighter or matches, fed with planks, burning down on the game clock.
// The server also decides whether a player has heat for cooking (a lit fire, a powered stove, a tandoor with a fire by it).
//
// Client -> server: {t:"fire", what:"place", uid, x, z} | {t:"fire", what:"light"|"feed"|"dismantle", id}
// Server -> client: event {t:"fire", s: id, x, y, z, v: 1 lit / 0 out, d:[fuel hours]}; a removed fire: {t:"fire", s, v:-1}
//                   welcome "fires": [{id, x, y, z, lit, fuel}]

import (
	"fmt"
	"math"

	"tashkent/server/game"
)

type fire struct {
	ID   string  `json:"id"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	Z    float64 `json:"z"`
	Lit  bool    `json:"lit"`
	Fuel float64 `json:"fuel"` // game hours of burning left
}

var fireN int64

func (w *World) loadFires() {
	w.fires = map[string]*fire{}
	var l []*fire
	w.st.getWorld("fires", &l)
	for _, f := range l {
		w.fires[f.ID] = f
	}
}

func (w *World) saveFires() {
	l := make([]*fire, 0, len(w.fires))
	for _, f := range w.fires {
		l = append(l, f)
	}
	_ = w.st.setWorld("fires", l)
}

func (w *World) fireList() []*fire {
	l := make([]*fire, 0, len(w.fires))
	for _, f := range w.fires {
		l = append(l, f)
	}
	return l
}

func fireEvent(f *fire, v float64) game.Event {
	return game.Event{T: "fire", S: f.ID, X: f.X, Y: f.Y, Z: f.Z, V: v, D: []float64{math.Round(f.Fuel*10) / 10}}
}

func (w *World) fireMsg(c *client, m msg) {
	g, p := c.g, c.g.p
	ch := g.ch
	if ch == nil || ch.Dead || w.sim == nil {
		return
	}
	switch str(m, "what") {
	case "place":
		x, _ := num(m, "x")
		z, _ := num(m, "z")
		kit := ch.Item(uidv(m, "uid"))
		if kit == nil || kit.ID != "campfirekit" || math.Hypot(x-p.X, z-p.Z) > 2.5 || len(w.fires) > 5000 {
			ch.Changed = true
			break
		}
		if !w.sim.Map.Col.Free(x, z, 0.5, p.Y+0.5) {
			ch.Notes = append(ch.Notes, game.Note{Text: "No room for a fire here.", Cls: "warn"})
			ch.Changed = true
			break
		}
		ch.Remove(kit, 1)
		fireN++
		f := &fire{ID: fmt.Sprintf("f%d_%d", c.id, int64(w.now()*1e6)+fireN), X: x, Y: p.Y, Z: z, Fuel: 4}
		w.fires[f.ID] = f
		w.sim.Events = append(w.sim.Events, fireEvent(f, 0))
	case "light", "feed", "dismantle":
		f := w.fires[str(m, "id")]
		if f == nil || !near(p, f.X, f.Y, f.Z, 3) {
			if f != nil {
				w.send(c, msg{"t": "ev", "e": []game.Event{fireEvent(f, b2v(f.Lit))}})
			}
			return
		}
		switch str(m, "what") {
		case "light":
			if f.Lit || f.Fuel <= 0 {
				break
			}
			if w.raining() && !w.sim.Map.Covered(f.X, f.Z, f.Y) { // under a roof: buildings, built roofs and floors (game/demolish.go)
				ch.Notes = append(ch.Notes, game.Note{Text: "The rain puts the flame out. Try under a roof, or wait.", Cls: "warn"})
				break
			}
			if !ch.Consume("lighter|matches:u", 1) {
				ch.Notes = append(ch.Notes, game.Note{Text: "You need a lighter or matches.", Cls: "warn"})
				break
			}
			f.Lit = true
		case "feed":
			if f.Fuel > 20 || !ch.Consume("plank", 1) {
				break
			}
			f.Fuel += 3
		case "dismantle":
			delete(w.fires, f.ID)
			w.sim.Events = append(w.sim.Events, game.Event{T: "fire", S: f.ID, X: f.X, Y: f.Y, Z: f.Z, V: -1})
			w.charAfter(c)
			return
		}
		w.sim.Events = append(w.sim.Events, fireEvent(f, b2v(f.Lit)))
	}
	w.charAfter(c)
}

// fireStep: fires burn down on the game clock (called every tick); the rain puts out fires in the open.
func (w *World) fireStep(dt float64) {
	if w.sim == nil {
		return
	}
	hrs := dt * w.rate
	for _, f := range w.fires {
		if !f.Lit {
			continue
		}
		f.Fuel -= hrs
		out := f.Fuel <= 0
		if !out && w.raining() && w.gtick%50 == 0 && !w.sim.Map.Covered(f.X, f.Z, f.Y) && crng.Float64() < 0.25 {
			out = true
		}
		if out {
			f.Lit, f.Fuel = false, math.Max(0, f.Fuel)
			w.sim.Events = append(w.sim.Events, fireEvent(f, 0))
		}
	}
}

func b2v(b bool) float64 {
	if b {
		return 1
	}
	return 0
}

// heatNear: what this player could cook on now ("" = nothing): a lit campfire, a stove with power, a tandoor with a fire by it.
func (w *World) heatNear(p *game.Player) string {
	for _, f := range w.fires {
		if f.Lit && near(p, f.X, f.Y, f.Z, 3.2) {
			return "campfire"
		}
	}
	if w.sim == nil {
		return ""
	}
	for _, t := range w.sim.Map.Tiles {
		if math.Abs(float64(t.Tx)*game.TileSize+game.TileSize/2-p.X) > game.TileSize || math.Abs(float64(t.Tz)*game.TileSize+game.TileSize/2-p.Z) > game.TileSize {
			continue
		}
		for _, ct := range t.Furn {
			if (ct.Type != "stove" && ct.Type != "tandoor") || !near(p, ct.X, ct.Y, ct.Z, 3.2) {
				continue
			}
			if ct.Type == "stove" && w.powerAt(ct.X, ct.Z) {
				return "stove"
			}
			if ct.Type == "tandoor" {
				for _, f := range w.fires {
					if f.Lit && math.Hypot(f.X-ct.X, f.Z-ct.Z) < 4 {
						return "tandoor"
					}
				}
			}
		}
	}
	return ""
}
