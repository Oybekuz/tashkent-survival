package game

// Parked cars as the server knows them: what each car started with (rollCar in public/src/cartypes.js, same random numbers) and
// what players changed (door and boot locks, the key in the ignition). Cars still move in the browser only.

import (
	"encoding/json"
	"math"
	"strconv"
)

type CarType struct {
	ID    string  `json:"id"`
	N     string  `json:"n"`
	L     float64 `json:"L"`
	W     float64 `json:"W"`
	Tank  float64 `json:"tank"`
	Ins   float64 `json:"ins"` // cabin insulation 0..1
	Wt    float64 `json:"w"`
	Open  float64 `json:"open"`
	Cabin float64 `json:"cabin"`
	Seats float64 `json:"seats"`
	Vmax  float64 `json:"vmax"`
	Acc   float64 `json:"acc"`
	Dmg   float64 `json:"dmg"`     // damage taken (0 = 1, an ordinary car; armoured vehicles less)
	Spec  float64 `json:"special"` // a service vehicle: placed on purpose (public/src/specialcars.js), never rolled at random
	Lk    int     `json:"lk"`      // the building kind its boot rolls loot as ('trunk@<kind>')
}

// DmgMult: how much of a hit the car takes.
func (t *CarType) DmgMult() float64 {
	if t.Dmg > 0 {
		return t.Dmg
	}
	return 1
}

var CarTypes []*CarType
var SpecialTypes []*CarType // CarTypes with special set, in order (an id ending in 's<n>' is SpecialTypes[n-1])

const SpecialCode = 20 // SPECIAL_CODE in public/src/cartypes.js: the type field of a special vehicle in a tile's cars list

const carColorWeights = 58 + 12 + 9 + 5 + 4 + 4 + 2 + 3 + 3 // CAR_COLORS in public/src/cartypes.js (only one random number is drawn)

func init() {
	var raw struct {
		Cars []*CarType `json:"cars"`
	}
	if err := json.Unmarshal(itemsJSON, &raw); err != nil {
		panic("items.json cars: " + err.Error())
	}
	CarTypes = raw.Cars
	for _, t := range CarTypes {
		if t.Spec != 0 {
			SpecialTypes = append(SpecialTypes, t)
		}
	}
}

// CarID: the id of a parked car, as carId in public/src/cartypes.js: the tile, where it was parked (decimetres) and for a
// special vehicle 's<n>' (code = the 4th number of the car in the tile's cars list).
func CarID(tile string, x, z, code float64) string {
	id := tile + ":c" + strconv.Itoa(int(math.Round(x*10))) + "_" + strconv.Itoa(int(math.Round(z*10)))
	if c := int(math.Round(code)); c >= SpecialCode {
		id += "s" + strconv.Itoa(c-SpecialCode+1)
	}
	return id
}

// specialOf: the type of a special vehicle id ('...s<n>'), nil for an ordinary car
func specialOf(id string) *CarType {
	i := len(id)
	for i > 0 && id[i-1] >= '0' && id[i-1] <= '9' {
		i--
	}
	if i == len(id) || i == 0 || id[i-1] != 's' {
		return nil
	}
	n, err := strconv.Atoi(id[i:])
	if err != nil || len(SpecialTypes) == 0 {
		return nil
	}
	if n < 1 || n > len(SpecialTypes) {
		return SpecialTypes[0]
	}
	return SpecialTypes[n-1]
}

// rollSpecial: rollSpecial in public/src/cartypes.js (same random numbers)
func rollSpecial(id string, typ *CarType) CarRoll {
	rnd := mulberry32(HashStr(id))
	c := CarRoll{Type: typ}
	c.Wreck = rnd() < 0.08
	if rnd() >= 0.15 {
		c.Fuel = typ.Tank * (0.2 + rnd()*0.6)
	}
	c.HP = 60 + rnd()*40
	if rnd() < 0.12 {
		c.Key = 1
	} else if rnd() < 0.25 {
		c.Key = 2
	}
	if rnd() < 0.7 {
		c.Locked = 1
	}
	if c.Wreck {
		c.Fuel, c.HP, c.Key, c.Locked = 0, 0, 0, 0
	}
	return c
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
	if t := specialOf(id); t != nil {
		return rollSpecial(id, t)
	}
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
