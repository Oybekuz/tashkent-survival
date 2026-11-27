package main

// Players hurting players, when the server's config allows it (players.pvp). The attacker's browser finds the hit (a swing
// that reaches, a shot whose line crosses the body) and proposes it; the server checks reach, the same floor, a clear line for
// a blow, and caps the damage by what the attacker holds (a gun: a shot fired just before), then wounds the victim's character
// (clothes stop some cuts and bullets) and tells both.
//
// Client -> server: {t:"phit", id: victim account, dmg, gun, head, legs}
// Server -> client: {t:"phit", by: name, dmg, zone, type}   (to the victim; the wound itself arrives as char / vit)

import (
	"math"
	"time"

	"tashkent/server/game"
)

func (w *World) pvpHit(c *client, m msg) {
	g, p := c.g, c.g.p
	if w.env == nil || !w.env.conf.Players.PvP || g.ch == nil || g.ch.Dead || p.Dead || g.hitT < 1 {
		return
	}
	g.hitT--
	vid, _ := num(m, "id")
	v := w.clients[int64(vid)]
	if v == nil || v == c || v.g == nil || v.g.ch == nil || v.g.ch.Dead || v.g.p.Dead || v.g.p.Ghost || v.g.fresh {
		return
	}
	vp := v.g.p
	gun := boolv(m, "gun")
	d := math.Hypot(vp.X-p.X, vp.Z-p.Z)
	reach := 3.2
	if gun {
		reach = 132
	}
	if d > reach || math.Abs(vp.Y-p.Y) > 2.4 || (!gun && d > 1 && !w.sim.Map.Col.LOS(p.X, p.Z, vp.X, vp.Z, p.Y+1.4)) {
		return
	}
	ch := g.ch
	var limit float64
	skill := ""
	if gun {
		wp := ch.Weapon()
		if wp == nil || game.Items[wp.ID].T != "gun" || g.shots < 1 || time.Since(g.shotAt) > 2*time.Second {
			return
		}
		g.shots--
		_, hi := game.Items[wp.ID].DmgRange()
		limit = hi * 3.2 * 1.05
	} else {
		limit, _, skill = ch.MeleeCap()
	}
	dmg, _ := num(m, "dmg")
	dmg = math.Max(0, math.Min(dmg, limit))
	zone := "torso"
	switch {
	case boolv(m, "head"):
		zone = "head"
	case boolv(m, "legs"):
		zone = "legs"
	case crng.Float64() < 0.3:
		zone = "arms"
	}
	vc := v.g.ch
	// players are tougher than the infected: a fight takes a few blows
	hp := dmg * 0.45
	typ := ""
	prot := vc.Protection(zone, false)
	switch {
	case gun && crng.Float64() > prot*0.6:
		typ = "deep"
	case skill == "blade" && crng.Float64() > prot:
		typ = "laceration"
	case skill == "axe" && crng.Float64() > prot*0.8:
		typ = "deep"
	}
	if typ == "" {
		hp *= 1 - prot*0.5
	}
	if typ != "" {
		vc.Injure(typ, zone, crng)
	}
	vc.Hurt(hp, "killed by "+c.name)
	v.g.vitT = 0
	w.send(v, msg{"t": "phit", "by": c.name, "dmg": math.Round(hp*10) / 10, "zone": zone, "type": typ, "gun": gun})
	if gun {
		ch.AddXP("aim", 1.2)
	} else if skill != "" {
		ch.AddXP(skill, 2)
	}
	w.sim.Events = append(w.sim.Events, game.Event{T: "phurt", ID: v.id, X: vp.X, Y: vp.Y, Z: vp.Z, V: hp})
	w.charAfter(v)
	w.charAfter(c)
}
