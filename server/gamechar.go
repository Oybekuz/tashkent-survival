package main

// The character on the server (game.Char): stored per account, ticked with the world clock, changed only by actions the
// server checks. Containers (furniture, bodies, ground piles) are moved item by item so nothing is made from nothing.
//
// Client -> server:
//   {t:"take", uid, q}  {t:"put", uid, q}  {t:"takeall"}  {t:"contclose"}       with the open container
//   {t:"drop", uid, q, x, z}            onto the ground (the nearest pile, or a new one; it is then the open container)
//   {t:"use", uid}  {t:"equip", uid}  {t:"wear", uid}  {t:"unload", uid}  {t:"reload"}  {t:"fire"}
//   {t:"treat", j, what}  {t:"craft", id, heat}  {t:"fill", what}  {t:"spend", id, n}  {t:"sleep", on, q}
//   {t:"hurt", amt, cause, inj, zone}   harm the browser saw happen to me (falls, glass, crashes)
//   {t:"xp", skill, amt}                mechanics only, rate limited
//   {t:"carkey", car, label}            a taxi driver's key to the car parked outside (once per character)
// Server -> client:
//   {t:"char", c}        the whole character (after inventory / skill changes, on join and spawn)
//   {t:"vit", ...}       health and needs, once a second
//   {t:"note", text, cls, do}   {t:"die", cause}
//   {t:"cont", tile, id, items, upd}    contents of the open container (upd: after a take / put)

import (
	"database/sql"
	"encoding/json"
	"math"
	"math/rand"
	"regexp"
	"strconv"
	"strings"
	"time"

	"tashkent/server/game"
)

func (s *store) loadChar(uid int64) *game.Char {
	var raw string
	if err := s.db.QueryRow(`SELECT data FROM game_players WHERE user_id=?`, uid).Scan(&raw); err != nil {
		return nil
	}
	return game.LoadChar([]byte(raw))
}

func (s *store) saveChar(uid int64, ch *game.Char) {
	if ch == nil {
		_, _ = s.db.Exec(`DELETE FROM game_players WHERE user_id=?`, uid)
		return
	}
	b, _ := json.Marshal(ch)
	_, _ = s.db.Exec(`INSERT INTO game_players(user_id, data, updated) VALUES(?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated=excluded.updated`, uid, string(b), time.Now().Unix())
}

var _ = sql.ErrNoRows

var crng = rand.New(rand.NewSource(time.Now().UnixNano()))

func (w *World) sendChar(c *client) {
	if c.g == nil || c.g.ch == nil {
		return
	}
	c.g.ch.Changed = false
	w.send(c, msg{"t": "char", "c": c.g.ch})
}

func (w *World) sendVit(c *client) {
	ch := c.g.ch
	w.send(c, msg{"t": "vit", "hp": r2(ch.HP), "hunger": r2(ch.Hunger), "thirst": r2(ch.Thirst), "fatigue": r2(ch.Fatigue), "sick": r2(ch.Sick),
		"drunk": r2(ch.Drunk), "painkill": r2(ch.Painkill), "infected": ch.Infected, "infT": ch.InfT, "infLen": ch.InfLen, "inj": ch.Inj, "flashBat": r2(ch.FlashBat),
		"body": r2(ch.Body), "wet": r2(ch.Wet), "felt": r2(ch.Felt)})
}

// after anything that may change the character: notes, death, the new inventory
func (w *World) charAfter(c *client) {
	g := c.g
	ch := g.ch
	if ch == nil {
		return
	}
	for _, n := range ch.Notes {
		w.send(c, msg{"t": "note", "text": n.Text, "cls": n.Cls, "do": n.Do})
	}
	ch.Notes = nil
	if ch.Changed {
		w.sendChar(c)
	}
	if ch.Dead && !g.p.Dead {
		g.p.Dead = true
		w.closeContainer(c)
		w.leaveCar(c) // a body does not keep a seat (or the wheel)
		if w.sim != nil {
			w.playerBody(c, ch) // what it carried stays on the body
		}
		w.send(c, msg{"t": "die", "cause": ch.Cause})
		w.st.saveChar(c.id, ch)
	}
}

// tickChars: needs, wounds and infection of every player in the world (each sim step), zombie hits on them.
func (w *World) tickChars(c *client, dt float64) {
	g, p := c.g, c.g.p
	ch := g.ch
	if ch == nil || ch.Dead {
		p.Hits = nil
		return
	}
	for _, e := range p.Hits {
		crowd := 0
		for _, z := range w.sim.Zombies {
			if !z.Dead && math.Hypot(z.X-p.X, z.Z-p.Z) < 1.6 {
				crowd++
			}
		}
		if e.S == "car" && w.carHitByZombie(c) { // the car took it (glass, bodywork)
			w.send(c, msg{"t": "zhit", "id": e.ID, "s": "car", "type": "", "zone": "", "stopped": true})
			continue
		}
		typ, zone, stopped := ch.ZombieHit(e.S == "behind", crowd, crng)
		w.send(c, msg{"t": "zhit", "id": e.ID, "s": e.S, "type": typ, "zone": zone, "stopped": stopped})
		g.vitT = 0
	}
	p.Hits = nil
	if p.Crush > 0 { // something fell on me (support.go)
		dmg := p.Crush
		p.Crush = 0
		if crng.Float64() < 0.35 {
			ch.Injure("deep", []string{"head", "torso", "arms", "legs"}[crng.Intn(4)], crng)
		}
		ch.Hurt(dmg, "crushed when the building came down")
		w.send(c, msg{"t": "crush", "dmg": math.Round(dmg)})
		g.vitT = 0
	}
	if g.keyFor != "" { // a starting car key waiting for its tile
		if g.keyT -= dt; g.keyT <= 0 || ch.CarKey {
			g.keyFor = ""
		} else if w.car(g.keyFor) != nil {
			id := g.keyFor
			g.keyFor = ""
			w.charMsg(c, msg{"t": "carkey", "car": id})
		}
	}
	if !p.Ghost {
		ch.Tick(dt*w.rate, p.Speed > 4.4 && !p.InCar, g.light, crng)
		if g.heatT -= dt; g.heatT <= 0 {
			g.heatT, g.heatOn = 1, w.heatNear(p) != ""
		}
		pr := ""
		if w.env != nil && (w.env.weather == "rain" || w.env.weather == "snow") {
			pr = w.env.weather
		}
		air := w.OutsideTemp()
		if car := w.cars[g.inCar]; p.InCar && car != nil {
			air = w.cabin(car)
		}
		ch.Heat(dt*w.rate, game.HeatEnv{Air: air, Precip: pr, Shelter: p.Indoor != nil, Car: p.InCar, Heat: g.heatOn,
			Sprint: p.Speed > 4.4 && !p.InCar, Moving: p.Speed > 0.5 && !p.InCar})
	}
	if g.vitT -= dt; g.vitT <= 0 {
		g.vitT = 1
		w.sendVit(c)
	}
	if len(ch.Notes) > 0 || ch.Changed || ch.Dead {
		if ch.Dead {
			w.sendVit(c)
		}
		w.charAfter(c)
	}
}

// ------------------------------------------------------------------ containers

type contRef struct {
	key     string
	tile    *game.Tile
	id      string
	ct      *game.Container // furniture
	zid     int64           // a body
	pile    string          // a ground pile
	pb      string          // a dead player's body
	car     string          // a car's boot or glovebox: kept in the state of the tile the car first stood on
	withKey bool            // a glovebox rolled with the car's key in it
}

var carRe = regexp.MustCompile(`^car:((-?\d{1,3}_-?\d{1,3}):c-?\d{1,7}_-?\d{1,7}(?:s\d{1,2})?):(trunk|glove|seat)$`)
var carIDRe = regexp.MustCompile(`^-?\d{1,3}_-?\d{1,3}:c-?\d{1,7}_-?\d{1,7}(?:s\d{1,2})?$`)

func atoi(s string) (int, error) { return strconv.Atoi(s) }

func (w *World) findCont(g *gstate, tileKey, id string) *contRef {
	p := g.p
	if mm := carRe.FindStringSubmatch(id); mm != nil {
		// cars still move in the browser only, so where the car is now cannot be checked yet; the car must exist on the map,
		// and its locks decide: the boot when unlocked (an open bed always; from the seats in a van), the glovebox and the seats
		// from inside or with the doors unlocked
		carID, tk, which := mm[1], mm[2], mm[3]
		if t := w.sim.Map.Tiles[tk]; t != nil {
			found := false
			for i := 0; i+1 < len(t.Cars); i += 4 {
				if i+3 < len(t.Cars) && carID == game.CarID(tk, t.Cars[i], t.Cars[i+1], t.Cars[i+3]) {
					found = true
				}
			}
			if !found {
				return nil
			}
		}
		cs, roll := w.sim.Car(tk, carID)
		inside := g.inCar == carID
		if lc := w.car(carID); lc == nil || (!inside && math.Hypot(p.X-lc.X, p.Z-lc.Z) > lc.T.L/2+3.2) {
			return nil // where the car is now
		}
		switch {
		case roll.Wreck && which != "trunk":
			return nil
		case which == "trunk" && !roll.Wreck && roll.Type.Open == 0 && cs.T == 1 && !(inside && roll.Type.Cabin != 0):
			return nil
		case which != "trunk" && !inside && cs.L == 1:
			return nil
		}
		return &contRef{key: "/" + id, id: id, car: tk, withKey: which == "glove" && roll.Key == 2}
	}
	if strings.HasPrefix(id, "pb:") {
		b := w.bodies[id[3:]]
		if b == nil || !near(p, b.X, b.Y, b.Z, 3) {
			return nil
		}
		return &contRef{key: "/" + id, id: id, pb: b.ID}
	}
	if strings.HasPrefix(id, "z:") {
		zid, _ := strconv.ParseInt(id[2:], 10, 64)
		z := w.zombie(zid)
		if z == nil || !z.Dead || !near(p, z.X, z.Y, z.Z, 3) {
			return nil
		}
		return &contRef{key: "/" + id, id: id, zid: zid}
	}
	t := w.sim.Map.Tiles[tileKey]
	if t == nil {
		return nil
	}
	if strings.HasPrefix(id, "g:") {
		pl := w.sim.State(t.Key).G[id]
		if pl == nil || !near(p, pl.X, pl.Y, pl.Z, 2.6) {
			return nil
		}
		return &contRef{key: t.Key + "/" + id, tile: t, id: id, pile: id}
	}
	for _, f := range t.Furn {
		if f.ID == id {
			if !near(p, f.X, f.Y, f.Z, 3.5) {
				return nil
			}
			return &contRef{key: t.Key + "/" + id, tile: t, id: id, ct: f}
		}
	}
	return nil
}

func (w *World) contGet(r *contRef) []*game.Item {
	switch {
	case r.pb != "":
		if b := w.bodies[r.pb]; b != nil {
			return b.Items
		}
		return []*game.Item{}
	case r.zid != 0:
		if l, ok := w.corpseLoot[r.zid]; ok {
			return l
		}
		z := w.zombie(r.zid)
		typ := "corpse"
		if z != nil && z.Police {
			typ = "corpse_police"
		}
		seed := uint32(0)
		if z != nil {
			seed = uint32(z.Seed)
		}
		l := game.RollLoot(typ, 0, seed, w.clock.Day, game.LootOpts{})
		if z != nil {
			l = append(l, game.VariantDrops(z.Var, uint32(z.Look), w.clock.Day, game.VariantSex(z.Seed, z.Var))...) // the clothes it still has on (rolled as the browsers drew them)
		}
		if l == nil {
			l = []*game.Item{}
		}
		w.corpseLoot[r.zid] = l
		return l
	case r.pile != "":
		if pl := w.sim.State(r.tile.Key).G[r.pile]; pl != nil {
			return pl.Items
		}
		return []*game.Item{}
	case r.car != "":
		st := w.sim.State(r.car)
		var l []*game.Item
		if raw, ok := st.C[r.id]; ok {
			_ = json.Unmarshal(raw, &l)
		} else {
			typ := "glovebox"
			if strings.HasSuffix(r.id, ":trunk") {
				typ = "trunk"
			}
			if strings.HasSuffix(r.id, ":seat") {
				l = []*game.Item{} // seats start empty
			} else {
				kind := 0 // a service vehicle's boot and glovebox roll as its service's ('trunk@5': police / National Guard gear, ...)
				if cid := strings.TrimPrefix(r.id, "car:"); strings.LastIndexByte(cid, ':') > 0 {
					kind = game.RollCar(cid[:strings.LastIndexByte(cid, ':')]).Type.Lk
				}
				l = game.RollLoot(typ, kind, hashStr(r.id), w.clock.Day, game.LootOpts{})
			}
			if r.withKey && typ == "glovebox" {
				if k := game.MakeItem("carkey", 1, 0); k != nil {
					k.Car = strings.TrimSuffix(strings.TrimPrefix(r.id, "car:"), ":glove")
					k.Label = game.RollCar(k.Car).Type.N
					l = append(l, k)
				}
			}
			w.contPut(r, l)
		}
		if l == nil {
			l = []*game.Item{}
		}
		return l
	default:
		var l []*game.Item
		_ = json.Unmarshal(w.containerItems(r.tile, r.ct), &l)
		if l == nil {
			l = []*game.Item{}
		}
		return l
	}
}

func (w *World) contPut(r *contRef, l []*game.Item) {
	switch {
	case r.pb != "":
		if b := w.bodies[r.pb]; b != nil {
			b.Items = l
			w.sim.Events = append(w.sim.Events, b.event(float64(len(l))))
		}
	case r.zid != 0:
		w.corpseLoot[r.zid] = l
	case r.car != "":
		st := w.sim.State(r.car)
		if st.C == nil {
			st.C = map[string]json.RawMessage{}
		}
		b, _ := json.Marshal(l)
		st.C[r.id] = b
		w.sim.Dirty[r.car] = true
	case r.pile != "":
		st := w.sim.State(r.tile.Key)
		pl := st.G[r.pile]
		if pl == nil {
			return
		}
		pl.Items = l
		if len(l) == 0 {
			delete(st.G, r.pile)
		}
		w.sim.Dirty[r.tile.Key] = true
		w.sim.Events = append(w.sim.Events, game.Event{T: "pile", Tile: r.tile.Key, S: r.pile, X: pl.X, Y: pl.Y, Z: pl.Z, V: float64(len(l))})
	default:
		st := w.sim.State(r.tile.Key)
		if st.C == nil {
			st.C = map[string]json.RawMessage{}
		}
		b, _ := json.Marshal(l)
		st.C[r.ct.ID] = b
		w.sim.Dirty[r.tile.Key] = true
	}
}

// putInto: as in ui.js, stacks of the same item (and the same day) merge.
func putInto(l []*game.Item, it *game.Item) []*game.Item {
	if game.Items[it.ID].Stackable() {
		for _, o := range l {
			if o.ID == it.ID && ((o.B == nil && it.B == nil) || (o.B != nil && it.B != nil && *o.B == *it.B)) {
				o.Q += it.Q
				return l
			}
		}
	}
	return append(l, it)
}

func (w *World) openCont(c *client, m msg) {
	g := c.g
	r := w.findCont(g, str(m, "tile"), str(m, "id"))
	if r == nil {
		w.send(c, msg{"t": "cont", "tile": str(m, "tile"), "id": str(m, "id"), "items": []any{}, "gone": true})
		return
	}
	if by, ok := w.contOpen[r.key]; ok && by != c.id {
		w.send(c, msg{"t": "cont", "tile": str(m, "tile"), "id": r.id, "busy": true})
		return
	}
	w.closeContainer(c)
	w.contOpen[r.key], g.open, g.openRef = c.id, r.key, r
	w.send(c, msg{"t": "cont", "tile": str(m, "tile"), "id": r.id, "items": w.contGet(r)})
}

func (w *World) sendCont(c *client, upd bool) {
	r := c.g.openRef
	if r == nil {
		return
	}
	tk := ""
	if r.tile != nil {
		tk = r.tile.Key
	}
	w.send(c, msg{"t": "cont", "tile": tk, "id": r.id, "items": w.contGet(r), "upd": upd})
}

// uidv: an item id (server ids start at 2^40, beyond num's range check)
func uidv(m msg, k string) int64 {
	v, ok := m[k].(float64)
	if !ok || v < 1 || v > 1<<53 || v != math.Trunc(v) {
		return 0
	}
	return int64(v)
}

func intv(m msg, k string, def int) int {
	v, ok := num(m, k)
	if !ok {
		return def
	}
	return int(v)
}

func (w *World) dropToGround(c *client, it *game.Item, x, z float64) {
	g, p := c.g, c.g.p
	if math.Hypot(x-p.X, z-p.Z) > 2.2 {
		x, z = p.X, p.Z
	}
	tk := game.TileKey(int(math.Floor(x/game.TileSize)), int(math.Floor(z/game.TileSize)))
	t := w.sim.Map.Tiles[tk]
	if t == nil {
		return
	}
	st := w.sim.State(tk)
	if st.G == nil {
		st.G = map[string]*game.Pile{}
	}
	id := ""
	for k, pl := range st.G {
		if math.Hypot(pl.X-x, pl.Z-z) < 1.7 && math.Abs(pl.Y-p.Y) < 1.5 {
			id = k
			break
		}
	}
	if id == "" {
		game.NextUID++
		id = "g:" + strconv.FormatInt(game.NextUID, 36)
		st.G[id] = &game.Pile{X: r2(x), Y: r2(p.Y), Z: r2(z), Items: []*game.Item{}}
	}
	r := &contRef{key: tk + "/" + id, tile: t, id: id, pile: id}
	if by, ok := w.contOpen[r.key]; ok && by != c.id { // someone is searching that pile: start another one beside it
		game.NextUID++
		id = "g:" + strconv.FormatInt(game.NextUID, 36)
		st.G[id] = &game.Pile{X: r2(x + 0.3), Y: r2(p.Y), Z: r2(z), Items: []*game.Item{}}
		r = &contRef{key: tk + "/" + id, tile: t, id: id, pile: id}
	}
	w.contPut(r, putInto(w.contGet(r), it))
	w.closeContainer(c)
	w.contOpen[r.key], g.open, g.openRef = c.id, r.key, r
	w.sendCont(c, true)
}

// ------------------------------------------------------------------ actions

// charMsg: character actions; false when the message is not one of them.
func (w *World) charMsg(c *client, m msg) bool {
	g := c.g
	ch := g.ch
	t, _ := m["t"].(string)
	switch t {
	case "take", "put", "takeall", "contclose", "drop", "use", "equip", "wear", "unload", "reload", "fire", "treat", "craft", "fill", "spend", "sleep", "hurt", "xp", "carkey":
	default:
		return false
	}
	if ch == nil || ch.Dead || g.p.Dead {
		return true
	}
	uid := uidv(m, "uid")
	it := ch.Item(uid)
	switch t {
	case "take", "takeall":
		r := g.openRef
		if r == nil {
			return true
		}
		l := w.contGet(r)
		q := intv(m, "q", 1e9)
		for i := 0; i < len(l); i++ {
			o := l[i]
			if t == "take" && o.UID == uid {
				if q < 1 {
					q = 1
				}
				d := game.Items[o.ID]
				one := o
				if d.Stackable() && o.Q > q {
					one = game.MakeItem(o.ID, q, 0)
					one.B = o.B
				}
				if ch.Weight()+game.ItemWeight(one) > ch.Capacity()*2 {
					ch.Notes = append(ch.Notes, game.Note{Text: "You cannot carry any more.", Cls: "warn"})
					break
				}
				if one != o {
					o.Q -= q
				} else {
					l = append(l[:i], l[i+1:]...)
				}
				got := ch.Add(one)
				if ch.Weapon() == nil && d.T == "melee" {
					ch.Primary = got.UID
				}
				break
			}
			if t == "takeall" {
				if ch.Weight()+game.ItemWeight(o) > ch.Capacity()*2 {
					break
				}
				l = append(l[:i], l[i+1:]...)
				i--
				ch.Add(o)
			}
		}
		w.contPut(r, l)
		ch.Changed = true
		w.sendCont(c, true)
	case "put", "drop":
		if it == nil {
			w.sendChar(c)
			return true
		}
		out := ch.Remove(it, intv(m, "q", 1e9))
		x, _ := num(m, "x")
		z, _ := num(m, "z")
		if r := g.openRef; r != nil && (t == "put" || r.pile != "" || r.ct != nil) {
			w.contPut(r, putInto(w.contGet(r), out))
			w.sendCont(c, true)
		} else {
			w.dropToGround(c, out, x, z)
		}
	case "contclose":
		w.closeContainer(c)
	case "use":
		if it != nil {
			ch.Use(it, w.clock.Day, crng)
		}
	case "equip":
		if it != nil {
			ch.Equip(it)
		}
	case "wear":
		if it != nil {
			ch.Wear(it)
		}
	case "unload":
		if it != nil {
			ch.Unload(it)
		}
		ch.Changed = true
	case "reload":
		ch.Reload()
		ch.Changed = true
	case "fire":
		if ch.Fire(crng) {
			d := game.Items[ch.Weapon().ID]
			n := math.Max(1, d.Pellets) * (1 + d.Pierce)
			g.shots, g.shotAt = math.Min(g.shots+n, 40), time.Now()
			ch.AddXP("aim", 1.2)
		} else {
			ch.Changed = true // out of step with the browser: send the real magazine
		}
	case "treat":
		ch.Treat(intv(m, "j", -1), str(m, "what"))
	case "craft":
		if r := game.Recipes[str(m, "id")]; r != nil {
			ch.Craft(r, w.heatNear(c.g.p) != "", w.clock.Day) // heat: the server looks for a lit fire or a powered stove
		}
	case "fill":
		what := str(m, "what")
		if (what == "tap" || what == "sink") && !w.waterOn() {
			ch.Changed = true // the browser thought the water was on: send the real state back
			ch.Notes = append(ch.Notes, game.Note{Text: "The water is off.", Cls: "warn"})
		} else if what == "tap" {
			ch.Thirst = math.Max(0, ch.Thirst-45)
		} else if what != "siphon" { // siphoning is a car action now (gamecar.go)
			ch.Fill(what)
		}
	case "spend": // the browser can only use up what I carry (kept for small things the server does not model)
		id := str(m, "id")
		n, _ := num(m, "n")
		base := strings.Split(strings.TrimSuffix(id, ":u"), "|")[0]
		if game.Items[base] != nil && n > 0 && n <= 50 && !ch.Consume(id, n) {
			ch.Changed = true
		}
	case "sleep":
		ch.Sleeping = boolv(m, "on")
		q, _ := num(m, "q")
		ch.SleepQ = clampf(q, 0.5, 1)
	case "hurt":
		amt, _ := num(m, "amt")
		if g.hurtT < 1 {
			return true
		}
		g.hurtT--
		cause := str(m, "cause")
		if len(cause) > 40 {
			cause = cause[:40]
		}
		if inj := str(m, "inj"); inj == "cut" || inj == "fracture" || inj == "deep" || inj == "laceration" {
			ch.Injure(inj, str(m, "zone"), crng)
		}
		ch.Hurt(clampf(amt, 0, 80), cause)
		g.vitT = 0
	case "xp":
		amt, _ := num(m, "amt")
		amt = clampf(amt, 0, 15)
		if str(m, "skill") == "mechanics" && g.xpT >= amt {
			g.xpT -= amt
			ch.AddXP("mechanics", amt)
			ch.Changed = true
		}
	case "carkey":
		// the taxi driver's own car: a real car near them, unlocked, with half a tank and a sound engine (retried while its tile loads)
		if id := str(m, "car"); carIDRe.MatchString(id) && w.car(id) == nil && ch.Occ == "driver" && !ch.CarKey {
			c.g.keyFor, c.g.keyT = id, 30
		}
		lc := w.car(str(m, "car"))
		if ch.Occ == "driver" && !ch.CarKey && lc != nil && !lc.roll.Wreck && lc.T.Spec == 0 && math.Hypot(lc.X-c.g.p.X, lc.Z-c.g.p.Z) < 120 {
			if k := game.MakeItem("carkey", 1, 0); k != nil {
				k.Car, k.Label = lc.ID, lc.T.N
				ch.CarKey = true
				ch.Add(k)
				lc.Fuel, lc.HP, lc.changed = math.Max(lc.Fuel, lc.T.Tank*0.5), math.Max(lc.HP, 80), true
				tile := carTile(lc.ID)
				cs, _ := w.sim.Car(tile, lc.ID)
				cs.L, cs.K = 0, 0
				w.sim.MarkDirty(tile)
				w.sim.Events = append(w.sim.Events, carEvent(tile, lc.ID, cs, lc.X, lc.Y, lc.Z), lc.parked())
			}
		}
	}
	w.charAfter(c)
	return true
}

// capHit: the most damage a blow / shot by this player can do now (from what they hold); gun: a shot was fired just before.
func (w *World) capHit(c *client, z *game.Zombie, gun, stab bool) float64 {
	g := c.g
	ch := g.ch
	if ch == nil {
		return 0
	}
	if g.p.InCar {
		if car := w.cars[g.inCar]; car != nil && car.Driver == c.id { // running over: as hard as the car is going
			v := math.Abs(car.VF) + 2
			return v*v*0.55 + 12
		}
		if !gun {
			return 0
		}
	}
	if gun {
		wp := ch.Weapon()
		if wp == nil || game.Items[wp.ID].T != "gun" || g.shots < 1 || time.Since(g.shotAt) > 2*time.Second {
			return 0
		}
		g.shots--
		_, hi := game.Items[wp.ID].DmgRange()
		return hi * 3.2 * 1.05
	}
	capv, canStab, _ := ch.MeleeCap()
	if stab && canStab && !z.Aware {
		return 999
	}
	return capv
}

// afterHit: experience, kills and weapon wear for a blow the server accepted.
func (w *World) afterHit(c *client, gun, killed bool) {
	ch := c.g.ch
	if ch == nil {
		return
	}
	if killed {
		ch.Kills++
		ch.Changed = true
	}
	if gun {
		if killed {
			ch.AddXP("aim", 4.8)
		}
		return
	}
	if c.g.p.InCar {
		return
	}
	wp := ch.Weapon()
	if wp == nil || game.Items[wp.ID].T != "melee" {
		ch.AddXP("strength", 1.5) // a stomp
		return
	}
	d := game.Items[wp.ID]
	xp := 3.0
	if killed {
		xp = 9
	}
	ch.AddXP(d.Skill, xp)
	ch.AddXP("strength", 0.8)
	hits := math.Max(1, d.Hits)
	ch.WearWeapon(1/(2.2+float64(ch.Lv(d.Skill))*0.5)/hits, crng)
}

// moveXP: fitness from sprinting, sneaking from creeping near the infected (by distance, a step every ~1.7 m).
func (w *World) moveXP(c *client, dist float64) {
	g, p := c.g, c.g.p
	if g.ch == nil || p.InCar || dist <= 0 || dist > 8 {
		return
	}
	if p.Speed > 4.4 {
		g.ch.AddXP("fitness", 0.35*dist/1.7)
	}
	if p.Crouch {
		for _, z := range w.sim.Zombies {
			if !z.Dead && math.Hypot(z.X-p.X, z.Z-p.Z) < 14 {
				g.ch.AddXP("sneak", 0.5*dist/1.7)
				break
			}
		}
	}
	if len(g.ch.Notes) > 0 {
		w.charAfter(c)
	}
}

// wearKey: what a player wears, for how others draw them: item ids of head, torso, legs, feet, hands, back joined by ","
// ("" for nothing in that slot); "" when the player has no character in the world
func (c *client) wearKey() string {
	if c.g == nil || c.g.ch == nil {
		return ""
	}
	ch, k := c.g.ch, ""
	for i, s := range []string{"head", "torso", "legs", "feet", "hands", "back"} {
		if i > 0 {
			k += ","
		}
		if it := ch.Item(ch.Worn[s]); it != nil {
			k += it.ID
		}
	}
	return k
}
