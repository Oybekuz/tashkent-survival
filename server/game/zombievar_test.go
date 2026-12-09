package game

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// Variants: about half women, every variant shows up, police zombies wear the police uniform, a dead zombie in a protective
// suit still has the suit on.
func TestZombieVariants(t *testing.T) {
	if len(ZombieVariants) == 0 {
		t.Fatal("no zombie variants in items.json")
	}
	seen, fem := map[string]int{}, 0
	const n = 20000
	for s := int64(0); s < n; s++ {
		i := PickVariant(s*7919+13, false)
		v := ZombieVariants[i]
		seen[v.ID]++
		f := VariantSex(s*7919+13, i)
		if (v.Sex == "f" && f != 1) || (v.Sex == "m" && f != 0) {
			t.Fatalf("variant %s with sex %d", v.ID, f)
		}
		fem += f
	}
	if fem < n*45/100 || fem > n*55/100 {
		t.Errorf("women: %d of %d", fem, n)
	}
	for _, v := range ZombieVariants {
		if v.W > 0 && seen[v.ID] == 0 {
			t.Errorf("variant %s never picked", v.ID)
		}
		for _, d := range v.Drops {
			if Items[rawStr(d[0])] == nil {
				t.Errorf("variant %s drops unknown item %s", v.ID, rawStr(d[0]))
			}
		}
	}
	if ZombieVariants[PickVariant(5, true)].ID != "police" {
		t.Error("police zombie not in uniform")
	}
	hz := -1
	for i, v := range ZombieVariants {
		if v.ID == "hazmat" {
			hz = i
		}
	}
	suit := false
	for _, it := range VariantDrops(hz, 1234, 1, 0) {
		suit = suit || it.ID == "hazmat"
	}
	if !suit {
		t.Error("no protective suit on a dead hazmat zombie")
	}
}

// Women's clothes cannot be worn (every character is a man for now); other clothes can, and come off again.
func TestWearWomensClothes(t *testing.T) {
	c := NewChar("", 0)
	for _, id := range []string{"dress", "skirt", "headscarf"} {
		if Items[id] == nil || Items[id].Fem == 0 {
			t.Fatalf("%s is not marked as women's clothing", id)
		}
		it := &Item{UID: int64(len(c.Inv) + 100), ID: id}
		c.Inv = append(c.Inv, it)
		if c.Wear(it) || c.IsWorn(it) {
			t.Errorf("a man put on %s", id)
		}
	}
	it := &Item{UID: 999, ID: "hazmat"}
	c.Inv = append(c.Inv, it)
	if !c.Wear(it) || !c.IsWorn(it) {
		t.Error("could not put on the protective suit")
	}
	if !c.Wear(it) || c.IsWorn(it) {
		t.Error("could not take off the protective suit")
	}
}

// A dead zombie drops the hats, gloves, bags and vests the browsers drew on it: VariantDrops rolls as variantRoll in
// public/src/items.js (testdata/zombievar.json written by node tools/export_fixtures.mjs).
func TestVariantDropParity(t *testing.T) {
	b, err := os.ReadFile("testdata/zombievar.json")
	if err != nil {
		t.Skip("no fixture")
	}
	var cases [][4]any
	json.Unmarshal(b, &cases)
	for _, c := range cases {
		i, lk, fem, want := int(c[0].(float64)), uint32(c[1].(float64)), int(c[2].(float64)), c[3].(string)
		var ids []string
		for _, it := range VariantDrops(i, lk, 1, fem) {
			ids = append(ids, it.ID)
		}
		if got := strings.Join(ids, ","); got != want {
			t.Errorf("variant %d look %d fem %d:\n go %s\n js %s", i, lk, fem, got, want)
		}
	}
}
