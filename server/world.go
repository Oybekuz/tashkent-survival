package main

// The shared world. One goroutine (run) owns all state; connections talk to it through channels.
//
// Client -> server (JSON over WebSocket):
//   {t:"pos", x, y, z, yaw, pitch}                       where I am (10 per second)
//   {t:"sub", tiles:["tx_tz", ...]}                      send me the state of these tiles (when they load on my screen)
//   {t:"set", tile, path:[...], value}                   I changed something: path rooms/<bid>/<room> = bool (light switch),
//                                                        windows/<bid>/<win> = {broken, boards}, doors/<leaf id> = angle
//   {t:"gen", x, z}                                      I started a generator here
//   {t:"chat", text}
// Server -> client:
//   {t:"welcome", id, name, seed, clock, spawn, players, gens}
//   {t:"players", p:[[id, x, y, z, yaw, pitch, flags], ...]}    players near me (10 per second, within VIEW metres); flags: see client.flags
//                                                                (game clients get them as a binary message instead: zsnap.go)
//   {t:"join", id, name}  {t:"leave", id}
//   {t:"pwear", id, w:"head,torso,legs,feet,hands,back"}   what a player near me wears (item ids; sent when it changes)
//   {t:"tiles", states:{tile: state}}  {t:"set", tile, path, value, by}  {t:"gens", gens}
//   {t:"clock", day, hours, rate}  {t:"chat", name, text}  {t:"kick", reason}
import (
	"encoding/json"
	"log"
	"math"
	"net/http"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gorilla/websocket"

	"tashkent/server/game"
)

const (
	TICK       = 100 * time.Millisecond
	MAXTILE    = 96 * 1024 // bytes of state per tile
	GENRADIUS  = 22.0
	GENFUEL    = 10.0 // game hours of fuel per generator
	WORLDSEED  = 1
	SAVEEVERY  = 30 * time.Second
	MAXPLAYERS = 256
)

var VIEW = 450.0 // metres: players and cars farther than this are not sent (config distance.view)

var tileRe = regexp.MustCompile(`^-?\d{1,3}_-?\d{1,3}$`)
var keyRe = regexp.MustCompile(`^[\w:.\-]{1,48}$`)

type msg = map[string]any

type client struct {
	id                  int64 // = user id
	name                string
	conn                *websocket.Conn
	out                 chan []byte
	x, y, z, yaw, pitch float64
	moved               bool
	closed              bool
	g                   *gstate // game client (mode=game): its simulated player
	game                bool
	chatB               float64 // chat lines it may still send (rate limit)
	chatT               time.Time
	wearK               string           // what it wears (wearKey), worked out twice a second
	wearSent            map[int64]string // what this client was last told the others wear
	pk                  map[int64]*psent // game clients: the players it was told about and what it was last sent (zsnap.go)
}

type inbound struct {
	c *client
	m msg
}

type generator struct {
	X     float64 `json:"x"`
	Z     float64 `json:"z"`
	R     float64 `json:"r"`
	Until float64 `json:"until"` // game time (days since the outbreak) when the fuel runs out
	By    string  `json:"by"`
}

type clock struct {
	Day   int     `json:"day"`
	Hours float64 `json:"hours"`
}

type World struct {
	st         *store
	auth       *auth
	rate       float64 // game hours per real second
	clock      clock
	tiles      map[string]map[string]any
	dirty      map[string]bool
	gens       []generator
	clients    map[int64]*client
	admin      chan func() // admin interface calls run on the world's goroutine (admin.go)
	join       chan *client
	leave      chan *client
	in         chan inbound
	statMu     sync.Mutex
	stat       msg
	up         websocket.Upgrader
	sim        *game.Sim // the game simulation (zombies, doors, containers ...)
	gtick      int
	simAcc     float64 // real time the simulation still has to step through (simStep)
	ptick      int64   // position broadcasts sent (broadcastPositions)
	gbuf       []*client
	contOpen   map[string]int64       // container being searched -> by whom
	corpseLoot map[int64][]*game.Item // what is on each searched body
	env        *env                   // power, water, weather (gameworld.go)
	fires      map[string]*fire       // campfires (gamefire.go)
	rainc      map[string]*rainc      // rain barrels (gamerain.go)
	plants     map[string]*plantRT    // planted beds (gameplant.go)
	plantT     float64
	cars       map[string]*liveCar // cars that moved or were changed (gamecar.go)
	quit       chan chan struct{}  // shutdown: save everything, then answer
	csegs      *carSegs            // cars in the server's collision (zombies bump into them)
	bodies     map[string]*pbody   // dead players' bodies (gamebody.go)
	mig        *migrator           // zombies moving where nobody is (gamemigrate.go)
	leftAt     map[int64]time.Time // when each player last disconnected
}

func newWorld(st *store, dayMinutes float64) *World {
	w := &World{st: st, auth: &auth{st: st, hits: map[string][]time.Time{}}, rate: 24.0 / (dayMinutes * 60), dirty: map[string]bool{}, clients: map[int64]*client{},
		quit: make(chan chan struct{}), admin: make(chan func()), leftAt: map[int64]time.Time{}, join: make(chan *client), leave: make(chan *client, 64), in: make(chan inbound, 1024), contOpen: map[string]int64{}, corpseLoot: map[int64][]*game.Item{},
		up: websocket.Upgrader{ReadBufferSize: 4096, WriteBufferSize: 16384, CheckOrigin: func(r *http.Request) bool { return true }}}
	if !st.getWorld("clock", &w.clock) {
		w.clock = clock{Day: 0, Hours: 8}
	}
	st.getWorld("gens", &w.gens)
	w.loadCars()
	w.loadFires()
	w.loadRainc()
	w.loadPlants()
	w.loadBodies()
	var uid int64
	if st.getWorld("uid", &uid) && uid > game.NextUID {
		game.NextUID = uid // item ids stay unique across restarts
	}
	t, err := st.loadTiles()
	if err != nil {
		log.Fatal(err)
	}
	w.tiles = t
	log.Printf("world: day %d %.1fh, %d changed tiles, %d generators", w.clock.Day, w.clock.Hours, len(t), len(w.gens))
	return w
}

func (w *World) now() float64 { return float64(w.clock.Day) + w.clock.Hours/24 }

func (w *World) run() {
	tick := time.NewTicker(TICK)
	save := time.NewTicker(SAVEEVERY)
	last := time.Now()
	n := 0
	var busy, tickSum, tickMax time.Duration // load, reported in /api/status per 10 s: the loop's busy share, tick time average / worst
	var ticks int
	stat := msg{}
	winStart := time.Now()
	for {
		var t0 time.Time
		select {
		case c := <-w.join:
			t0 = time.Now()
			w.onJoin(c)
		case c := <-w.leave:
			t0 = time.Now()
			w.onLeave(c)
		case m := <-w.in:
			t0 = time.Now()
			w.onMsg(m.c, m.m)
		case f := <-w.admin:
			t0 = time.Now()
			f()
		case <-tick.C:
			t0 = time.Now()
			dt := time.Since(last).Seconds()
			last = time.Now()
			w.clock.Hours += dt * w.rate
			for w.clock.Hours >= 24 {
				w.clock.Hours -= 24
				w.clock.Day++
			}
			w.envStep(dt)
			w.carStep(dt)
			w.fireStep(dt)
			w.raincStep(dt)
			w.plantStep(dt)
			if w.sim != nil {
				w.bodyStep(dt)
			}
			w.simStep(dt)
			if w.sim != nil {
				w.migrateStep(dt) // where nobody is, zombies keep walking (also with nobody online)
			}
			w.broadcastPositions()
			if n++; n%100 == 0 { // every 10 s keep clients' clocks in step
				w.all(msg{"t": "clock", "day": w.clock.Day, "hours": w.clock.Hours, "rate": w.rate})
			}
			td := time.Since(t0)
			ticks++
			tickSum += td
			if td > tickMax {
				tickMax = td
			}
			if win := time.Since(winStart); win >= 10*time.Second {
				stat = msg{"busy": math.Round(1000*(busy+td).Seconds()/win.Seconds()) / 10, "tickMs": math.Round(tickSum.Seconds()*1e4/float64(ticks)) / 10, "tickMaxMs": math.Round(tickMax.Seconds()*1e4) / 10, "tiles": w.tilesLoaded(), "heapMB": heapMB()}
				busy, tickSum, tickMax, ticks, winStart = -td, 0, 0, 0, time.Now()
			}
			w.statMu.Lock()
			w.stat = msg{"players": len(w.clients), "day": w.clock.Day, "hours": math.Round(w.clock.Hours*10) / 10, "load": stat}
			w.statMu.Unlock()
		case <-save.C:
			t0 = time.Now()
			w.save()
		case done := <-w.quit:
			w.save()
			close(done)
			return
		}
		busy += time.Since(t0)
	}
}

func (w *World) save() {
	if w.sim != nil {
		w.sim.Save()
	}
	_ = w.st.setWorld("clock", w.clock)
	if w.env != nil {
		_ = w.st.setWorld("snow", w.env.snow)
		_ = w.st.setWorld("frost", w.env.frost)
	}
	w.saveCars()
	w.saveFires()
	w.saveRainc()
	w.savePlants()
	w.saveBodies()
	_ = w.st.setWorld("uid", game.NextUID+1000)
	for k := range w.dirty {
		if err := w.st.saveTile(k, w.tiles[k]); err != nil {
			log.Printf("save tile %s: %v", k, err)
		}
	}
	w.dirty = map[string]bool{}
	for _, c := range w.clients {
		w.st.savePlayer(c.id, c.x, c.y, c.z, c.yaw)
		if c.g != nil && c.g.ch != nil {
			w.st.saveChar(c.id, c.g.ch)
		}
	}
}

func enc(m msg) []byte { b, _ := json.Marshal(m); return b }

func (w *World) send(c *client, m msg) {
	if c.closed {
		return
	}
	select {
	case c.out <- enc(m):
	default: // a client that cannot keep up is dropped rather than slowing the world down
		c.closed = true
		close(c.out)
	}
}

// sendRaw: an encoded message (binary when it does not start with '{', see the writer in serveWS).
func (w *World) sendRaw(c *client, b []byte) {
	if c.closed {
		return
	}
	select {
	case c.out <- b:
	default:
		c.closed = true
		close(c.out)
	}
}

func (w *World) all(m msg) {
	b := enc(m)
	for _, c := range w.clients {
		if c.closed {
			continue
		}
		select {
		case c.out <- b:
		default:
			c.closed = true
			close(c.out)
		}
	}
}

func (w *World) onJoin(c *client) {
	if old, ok := w.clients[c.id]; ok { // same account logged in again: the new connection wins
		w.send(old, msg{"t": "kick", "reason": "logged in from another window"})
		w.onLeave(old)
	}
	if len(w.clients) >= MAXPLAYERS {
		w.send(c, msg{"t": "kick", "reason": "server full"})
		return
	}
	var spawn any
	x, y, z, yaw, saved := w.st.loadPlayer(c.id)
	if saved {
		c.x, c.y, c.z, c.yaw = x, y, z, yaw
		spawn = msg{"x": x, "y": y, "z": z, "yaw": yaw}
	}
	if c.game && w.sim != nil {
		w.gameJoin(c, saved)
	}
	players := []msg{}
	for _, o := range w.clients {
		players = append(players, msg{"id": o.id, "name": o.name, "x": o.x, "y": o.y, "z": o.z, "yaw": o.yaw})
	}
	w.clients[c.id] = c
	welcome := msg{"t": "welcome", "id": c.id, "name": c.name, "seed": WORLDSEED, "clock": msg{"day": w.clock.Day, "hours": w.clock.Hours, "rate": w.rate}, "spawn": spawn, "players": players, "gens": w.gens}
	welcome["env"] = w.envMsg()
	welcome["cars"] = w.carIndex()
	welcome["fires"] = w.fireList()
	welcome["rainc"] = w.raincList()
	welcome["plants"] = w.plantList()
	welcome["bodies"] = w.bodyList("")
	if c.g != nil {
		welcome["char"] = c.g.ch // nil: no live character
		if c.g.ch != nil {
			c.g.ch.Changed = false
		}
	}
	w.send(c, welcome)
	for _, o := range w.clients {
		if o != c {
			w.send(o, msg{"t": "join", "id": c.id, "name": c.name})
		}
	}
	log.Printf("join %s (%d online)", c.name, len(w.clients))
}

func (w *World) onLeave(c *client) {
	if w.clients[c.id] != c {
		return
	}
	delete(w.clients, c.id)
	w.leftAt[c.id] = time.Now() // a quick reconnect may pick up where the player is now (gameJoin)
	w.gameLeave(c)
	w.st.savePlayer(c.id, c.x, c.y, c.z, c.yaw)
	if c.g != nil && c.g.ch != nil {
		w.st.saveChar(c.id, c.g.ch)
	}
	if !c.closed {
		c.closed = true
		close(c.out)
	}
	w.all(msg{"t": "leave", "id": c.id})
	log.Printf("leave %s (%d online)", c.name, len(w.clients))
}

func num(m msg, k string) (float64, bool) {
	v, ok := m[k].(float64)
	return v, ok && !math.IsNaN(v) && !math.IsInf(v, 0) && math.Abs(v) < 1e6
}

func (w *World) onMsg(c *client, m msg) {
	if w.clients[c.id] != c {
		return
	}
	if c.g != nil && m["t"] != "chat" && m["t"] != "gen" && m["t"] != "sub" && m["t"] != "set" {
		w.onGameMsg(c, m)
		return
	}
	switch m["t"] {
	case "pos":
		x, ok1 := num(m, "x")
		y, ok2 := num(m, "y")
		z, ok3 := num(m, "z")
		yaw, _ := num(m, "yaw")
		pitch, _ := num(m, "pitch")
		if ok1 && ok2 && ok3 {
			c.x, c.y, c.z, c.yaw, c.pitch, c.moved = x, y, z, yaw, pitch, true
		}
	case "sub":
		list, _ := m["tiles"].([]any)
		out := msg{}
		for i, v := range list {
			k, _ := v.(string)
			if i >= 200 || !tileRe.MatchString(k) {
				break
			}
			if s, ok := w.tiles[k]; ok {
				out[k] = s
			}
		}
		if len(out) > 0 {
			w.send(c, msg{"t": "tiles", "states": out})
		}
	case "set":
		k, _ := m["tile"].(string)
		path, _ := m["path"].([]any)
		if !tileRe.MatchString(k) || len(path) < 2 || len(path) > 3 {
			return
		}
		keys := make([]string, len(path))
		for i, p := range path {
			s, ok := p.(string)
			if !ok || !keyRe.MatchString(s) {
				return
			}
			keys[i] = s
		}
		val := m["value"]
		switch keys[0] {
		case "rooms":
			if _, ok := val.(bool); !ok || len(keys) != 3 {
				return
			}
		case "windows":
			o, ok := val.(map[string]any)
			if !ok || len(keys) != 3 || len(o) > 2 {
				return
			}
		case "doors":
			if _, ok := val.(float64); !ok || len(keys) != 2 {
				return
			}
		default:
			return
		}
		st := w.tiles[k]
		if st == nil {
			st = map[string]any{}
			w.tiles[k] = st
		}
		node := st
		for _, p := range keys[:len(keys)-1] {
			next, _ := node[p].(map[string]any)
			if next == nil {
				next = map[string]any{}
				node[p] = next
			}
			node = next
		}
		node[keys[len(keys)-1]] = val
		if b, _ := json.Marshal(st); len(b) > MAXTILE {
			delete(node, keys[len(keys)-1])
			return
		}
		w.dirty[k] = true
		w.all(msg{"t": "set", "tile": k, "path": keys, "value": val, "by": c.id})
	case "gen":
		x, ok1 := num(m, "x")
		z, ok2 := num(m, "z")
		if !ok1 || !ok2 || math.Hypot(x-c.x, z-c.z) > 10 {
			return
		}
		live := w.gens[:0]
		for _, g := range w.gens {
			if g.Until > w.now() {
				live = append(live, g)
			}
		}
		w.gens = append(live, generator{X: x, Z: z, R: GENRADIUS, Until: w.now() + GENFUEL/24, By: c.name})
		_ = w.st.setWorld("gens", w.gens)
		w.all(msg{"t": "gens", "gens": w.gens})
	case "chat": // everyone hears it; at most 3 lines at once, then one every 1.5 s
		text, _ := m["text"].(string)
		text = strings.TrimSpace(strings.Map(func(r rune) rune {
			if r < 32 || r == 127 {
				return -1
			}
			return r
		}, text))
		if text == "" {
			return
		}
		if utf8.RuneCountInString(text) > 200 {
			text = string([]rune(text)[:200])
		}
		now := time.Now()
		c.chatB = math.Min(3, c.chatB+now.Sub(c.chatT).Seconds()/1.5)
		c.chatT = now
		if c.chatB < 1 {
			w.send(c, msg{"t": "chat", "name": "", "text": "Slow down: one line every second or two.", "sys": true})
			return
		}
		c.chatB--
		w.all(msg{"t": "chat", "name": c.name, "text": text})
	}
}

// flags for how others draw a game player: 1 crouching, 2 a light on, 4 in a car, 8 dead, 16 not in the world yet (loading),
// 32 the light is a candle (otherwise a flashlight); bits 6..9: seat + 1 in a car (0 not in a car)
func (c *client) flags() float64 {
	if c.g == nil || c.g.p == nil {
		return 0
	}
	p, f := c.g.p, 0
	for i, b := range []bool{p.Crouch, p.Light, p.InCar, p.Dead, p.Ghost, p.Light && c.g.light == "candle"} {
		if b {
			f |= 1 << i
		}
	}
	if c.g.inCar != "" && c.g.seat >= 0 { // which seat (others draw them sitting in it)
		f |= (c.g.seat + 1) << 6
	}
	return float64(f)
}

// positions of the players near each client: 10 times a second within 120 m, 5 to 250 m, 2.5 farther (the client eases
// toward the latest; far players move few pixels between reports). Who is sent on a skipped tick is staggered by id.
func (w *World) broadcastPositions() {
	w.ptick++
	if w.ptick%5 == 0 {
		for _, c := range w.clients {
			c.wearK = c.wearKey()
		}
	}
	for _, c := range w.clients {
		var near []int64
		if c.game { // game clients: binary, only what changed (zsnap.go)
			var b []byte
			if b, near = w.playersMsg(c, uint32(w.ptick)); b != nil {
				w.sendRaw(c, b)
			}
		} else {
			list := [][]float64{}
			for _, o := range w.clients {
				if o == c {
					continue
				}
				d := math.Hypot(o.x-c.x, o.z-c.z)
				if d > VIEW || (d > 120 && (w.ptick+o.id)%2 != 0) || (d > 250 && (w.ptick+o.id)%4 != 0) {
					continue
				}
				list = append(list, []float64{float64(o.id), r2(o.x), r2(o.y), r2(o.z), r3(o.yaw), r3(o.pitch), o.flags()})
				near = append(near, o.id)
			}
			if len(list) > 0 {
				w.send(c, msg{"t": "players", "p": list})
			}
		}
		// what the players in the list wear, when this client has not been told yet (others draw them in those clothes)
		if w.ptick%5 == 0 {
			if c.wearSent == nil {
				c.wearSent = map[int64]string{}
			}
			for _, id := range near {
				o := w.clients[id]
				if o != nil && o.wearK != "" && c.wearSent[o.id] != o.wearK {
					c.wearSent[o.id] = o.wearK
					w.send(c, msg{"t": "pwear", "id": o.id, "w": o.wearK})
				}
			}
		}
	}
}

func r2(v float64) float64 { return math.Round(v*100) / 100 }
func r3(v float64) float64 { return math.Round(v*1000) / 1000 }

func (w *World) status(rw http.ResponseWriter, r *http.Request) {
	w.statMu.Lock()
	s := w.stat
	w.statMu.Unlock()
	if s == nil {
		s = msg{"players": 0}
	}
	jsonReply(rw, 200, s)
}

func (w *World) serveWS(rw http.ResponseWriter, r *http.Request) {
	uid, name, ok := w.auth.user(r.URL.Query().Get("token"))
	if !ok {
		http.Error(rw, "login first", http.StatusUnauthorized)
		return
	}
	conn, err := w.up.Upgrade(rw, r, nil)
	if err != nil {
		return
	}
	c := &client{id: uid, name: name, conn: conn, out: make(chan []byte, 1024), game: r.URL.Query().Get("mode") == "game"}
	go func() { // writer
		ping := time.NewTicker(20 * time.Second)
		defer ping.Stop()
		defer conn.Close()
		for {
			select {
			case b, ok := <-c.out:
				if !ok {
					_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(time.Second))
					return
				}
				_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
				kind := websocket.TextMessage
				if len(b) > 0 && b[0] != '{' { // binary messages (zsnap.go)
					kind = websocket.BinaryMessage
				}
				if conn.WriteMessage(kind, b) != nil {
					return
				}
			case <-ping.C:
				if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)) != nil {
					return
				}
			}
		}
	}()
	w.join <- c
	conn.SetReadLimit(64 * 1024)
	_ = conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(60 * time.Second)) })
	for { // reader
		_, b, err := conn.ReadMessage()
		if err != nil {
			break
		}
		_ = conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		var m msg
		if json.Unmarshal(b, &m) == nil {
			w.in <- inbound{c, m}
		}
	}
	w.leave <- c
}

func (w *World) tilesLoaded() int {
	if w.sim == nil {
		return 0
	}
	return len(w.sim.Map.Tiles)
}

// heapMB: the Go heap in use, MB (live data and garbage not yet collected).
func heapMB() int {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	return int(ms.HeapAlloc >> 20)
}
