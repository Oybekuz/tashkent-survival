package game

import (
	"encoding/json"
	"math"
	"os"
	"testing"
)

// The server rolls each parked car as public/src/cartypes.js does (testdata/cars.json written by node).
func TestCarParity(t *testing.T) {
	b, err := os.ReadFile("testdata/cars.json")
	if err != nil {
		t.Skip("no fixture")
	}
	var cases [][]any
	_ = json.Unmarshal(b, &cases)
	for _, c := range cases {
		id := c[0].(string)
		r := RollCar(id)
		if r.Type.ID != c[1].(string) || r.Wreck != c[2].(bool) || r.Key != int(c[3].(float64)) || r.Locked != int(c[4].(float64)) || r.Alarm != int(c[5].(float64)) ||
			math.Abs(r.Fuel-c[6].(float64)) > 1e-3 || math.Abs(r.HP-c[7].(float64)) > 1e-3 {
			t.Fatalf("%s: go %s %v key %d locked %d alarm %d fuel %.4f hp %.4f, js %v", id, r.Type.ID, r.Wreck, r.Key, r.Locked, r.Alarm, r.Fuel, r.HP, c)
		}
	}
}
