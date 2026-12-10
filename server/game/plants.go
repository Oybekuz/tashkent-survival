package game

import "math"

// Crops: what grows from what, how long it takes and what it gives (public/src/items.js has the seed packets). A plant needs warmth
// (it grows above +8 °C, best from +20; a hard frost kills it, a lit fire close by keeps it alive in winter) and water (rain, or a
// player waters it; the soil dries faster in the heat). Times are in game days.
type Crop struct {
	ID, Name, Seed, Out string
	Days                float64
	Min, Max            int
}

var Crops = map[string]*Crop{
	"potato":     {ID: "potato", Name: "Potatoes", Seed: "potato", Out: "potato", Days: 5, Min: 4, Max: 7},
	"carrot":     {ID: "carrot", Name: "Carrots", Seed: "seeds_carrot:u", Out: "carrot", Days: 4, Min: 3, Max: 5},
	"onion":      {ID: "onion", Name: "Onions", Seed: "seeds_onion:u", Out: "onion", Days: 4, Min: 3, Max: 5},
	"tomato":     {ID: "tomato", Name: "Tomatoes", Seed: "seeds_tomato:u", Out: "tomato", Days: 6, Min: 4, Max: 8},
	"watermelon": {ID: "watermelon", Name: "Watermelons", Seed: "seeds_watermelon:u", Out: "watermelon", Days: 7, Min: 1, Max: 2},
}

// Plant: one planted bed. Stage 0..1 (ripe at 1), Water 0..1 (soil moisture), Health 0..1 (dead at 0).
type Plant struct {
	ID     string  `json:"id"`
	Crop   string  `json:"crop"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Z      float64 `json:"z"`
	Stage  float64 `json:"stage"`
	Water  float64 `json:"water"`
	Health float64 `json:"health"`
	By     int64   `json:"by,omitempty"`
}

func (p *Plant) Dead() bool { return p.Health <= 0 }

// Grow advances a plant by gh game hours. air: the air at the plant (°C); heat: a lit fire within a few metres; precip: "rain",
// "snow" or ""; covered: something over it (no rain reaches it).
func (p *Plant) Grow(air float64, heat bool, precip string, covered bool, gh float64) {
	if heat {
		air += 15
	}
	if !covered {
		switch precip {
		case "rain":
			p.Water += 0.4 * gh
		case "snow":
			p.Water += 0.05 * gh
		}
	}
	if air > 0 {
		p.Water -= (0.015 + math.Max(0, air-15)*0.003) * gh
	}
	p.Water = math.Max(0, math.Min(1, p.Water))
	if p.Dead() {
		return
	}
	switch {
	case air < -1:
		p.Health -= 0.25 * gh // a hard frost: a few hours
	case p.Water < 0.05:
		p.Health -= 0.03 * gh // dry soil: about a day and a half
	case air > 38:
		p.Health -= 0.02 * gh
	default:
		p.Health += 0.02 * gh
	}
	p.Health = math.Max(0, math.Min(1, p.Health))
	c := Crops[p.Crop]
	if p.Dead() || c == nil || p.Stage >= 1 || p.Water < 0.05 || air <= 8 {
		return
	}
	f := math.Min(1, (air-8)/12)
	if air > 32 {
		f *= 0.5
	}
	p.Stage = math.Min(1, p.Stage+gh/(c.Days*24)*f*(0.5+0.5*p.Health))
}

// Yield: how much a ripe plant gives (more when it was kept healthy); r 0..1 random.
func (p *Plant) Yield(r float64) int {
	c := Crops[p.Crop]
	if c == nil || p.Stage < 1 || p.Dead() {
		return 0
	}
	return c.Min + int(math.Round(float64(c.Max-c.Min)*p.Health*r))
}
