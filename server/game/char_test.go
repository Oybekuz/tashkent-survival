package game

import (
	"encoding/json"
	"math/rand"
	"testing"
)

func TestCharRules(t *testing.T) {
	rng := rand.New(rand.NewSource(1))
	c := NewChar("builder", 0)
	if !c.Has("hammer") || c.Count("nails") != 12 || !c.Has("water") {
		t.Fatalf("builder kit: %v", c.Inv)
	}
	if c.Worn["torso"] == 0 || c.Worn["legs"] == 0 || c.Worn["feet"] == 0 {
		t.Fatalf("clothes not worn: %v", c.Worn)
	}
	if w := c.Weapon(); w == nil || w.ID != "hammer" {
		t.Fatalf("weapon: %v", w)
	}
	if c.Lv("carpentry") != 3 {
		t.Fatal("carpentry level")
	}
	// drinking takes one use and quenches thirst
	c.Thirst = 50
	water := c.first("water")
	u0 := *water.U
	if !c.Use(water, 0, rng) || *water.U != u0-1 || c.Thirst >= 50 {
		t.Fatalf("drink: thirst %.1f uses %.0f", c.Thirst, *water.U)
	}
	// a recipe without its materials is refused; with them it consumes and makes
	if c.Craft(Recipes["spear"], false, 0) {
		t.Fatal("spear without plank or knife")
	}
	c.Add(MakeItem("plank", 2, 0))
	c.Add(MakeItem("pichoq", 1, 0))
	if !c.Craft(Recipes["spear"], false, 0) || !c.Has("spear") || c.Count("plank") != 1 {
		t.Fatalf("spear: %v", c.Inv)
	}
	if c.Craft(Recipes["shashlik"], false, 0) {
		t.Fatal("cooking needs heat")
	}
	// stacks merge, a split gets a new id
	n := c.first("nails")
	part := c.Remove(n, 5)
	if part.UID == n.UID || part.Q != 5 || n.Q != 7 {
		t.Fatal("split")
	}
	c.Add(part)
	if c.Count("nails") != 12 {
		t.Fatal("merge")
	}
	// zombie hits wound or are stopped by clothing; enough of them kill
	for i := 0; i < 60 && !c.Dead; i++ {
		c.ZombieHit(i%2 == 0, 2, rng)
	}
	if !c.Dead || c.Cause != "the infected" {
		t.Fatalf("still alive after 60 hits: hp %.1f", c.HP)
	}
	// thirst kills in time; a healthy, fed character heals
	d := NewChar("unemployed", 0)
	d.HP = 50
	d.Tick(2, false, "", rng)
	if d.HP <= 50 {
		t.Fatal("no healing")
	}
	d.Thirst = 99
	for i := 0; i < 400 && !d.Dead; i++ {
		d.Tick(0.5, false, "", rng)
	}
	if !d.Dead {
		t.Fatal("thirst did not kill")
	}
	// a saved character loads back with the same items
	e := NewChar("police", 0)
	b, _ := json.Marshal(e)
	f := LoadChar(b)
	if f == nil || len(f.Inv) != len(e.Inv) || f.Weapon() == nil || *f.Weapon().M != 8 {
		t.Fatal("save / load")
	}
}

// ripping clothes into rags: the item chosen in the menu is used, worn clothes never are
func TestCraftRipChosen(t *testing.T) {
	c := NewChar("unemployed", 0)
	worn := c.Worn["torso"]
	r := Recipes["ripcloth"]
	if r == nil {
		t.Fatal("no ripcloth recipe")
	}
	if c.Craft(r, false, 0) || c.Has("rag") { // only worn clothes: nothing to rip
		t.Fatalf("ripped worn clothes: %v", c.Inv)
	}
	a, b := MakeItem("tshirt", 1, 0), MakeItem("shirt", 1, 0)
	c.Add(a)
	c.Add(b)
	if !c.Craft(r, false, 0, b.UID) || c.Count("rag") != 3 {
		t.Fatalf("rip chosen: rags %.0f", c.Count("rag"))
	}
	if c.Has("shirt") || !c.Has("tshirt") || c.Worn["torso"] != worn {
		t.Fatalf("wrong item ripped: %v worn %v", c.Inv, c.Worn)
	}
	if c.Craft(r, false, 0, c.Worn["legs"]) { // worn jeans, chosen: refused
		t.Fatal("ripped the worn jeans")
	}
	if !c.Craft(r, false, 0) || c.Count("tshirt") != 1 || c.first("tshirt").UID != worn || c.Worn["torso"] != worn || c.Count("rag") != 6 {
		t.Fatalf("rip any: %v worn %v", c.Inv, c.Worn)
	}
}
