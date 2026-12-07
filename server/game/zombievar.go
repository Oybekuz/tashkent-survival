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

// VariantDrops: the clothes a dead zombie of variant i still has on (each by its chance, from the seed).
func VariantDrops(i int, seed uint32, day int) []*Item {
	if i < 0 || i >= len(ZombieVariants) {
		return nil
	}
	r := mulberry32(seed ^ 0x51ed2701)
	var out []*Item
	for _, d := range ZombieVariants[i].Drops {
		if len(d) < 2 {
			continue
		}
		if r() < rawNum(d[1]) {
			if it := MakeItem(rawStr(d[0]), 1, day); it != nil {
				out = append(out, it)
			}
		}
	}
	return out
}
