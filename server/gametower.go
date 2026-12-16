package main

import (
	"math"
	"time"

	"tashkent/server/game"
)

// Ladders and lifts of set pieces (the TV tower; tile data "links"). The server moves the player: the browser asks
// {t:"link", id, to?}; the server checks the player stands at one end of the ladder (a lift: at one of its stops, with power in
// the district), keeps them where they are for the time it takes (their moves are ignored meanwhile), then puts them at the
// other end and sends a fix. The browser shows the climb / ride from the answer {t:"linked", ok, id, dur, x, y, z, kind}.
// Zombies cannot follow up a ladder.

const (
	climbSpeed = 0.55 // metres a second up or down a ladder
	liftSpeed  = 4.0  // metres a second in a lift, plus the doors
)

type travel struct {
	until   time.Time
	x, y, z float64
}

// findLink: a ladder or lift by id in the tiles around (x, z)
func (w *World) findLink(id string, x, z float64) *game.Link {
	tx, tz := int(math.Floor(x/game.TileSize)), int(math.Floor(z/game.TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			if t := w.sim.Map.Tiles[game.TileKey(tx+dx, tz+dz)]; t != nil {
				for _, l := range t.Links {
					if l.ID == id {
						return l
					}
				}
			}
		}
	}
	return nil
}

func (w *World) linkMsg(c *client, m msg) {
	g, p := c.g, c.g.p
	if w.sim == nil || g.ch == nil || g.ch.Dead || p.Dead || g.inCar != "" || g.trav != nil {
		return
	}
	id := str(m, "id")
	refuse := func(why string) { w.send(c, msg{"t": "linked", "ok": false, "why": why, "id": id}) }
	l := w.findLink(id, p.X, p.Z)
	if l == nil || len(l.A) < 3 || len(l.B) < 3 {
		refuse("There is nothing to climb there.")
		return
	}
	at := func(q []float64, r float64) bool {
		return math.Hypot(p.X-q[0], p.Z-q[2]) <= r && math.Abs(p.Y-q[1]) < 1.2
	}
	var dest []float64
	var dur float64
	switch l.Type {
	case "ladder":
		switch {
		case at(l.A, 1.6):
			dest = l.B
		case at(l.B, 1.6):
			dest = l.A
		default:
			refuse("Too far from the ladder.")
			return
		}
		dur = math.Max(1.5, math.Abs(dest[1]-p.Y)/climbSpeed)
		if g.ch.Weight() > g.ch.Capacity() { // heavy loads slow the climb
			dur *= 1.5
		}
	case "lift":
		if math.Hypot(p.X-l.A[0], p.Z-l.A[2]) > 2.4 {
			refuse("Too far from the lift.")
			return
		}
		if l.Power && !w.powerAt(l.A[0], l.A[2]) {
			refuse("The lift has no power.")
			return
		}
		cur := -1
		for i, s := range l.Stops {
			if math.Abs(p.Y-s) < 1.2 {
				cur = i
			}
		}
		if cur < 0 {
			refuse("The lift does not stop here.")
			return
		}
		to, _ := num(m, "to")
		best := -1
		for i, s := range l.Stops {
			if i != cur && math.Abs(s-to) < 0.6 {
				best = i
			}
		}
		if best < 0 {
			refuse("The lift does not go there.")
			return
		}
		dest = []float64{l.A[0], l.Stops[best], l.A[2]}
		dur = 3 + math.Abs(l.Stops[best]-l.Stops[cur])/liftSpeed
		w.sim.Noise(l.A[0], l.A[2], 14, "lift", l.Stops[cur])
	default:
		refuse("There is nothing to climb there.")
		return
	}
	g.trav = &travel{until: time.Now().Add(time.Duration(dur * float64(time.Second))), x: dest[0], y: dest[1], z: dest[2]}
	w.send(c, msg{"t": "linked", "ok": true, "id": id, "kind": l.Type, "dur": math.Round(dur*100) / 100, "x": dest[0], "y": dest[1], "z": dest[2]})
}

// travelStep: a climb or ride that is over puts the player at its end.
func (w *World) travelStep(c *client) {
	g := c.g
	if g.trav == nil {
		return
	}
	if g.ch == nil || g.ch.Dead || g.p.Dead {
		g.trav = nil
		return
	}
	if time.Now().Before(g.trav.until) {
		return
	}
	t := g.trav
	g.trav = nil
	w.sim.Place(g.p, t.x, t.y, t.z)
	w.send(c, msg{"t": "fix", "x": t.x, "y": t.y, "z": t.z, "arrive": true})
}
