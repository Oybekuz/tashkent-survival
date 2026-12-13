package main

// Plants: beds dug with a heavy hoe or a shovel on soil in the open and sown from a seed packet (or a potato). They grow on the
// game clock while it is warm and the soil is wet (game/plants.go), are watered by the rain or by hand, die in a hard frost unless
// a lit fire is close, and are harvested when ripe.
//
// Client -> server: {t:"plant", what:"sow", crop, x, z} | {t:"plant", what:"water"|"harvest"|"pull", id}
// Server -> client: event {t:"plant", s: id, x, y, z, v: stage (-1 removed), d: [water, health]}; welcome "plants": [Plant]
// (the crop is the second part of the id: "pl_<crop>_<n>").

import (
	"fmt"
	"math"
	"strings"

	"tashkent/server/game"
)

type plantRT struct {
	*game.Plant
	sent [3]int // stage, water, health as last sent (quantised)
}

func (r *plantRT) q() [3]int {
	return [3]int{int(r.Stage * 20), int(r.Water * 10), int(math.Ceil(r.Health * 10))}
}

func (w *World) loadPlants() {
	w.plants = map[string]*plantRT{}
	var l []*game.Plant
	w.st.getWorld("plants", &l)
	for _, p := range l {
		r := &plantRT{Plant: p}
		r.sent = r.q()
		w.plants[p.ID] = r
	}
}

func (w *World) savePlants() { _ = w.st.setWorld("plants", w.plantList()) }

func (w *World) plantList() []*game.Plant {
	l := make([]*game.Plant, 0, len(w.plants))
	for _, r := range w.plants {
		l = append(l, r.Plant)
	}
	return l
}

func plantEvent(p *game.Plant, v float64) game.Event {
	return game.Event{T: "plant", S: p.ID, X: p.X, Y: p.Y, Z: p.Z, V: v, D: []float64{math.Round(p.Water*100) / 100, math.Round(p.Health*100) / 100}}
}

func (w *World) plantMsg(c *client, m msg) {
	g, p := c.g, c.g.p
	ch := g.ch
	if ch == nil || ch.Dead || w.sim == nil {
		return
	}
	warn := func(s string) {
		ch.Notes = append(ch.Notes, game.Note{Text: s, Cls: "warn"})
		ch.Changed = true
	}
	if str(m, "what") == "sow" {
		x, _ := num(m, "x")
		z, _ := num(m, "z")
		crop := game.Crops[str(m, "crop")]
		gy, ok := w.sim.Map.Ground(x, z)
		switch {
		case crop == nil || math.Hypot(x-p.X, z-p.Z) > 2.5 || len(w.plants) > 20000 || !ok:
			ch.Changed = true
		case !ch.Has("ketmon|shovel"):
			warn("You need a heavy hoe or a shovel to dig a bed.")
		case !ch.Has(crop.Seed):
			warn("You have nothing to sow.")
		case math.Abs(p.Y-gy) > 0.6 || !w.sim.Map.Soil(x, z):
			warn("Nothing grows here. Find bare earth, grass or a garden.")
		case w.sim.Map.Covered(x, z, gy):
			warn("It needs the open sky.")
		case !w.sim.Map.Col.Free(x, z, 0.3, gy+0.5) || w.plantNear(x, z, 0.9):
			warn("No room for a bed here.")
		default:
			ch.Consume(crop.Seed, 1)
			fireN++
			pl := &game.Plant{ID: fmt.Sprintf("pl_%s_%d%d", crop.ID, c.id, int64(w.now()*1e3)+fireN), Crop: crop.ID, X: x, Y: gy, Z: z, Water: 0.5, Health: 1, By: c.id}
			r := &plantRT{Plant: pl}
			r.sent = r.q()
			w.plants[pl.ID] = r
			w.sim.Events = append(w.sim.Events, plantEvent(pl, 0))
			ch.Notes = append(ch.Notes, game.Note{Text: crop.Name + " sown. Keep the bed wet and warm.", Cls: "good"})
		}
		w.charAfter(c)
		return
	}
	r := w.plants[str(m, "id")]
	if r == nil || !near(p, r.X, r.Y, r.Z, 3) {
		if r != nil {
			w.send(c, msg{"t": "ev", "e": []game.Event{plantEvent(r.Plant, r.Stage)}})
		}
		return
	}
	switch str(m, "what") {
	case "water":
		if r.Water > 0.9 {
			warn("The soil is wet enough.")
		} else if !ch.Consume("bucketdirty|bucketwater|dirtywater|water:u", 2) {
			warn("You need a bottle or a bucket of water (two sips a bed; canal water will do).")
		} else {
			r.Water = math.Min(1, r.Water+0.6)
		}
	case "harvest", "pull":
		crop := game.Crops[r.Crop]
		if n := r.Yield(crng.Float64()); n > 0 && crop != nil {
			ch.Add(game.MakeItem(crop.Out, n, w.clock.Day))
			ch.Notes = append(ch.Notes, game.Note{Text: fmt.Sprintf("Harvested %d × %s.", n, strings.ToLower(crop.Name)), Cls: "good"})
		}
		delete(w.plants, r.ID)
		w.sim.Events = append(w.sim.Events, plantEvent(r.Plant, -1))
		w.charAfter(c)
		return
	}
	r.sent = r.q()
	w.sim.Events = append(w.sim.Events, plantEvent(r.Plant, r.Stage))
	w.charAfter(c)
}

func (w *World) plantNear(x, z, d float64) bool {
	for _, r := range w.plants {
		if math.Abs(r.X-x) < d && math.Abs(r.Z-z) < d {
			return true
		}
	}
	return false
}

// plantStep: plants grow every two seconds of real time (the rain and the cold as the world has them; a lit fire within 4 m warms).
func (w *World) plantStep(dt float64) {
	w.plantT += dt
	if w.sim == nil || w.env == nil || w.plantT < 2 || len(w.plants) == 0 {
		return
	}
	gh := w.plantT * w.rate
	w.plantT = 0
	air, pr := w.OutsideTemp(), ""
	if w.env.weather == "rain" || w.env.weather == "snow" {
		pr = w.env.weather
	}
	for _, r := range w.plants {
		heat := false
		for _, f := range w.fires {
			if f.Lit && math.Abs(f.X-r.X) < 4 && math.Abs(f.Z-r.Z) < 4 && math.Abs(f.Y-r.Y) < 2 {
				heat = true
				break
			}
		}
		covered := pr != "" && w.sim.Map.Covered(r.X, r.Z, r.Y)
		r.Grow(air, heat, pr, covered, gh)
		if q := r.q(); q != r.sent {
			r.sent = q
			w.sim.Events = append(w.sim.Events, plantEvent(r.Plant, r.Stage))
		}
	}
}
