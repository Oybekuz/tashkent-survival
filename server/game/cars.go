package game

// Parked cars as the server knows them: what each car started with (rollCar in public/src/cartypes.js, same random numbers) and
// what players changed (door and boot locks, the key in the ignition). Cars still move in the browser only.

import (
	"encoding/json"
	"math"
)

type CarType struct {
	ID    string  `json:"id"`
	N     string  `json:"n"`
	L     float64 `json:"L"`
	W     float64 `json:"W"`
	Tank  float64 `json:"tank"`
	Wt    float64 `json:"w"`
	Open  float64 `json:"open"`
	Cabin float64 `json:"cabin"`
	Seats float64 `json:"seats"`
	Vmax  float64 `json:"vmax"`
	Acc   float64 `json:"acc"`
}

var CarTypes []*CarType

const carColorWeights = 58 + 12 + 9 + 5 + 4 + 4 + 2 + 3 + 3 // CAR_COLORS in public/src/cartypes.js (only one random number is drawn)

func init() {
	var raw struct {
		Cars []*CarType `json:"cars"`
	}
	if err := json.Unmarshal(itemsJSON, &raw); err != nil {
		panic("items.json cars: " + err.Error())
	}
	CarTypes = raw.Cars
}

// HashStr: FNV-1a, as hashStr in public/src/util.js.
func HashStr(s string) uint32 {
	h := uint32(2166136261)
	for i := 0; i < len(s); i++ {
		h ^= uint32(s[i])
		h *= 16777619
	}
	return h
}

type CarRoll struct {
	Type               *CarType
	Wreck              bool
	Fuel, HP           float64
	Key, Locked, Alarm int
}

func RollCar(id string) CarRoll {
	rnd := mulberry32(HashStr(id))
	tot := 0.0
	for _, t := range CarTypes {
		tot += t.Wt
	}
	r, typ := rnd()*tot, CarTypes[0]
	for _, t := range CarTypes {
		r -= t.Wt
		if r <= 0 {
			typ = t
			break
		}
	}
	_ = rnd() * carColorWeights
	c := CarRoll{Type: typ}
	c.Wreck = rnd() < 0.16
	if rnd() >= 0.25 {
		c.Fuel = typ.Tank * rnd() * 0.6
	}
	c.HP = 25 + rnd()*75
	if rnd() < 0.2 {
		c.Key = 1
	} else if rnd() < 0.32 {
		c.Key = 2
	}
	if rnd() < 0.42 {
		c.Locked = 1
	}
	if rnd() < 0.1 {
		c.Alarm = 1
	}
	if c.Wreck {
		c.Fuel, c.HP, c.Key, c.Locked, c.Alarm = 0, 0, 0, 0, 0
	}
	return c
}

// CarState: L doors locked, T boot locked, K key in the ignition (1) or taken (0). Kept in the state of the tile the car
// was parked on (its id starts with that tile's key).
type CarState struct {
	L int `json:"l"`
	T int `json:"t"`
	K int `json:"k"`
}

// Car: the state of a car, made from its roll the first time a player touches it.
func (s *Sim) Car(tile, id string) (*CarState, CarRoll) {
	roll := RollCar(id)
	st := s.State(tile)
	if st.V == nil {
		st.V = map[string]*CarState{}
	}
	cs := st.V[id]
	if cs == nil {
		cs = &CarState{L: roll.Locked, K: b2i(roll.Key == 1)}
		if roll.Type.Open == 0 {
			cs.T = roll.Locked
		}
		st.V[id] = cs
	}
	return cs, roll
}

// Dirty marks a tile's state for saving.
func (s *Sim) MarkDirty(k string) { s.Dirty[k] = true }

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

var _ = math.Abs
