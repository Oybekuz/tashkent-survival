package game

import "testing"

func TestHeat(t *testing.T) {
	dress := func(ids ...string) *Char {
		c := blankChar()
		for _, id := range ids {
			it := c.Add(MakeItem(id, 1, 0))
			c.Worn[Items[id].Slot] = it.UID
		}
		return c
	}
	// a T-shirt at -5 °C outside: cold within an hour or two, hypothermia in a few hours
	c := dress("tshirt", "trousers", "shoes")
	for i := 0; i < 20; i++ {
		c.Heat(0.1, HeatEnv{Air: -5})
	}
	if c.Body > 36.2 || c.Body < 35 {
		t.Fatalf("T-shirt, -5 °C, 2 h: body %.2f", c.Body)
	}
	// a winter outfit at -10 °C stays warm
	w := dress("coat", "beanie", "jeans", "boots", "leathergloves")
	for i := 0; i < 40; i++ {
		w.Heat(0.1, HeatEnv{Air: -10, Moving: true})
	}
	if w.Body < 36.9 {
		t.Fatalf("winter outfit, -10 °C: body %.2f (warmth %.1f)", w.Body, w.Warmth())
	}
	// rain soaks, a fire dries and warms
	c.Heat(2, HeatEnv{Air: 2, Precip: "rain"})
	if c.Wet < 49 {
		t.Fatalf("2 h of rain: wet %.0f", c.Wet)
	}
	for i := 0; i < 20; i++ {
		c.Heat(0.1, HeatEnv{Air: -5, Heat: true})
	}
	if c.Wet > 0 || c.Body < 36.5 {
		t.Fatalf("by a fire: wet %.0f body %.2f", c.Wet, c.Body)
	}
	// left in the cold, hypothermia kills
	for i := 0; i < 200 && !c.Dead; i++ {
		c.Heat(0.1, HeatEnv{Air: -12})
	}
	if !c.Dead || c.Cause != "the cold" {
		t.Fatalf("a T-shirt at -12 °C for 20 h: dead %v cause %q", c.Dead, c.Cause)
	}
}

func TestCabin(t *testing.T) {
	run := func(ins float64, heater bool) float64 {
		cab := -10.0
		for i := 0; i < 40; i++ {
			cab = CabinStep(cab, -10, ins, heater, 0, 0.1)
		}
		return cab
	}
	good, bad := run(0.85, true), run(0.25, true)
	if good < 14 || bad > 10 || bad < 3 {
		t.Fatalf("heater at -10 °C for 4 h: good car %.1f, draughty car %.1f", good, bad)
	}
	// a warm cabin cools slowly in a good car, fast in a bad one, once the engine stops
	g, b := CabinStep(20, -10, 0.85, false, 0, 0.5), CabinStep(20, -10, 0.25, false, 0, 0.5)
	if g < 10 || b > 0 {
		t.Fatalf("engine off half an hour at -10 °C: good %.1f, bad %.1f", g, b)
	}
}

func TestZombieCold(t *testing.T) {
	s := &Sim{Air: 20}
	z := &Zombie{Seed: 7}
	if k := s.coldK(z); k != 1 {
		t.Fatalf("warm day: %.2f", k)
	}
	s.Air = -15
	if k := s.coldK(z); k > 0.56 || k < 0.54 {
		t.Fatalf("-15 °C outside: %.2f", k)
	}
	if k := s.coldK(&Zombie{Seed: 10}); k != 1 {
		t.Fatalf("one in five does not care: %.2f", k)
	}
	n := 0
	for i := int64(0); i < 1000; i++ {
		if s.coldK(&Zombie{Seed: i * 7919}) < 1 {
			n++
		}
	}
	if n < 750 || n > 850 {
		t.Fatalf("%d of 1000 slowed by the cold", n)
	}
}

func TestFillClean(t *testing.T) {
	c := blankChar()
	c.Add(MakeItem("bottle", 3, 0))
	if used := c.FillClean(4); used != 3 || c.Count("water") != 2 || c.Count("bottle") != 1 {
		t.Fatalf("4 L for 3 bottles: used %.1f, water %.0f, bottles %.0f", used, c.Count("water"), c.Count("bottle"))
	}
	if used := c.FillClean(10); used != 1.5 || c.Count("bottle") != 0 {
		t.Fatalf("the last bottle: used %.1f", used)
	}
}

func TestPlantGrow(t *testing.T) {
	run := func(air float64, heat bool, precip string, hours int) *Plant {
		p := &Plant{Crop: "tomato", Water: 1, Health: 1}
		for i := 0; i < hours*10; i++ {
			p.Grow(air, heat, precip, false, 0.1)
			if i%240 == 0 && precip == "" {
				p.Water = 1 // watered once a day
			}
		}
		return p
	}
	if p := run(24, false, "", 7*24); p.Stage < 1 || p.Dead() {
		t.Fatalf("warm and watered, 7 days: stage %.2f health %.2f", p.Stage, p.Health)
	}
	if p := run(5, false, "", 3*24); p.Stage > 0 || p.Dead() {
		t.Fatalf("cool: no growth, alive: stage %.2f health %.2f", p.Stage, p.Health)
	}
	if p := run(-6, false, "", 6); !p.Dead() {
		t.Fatalf("frost kills: health %.2f", p.Health)
	}
	if p := run(-6, true, "", 24); p.Dead() || p.Stage <= 0 {
		t.Fatalf("a fire beside it in winter: stage %.2f health %.2f", p.Stage, p.Health)
	}
	dry := &Plant{Crop: "carrot", Water: 0.3, Health: 1}
	for i := 0; i < 72*10; i++ {
		dry.Grow(30, false, "", false, 0.1)
	}
	if !dry.Dead() {
		t.Fatalf("never watered at 30 °C for 3 days: health %.2f", dry.Health)
	}
}

func TestPlaceVariant(t *testing.T) {
	med := 0
	for i := int64(0); i < 2000; i++ {
		v := ZombieVariants[PickVariantAt(i*7919+3, false, "MED", true)].ID
		if v == "doctor" || v == "scrubs" {
			med++
		}
	}
	if med < 1200 || med > 1500 {
		t.Fatalf("in a hospital: %d of 2000 in medical clothes", med)
	}
	for i := int64(0); i < 50; i++ {
		if PickVariantAt(i, false, "", false) != PickVariant(i, false) {
			t.Fatal("no place: the plain roll")
		}
	}
}
