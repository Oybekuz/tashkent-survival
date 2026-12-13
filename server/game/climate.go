package game

// The calendar and the weather of Tashkent: the date of a game day, the outside air temperature at any moment, and what falls
// from the sky. Everything is a function of the world seed, the day and the hour (no state), so a restart, a fixed-weather
// test or a later day gives the same answer; only the snow lying on the ground is integrated over time (SnowStep).
//
// Day 0 is 1 September. A month lasts DaysPerMonth game days (data/game.json "calendar"; default 10, so a year is 120 days).
// Monthly means are Tashkent's 1991-2020 normals (design/wip/climate/PLAN.md): mean daily minimum / maximum, days with
// precipitation, hours of sunshine. On top: a smooth day-to-day anomaly, rare winter cold waves, a daily curve (coldest at
// 06:00, warmest at 15:00) flattened by cloud and rain, and precipitation spells on wet days, snow when the air is below +0.5 °C.

import "math"

// months from January
var climMin = [12]float64{-1.2, 0.2, 5.5, 10.1, 14.3, 18.5, 20.1, 18.4, 13.4, 8.3, 3.7, -0.1}
var climMax = [12]float64{7.3, 9.7, 16.2, 22.3, 28.1, 33.6, 36.0, 34.8, 29.6, 22.2, 14.2, 8.7}
var climWet = [12]float64{8, 8, 9, 8, 5, 3, 1, 0.3, 0.5, 3, 6, 8} // days with precipitation of 30
var climSun = [12]float64{3.5, 4.5, 5.5, 7.5, 10, 12, 12.5, 11.5, 9.5, 7, 4.5, 3.5}
var monthLen = [12]int{31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31}

// MonthNames from January.
var MonthNames = [12]string{"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"}

const startMonth = 8 // day 0 is in September

type Climate struct {
	Seed         int64
	DaysPerMonth int
}

func NewClimate(seed int64, daysPerMonth int) *Climate {
	if daysPerMonth < 1 {
		daysPerMonth = 10
	}
	return &Climate{Seed: seed, DaysPerMonth: daysPerMonth}
}

// MonthPos: months since 1 January of the first year (fractional), at day d and hour h.
func (c *Climate) MonthPos(d int, h float64) float64 {
	return startMonth + (float64(d)+h/24)/float64(c.DaysPerMonth)
}

// Date: month (0 = January), day of the month (1..), year (0 = the outbreak's year) at day d.
func (c *Climate) Date(d int) (month, dom, year int) {
	m := startMonth + d/c.DaysPerMonth
	month, year = m%12, m/12
	dom = 1 + (d%c.DaysPerMonth)*monthLen[month]/c.DaysPerMonth
	return
}

// Season: 0 winter (Dec-Feb), 1 spring, 2 summer, 3 autumn.
func Season(month int) int { return ((month + 1) % 12) / 3 }

func h01(seed int64, a, b int) float64 {
	x := uint64(seed)*0x9e3779b97f4a7c15 ^ uint64(int64(a))*0xbf58476d1ce4e5b9 ^ uint64(int64(b))*0x94d049bb133111eb
	x ^= x >> 31
	x *= 0xd6e8feb86659fd93
	x ^= x >> 29
	x *= 0x94d049bb133111eb
	x ^= x >> 32
	return float64(x>>11) / float64(1<<53)
}

// monthly value at a fractional month position, cosine-interpolated between month middles
func monthly(tab *[12]float64, pos float64) float64 {
	p := pos - 0.5
	i := int(math.Floor(p))
	t := p - float64(i)
	t = (1 - math.Cos(t*math.Pi)) / 2
	a, b := tab[((i%12)+12)%12], tab[(((i+1)%12)+12)%12]
	return a + (b-a)*t
}

// anomaly: smooth day-to-day departure from the normal (°C), knots every game day
func (c *Climate) anomaly(d int, h float64) float64 {
	k := func(day int) float64 {
		s := 0.0
		for i := 0; i < 3; i++ { // roughly normal, sd about 3 °C
			s += h01(c.Seed, day, 11+i)
		}
		return (s - 1.5) * 6
	}
	t := h / 24
	t = t * t * (3 - 2*t)
	return k(d)*(1-t) + k(d+1)*t
}

// coldWave: extra cold (°C, negative) of a winter cold wave; about one winter in three has one, a few days long, -8..-14 °C
// on top of the normal (nights then reach -10..-17 °C).
func (c *Climate) coldWave(d int, h float64) float64 {
	pos := c.MonthPos(d, h)
	year := int(math.Floor((pos + 1) / 12)) // the winter that starts in December of year-1
	if h01(c.Seed, year, 101) > 0.35 {
		return 0
	}
	start := float64(year*12-1) + 0.3 + h01(c.Seed, year, 102)*2.2 // months: from early December to late February
	dur := (3 + h01(c.Seed, year, 103)*4) / float64(c.DaysPerMonth)
	if dur > 0.6 {
		dur = 0.6
	}
	x := (pos - start) / dur
	if x <= 0 || x >= 1 {
		return 0
	}
	return -(8 + h01(c.Seed, year, 104)*6) * math.Sin(x*math.Pi)
}

// Weather at day d, hour h: "clear" | "cloudy" | "rain" | "snow" | "fog".
func (c *Climate) Weather(d int, h float64) string {
	pos := c.MonthPos(d, h)
	m := ((int(math.Floor(pos)) % 12) + 12) % 12
	pWet := monthly(&climWet, pos) / 30
	if h01(c.Seed, d, 21) < pWet { // a wet day: one or two spells of precipitation, cloud around them
		for s := 0; s < 2; s++ {
			if s == 1 && h01(c.Seed, d, 26) < 0.5 {
				break
			}
			a := h01(c.Seed, d, 22+2*s) * 24
			l := 2 + h01(c.Seed, d, 23+2*s)*7
			in := func(x float64) bool { return x >= a && x < a+l || x+24 >= a && x+24 < a+l }
			if in(h) {
				if c.airTemp(d, h, true) < 0.5 {
					return "snow"
				}
				return "rain"
			}
			if in(h+2) || in(h-1.5) {
				return "cloudy"
			}
		}
	}
	if h01(c.Seed, d-1, 21) < monthly(&climWet, c.MonthPos(d-1, 12))/30 && h < 3 { // the tail of yesterday's late spells
		return "cloudy"
	}
	cloudy := 1 - monthly(&climSun, pos)/13 // winter skies are mostly grey
	if (m >= 10 || m <= 2) && h > 4.5 && h < 9.5 && h01(c.Seed, d, 31) < 0.18 && c.airTemp(d, 6, false) < 4 {
		return "fog"
	}
	if h01(c.Seed, d, 32) < cloudy*0.8 {
		return "cloudy"
	}
	return "clear"
}

// Temp: outside air temperature (°C) at day d, hour h.
func (c *Climate) Temp(d int, h float64) float64 {
	w := c.Weather(d, h)
	return c.airTemp(d, h, w == "rain" || w == "snow" || w == "cloudy" || w == "fog")
}

func (c *Climate) airTemp(d int, h float64, grey bool) float64 {
	pos := c.MonthPos(d, h)
	lo, hi := monthly(&climMin, pos), monthly(&climMax, pos)
	mid, amp := (lo+hi)/2, (hi-lo)/2
	if grey {
		amp *= 0.45
		mid -= 1.2
	} else { // clear days make up for the grey ones, so the month's means stay at the normals
		g := math.Min(0.85, 0.8*(1-monthly(&climSun, pos)/13)+monthly(&climWet, pos)/30)
		amp *= 1 + 0.3*g
		mid += 0.6 * g
	}
	// daily curve: -1 at 06:00, +1 at 15:00 (rising for 9 hours, falling for 15)
	var s float64
	x := math.Mod(h-6+24, 24)
	if x < 9 {
		s = -math.Cos(x / 9 * math.Pi)
	} else {
		s = math.Cos((x - 9) / 15 * math.Pi)
	}
	return mid + amp*s + c.anomaly(d, h) + c.coldWave(d, h)
}

// SnowStep: snow lying on open ground (cm) after dt game hours of weather w at temperature t (°C), hour h: grows while it
// snows, melts above 0 °C (faster in sun and rain), packs down slowly.
func SnowStep(snow float64, w string, t, h, dt float64) float64 {
	switch {
	case w == "snow":
		snow += dt * 1.2
	case t > 0:
		k := 0.25
		if w == "rain" {
			k = 0.8
		} else if w == "clear" && h > 9 && h < 17 {
			k = 0.5
		}
		snow -= dt * t * k
	default:
		snow -= dt * 0.01
	}
	return math.Max(0, math.Min(60, snow))
}

// FrostStep: window frost, in minutes of snowfall (real seconds dt, not game time: the owner asked for windows that ice over
// 10-20 minutes after the snow starts; each window has its own point in that range, see the glass shader in mats.js). It grows
// while it snows, holds in a hard frost (below -3 °C), thaws twice as fast as it grew once it is above freezing, slowly between.
func FrostStep(frost float64, w string, t, dt float64) float64 {
	m := dt / 60
	switch {
	case w == "snow":
		frost += m
	case t > 0:
		frost -= 2 * m
	case t > -3:
		frost -= 0.25 * m
	}
	return math.Max(0, math.Min(30, frost))
}
