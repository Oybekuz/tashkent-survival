package game

import "encoding/json"

// What the infected wear: ZOMBIE_VARIANTS in public/src/items.js (through items.json). The server picks a zombie's variant from
// its seed (so a zombie saved and loaded again keeps it) and sends it to the browsers, which dress the body that way; the corpse
// carries the variant's clothes.
type ZombieVariant struct {
	ID     string              `json:"id"`
	Outfit string              `json:"outfit"`
	Sex    string              `json:"sex"` // "m", "f" or "" (either)
	W      float64             `json:"w"`
	Drops  [][]json.RawMessage `json:"drops"` // [item, chance]
}

var ZombieVariants []*ZombieVariant

// PickVariant: a zombie's variant (index into ZombieVariants) from its seed: a woman or a man first (half each), then by weight
// among the variants of that sex. Police zombies wear the police uniform.
func PickVariant(seed int64, police bool) int {
	if len(ZombieVariants) == 0 {
		return 0
	}
	if police {
		for i, v := range ZombieVariants {
			if v.ID == "police" {
				return i
			}
		}
	}
	r := mulberry32(uint32(seed) ^ 0x7a3c19e5)
	sex := "m"
	if r() < 0.5 {
		sex = "f"
	}
	tot := 0.0
	for _, v := range ZombieVariants {
		if v.Sex == "" || v.Sex == sex {
			tot += v.W
		}
	}
	x := r() * tot
	for i, v := range ZombieVariants {
		if v.W > 0 && (v.Sex == "" || v.Sex == sex) {
			if x -= v.W; x <= 0 {
				return i
			}
		}
	}
	return 0
}

// VariantSex: 1 for a woman, 0 for a man. A variant for either sex draws the sex from the seed as PickVariant did.
func VariantSex(seed int64, i int) int {
	if i < 0 || i >= len(ZombieVariants) {
		return 0
	}
	switch ZombieVariants[i].Sex {
	case "f":
		return 1
	case "m":
		return 0
	}
	if mulberry32(uint32(seed)^0x7a3c19e5)() < 0.5 {
		return 1
	}
	return 0
}

// VariantDrops: the clothes a dead zombie of variant i still has on (each by its chance). seed is the zombie's look number
// (Zombie.Look, which the browsers get too): public/src/bodies.js variantWorn rolls the same numbers to draw the hat, gloves, bag
// and vest it can drop. fem: 1 for a woman (VariantSex); a drop marked "f" or "m" only on that sex (the roll is still taken).
func VariantDrops(i int, seed uint32, day int, fem int) []*Item {
	if i < 0 || i >= len(ZombieVariants) {
		return nil
	}
	r := mulberry32(seed ^ 0x51ed2701)
	var out []*Item
	for _, d := range ZombieVariants[i].Drops {
		if len(d) < 2 {
			continue
		}
		x := r()
		if len(d) > 2 {
			if s := rawStr(d[2]); (s == "f" && fem != 1) || (s == "m" && fem == 1) {
				continue
			}
		}
		if x < rawNum(d[1]) {
			if it := MakeItem(rawStr(d[0]), 1, day); it != nil {
				out = append(out, it)
			}
		}
	}
	return out
}

// Uniforms by place (events plan step 1): a zombie that turns up in or right next to a building of some kinds often wears that
// place's clothes. chance: indoors (half that outside); the list: variant ids and weights. Server only (the clients get Var).
var placeVariants = map[string]struct {
	chance float64
	v      []string
	w      []float64
}{
	"MED":          {0.65, []string{"doctor", "scrubs"}, []float64{2, 2}},
	"SCHOOL":       {0.4, []string{"smart", "cardigan", "blouse", "guard"}, []float64{2, 2, 2, 0.6}},
	"BANK":         {0.55, []string{"smart", "blouse", "trench", "guard"}, []float64{3, 3, 1, 1.5}},
	"OFFICE":       {0.35, []string{"smart", "blouse", "trench", "guard"}, []float64{3, 2.5, 1, 0.6}},
	"INDUSTRIAL":   {0.45, []string{"work", "overalls", "builder"}, []float64{3, 2, 1}},
	"CONSTRUCTION": {0.6, []string{"builder", "work", "overalls"}, []float64{3, 2, 1}},
	"FOOD":         {0.35, []string{"cook", "apron"}, []float64{2, 2}},
	"GROCERY":      {0.25, []string{"apron"}, []float64{1}},
	"FUEL":         {0.3, []string{"work", "overalls"}, []float64{1, 1}},
	"HOTEL":        {0.25, []string{"smart", "blouse", "guard"}, []float64{2, 2, 1}},
	"FIRE":         {0.5, []string{"work", "overalls"}, []float64{1, 1}}, // firefighters come with their own outfit (plan step 2)
}

var variantIdx map[string]int

// PickVariantAt: PickVariant with the place: kind is the building the zombie is in or next to ("" none), inside whether it is in it.
func PickVariantAt(seed int64, police bool, kind string, inside bool) int {
	pv, ok := placeVariants[kind]
	if police || !ok {
		return PickVariant(seed, police)
	}
	r := mulberry32(uint32(seed) ^ 0x51ed2701)
	c := pv.chance
	if !inside {
		c *= 0.5
	}
	if r() >= c {
		return PickVariant(seed, police)
	}
	if variantIdx == nil {
		variantIdx = map[string]int{}
		for i, v := range ZombieVariants {
			variantIdx[v.ID] = i
		}
	}
	tot := 0.0
	for _, w := range pv.w {
		tot += w
	}
	x := r() * tot
	for i, w := range pv.w {
		if x -= w; x <= 0 {
			if j, ok := variantIdx[pv.v[i]]; ok {
				return j
			}
			break
		}
	}
	return PickVariant(seed, police)
}
