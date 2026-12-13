package game

import (
	_ "embed"
	"encoding/json"
	"math"
)

// Items and loot, server side. Definitions come from public/src/items.js (tools/export_items.mjs -> items.json, embedded); the roll
// is rollLoot from items.js with the same random generator, so a seed gives the same items in both.

//go:embed items.json
var itemsJSON []byte

type ItemDef struct {
	N     string          `json:"n"`
	T     string          `json:"t"`
	W     float64         `json:"w"`
	Wu    float64         `json:"wu"`
	Uses  *int            `json:"uses"`
	Dur   float64         `json:"dur"`
	Mag   int             `json:"mag"`
	Max   float64         `json:"max"`
	Fresh float64         `json:"fresh"`
	Dmg   json.RawMessage `json:"dmg"` // [min, max]
	// food, drink, medicine
	Hunger, Thirst, Fatigue, Calm, Painkill, Drunk, Sick, Mood, Opener, Raw float64
	Empty                                                                   string `json:"empty"`
	// clothing and bags
	Slot   string   `json:"slot"`
	Zones  []string `json:"zones"`
	Ps, Pb float64
	Cap    float64 `json:"cap"`
	Warm   float64 `json:"warm"` // °C the item adds to the felt temperature (heat.go)
	Fem    float64 `json:"fem"`  // women's clothes: every character is a man for now, so it cannot be worn (it rips into rags)
	// weapons and tools
	Skill   string  `json:"skill"`
	XP      float64 `json:"xp"` // books
	Lore    float64 `json:"lore"`
	Hits    float64 `json:"hits"`
	Knock   float64 `json:"knock"`
	Stab    float64 `json:"stab"`
	Chop    float64 `json:"chop"`
	Pry     float64 `json:"pry"`
	Fire    float64 `json:"fire"`
	Ammo    string  `json:"ammo"`
	Pellets float64 `json:"pellets"`
	Pierce  float64 `json:"pierce"`
}

// DmgRange: [min, max] damage of a weapon.
func (d *ItemDef) DmgRange() (float64, float64) {
	var a [2]float64
	if json.Unmarshal(d.Dmg, &a) == nil {
		return a[0], a[1]
	}
	var v float64
	_ = json.Unmarshal(d.Dmg, &v)
	return v, v
}

// Stackable: plain counted items (not tools with uses or condition, not guns) merge into one stack.
func (d *ItemDef) Stackable() bool { return d.Uses == nil && d.Dur == 0 && d.T != "gun" }

// Recipe, Occupation: as RECIPES and OCCUPATIONS in public/src/items.js.
type Recipe struct {
	ID    string              `json:"id"`
	N     string              `json:"n"`
	Needs [][]json.RawMessage `json:"needs"` // [id, qty]; id "x:u" counts uses, "a|b" either
	Tools []string            `json:"tools"`
	Heat  float64             `json:"heat"`
	Out   [][]json.RawMessage `json:"out"`
	Skill string              `json:"skill"`
	XP    float64             `json:"xp"`
}

type Occupation struct {
	ID     string            `json:"id"`
	N      string            `json:"n"`
	Skills map[string]int    `json:"skills"`
	Items  []json.RawMessage `json:"items"` // "id" or [id, qty]
	Car    bool              `json:"car"`
}

type lootTab struct {
	Rolls [2]int              `json:"rolls"`
	It    [][]json.RawMessage `json:"it"`  // [id, weight, min?, max?]
	Kit   [][]json.RawMessage `json:"kit"` // [id, chance, min?, max?]: each on its own chance, after the rolls are drawn (fire boards)
}

// Item is one stack or one tool, as the client's makeItem makes it.
type Item struct {
	ID    string   `json:"id"`
	Q     int      `json:"q"`
	UID   int64    `json:"uid"`
	U     *float64 `json:"u,omitempty"` // uses left
	C     *float64 `json:"c,omitempty"` // condition
	M     *int     `json:"m,omitempty"` // rounds in the magazine
	B     *int     `json:"b,omitempty"` // day it was made (freshness)
	Car   string   `json:"car,omitempty"`
	Label string   `json:"label,omitempty"`
	DW    float64  `json:"dw,omitempty"` // doors taken off their hinges: the doorway width they fit
}

var Items map[string]*ItemDef
var lootTabs map[string]*lootTab
var kindMult map[string]float64
var Recipes map[string]*Recipe
var Occupations []*Occupation
var SkillNames map[string]string
var XPLevels []float64

func init() {
	var raw struct {
		Items    map[string]*ItemDef `json:"items"`
		Loot     map[string]*lootTab `json:"loot"`
		KindMult map[string]float64  `json:"kindMult"`
		Recipes  []*Recipe           `json:"recipes"`
		ZVar     []*ZombieVariant    `json:"zombieVariants"`
		Occ      []*Occupation       `json:"occupations"`
		Skills   map[string]string   `json:"skills"`
		XPLevels []float64           `json:"xpLevels"`
	}
	if err := json.Unmarshal(itemsJSON, &raw); err != nil {
		panic("items.json: " + err.Error())
	}
	Items, lootTabs, kindMult = raw.Items, raw.Loot, raw.KindMult
	Recipes = map[string]*Recipe{}
	for _, r := range raw.Recipes {
		Recipes[r.ID] = r
	}
	Occupations, SkillNames, XPLevels = raw.Occ, raw.Skills, raw.XPLevels
	ZombieVariants = raw.ZVar
}

// mulberry32, as in public/src/util.js
func mulberry32(seed uint32) func() float64 {
	a := seed
	return func() float64 {
		a += 0x6d2b79f5
		t := a
		t = (t ^ (t >> 15)) * (t | 1)
		t ^= t + (t^(t>>7))*(t|61)
		return float64(t^(t>>14)) / 4294967296
	}
}

// UIDs for items made on the server (persisted by the caller through NextUID).
var NextUID int64 = 1 << 40

func MakeItem(id string, q int, day int) *Item {
	d := Items[id]
	if d == nil {
		return nil
	}
	NextUID++
	it := &Item{ID: id, Q: q, UID: NextUID}
	if d.Uses != nil {
		u := float64(*d.Uses)
		it.U, it.Q = &u, 1
	}
	if d.Dur > 0 {
		c := d.Dur
		it.C, it.Q = &c, 1
	}
	if d.T == "gun" {
		c, m := 100.0, 0
		it.C, it.M, it.Q = &c, &m, 1
	}
	if d.Fresh > 0 {
		b := day
		it.B = &b
	}
	return it
}

func lootTable(typ string, kind int) *lootTab {
	if t := lootTabs[typ+"@"+itoa(kind)]; t != nil {
		return t
	}
	if t := lootTabs[typ]; t != nil {
		return t
	}
	return lootTabs["crate"]
}

// KindMult: the loot multiplier of a building kind (KIND_LOOT_MULT in items.js).
func KindMult(kind int) (float64, bool) { m, ok := kindMult[itoa(kind)]; return m, ok }

func itoa(i int) string { b, _ := json.Marshal(i); return string(b) }

type LootOpts struct {
	Cold     bool
	PowerOff int
	Mult     float64
}

// RollLoot: rollLoot(type, kind, seed, day, opts) from public/src/items.js.
func RollLoot(typ string, kind int, seed uint32, day int, o LootOpts) []*Item {
	tab, rnd := lootTable(typ, kind), mulberry32(seed)
	var out []*Item
	tot := 0.0
	for _, e := range tab.It {
		tot += rawNum(e[1])
	}
	rolls := tab.Rolls[0] + int(math.Floor(rnd()*float64(tab.Rolls[1]-tab.Rolls[0]+1)))
	mult := o.Mult
	if mult == 0 {
		mult = 1
	}
	rolls = int(math.Max(0, math.Round(float64(rolls)*mult)))
	var kit [][]json.RawMessage
	for _, c := range tab.Kit {
		if rnd() < rawNum(c[1]) {
			kit = append(kit, c)
		}
	}
	for r := 0; r < rolls+len(kit); r++ {
		var e []json.RawMessage
		if r < rolls {
			x := rnd() * tot
			e = tab.It[0]
			for _, c := range tab.It {
				if x -= rawNum(c[1]); x <= 0 {
					e = c
					break
				}
			}
		} else {
			e = kit[r-rolls]
		}
		id := rawStr(e[0])
		d := Items[id]
		if d == nil {
			continue
		}
		q := 1
		if len(e) > 2 {
			lo, hi := int(rawNum(e[2])), int(rawNum(e[3]))
			q = lo + int(math.Floor(rnd()*float64(hi-lo+1)))
		}
		stackable := d.Uses == nil && d.Dur == 0 && d.T != "gun"
		if stackable {
			found := false
			for _, o := range out {
				if o.ID == id {
					o.Q += q
					found = true
				}
			}
			if found {
				continue
			}
		}
		n := q
		if stackable {
			n = 1
		}
		for k := 0; k < n; k++ {
			day0 := 0
			if o.Cold {
				day0 = int(math.Max(float64(day), float64(o.PowerOff)))
			}
			qq := 1
			if stackable {
				qq = q
			}
			it := MakeItem(id, qq, day0)
			if d.Dur > 0 {
				c := math.Round(d.Dur * (0.35 + rnd()*0.65))
				it.C = &c
			}
			if d.T == "gun" {
				c, m := math.Round(50+rnd()*50), int(math.Floor(rnd()*float64(d.Mag+1)))
				it.C, it.M = &c, &m
			}
			if d.Uses != nil && *d.Uses > 1 {
				u := math.Max(1, math.Round(float64(*d.Uses)*(0.4+rnd()*0.6)))
				it.U = &u
			}
			if id == "gascan" {
				u := 0.0
				if rnd() < 0.4 {
					u = math.Round(rnd() * 8)
				}
				it.U = &u
			}
			out = append(out, it)
		}
	}
	return out
}
