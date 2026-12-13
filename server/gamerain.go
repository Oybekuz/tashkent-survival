package main

// Rain barrels: a crafted barrel with a funnel, set down like a campfire kit. Rain fills it (and, more slowly, falling snow)
// while nothing is over it; the water is clean: bottles are filled from it, or a player drinks from it. Up to 60 litres.
//
// Client -> server: {t:"rainc", what:"place", uid, x, z} | {t:"rainc", what:"fill"|"drink"|"dismantle", id}
// Server -> client: event {t:"rainc", s: id, x, y, z, v: litres} (v -1: removed); welcome "rainc": [{id, x, y, z, l}]

import (
	"fmt"
	"math"

	"tashkent/server/game"
)

type rainc struct {
	ID   string  `json:"id"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	Z    float64 `json:"z"`
	L    float64 `json:"l"` // litres of water in it
	sent float64
}

const (
	raincCap  = 60.0
	raincRain = 3.0 // litres per game hour of rain (the funnel catches about a square metre)
	raincSnow = 1.0
)

func (w *World) loadRainc() {
	w.rainc = map[string]*rainc{}
	var l []*rainc
	w.st.getWorld("rainc", &l)
	for _, r := range l {
		r.sent = r.L
		w.rainc[r.ID] = r
	}
}

func (w *World) saveRainc() { _ = w.st.setWorld("rainc", w.raincList()) }

func (w *World) raincList() []*rainc {
	l := make([]*rainc, 0, len(w.rainc))
	for _, r := range w.rainc {
		l = append(l, r)
	}
	return l
}

func raincEvent(r *rainc, v float64) game.Event {
	return game.Event{T: "rainc", S: r.ID, X: r.X, Y: r.Y, Z: r.Z, V: v}
}

func (w *World) raincMsg(c *client, m msg) {
	g, p := c.g, c.g.p
	ch := g.ch
	if ch == nil || ch.Dead || w.sim == nil {
		return
	}
	if str(m, "what") == "place" {
		x, _ := num(m, "x")
		z, _ := num(m, "z")
		kit := ch.Item(uidv(m, "uid"))
		if kit == nil || kit.ID != "raincollector" || math.Hypot(x-p.X, z-p.Z) > 2.5 || len(w.rainc) > 5000 {
			ch.Changed = true
		} else if !w.sim.Map.Col.Free(x, z, 0.45, p.Y+0.5) {
			ch.Notes = append(ch.Notes, game.Note{Text: "No room for the barrel here.", Cls: "warn"})
			ch.Changed = true
		} else {
			ch.Remove(kit, 1)
			fireN++
			r := &rainc{ID: fmt.Sprintf("r%d_%d", c.id, int64(w.now()*1e6)+fireN), X: x, Y: p.Y, Z: z}
			w.rainc[r.ID] = r
			w.sim.Events = append(w.sim.Events, raincEvent(r, 0))
		}
		w.charAfter(c)
		return
	}
	r := w.rainc[str(m, "id")]
	if r == nil || !near(p, r.X, r.Y, r.Z, 3) {
		if r != nil {
			w.send(c, msg{"t": "ev", "e": []game.Event{raincEvent(r, r.L)}})
		}
		return
	}
	switch str(m, "what") {
	case "fill":
		used := ch.FillClean(r.L)
		r.L = math.Max(0, r.L-used)
	case "drink":
		if r.L < 0.5 {
			ch.Notes = append(ch.Notes, game.Note{Text: "The barrel is empty.", Cls: "warn"})
			break
		}
		ch.Thirst = math.Max(0, ch.Thirst-45)
		r.L = math.Max(0, r.L-0.5)
	case "dismantle":
		delete(w.rainc, r.ID)
		ch.Add(game.MakeItem("raincollector", 1, w.clock.Day))
		w.sim.Events = append(w.sim.Events, raincEvent(r, -1))
		w.charAfter(c)
		return
	}
	r.sent = r.L
	w.sim.Events = append(w.sim.Events, raincEvent(r, r.L))
	w.charAfter(c)
}

// raincStep: rain and snow fill the barrels in the open (called every tick; the roof test only every few seconds).
func (w *World) raincStep(dt float64) {
	if w.sim == nil || w.env == nil || (w.env.weather != "rain" && w.env.weather != "snow") || len(w.rainc) == 0 {
		return
	}
	k := raincRain
	if w.env.weather == "snow" {
		k = raincSnow
	}
	hrs := dt * w.rate
	for _, r := range w.rainc {
		if r.L >= raincCap || w.sim.Map.Covered(r.X, r.Z, r.Y) {
			continue
		}
		r.L = math.Min(raincCap, r.L+hrs*k)
		if r.L-r.sent >= 0.5 || r.L >= raincCap {
			r.sent = r.L
			w.sim.Events = append(w.sim.Events, raincEvent(r, math.Round(r.L*10)/10))
		}
	}
}
