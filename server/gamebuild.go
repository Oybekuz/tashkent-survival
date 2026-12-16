package main

// Build mode over the network (Project Zomboid style; the rules are in game/build.go). Every action is a timed one: the
// browser shows the progress bar and announces the start; the finish is accepted only if it comes late enough, with the
// tools, materials and skill in the server's inventory, in reach, on the grid, supported and not in anybody's way.
//
// Client -> server:
//   {t:"build", op:"start", what}                 an action begins ("place:<kind>", "dismantle:<id>", "knock:<pid>")
//   {t:"build", op:"place", k, g, i, j, a, y}     put a piece of kind k on grid g ("" world grid, else "<tile>/<building id>"):
//                                                 walls on edge (i, j, axis a), floors on cell (i, j), stairs foot cell (i, j)
//                                                 going up in direction a; y = the floor level it stands on
//   {t:"build", op:"dismantle", id}               take a built piece apart (hammer or crowbar): part of the materials back
//   {t:"build", op:"door", id, open}              open / close a built door
//   {t:"build", op:"knock", tile, pid}            take a piece of the city down (game/demolish.go): a wall piece "bid:wK:i:j:axis"
//                                                 (with its door / window), a floor cell "bid:fK:i:j", a stair flight "bid:sK:i:j",
//                                                 the roof "bid:roof" (sledgehammer; roof also crowbar), furniture "bid:name@x,y,z"
//                                                 (hammer, crowbar or sledgehammer; containers must be empty): bricks / planks
//   {t:"build", op:"repair", id}  or  {t:"build", op:"repair", tile, kind:"door"|"win", i}   a plank + 2 nails (hammer):
//                                                 hp back into a built piece, a city door, or the planks over a door / window
//   {t:"build", op:"unbar", id}                   one plank off a built plank barricade (hammer or crowbar); the last one removes it
// Server -> client:
//   {t:"bres", op, ok, why, id}                   the answer to place / dismantle / knock (why: the reason it was refused)
//   events (in {t:"ev"} to every player within 400 m): {t:"bp", tile, s: id, b: piece} built or changed,
//   {t:"bx", tile, s: id} gone (dismantled or battered down), {t:"bk", tile, s: pid} a city wall piece knocked down
//   gtiles states carry "b": {id: piece} (and "p": {pid: 0} for knocked-down city pieces)

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"strconv"
	"strings"
	"time"

	"tashkent/server/game"
)

type buildAct struct {
	what string
	at   time.Time
}

var buildActs = map[int64]buildAct{} // per player: the timed action going on (world goroutine only)

// testGive: GAME_TEST_GIVE=1 lets the protocol test hand itself materials ({t:"build", op:"give", id, q}). Never set it live.
var testGive = os.Getenv("GAME_TEST_GIVE") == "1"

func (w *World) buildRes(c *client, op string, ok bool, why string, id string) {
	m := msg{"t": "bres", "op": op, "ok": ok}
	if why != "" {
		m["why"] = why
	}
	if id != "" {
		m["id"] = id
	}
	w.send(c, m)
}

// timed: the action `what` was started long enough ago (dur seconds, a little slack for the network).
func timed(c *client, what string, dur float64) bool {
	a, ok := buildActs[c.id]
	if !ok || a.what != what || time.Since(a.at).Seconds() < dur-0.6 {
		return false
	}
	delete(buildActs, c.id)
	return true
}

func hasTool(ch *game.Char, t string) bool { return ch.Has(t) }

func (w *World) buildMsg(c *client, m msg) {
	g := c.g
	ch, p := g.ch, g.p
	if ch == nil || ch.Dead || p.Dead || g.fresh || w.sim == nil {
		return
	}
	op := str(m, "op")
	switch op {
	case "start":
		buildActs[c.id] = buildAct{str(m, "what"), time.Now()}
	case "give":
		if testGive {
			if id := str(m, "id"); game.Items[id] != nil {
				ch.Add(game.MakeItem(id, intv(m, "q", 1), w.clock.Day))
				w.charAfter(c)
			}
		}
	case "place":
		w.buildPlace(c, m)
	case "dismantle":
		w.buildDismantle(c, m)
	case "door":
		id := str(m, "id")
		rt := w.sim.Map.FindBuilt(id, p.X, p.Z)
		if rt == nil {
			return
		}
		mx, mz := rt.P.Mid()
		open := boolv(m, "open")
		if open && rt.P.Lock != 0 && boolv(m, "unlock") && near(p, mx, rt.P.Y, mz, 3.2) { // unbolted on the way (its side, or the key)
			w.sim.LockBuilt(rt, false, rt.P.SideOf(p.X, p.Z), rt.P.By == c.id)
		}
		if !near(p, mx, rt.P.Y, mz, 3.2) || !w.sim.SetBuiltDoor(rt, open) {
			w.sim.Events = append(w.sim.Events, game.Event{T: "bp", X: mx, Y: rt.P.Y, Z: mz, Tile: rt.Tile.Key, S: rt.ID, B: rt.P}) // undo what the browser showed
			return
		}
		w.sim.Noise(mx, mz, 6, "door", rt.P.Y)
	case "lock":
		w.buildLock(c, m)
	case "bar":
		w.buildBar(c, m)
	case "win":
		w.buildWin(c, m)
	case "pry":
		w.buildPry(c, m)
	case "knock":
		w.buildKnock(c, m)
	case "repair":
		w.buildRepair(c, m)
	case "unbar":
		w.buildUnbar(c, m)
	case "unhinge":
		w.doorUnhinge(c, m)
	case "hang":
		w.doorHang(c, m)
	}
}

func (w *World) buildPlace(c *client, m msg) {
	ch, p := c.g.ch, c.g.p
	k := str(m, "k")
	d := game.PieceDefs[k]
	if d == nil {
		return
	}
	refuse := func(why string) { w.buildRes(c, "place", false, why, ""); delete(buildActs, c.id) }
	// skill, tools, materials (a piece on a frame already has the frame's)
	if ch.Lv("carpentry") < d.Skill {
		refuse(fmt.Sprintf("You need carpentry level %d.", d.Skill))
		return
	}
	for _, t := range d.Tools {
		if !hasTool(ch, t) {
			refuse("You need a " + game.Items[t].N + ".")
			return
		}
	}
	if ch.Count("plank") < float64(d.Planks) || ch.Count("nails") < float64(d.Nails) {
		refuse(fmt.Sprintf("You need %d planks and %d nails.", d.Planks, d.Nails))
		return
	}
	i, _ := num(m, "i")
	j, _ := num(m, "j")
	a, _ := num(m, "a")
	y, oky := num(m, "y")
	if !oky || math.Abs(i) > 4000 || math.Abs(j) > 4000 {
		return
	}
	b := &game.Built{K: k, G: str(m, "g"), I: int(i), J: int(j), A: int(a) & 3, Y: math.Round(y*100) / 100, HP: d.HP, By: c.id}
	if k == "barrier" {
		b.N = d.Planks
	}
	if d.Wall && k != "gable" {
		b.A &= 1
	}
	if k == "gable" { // rows of slope under it (the client sees the roof it closes)
		b.H = max(0, min(3, intv(m, "h", 0)))
	}
	f, ok := w.sim.Map.Frame(b.G, p.X, p.Z)
	if !ok {
		refuse("Too far away.")
		return
	}
	f.Place(b)
	why, replace := w.sim.CheckPlace(b, p)
	if why != "" {
		refuse(why)
		return
	}
	if !timed(c, "place:"+k, game.BuildTime(k, ch.Lv("carpentry"))) {
		refuse("You stopped working.")
		return
	}
	ch.Consume("plank", float64(d.Planks))
	ch.Consume("nails", float64(d.Nails))
	ch.AddXP("carpentry", d.XP)
	game.NextUID++
	id := fmt.Sprintf("pb%d", game.NextUID)
	w.sim.AddBuilt(id, b, replace)
	mx, mz := b.Mid()
	w.sim.Noise(mx, mz, 20, "work", b.Y)
	w.buildRes(c, "place", true, "", id)
	w.charAfter(c)
}

// what taking a piece apart gives back: half the planks (its frame's too), a few nails
func dismantleReturns(k string) (planks, nails int) {
	d := game.PieceDefs[k]
	pl, na := d.Planks, d.Nails
	if d.OnFrame {
		pl += game.PieceDefs["frame"].Planks
		na += game.PieceDefs["frame"].Nails
	}
	return (pl + 1) / 2, na / 3
}

func (w *World) buildDismantle(c *client, m msg) {
	ch, p := c.g.ch, c.g.p
	id := str(m, "id")
	rt := w.sim.Map.FindBuilt(id, p.X, p.Z)
	if rt == nil {
		w.buildRes(c, "dismantle", false, "It is not there any more.", id)
		return
	}
	mx, mz := rt.P.Mid()
	if math.Hypot(mx-p.X, mz-p.Z) > 3.6 || math.Abs(rt.P.Y-p.Y) > 3.3 {
		w.buildRes(c, "dismantle", false, "Too far away.", id)
		return
	}
	if !ch.Has("hammer") && !ch.Has("crowbar") {
		w.buildRes(c, "dismantle", false, "You need a hammer or a crowbar.", id)
		return
	}
	if !timed(c, "dismantle:"+id, game.DismantleTime(ch.Lv("carpentry"))) {
		w.buildRes(c, "dismantle", false, "You stopped working.", id)
		return
	}
	pl, na := dismantleReturns(rt.P.K)
	pl += rt.P.Bars // the planks across a door / window
	w.sim.RemoveBuilt(rt, false)
	if pl > 0 {
		ch.Add(game.MakeItem("plank", pl, w.clock.Day))
	}
	if na > 0 {
		ch.Add(game.MakeItem("nails", na, w.clock.Day))
	}
	ch.AddXP("carpentry", 4)
	w.sim.Noise(mx, mz, 16, "work", rt.P.Y)
	w.buildRes(c, "dismantle", true, "", id)
	w.charAfter(c)
}

func hasAny(ch *game.Char, tools []string) bool {
	for _, t := range tools {
		if ch.Has(t) {
			return true
		}
	}
	return false
}

// buildKnock takes a piece of the city down (demolish.go): wall pieces (with their door / window), floor cells, stair flights,
// roofs, furniture.
func (w *World) buildKnock(c *client, m msg) {
	ch, p := c.g.ch, c.g.p
	id := str(m, "pid")
	t := w.tileOf(m)
	kind := game.DemoKind(id)
	refuse := func(why string) { w.buildRes(c, "knock", false, why, id) }
	if t == nil || kind == "" {
		refuse("There is no wall there.")
		return
	}
	d := game.DemoDefs[kind]
	if !hasAny(ch, d.Tools) {
		names := []string{}
		for _, tl := range d.Tools {
			names = append(names, strings.ToLower(game.Items[tl].N))
		}
		refuse("You need a " + strings.Join(names, " or a ") + ".")
		return
	}
	if why := w.sim.CheckDemolish(t, id, p); why != "" {
		refuse(why)
		return
	}
	if kind == "furn" { // a container must be empty (its contents are rolled now if nobody looked yet)
		for _, ct := range t.Furn {
			if ct.ID == id {
				var items []json.RawMessage
				_ = json.Unmarshal(w.containerItems(t, ct), &items)
				if len(items) > 0 {
					refuse("Empty it first.")
					return
				}
			}
		}
	}
	dur := game.DemoTime(kind, ch.Lv("strength"))
	if kind == "wall" {
		dur *= game.WallKnockK(t.Pieces(id))
	}
	if !timed(c, "knock:"+id, dur) {
		refuse("You stopped working.")
		return
	}
	x, y, z, _ := t.DemoPos(id)
	hadDoor, hadWin := false, false
	if kind == "wall" {
		key := strings.Replace(id, ":w", ":", 1)
		for _, dd := range t.Doors {
			if (dd.ID == key || dd.ID == key+"b") && !dd.Broken {
				hadDoor = true
			}
		}
		for _, wi := range t.Wins {
			if wi.ID == key && wi.Seg.Block != 0 {
				hadWin = true
			}
		}
	}
	w.sim.Demolish(t, id, x, y, z)
	pl := d.Planks
	if hadDoor {
		pl += 2 // the door comes apart
	}
	if hadWin {
		pl++
	}
	if d.Bricks > 0 {
		ch.Add(game.MakeItem("brick", d.Bricks, w.clock.Day))
	}
	if pl > 0 {
		ch.Add(game.MakeItem("plank", pl, w.clock.Day))
	}
	if d.Nails > 0 {
		ch.Add(game.MakeItem("nails", d.Nails, w.clock.Day))
	}
	if kind == "furn" {
		ch.AddXP("carpentry", 5)
	} else {
		ch.AddXP("strength", 8)
	}
	if wp := ch.Weapon(); wp != nil && wp.ID == "sledgehammer" {
		ch.WearWeapon(2, crng)
	}
	w.buildRes(c, "knock", true, "", id)
	w.charAfter(c)
}

func RepairTime(carp int) float64 { return 4 * (1 - float64(carp)*0.05) }

// buildRepair: a plank and two nails (hammer) put hp back into a built piece, a city door, or a barricade.
func (w *World) buildRepair(c *client, m msg) {
	ch, p := c.g.ch, c.g.p
	id := str(m, "id")
	key := id
	if id == "" {
		key = str(m, "tile") + "/" + str(m, "kind") + "/" + strconv.Itoa(intv(m, "i", -1))
	}
	refuse := func(why string) { w.buildRes(c, "repair", false, why, key) }
	if !ch.Has("hammer") {
		refuse("You need a hammer.")
		return
	}
	if ch.Count("plank") < 1 || ch.Count("nails") < 2 {
		refuse("You need a plank and 2 nails.")
		return
	}
	var do func() bool
	if id != "" {
		rt := w.sim.Map.FindBuilt(id, p.X, p.Z)
		if rt == nil {
			refuse("It is not there any more.")
			return
		}
		mx, mz := rt.P.Mid()
		if math.Hypot(mx-p.X, mz-p.Z) > 3.6 || math.Abs(rt.P.Y-p.Y) > 3.3 {
			refuse("Too far away.")
			return
		}
		if rt.P.HP >= game.PieceDefs[rt.P.K].HP && !game.BarsWorn(rt) {
			refuse("It is in good repair.")
			return
		}
		do = func() bool { return w.sim.RepairBuiltBars(rt) || w.sim.RepairBuilt(rt) }
	} else {
		t := w.tileOf(m)
		i := intv(m, "i", -1)
		switch {
		case t != nil && str(m, "kind") == "door" && i >= 0 && i < len(t.Doors):
			d := t.Doors[i]
			if !near(p, d.CX, d.Y, d.CZ, 3.2) {
				refuse("Too far away.")
				return
			}
			if d.Broken {
				refuse("It is broken beyond repair.")
				return
			}
			do = func() bool { return w.sim.RepairDoor(d) }
		case t != nil && str(m, "kind") == "win" && i >= 0 && i < len(t.Wins):
			wi := t.Wins[i]
			if !near(p, wi.X, wi.Y0, wi.Z, 3.2) {
				refuse("Too far away.")
				return
			}
			do = func() bool { return w.sim.RepairWinBars(wi) }
		default:
			refuse("There is nothing to repair.")
			return
		}
	}
	if !timed(c, "repair:"+key, RepairTime(ch.Lv("carpentry"))) {
		refuse("You stopped working.")
		return
	}
	if !do() {
		refuse("It is in good repair.")
		return
	}
	ch.Consume("plank", 1)
	ch.Consume("nails", 2)
	ch.AddXP("carpentry", 6)
	w.sim.Noise(p.X, p.Z, 18, "work", p.Y)
	w.buildRes(c, "repair", true, "", key)
	w.charAfter(c)
}

func UnbarTime() float64 { return 2.2 }

// buildUnbar takes one plank off a built plank barricade (hammer or crowbar): the plank comes back.
func (w *World) buildUnbar(c *client, m msg) {
	ch, p := c.g.ch, c.g.p
	id := str(m, "id")
	refuse := func(why string) { w.buildRes(c, "unbar", false, why, id) }
	rt := w.sim.Map.FindBuilt(id, p.X, p.Z)
	if rt == nil || (rt.P.K != "barrier" && !(rt.P.Opening() && rt.P.Bars > 0)) {
		refuse("There is no barricade there.")
		return
	}
	mx, mz := rt.P.Mid()
	if math.Hypot(mx-p.X, mz-p.Z) > 3.2 || math.Abs(rt.P.Y-p.Y) > 2 {
		refuse("Too far away.")
		return
	}
	if !ch.Has("hammer") && !ch.Has("crowbar") {
		refuse("You need a hammer or a crowbar.")
		return
	}
	if !timed(c, "unbar:"+id, UnbarTime()) {
		refuse("You stopped working.")
		return
	}
	if rt.P.K == "barrier" {
		w.sim.UnbarBuilt(rt)
	} else {
		w.sim.UnbarOpening(rt)
	}
	ch.Add(game.MakeItem("plank", 1, w.clock.Day))
	w.sim.Noise(mx, mz, 14, "work", rt.P.Y)
	w.buildRes(c, "unbar", true, "", id)
	w.charAfter(c)
}

// ---------------------------------------------------------------------------------------------------- doors off and on
// Owner (2026-11-25): smashed city doors cannot be repaired, so a player takes a door off its hinges somewhere else and hangs
// it in the broken doorway. The door item keeps its kind (wood / glazed / steel) and width; it fits a doorway of the same kind
// whose width is within 12 cm. A taken door leaves an open doorway behind (the door counts as broken there).

var doorItem = []string{"door_wood", "door_glass", "door_metal"}

func UnhingeTime() float64 { return 8 }
func HangTime() float64    { return 10 }

func (w *World) doorOf(c *client, m msg, op string) *game.Door {
	t := w.tileOf(m)
	i := intv(m, "i", -1)
	if t == nil || i < 0 || i >= len(t.Doors) {
		w.buildRes(c, op, false, "There is no door there.", "")
		return nil
	}
	d := t.Doors[i]
	if !near(c.g.p, d.CX, d.Y, d.CZ, 2.6) {
		w.buildRes(c, op, false, "Too far away.", "")
		return nil
	}
	return d
}

func (w *World) doorUnhinge(c *client, m msg) {
	ch := c.g.ch
	d := w.doorOf(c, m, "unhinge")
	if d == nil {
		return
	}
	key := d.Tile.Key + "/door/" + strconv.Itoa(d.Idx)
	refuse := func(why string) { w.buildRes(c, "unhinge", false, why, key) }
	switch {
	case d.Broken:
		refuse("There is no door left on it.")
		return
	case d.Kind < 0 || d.Kind >= len(doorItem):
		refuse("This one does not come off.")
		return
	case d.Bars > 0:
		refuse("Take the planks off first.")
		return
	case d.Locked && !d.Open:
		refuse("It is locked.")
		return
	case !hasAny(ch, []string{"screwdriver", "hammer", "crowbar"}):
		refuse("You need a screwdriver, a hammer or a crowbar.")
		return
	}
	if !timed(c, "unhinge:"+key, UnhingeTime()) {
		refuse("You stopped working.")
		return
	}
	max := game.DoorMaxHP(d.Kind)
	it := game.MakeItem(doorItem[d.Kind], 1, w.clock.Day)
	cond := 100 * math.Max(0.2, math.Min(1, d.HP/max))
	it.C = &cond
	it.DW = math.Round(d.W*100) / 100
	it.Label = fmt.Sprintf("%.2f m wide", d.W)
	w.sim.TakeDoor(d)
	ch.Add(it)
	ch.AddXP("carpentry", 3)
	w.sim.Noise(d.CX, d.CZ, 12, "work", d.Y)
	w.buildRes(c, "unhinge", true, "", key)
	w.charAfter(c)
}

func (w *World) doorHang(c *client, m msg) {
	ch := c.g.ch
	d := w.doorOf(c, m, "hang")
	if d == nil {
		return
	}
	key := d.Tile.Key + "/door/" + strconv.Itoa(d.Idx)
	refuse := func(why string) { w.buildRes(c, "hang", false, why, key) }
	uid, _ := num(m, "uid")
	it := ch.Item(int64(uid))
	switch {
	case !d.Broken:
		refuse("There is a door here already.")
		return
	case !w.sim.Map.Doorway(d):
		refuse("There is no doorway left.")
		return
	case it == nil || !strings.HasPrefix(it.ID, "door_"):
		refuse("You need a door.")
		return
	case d.Kind < 0 || d.Kind >= len(doorItem) || it.ID != doorItem[d.Kind]:
		refuse("That door does not suit this doorway (" + strings.ToLower(game.Items[doorItem[clampKind(d.Kind)]].N) + " needed).")
		return
	case math.Abs(it.DW-d.W) > 0.12:
		refuse(fmt.Sprintf("The door is the wrong size (%.2f m; the doorway takes %.2f m).", it.DW, d.W))
		return
	case !hasAny(ch, []string{"hammer", "screwdriver"}):
		refuse("You need a hammer or a screwdriver.")
		return
	}
	if !timed(c, "hang:"+key, HangTime()) {
		refuse("You stopped working.")
		return
	}
	cond := 1.0
	if it.C != nil {
		cond = math.Max(0.2, math.Min(1, *it.C/100))
	}
	ch.Remove(it, 1)
	w.sim.HangDoor(d, game.DoorMaxHP(d.Kind)*cond)
	ch.AddXP("carpentry", 8)
	w.sim.Noise(d.CX, d.CZ, 16, "work", d.Y)
	w.buildRes(c, "hang", true, "", key)
	w.charAfter(c)
}

func clampKind(k int) int {
	if k < 0 || k >= len(doorItem) {
		return 0
	}
	return k
}

// ---------------------------------------------------------------------------------------------------- built doors and windows
// (game/builtopen.go) planks across them, bolts, windows that open; prying locked doors (built and city ones).

func (w *World) builtNear(c *client, m msg, op string, r float64) *game.BuiltRT {
	p := c.g.p
	id := str(m, "id")
	rt := w.sim.Map.FindBuilt(id, p.X, p.Z)
	if rt == nil {
		w.buildRes(c, op, false, "It is not there any more.", id)
		return nil
	}
	mx, mz := rt.P.Mid()
	if !near(p, mx, rt.P.Y, mz, r) {
		w.buildRes(c, op, false, "Too far away.", id)
		return nil
	}
	return rt
}

func BarTime(carp int) float64 { return math.Max(1.6, 3.4-float64(carp)*0.2) }

// buildBar: one plank (hammer, 2 nails) across a built door or window, from the side the player stands on.
func (w *World) buildBar(c *client, m msg) {
	ch, p := c.g.ch, c.g.p
	rt := w.builtNear(c, m, "bar", 3.2)
	if rt == nil {
		return
	}
	refuse := func(why string) { w.buildRes(c, "bar", false, why, rt.ID) }
	if why := game.CheckBarBuilt(rt); why != "" {
		refuse(why)
		return
	}
	if !ch.Has("hammer") || ch.Count("nails") < 2 || !ch.Has("plank") {
		refuse("You need a hammer, a plank and 2 nails.")
		return
	}
	if !timed(c, "bar:"+rt.ID, BarTime(ch.Lv("carpentry"))) {
		refuse("You stopped working.")
		return
	}
	ch.Consume("plank", 1)
	ch.Consume("nails", 2)
	ch.AddXP("carpentry", 18)
	w.sim.BarBuilt(rt, rt.P.SideOf(p.X, p.Z), ch.Lv("carpentry"))
	mx, mz := rt.P.Mid()
	w.sim.Noise(mx, mz, 20, "work", rt.P.Y)
	w.buildRes(c, "bar", true, "", rt.ID)
	w.charAfter(c)
}

// buildLock: {id, on} bolt / unbolt a built door (from the side the player stands on; the builder from either side), or
// {tile, i, on} lock / unlock a city door from the inside.
func (w *World) buildLock(c *client, m msg) {
	p := c.g.p
	on := boolv(m, "on")
	if str(m, "id") == "" {
		d := w.doorOf(c, m, "lock")
		if d == nil {
			return
		}
		key := d.Tile.Key + "/door/" + strconv.Itoa(d.Idx)
		if why := w.sim.LockDoor(d, on, (p.X-d.CX)*d.NX+(p.Z-d.CZ)*d.NZ > 0); why != "" {
			w.buildRes(c, "lock", false, why, key)
			w.send(c, msg{"t": "ev", "e": []game.Event{game.DoorEvent(d)}})
			return
		}
		w.buildRes(c, "lock", true, "", key)
		return
	}
	rt := w.builtNear(c, m, "lock", 3.2)
	if rt == nil {
		return
	}
	if why := w.sim.LockBuilt(rt, on, rt.P.SideOf(p.X, p.Z), rt.P.By == c.id); why != "" {
		w.buildRes(c, "lock", false, why, rt.ID)
		return
	}
	w.buildRes(c, "lock", true, "", rt.ID)
}

// buildWin: {id, state} open / close / smash / clear a built window.
func (w *World) buildWin(c *client, m msg) {
	rt := w.builtNear(c, m, "win", 3.2)
	if rt == nil {
		return
	}
	st := intv(m, "state", -1)
	if !game.BuiltWindowMove(rt, st) {
		w.buildRes(c, "win", false, "", rt.ID)
		mx, mz := rt.P.Mid()
		w.send(c, msg{"t": "ev", "e": []game.Event{{T: "bp", X: mx, Y: rt.P.Y, Z: mz, Tile: rt.Tile.Key, S: rt.ID, B: rt.P}}}) // the real state
		return
	}
	w.sim.SetBuiltWindow(rt, st)
	mx, mz := rt.P.Mid()
	switch st {
	case 0, 1:
		w.sim.Noise(mx, mz, 4, "door", rt.P.Y)
	case 3:
		w.sim.Noise(mx, mz, 10, "glass", rt.P.Y)
	}
	w.buildRes(c, "win", true, "", rt.ID)
}

// PryTime: forcing a locked door with a crowbar (stronger is quicker).
func PryTime(str int) float64 { return math.Max(2.2, 4.5-float64(str)*0.25) }

// buildPry: a locked door forced with a crowbar from outside: {tile, i} a city door, {id} a bolted built door. Takes time
// (the browser shows it), makes noise, and the lock gives.
func (w *World) buildPry(c *client, m msg) {
	ch := c.g.ch
	pry := false
	for _, it := range ch.Inv {
		if game.Items[it.ID].Pry != 0 {
			pry = true
		}
	}
	if str(m, "id") == "" {
		d := w.doorOf(c, m, "pry")
		if d == nil {
			return
		}
		key := d.Tile.Key + "/door/" + strconv.Itoa(d.Idx)
		refuse := func(why string) {
			w.buildRes(c, "pry", false, why, key)
			w.send(c, msg{"t": "ev", "e": []game.Event{game.DoorEvent(d)}})
		}
		switch {
		case !pry:
			refuse("You need a crowbar.")
			return
		case d.Broken || !d.Locked || d.Open:
			refuse("It is not locked.")
			return
		case d.Bars > 0 || !game.WicketFree(d):
			refuse("The planks hold it shut.")
			return
		}
		if !timed(c, "pry:"+key, PryTime(ch.Lv("strength"))) {
			refuse("You stopped working.")
			return
		}
		w.sim.ForceDoor(d)
		w.sim.Noise(d.CX, d.CZ, 14, "door", d.Y)
		ch.AddXP("strength", 6)
		w.buildRes(c, "pry", true, "", key)
		w.charAfter(c)
		return
	}
	rt := w.builtNear(c, m, "pry", 3.2)
	if rt == nil {
		return
	}
	refuse := func(why string) { w.buildRes(c, "pry", false, why, rt.ID) }
	switch {
	case !pry:
		refuse("You need a crowbar.")
		return
	case rt.P.K != "door" || rt.P.Lock == 0:
		refuse("It is not locked.")
		return
	case rt.P.Bars > 0:
		refuse("The planks hold it shut.")
		return
	}
	if !timed(c, "pry:"+rt.ID, PryTime(ch.Lv("strength"))) {
		refuse("You stopped working.")
		return
	}
	w.sim.ForceBuilt(rt)
	mx, mz := rt.P.Mid()
	w.sim.Noise(mx, mz, 14, "door", rt.P.Y)
	ch.AddXP("strength", 6)
	w.buildRes(c, "pry", true, "", rt.ID)
	w.charAfter(c)
}
