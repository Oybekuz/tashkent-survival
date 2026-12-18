package main

// The world's environment, decided by the server and configurable: the power grid (district by district), tap water and the
// weather. The config is a JSON file (-config, default ../data/game.json; written with the defaults when missing) and is
// re-read when it changes, so an admin can switch the grid on or off, or move the schedule, while the server runs.
//
//	{
//	  "power":   {"mode": "schedule", "first": 3, "last": 21, "seed": 0, "over": {"Chilonzor": "on"}},
//	  "water":   {"mode": "schedule", "offDay": 6},
//	  "calendar": {"daysPerMonth": 10},
//	  "weather": {"mode": "seasonal", "fixed": "clear", "fixedTemp": null},
//	  "players": {"pvp": false},
//	  "zombies": {"density": 1, "max": 4000, "respawn": true, "respawnPerHour": 1.5, "drift": true,
//	              "migrate": true, "metresPerHour": 60, "pull": 0.12, "tilesPerSecond": 8, "worldMax": 40000, "respawnOutsidePerHour": 30},
//	  "distance": {"view": 450, "zombies": 150, "simulationTiles": 1}
//	}
//
// power.mode: schedule | on | off; over: districts forced on / off whatever the mode. water.mode: schedule | on | off.
// calendar.daysPerMonth: game days in a month (day 0 is 1 September; 30 = real months). weather.mode: seasonal (Tashkent's
// climate, server/game/climate.go; "random" means the same) | fixed (always weather.fixed: clear | cloudy | rain | snow | fog);
// weather.fixedTemp: a fixed outside temperature (°C) instead of the climate's (tests).
// players.pvp: players can hurt each other. zombies.density: how many a tile gets the first time it is visited (1 = normal);
// zombies.max: in the whole world at once; zombies.respawn / respawnPerHour: new ones appear only outside the city (the
// outskirts), out of sight, this many per outskirts tile per game hour; zombies.drift: wandering zombies slowly head somewhere
// (each its own random direction that turns little by little). distance.view: metres within which players see each other
// and cars (and the most a browser draws of the city); distance.zombies: metres within which zombies are sent;
// distance.simulationTiles: tiles (256 m) around each player that the server simulates (1 = 3 x 3, 2 = 5 x 5).
// zombies.migrate: zombies keep moving where nobody is (random tiles in turn, gamemigrate.go): metresPerHour of game time,
// pull toward the city centre (0 none .. 1 straight there), tilesPerSecond visited, worldMax zombies in the whole world,
// respawnOutsidePerHour new ones on unloaded outskirts per game hour (in the whole world). zombies.corpseMinutes: how long a body
// stays (real minutes while its tile is loaded; 0 = for ever, the default); zombies.maxCorpses: bodies in the loaded world at
// once, the oldest goes beyond (default 3000). players.bodyDays: game days a dead player's body stays with its things (0 = for
// ever, the default).
//
// Server -> client: {t:"env", power:{mode, first, last, seed, over}, water:{on, offDay}, weather, temp (°C outside), snow (cm on
// open ground), frost (minutes of snowfall on the windows), dpm (days per month)}   on join and on every change (temperature by
// 0.5 °C, snow by 0.5 cm, frost by half a minute)

import (
	"encoding/json"
	"log"
	"math"
	"os"
	"path/filepath"
	"time"

	"tashkent/server/game"
)

type envConf struct {
	Power game.PowerConf `json:"power"`
	Water struct {
		Mode   string  `json:"mode"`
		OffDay float64 `json:"offDay"`
	} `json:"water"`
	Calendar struct {
		DaysPerMonth int `json:"daysPerMonth"`
	} `json:"calendar"`
	Weather struct {
		Mode      string   `json:"mode"`
		Fixed     string   `json:"fixed"`
		FixedTemp *float64 `json:"fixedTemp"`
	} `json:"weather"`
	Players struct {
		PvP      bool    `json:"pvp"`
		BodyDays float64 `json:"bodyDays"` // dead players' bodies (gamebody.go): game days they stay; 0 = for ever
	} `json:"players"`
	Zombies struct {
		Density float64 `json:"density"`
		Max     int     `json:"max"`
		Respawn bool    `json:"respawn"`
		PerHour float64 `json:"respawnPerHour"`
		Drift   bool    `json:"drift"`
		// background migration (gamemigrate.go)
		Migrate        bool    `json:"migrate"`
		MetresPerHour  float64 `json:"metresPerHour"`
		Pull           float64 `json:"pull"`
		TilesPerSecond float64 `json:"tilesPerSecond"`
		WorldMax       int     `json:"worldMax"`
		RespawnOutside float64 `json:"respawnOutsidePerHour"`
		// bodies (game/carry.go)
		CorpseMinutes float64 `json:"corpseMinutes"`
		MaxCorpses    int     `json:"maxCorpses"`
	} `json:"zombies"`
	Distance struct {
		View     float64 `json:"view"`
		Zombies  float64 `json:"zombies"`
		SimTiles int     `json:"simulationTiles"`
	} `json:"distance"`
}

func defaultEnv() envConf {
	var c envConf
	c.Power = game.PowerConf{Mode: "schedule", First: 3, Last: 21}
	c.Water.Mode, c.Water.OffDay = "schedule", 6
	c.Calendar.DaysPerMonth = 10
	c.Weather.Mode, c.Weather.Fixed = "seasonal", "clear"
	c.Zombies.Density, c.Zombies.Max, c.Zombies.Respawn, c.Zombies.PerHour, c.Zombies.Drift = 1, 4000, true, 1.5, true
	c.Zombies.Migrate, c.Zombies.MetresPerHour, c.Zombies.Pull, c.Zombies.TilesPerSecond, c.Zombies.WorldMax, c.Zombies.RespawnOutside = true, 60, 0.12, 8, 40000, 30
	c.Zombies.CorpseMinutes, c.Zombies.MaxCorpses = 0, 3000
	c.Distance.View, c.Distance.Zombies, c.Distance.SimTiles = 450, 150, 1
	return c
}

type env struct {
	path    string
	mod     time.Time
	conf    envConf
	power   *game.Power
	dist    *game.Districts
	names   []string
	centre  [2]float64 // where migrating zombies drift toward (the "City Centre" spawn of public/world/meta.json)
	weather string
	checkT  float64
	clim    *game.Climate
	temp    float64 // outside air, °C
	snow    float64 // cm of snow on open ground (saved with the world)
	frost   float64 // minutes (real time) of snowfall the windows have had: they ice over after 10-20 (saved)
	sentF   float64
	sentT   float64
	sentS   float64
}

// loadEnv reads the config (writing the defaults if there is none) and the district names from public/world/meta.json.
func (w *World) loadEnv(path, root string) {
	e := &env{path: path, dist: game.NewDistricts(root), weather: "clear", clim: game.NewClimate(int64(WORLDSEED), 10), sentT: -99}
	w.st.getWorld("snow", &e.snow)
	w.st.getWorld("frost", &e.frost)
	var meta struct {
		Districts []string `json:"districts"`
		Spawns    []struct {
			Name string  `json:"name"`
			X    float64 `json:"x"`
			Z    float64 `json:"z"`
		} `json:"spawns"`
	}
	if b, err := os.ReadFile(filepath.Join(root, "public", "world", "meta.json")); err == nil {
		_ = json.Unmarshal(b, &meta)
	}
	e.names = meta.Districts
	for _, s := range meta.Spawns {
		if s.Name == "City Centre" {
			e.centre = [2]float64{s.X, s.Z}
		}
	}
	if len(e.names) == 0 {
		e.names = []string{"Outskirts"}
	}
	w.env = e
	if _, err := os.Stat(path); os.IsNotExist(err) {
		b, _ := json.MarshalIndent(defaultEnv(), "", "  ")
		_ = os.MkdirAll(filepath.Dir(path), 0o755)
		if err := os.WriteFile(path, b, 0o644); err != nil {
			log.Printf("config %s: %v", path, err)
		}
	}
	w.readEnv()
}

func (w *World) readEnv() bool {
	e := w.env
	st, err := os.Stat(e.path)
	if err != nil {
		if e.power == nil {
			e.conf = defaultEnv()
			e.power = game.NewPower(e.names, e.conf.Power, WORLDSEED)
		}
		return false
	}
	if !st.ModTime().After(e.mod) && e.power != nil {
		return false
	}
	e.mod = st.ModTime()
	c := defaultEnv()
	b, _ := os.ReadFile(e.path)
	if err := json.Unmarshal(b, &c); err != nil {
		log.Printf("config %s: %v (keeping the last one)", e.path, err)
		if e.power == nil {
			e.conf = defaultEnv()
			e.power = game.NewPower(e.names, e.conf.Power, WORLDSEED)
		}
		return false
	}
	if c.Power.Mode == "" {
		c.Power.Mode = "schedule"
	}
	// settings added since the file was written: put them in (with their defaults) so they are there to edit
	var have map[string]map[string]any
	_ = json.Unmarshal(b, &have)
	full, _ := json.MarshalIndent(c, "", "  ")
	var want map[string]map[string]any
	_ = json.Unmarshal(full, &want)
	missing := false
	for sec, kv := range want {
		for k := range kv {
			if _, ok := have[sec][k]; !ok {
				missing = true
			}
		}
	}
	if missing {
		if err := os.WriteFile(e.path, full, 0o644); err == nil {
			if st2, err := os.Stat(e.path); err == nil {
				e.mod = st2.ModTime()
			}
			log.Printf("config %s: new settings added with their defaults", e.path)
		}
	}
	e.conf = c
	e.power = game.NewPower(e.names, c.Power, WORLDSEED)
	w.applyLimits()
	e.clim = game.NewClimate(int64(WORLDSEED), c.Calendar.DaysPerMonth)
	w.weatherNow()
	log.Printf("config: power %s (days %.1f-%.1f, %d forced), water %s, weather %s, pvp %v, zombies x%.2f max %d respawn %v (%.1f/h) drift %v, view %.0f m, zombies %.0f m, simulation %d tiles",
		c.Power.Mode, c.Power.First, c.Power.Last, len(c.Power.Over), c.Water.Mode, c.Weather.Mode, c.Players.PvP, c.Zombies.Density, c.Zombies.Max, c.Zombies.Respawn, c.Zombies.PerHour, c.Zombies.Drift, VIEW, ZFAR, game.ActiveRing)
	return true
}

// envStep: every tick. Re-reads the config when it changed; the weather, temperature and lying snow follow the climate.
func (w *World) envStep(dt float64) {
	e := w.env
	if e == nil {
		return
	}
	changed := false
	if e.checkT -= dt; e.checkT <= 0 {
		e.checkT = 3
		changed = w.readEnv()
	}
	old := e.weather
	w.weatherNow()
	e.snow = game.SnowStep(e.snow, e.weather, e.temp, w.clock.Hours, dt*w.rate)
	e.frost = game.FrostStep(e.frost, e.weather, e.temp, dt)
	if changed || e.weather != old || math.Abs(e.temp-e.sentT) >= 0.5 || math.Abs(e.snow-e.sentS) >= 0.5 || (e.snow == 0) != (e.sentS == 0) ||
		math.Abs(e.frost-e.sentF) >= 0.5 || (e.frost == 0) != (e.sentF == 0) {
		w.all(w.envMsg())
	}
}

// weatherNow: the weather and outside temperature at the world clock (the config may fix either).
func (w *World) weatherNow() {
	e := w.env
	c := e.conf.Weather
	d, h := w.clock.Day, w.clock.Hours
	if c.Mode == "fixed" {
		e.weather = c.Fixed
	} else {
		e.weather = e.clim.Weather(d, h)
	}
	if c.FixedTemp != nil {
		e.temp = *c.FixedTemp
	} else if c.Mode == "fixed" {
		e.temp = e.clim.Temp(d, h)
		if e.weather == "snow" && e.temp > -0.5 { // a fixed snowfall needs the cold it falls in
			e.temp = -0.5 - math.Mod(math.Abs(e.temp), 3)
		}
	} else {
		e.temp = e.clim.Temp(d, h)
	}
}

// OutsideTemp: the outside air (°C) now.
func (w *World) OutsideTemp() float64 {
	if w.env == nil {
		return 15
	}
	return w.env.temp
}

// applyLimits: the distances, the zombie numbers and their wandering from the config (clamped to sane values).
func (w *World) applyLimits() {
	c := &w.env.conf
	VIEW = clampf(orf(c.Distance.View, 450), 100, 1500)
	ZFAR = clampf(orf(c.Distance.Zombies, 150), 40, 400)
	game.ActiveRing = int(clampf(float64(c.Distance.SimTiles), 1, 3))
	game.MaxZombies = int(clampf(float64(c.Zombies.Max), 0, 20000))
	game.CorpseLife = clampf(c.Zombies.CorpseMinutes, 0, 1e6) * 60
	bodyDays = clampf(c.Players.BodyDays, 0, 1e6)
	game.MaxCorpses = int(clampf(float64(orf(float64(c.Zombies.MaxCorpses), 3000)), 50, 20000))
	if w.sim != nil {
		w.sim.Density = clampf(c.Zombies.Density, 0, 5)
		w.sim.Mig = game.Migration{Respawn: c.Zombies.Respawn, PerHour: clampf(c.Zombies.PerHour, 0, 100), Drift: c.Zombies.Drift,
			Outside: func(x, z float64) bool { return w.env.dist.At(x, z) == 0 },
			CX:      w.env.centre[0], CZ: w.env.centre[1], Pull: clampf(c.Zombies.Pull, 0, 1), Leave: c.Zombies.Migrate}
	}
}

func orf(v, d float64) float64 {
	if v == 0 {
		return d
	}
	return v
}

func (w *World) envMsg() msg {
	e := w.env
	if e == nil {
		return msg{"t": "env"}
	}
	p := e.conf.Power
	e.sentT, e.sentS, e.sentF = e.temp, e.snow, e.frost
	return msg{"t": "env", "power": msg{"mode": p.Mode, "first": e.power.Conf.First, "last": e.power.Conf.Last, "seed": seedOr(p.Seed), "over": p.Over},
		"water": msg{"mode": e.conf.Water.Mode, "offDay": e.conf.Water.OffDay}, "weather": e.weather,
		"temp": math.Round(e.temp*10) / 10, "snow": math.Round(e.snow*10) / 10, "frost": math.Round(e.frost*10) / 10, "dpm": e.clim.DaysPerMonth,
		"pvp": e.conf.Players.PvP, "view": VIEW}
}

func seedOr(s uint32) uint32 {
	if s == 0 {
		return WORLDSEED
	}
	return s
}

// powerAt: the grid supplies this point now (or a running generator does).
func (w *World) powerAt(x, z float64) bool {
	for _, g := range w.gens {
		if g.Until > w.now() && (x-g.X)*(x-g.X)+(z-g.Z)*(z-g.Z) < g.R*g.R {
			return true
		}
	}
	if w.env == nil {
		return true
	}
	return w.env.power.Level(w.env.dist.At(x, z), w.now()) > 0
}

// powerFailDay: when the district at this point loses power for good (fridges stop).
func (w *World) powerFailDay(x, z float64) float64 {
	if w.env == nil {
		return 3
	}
	return w.env.power.FailDay(w.env.dist.At(x, z))
}

func (w *World) waterOn() bool {
	if w.env == nil {
		return true
	}
	switch w.env.conf.Water.Mode {
	case "on":
		return true
	case "off":
		return false
	}
	return w.now() < w.env.conf.Water.OffDay
}

func (w *World) raining() bool { return w.env != nil && w.env.weather == "rain" }
