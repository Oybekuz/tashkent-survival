package game

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
)

// The Go roll gives the same items as rollLoot in public/src/items.js (testdata/loot.json written by node).
func TestLootParity(t *testing.T) {
	b, err := os.ReadFile("testdata/loot.json")
	if err != nil {
		t.Skip("no fixture")
	}
	var cases [][4]any
	json.Unmarshal(b, &cases)
	for _, c := range cases {
		typ, kind, seed, want := c[0].(string), int(c[1].(float64)), uint32(c[2].(float64)), c[3].(string)
		var parts []string
		for _, it := range RollLoot(typ, kind, seed, 3, LootOpts{}) {
			s := fmt.Sprintf("%sx%d", it.ID, it.Q)
			if it.C != nil {
				s += fmt.Sprintf("c%g", *it.C)
			}
			if it.U != nil {
				s += fmt.Sprintf("u%g", *it.U)
			}
			if it.M != nil {
				s += fmt.Sprintf("m%d", *it.M)
			}
			parts = append(parts, s)
		}
		if got := strings.Join(parts, ","); got != want {
			t.Errorf("%s@%d seed %d:\n go %s\n js %s", typ, kind, seed, got, want)
		}
	}
}
