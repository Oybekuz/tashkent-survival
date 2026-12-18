package game

import "math"

// Body heat. The air temperature (climate.go) is moderated by shelter: an unheated building keeps out the wind and holds some
// warmth; in a car the body meets the cabin's own air (CabinStep). Clothing adds warmth (items.js `warm`, one item per
// slot), wet clothes keep only part of it, moving warms, a fire / stove / tandoor within reach warms a lot. Below a felt 14 °C
// the body cools in proportion; above it, it warms back to 37. Under 36 °C the cold burns food and tires; under 35 °C
// (hypothermia) it does damage, faster the colder. Clothes get wet in rain and snow outside and dry by the air and fires.
// The rates are per game hour (a game hour is 2.5 real minutes at the default 60-minute day).

type HeatEnv struct {
	Air     float64 // outside air, °C (in a car: the cabin's)
	Precip  string  // "rain" | "snow" | ""
	Shelter bool    // inside a building (or the metro, Map.Sheltered)
	Roof    bool    // under a roof in the outside air (an elevated metro platform): dry, the air as outside
	Car     bool    // in a car
	Heat    bool    // a lit fire, a stove with power or a tandoor with a fire within reach
	Sprint  bool
	Moving  bool
}

// Warmth: °C the worn clothes add.
func (c *Char) Warmth() float64 {
	w := 0.0
	for _, uid := range c.Worn {
		if it := c.Item(uid); it != nil {
			if d := Items[it.ID]; d != nil {
				w += d.Warm
			}
		}
	}
	return w
}

// ShelterAir: the air a body in a building / car meets, from the outside air.
func ShelterAir(air float64, shelter, car bool) float64 {
	switch {
	case car:
		return air
	case shelter:
		return air*0.6 + 6
	}
	return air
}

func (c *Char) Heat(gh float64, e HeatEnv) {
	if c.Dead || gh <= 0 {
		return
	}
	covered := e.Shelter || e.Car || e.Roof
	air := ShelterAir(e.Air, e.Shelter, e.Car)
	switch {
	case !covered && e.Precip == "rain":
		c.Wet += gh * 25
	case !covered && e.Precip == "snow":
		c.Wet += gh * 8
	case e.Heat:
		c.Wet -= gh * 60
	default:
		k := 8 + math.Max(0, air-10)
		if covered {
			k += 7
		}
		c.Wet -= gh * k
	}
	c.Wet = math.Max(0, math.Min(100, c.Wet))
	felt := air + c.Warmth()*(1-0.6*c.Wet/100)
	if e.Heat {
		felt += 18
	}
	if e.Sprint {
		felt += 5
	} else if e.Moving {
		felt += 1.5
	}
	if c.Sleeping {
		felt -= 2
	}
	c.Felt = felt
	if felt < 14 {
		c.Body -= gh * (14 - felt) * 0.05
	} else {
		c.Body += gh * (1.5 + (felt-14)*0.1)
	}
	c.Body = math.Max(25, math.Min(37, c.Body))
	if felt > 32 { // heat: sweat
		c.Thirst = math.Min(100, c.Thirst+gh*(felt-32)*0.15)
	}
	if c.Body < 36 {
		c.Hunger = math.Min(100, c.Hunger+gh*0.8)
		c.Fatigue = math.Min(100, c.Fatigue+gh*(37-c.Body)*0.8)
	}
	switch {
	case c.Body < 35 && c.ColdMsg < 2:
		c.ColdMsg = 2
		c.note("You are shivering hard: get warm or the cold will kill you.", "bad")
	case c.Body < 36 && c.ColdMsg < 1:
		c.ColdMsg = 1
		c.note("You are getting cold.", "bad")
	case c.Body >= 36.6:
		c.ColdMsg = 0
	}
	if c.Body < 35 {
		c.Hurt(gh*(35-c.Body)*5, "the cold")
	}
}

// CabinStep: a car's cabin air after gh game hours. It follows the outside air (plus the sun on a parked car) faster the worse
// the insulation (ins 0..1, already lowered for broken windows); with the engine running the heater / air conditioning pulls
// it toward 21 °C, so a well insulated car stays warm in a frost and a draughty one only takes the edge off.
func CabinStep(cab, out, ins float64, heater bool, sun, gh float64) float64 {
	loss := 0.3 + 3*(1-ins)
	target, rate := out+sun, loss
	if heater {
		const h = 3.0
		target, rate = (h*21+loss*out)/(h+loss), h+loss
	}
	return target + (cab-target)*math.Exp(-rate*gh)
}
