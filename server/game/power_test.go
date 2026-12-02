package game

import (
	"encoding/json"
	"math"
	"os"
	"testing"
)

// The server's power schedule gives the same levels as public/src/w/power.js (testdata/power.json written by node).
func TestPowerParity(t *testing.T) {
	b, err := os.ReadFile("testdata/power.json")
	if err != nil {
		t.Skip("no fixture")
	}
	var f struct {
		Names []string `json:"names"`
		Power []struct {
			Seed uint32 `json:"seed"`
			O    struct {
				First float64           `json:"first"`
				Last  float64           `json:"last"`
				Over  map[string]string `json:"over"`
			} `json:"o"`
			Lv []float64 `json:"lv"`
		} `json:"power"`
	}
	if err := json.Unmarshal(b, &f); err != nil {
		t.Fatal(err)
	}
	for _, c := range f.Power {
		p := NewPower(f.Names, PowerConf{Mode: "schedule", First: c.O.First, Last: c.O.Last, Over: c.O.Over}, c.Seed)
		k, n := 0, len(f.Names)
		for tt := 0.0; tt < 24; tt += 0.0137 {
			for di := 0; di < n; di++ {
				if got := p.Level(di, tt); math.Abs(got-c.Lv[k]) > 1e-5 {
					t.Fatalf("seed %d district %d t %.4f: go %.6f js %.6f", c.Seed, di, tt, got, c.Lv[k])
				}
				k++
			}
		}
	}
}
