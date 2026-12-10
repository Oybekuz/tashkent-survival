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
