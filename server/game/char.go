package game

// The survivor's character, kept by the server: inventory, clothing, weapon, health, injuries, infection, needs, skills.
// A port of the rules in public/src/player.js; the browser proposes actions (eat, craft, take ...) and the server applies them here.
// Short-lived feel (stamina, panic, calm, wetness) stays in the browser.

import (
	"encoding/json"
	"fmt"
	"math"
	"math/rand"
	"strings"
)

var zones = []string{"head", "neck", "torso", "arms", "hands", "legs", "feet"}
var zoneNames = map[string]string{"head": "Head", "neck": "Neck", "torso": "Torso", "arms": "Arm", "hands": "Hand", "legs": "Leg", "feet": "Foot"}
var zoneW = []float64{5, 6, 22, 30, 12, 20, 5}
var zoneWBack = []float64{10, 16, 34, 18, 4, 16, 2}

type injDef struct {
	N                         string
	Bleed, Pain, Heal, Infect float64
}

var injDefs = map[string]injDef{
	"scratch":    {"Scratch", 0.35, 8, 14, 0.07},
	"laceration": {"Laceration", 1.1, 16, 40, 0.25},
	"bite":       {"Bite", 0.9, 22, 70, 1},
	"cut":        {"Glass cut", 0.7, 10, 20, 0},
	"deep":       {"Deep wound", 1.8, 26, 60, 0},
	"fracture":   {"Fracture", 0, 30, 120, 0},
}

type Injury struct {
	Type     string  `json:"type"`
	Zone     string  `json:"zone"`
	Side     string  `json:"side"`
	Bleed    float64 `json:"bleed"`
	Band     float64 `json:"band"`
	Dirty    float64 `json:"dirty"`
	Clean    float64 `json:"clean"`
	Wi       float64 `json:"wi"` // wound infection
	Stitched float64 `json:"stitched"`
	T        float64 `json:"t"` // game hours of healing so far
}

type Skill struct {
	Lv int     `json:"lv"`
	XP float64 `json:"xp"`
}

// Note: a message for the player's log; Do asks the browser for an effect ("levelup", "lightoff", "broke").
type Note struct {
	Text string `json:"text"`
	Cls  string `json:"cls"`
	Do   string `json:"do,omitempty"`
}

type Char struct {
	HP       float64           `json:"hp"`
	Hunger   float64           `json:"hunger"`
	Thirst   float64           `json:"thirst"`
	Fatigue  float64           `json:"fatigue"`
	Sick     float64           `json:"sick"`
	Drunk    float64           `json:"drunk"`
	Painkill float64           `json:"painkill"`
	Infected bool              `json:"infected"`
	InfT     float64           `json:"infT"`
	InfLen   float64           `json:"infLen"`
	InfMsg   int               `json:"infMsg"`
	Inj      []*Injury         `json:"inj"`
	Inv      []*Item           `json:"inv"`
	Primary  int64             `json:"primary"`
	Worn     map[string]int64  `json:"worn"`
	Skills   map[string]*Skill `json:"skills"`
	Occ      string            `json:"occ"`
	Kills    int               `json:"kills"`
	Read     map[string]int    `json:"read"`
	FlashBat float64           `json:"flashBat"`
	Body     float64           `json:"body"` // body temperature, °C (heat.go)
	Wet      float64           `json:"wet"`  // clothes soaked 0..100
	Felt     float64           `json:"-"`    // the temperature the body feels now
	ColdMsg  int               `json:"-"`
	Dead     bool              `json:"dead"`
	Cause    string            `json:"deathCause"`
	CarKey   bool              `json:"carKey,omitempty"` // a driver's starting key was given
	Sleeping bool              `json:"-"`
	SleepQ   float64           `json:"-"`
	Notes    []Note            `json:"-"`
	Changed  bool              `json:"-"` // inventory / skills changed: send the whole character
}

var wornSlots = []string{"head", "torso", "legs", "feet", "hands", "back"}

func blankChar() *Char {
	c := &Char{HP: 100, Hunger: 8, Thirst: 8, Fatigue: 6, InfLen: 60, Inj: []*Injury{}, Inv: []*Item{}, Worn: map[string]int64{},
		Skills: map[string]*Skill{}, Occ: "unemployed", Read: map[string]int{}, FlashBat: 100, Body: 37, Felt: 20}
	c.fix()
	return c
}

// fix fills what an older or partial record lacks, and drops items no longer in the game.
func (c *Char) fix() {
	if c.Body < 20 { // older records
		c.Body = 37
	}
	if c.Worn == nil {
		c.Worn = map[string]int64{}
	}
	for _, k := range wornSlots {
		if _, ok := c.Worn[k]; !ok {
			c.Worn[k] = 0
		}
	}
	if c.Skills == nil {
		c.Skills = map[string]*Skill{}
	}
	for k := range SkillNames {
		if c.Skills[k] == nil {
			c.Skills[k] = &Skill{}
		}
	}
	if c.Read == nil {
		c.Read = map[string]int{}
	}
	if c.Inj == nil {
		c.Inj = []*Injury{}
	}
	keep := c.Inv[:0]
	for _, it := range c.Inv {
		if it != nil && Items[it.ID] != nil {
			keep = append(keep, it)
		}
	}
	c.Inv = keep
	for k, u := range c.Worn {
		if u != 0 && c.Item(u) == nil {
			c.Worn[k] = 0
		}
	}
	if c.Primary != 0 && c.Item(c.Primary) == nil {
		c.Primary = 0
	}
}

// LoadChar parses a saved character (nil when it cannot be read).
func LoadChar(raw []byte) *Char {
	c := blankChar()
	if json.Unmarshal(raw, c) != nil {
		return nil
	}
	c.fix()
	return c
}

// NewChar: a fresh survivor of an occupation, with its starting kit, everyday clothes on and its weapon in hand.
func NewChar(occID string, day int) *Char {
	c := blankChar()
	var occ *Occupation
	for _, o := range Occupations {
		if o.ID == occID {
			occ = o
		}
	}
	if occ == nil {
		occ = Occupations[0]
	}
	c.Occ = occ.ID
	for k, lv := range occ.Skills {
		if s := c.Skills[k]; s != nil && lv >= 0 && lv < len(XPLevels) {
			s.Lv, s.XP = lv, XPLevels[lv]
		}
	}
	for _, e := range occ.Items {
		id, q := "", 1
		var arr []json.RawMessage
		if json.Unmarshal(e, &arr) == nil && len(arr) == 2 {
			id = rawStr(arr[0])
			q = int(rawNum(arr[1]))
		} else {
			id = rawStr(e)
		}
		it := MakeItem(id, q, day)
		if it == nil {
			continue
		}
		if id == "gascan" {
			u := 6.0
			it.U = &u
		}
		if d := Items[id]; d.T == "gun" {
			m := d.Mag
			it.M = &m
		}
		c.Add(it)
	}
	for _, id := range []string{"tshirt", "jeans", "sneakers"} {
		if it := MakeItem(id, 1, day); it != nil {
			c.Add(it)
			c.Worn[Items[id].Slot] = it.UID
		}
	}
	for _, it := range c.Inv {
		if t := Items[it.ID].T; t == "melee" || t == "gun" {
			c.Primary = it.UID
			break
		}
	}
	return c
}

func (c *Char) note(text, cls string) { c.Notes = append(c.Notes, Note{Text: text, Cls: cls}) }

// ------------------------------------------------------------------ inventory

func (c *Char) Item(uid int64) *Item {
	if uid == 0 {
		return nil
	}
	for _, it := range c.Inv {
		if it.UID == uid {
			return it
		}
	}
	return nil
}

func (c *Char) Weapon() *Item { return c.Item(c.Primary) }

func (c *Char) IsWorn(it *Item) bool {
	for _, u := range c.Worn {
		if u == it.UID {
			return true
		}
	}
	return false
}

func ItemWeight(it *Item) float64 {
	d := Items[it.ID]
	if d.Uses != nil {
		u := 0.0
		if it.U != nil {
			u = *it.U
		}
		return d.W + d.Wu*u
	}
	return d.W * float64(it.Q)
}

func (c *Char) Weight() float64 {
	w := 0.0
	for _, it := range c.Inv {
		k := 1.0
		if c.IsWorn(it) {
			k = 0.3
		}
		w += ItemWeight(it) * k
	}
	return w
}

func (c *Char) Lv(skill string) int {
	if s := c.Skills[skill]; s != nil {
		return s.Lv
	}
	return 0
}

func (c *Char) Capacity() float64 {
	cp := 10 + float64(c.Lv("strength"))*1.2
	if b := c.Item(c.Worn["back"]); b != nil {
		cp += Items[b.ID].Cap
	}
	return cp
}

func uses(it *Item) float64 {
	if it.U == nil {
		return 0
	}
	return *it.U
}

func sameDay(a, b *int) bool { return (a == nil && b == nil) || (a != nil && b != nil && *a == *b) }

// Count: how many of an item; "id:u" counts uses, "a|b" either.
func (c *Char) Count(id string) float64 {
	byUses := strings.HasSuffix(id, ":u")
	id = strings.TrimSuffix(id, ":u")
	n := 0.0
	for _, alt := range strings.Split(id, "|") {
		d := Items[alt]
		if d == nil {
			continue
		}
		for _, it := range c.Inv {
			if it.ID != alt {
				continue
			}
			if byUses {
				n += uses(it)
			} else if d.Uses != nil {
				n++
			} else {
				n += float64(it.Q)
			}
		}
	}
	return n
}

func (c *Char) Has(id string) bool { return c.Count(id) > 0 }

// Add puts an item in the bag (stacks merge); returns the stack it ended in.
func (c *Char) Add(it *Item) *Item {
	c.Changed = true
	if Items[it.ID].Stackable() {
		for _, o := range c.Inv {
			if o.ID == it.ID && sameDay(o.B, it.B) {
				o.Q += it.Q
				return o
			}
		}
	}
	c.Inv = append(c.Inv, it)
	return it
}

// Remove takes q of an item out of the bag (a split stack gets a new uid); returns what came out.
func (c *Char) Remove(it *Item, q int) *Item {
	c.Changed = true
	if Items[it.ID].Stackable() && it.Q > q {
		it.Q -= q
		o := MakeItem(it.ID, q, 0)
		o.B = it.B
		return o
	}
	for i, o := range c.Inv {
		if o == it {
			c.Inv = append(c.Inv[:i], c.Inv[i+1:]...)
			break
		}
	}
	if c.Primary == it.UID {
		c.Primary = 0
	}
	for k, u := range c.Worn {
		if u == it.UID {
			c.Worn[k] = 0
		}
	}
	return it
}

// consumeFree: Consume, leaving worn items on the body: of a worn stack (a spare T-shirt stacks with the one worn) only the
// spare part can be used up.
func (c *Char) consumeFree(id string, n float64) bool {
	all := c.Inv
	var rest []*Item
	spare := map[*Item]*Item{}
	for _, it := range all {
		if !c.worn(it) {
			rest = append(rest, it)
		} else if Items[it.ID].Stackable() && it.Q > 1 {
			sp := *it
			sp.Q, sp.UID = it.Q-1, 0
			it.Q = 1
			spare[it] = &sp
			rest = append(rest, &sp)
		}
	}
	c.Inv = rest
	ok := c.Consume(id, n)
	left := map[*Item]bool{}
	for _, it := range c.Inv {
		left[it] = true
	}
	c.Inv = c.Inv[:0:0]
	for _, it := range all {
		if sp := spare[it]; sp != nil {
			it.Q += sp.Q
		}
		if c.worn(it) || left[it] {
			c.Inv = append(c.Inv, it)
		}
	}
	return ok
}

// Consume uses up n of an item ("id:u" = uses); false when there was not enough (nothing is taken then).
func (c *Char) Consume(id string, n float64) bool {
	if n <= 0 || c.Count(id) < n {
		return n <= 0
	}
	byUses := strings.HasSuffix(id, ":u")
	id = strings.TrimSuffix(id, ":u")
	for _, alt := range strings.Split(id, "|") {
		d := Items[alt]
		if d == nil {
			continue
		}
		for i := len(c.Inv) - 1; i >= 0 && n > 0; i-- {
			if i >= len(c.Inv) {
				continue
			}
			it := c.Inv[i]
			if it.ID != alt {
				continue
			}
			if byUses {
				k := math.Min(n, uses(it))
				u := uses(it) - k
				it.U = &u
				n -= k
				if u <= 0 {
					c.UsedUp(it)
				}
			} else if d.Uses != nil {
				c.Remove(it, 1e9)
				n--
			} else {
				k := math.Min(n, float64(it.Q))
				it.Q -= int(k)
				n -= k
				if it.Q <= 0 {
					c.Remove(it, 1e9)
				}
			}
		}
	}
	c.Changed = true
	return true
}

// UsedUp: an item with no uses left (a bottle stays as an empty bottle; a jerry can stays).
func (c *Char) UsedUp(it *Item) {
	if it.ID == "gascan" {
		return
	}
	c.Remove(it, 1e9)
	if e := Items[it.ID].Empty; e != "" {
		if o := MakeItem(e, 1, 0); o != nil {
			c.Add(o)
		}
	}
}

// useOne takes one use (or one item) of something consumable.
func (c *Char) useOne(it *Item, usedUp bool) {
	c.Changed = true
	if Items[it.ID].Uses != nil {
		u := uses(it) - 1
		it.U = &u
		if u <= 0 {
			if usedUp {
				c.UsedUp(it)
			} else {
				c.Remove(it, 1e9)
			}
		}
		return
	}
	c.Remove(it, 1)
}

func (c *Char) Equip(it *Item) bool {
	t := Items[it.ID].T
	if t != "melee" && t != "gun" {
		return false
	}
	if c.Primary == it.UID {
		c.Primary = 0
	} else {
		c.Primary = it.UID
	}
	c.Changed = true
	return true
}

func (c *Char) Wear(it *Item) bool {
	d := Items[it.ID]
	if d.T != "wear" || d.Slot == "" {
		return false
	}
	if c.Worn[d.Slot] == it.UID {
		c.Worn[d.Slot] = 0
	} else if d.Fem > 0 {
		return false
	} else {
		c.Worn[d.Slot] = it.UID
	}
	c.Changed = true
	return true
}

func (c *Char) Protection(zone string, bite bool) float64 {
	p := 0.0
	for _, u := range c.Worn {
		it := c.Item(u)
		if it == nil {
			continue
		}
		d := Items[it.ID]
		for _, z := range d.Zones {
			if z == zone {
				v := d.Ps
				if bite {
					v = d.Pb
				}
				p = 1 - (1-p)*(1-v/100)
			}
		}
	}
	return p
}

// ------------------------------------------------------------------ skills

func (c *Char) AddXP(skill string, amt float64) {
	s := c.Skills[skill]
	if s == nil || s.Lv >= 10 || amt <= 0 {
		return
	}
	s.XP += amt
	for s.Lv < 10 && s.Lv+1 < len(XPLevels) && s.XP >= XPLevels[s.Lv+1] {
		s.Lv++
		c.Notes = append(c.Notes, Note{Text: fmt.Sprintf("%s is now level %d", SkillNames[skill], s.Lv), Cls: "good", Do: "levelup"})
		c.Changed = true
	}
}

// ------------------------------------------------------------------ health

func (c *Char) Hurt(amount float64, cause string) {
	if c.Dead || amount <= 0 {
		return
	}
	c.HP -= amount
	if c.HP <= 0 {
		c.Die(cause)
	}
}

func (c *Char) Die(cause string) {
	if c.Dead {
		return
	}
	if cause == "" {
		cause = "your wounds"
	}
	c.Dead, c.HP, c.Cause = true, 0, cause
}

func (c *Char) Injure(typ, zone string, rng *rand.Rand) {
	I, ok := injDefs[typ]
	if !ok || zoneNames[zone] == "" {
		return
	}
	side := ""
	if zone != "head" && zone != "neck" && zone != "torso" {
		side = "Right "
		if rng.Float64() < 0.5 {
			side = "Left "
		}
	}
	b := I.Bleed
	if zone == "neck" {
		b *= 2.2
	}
	c.Inj = append(c.Inj, &Injury{Type: typ, Zone: zone, Side: side, Bleed: b})
	if !c.Infected && rng.Float64() < I.Infect {
		c.Infected, c.InfT, c.InfLen = true, 0, 46+rng.Float64()*28
	}
	c.note(fmt.Sprintf("%s: %s%s!", I.N, side, strings.ToLower(zoneNames[zone])), "bad")
}

func (c *Char) bleeding() float64 {
	b := 0.0
	for _, j := range c.Inj {
		if j.Band == 0 && j.Bleed > 0 {
			b += j.Bleed
		}
	}
	return b
}

// ZombieHit: a zombie's attack landed. crowd: other infected around. Returns the wound type, the zone and whether clothing
// stopped it (for the browser's sounds and blood).
func (c *Char) ZombieHit(behind bool, crowd int, rng *rand.Rand) (typ, zone string, stopped bool) {
	if c.Dead {
		return "", "", false
	}
	W := zoneW
	if behind {
		W = zoneWBack
	}
	tot := 0.0
	for _, w := range W {
		tot += w
	}
	x, zone := rng.Float64()*tot, "arms"
	for i, w := range W {
		x -= w
		if x <= 0 {
			zone = zones[i]
			break
		}
	}
	r := rng.Float64()
	biteP := 0.09 + float64(crowd)*0.035
	if behind {
		biteP += 0.1
	}
	typ = "scratch"
	if r < biteP {
		typ = "bite"
	} else if r < biteP+0.24 {
		typ = "laceration"
	}
	if rng.Float64() < c.Protection(zone, typ == "bite") {
		c.Hurt(2+rng.Float64()*3, "the infected")
		what := "scratch"
		if typ == "bite" {
			what = "bite"
		}
		c.note(fmt.Sprintf("Your clothing stopped a %s (%s)", what, strings.ToLower(zoneNames[zone])), "warn")
		return typ, zone, true
	}
	switch typ {
	case "bite":
		c.Hurt(12+rng.Float64()*8, "the infected")
	case "laceration":
		c.Hurt(8+rng.Float64()*6, "the infected")
	default:
		c.Hurt(4+rng.Float64()*4, "the infected")
	}
	c.Injure(typ, zone, rng)
	return typ, zone, false
}

// Tick: gh game hours went by. sprint: the server measured sprinting speed; light: "flash" while the flashlight is on.
func (c *Char) Tick(gh float64, sprint bool, light string, rng *rand.Rand) {
	if c.Dead || gh <= 0 {
		return
	}
	gm := gh * 60
	clamp := func(v float64) float64 { return math.Max(0, math.Min(100, v)) }
	if c.Sleeping {
		c.Hunger = clamp(c.Hunger + gh*1.6)
		c.Thirst = clamp(c.Thirst + gh*2.4)
		c.Fatigue = clamp(c.Fatigue - gh*12.5*c.SleepQ)
	} else {
		k := 1.0
		if sprint {
			k = 1.6
		}
		c.Hunger = clamp(c.Hunger + gh*3.3)
		c.Thirst = clamp(c.Thirst + gh*5.2*k)
		c.Fatigue = clamp(c.Fatigue + gh*4.3)
	}
	c.Painkill = math.Max(0, c.Painkill-gm*0.25)
	c.Drunk = math.Max(0, c.Drunk-gm*0.12)
	c.Sick = math.Max(0, c.Sick-gm*0.06)
	fa := float64(c.Lv("firstaid"))
	bleed := 0.0
	for i := len(c.Inj) - 1; i >= 0; i-- {
		j := c.Inj[i]
		I := injDefs[j.Type]
		k := 0.35
		if j.Band != 0 {
			k = 1
		}
		if j.Stitched != 0 {
			k *= 1.6
		}
		if j.Wi != 0 {
			k *= 0.3
		}
		j.T += gh * k * (1 + fa*0.05)
		if j.Band == 0 && j.Bleed > 0 {
			bleed += j.Bleed
			if j.Type == "scratch" || j.Type == "cut" {
				j.Bleed = math.Max(0, j.Bleed-gm*0.012)
			}
		}
		if j.Band != 0 {
			j.Bleed = math.Max(0, j.Bleed-gm*0.02)
			j.Dirty = math.Min(1, j.Dirty+gh*0.045)
			if j.Dirty > 0.7 && j.Clean == 0 && j.Wi == 0 && rng.Float64() < gh*0.12 {
				j.Wi = 1
				c.note("A wound is getting infected. Change the bandage and disinfect.", "bad")
			}
		} else if j.Clean == 0 && j.Wi == 0 && j.Type != "scratch" && rng.Float64() < gh*0.03 {
			j.Wi = 1
		}
		if j.T >= I.Heal && j.Bleed <= 0.05 {
			c.Inj = append(c.Inj[:i], c.Inj[i+1:]...)
			c.note(I.N+" has healed.", "good")
		}
	}
	dmg, cause := bleed*gm*0.55, "blood loss"
	if c.Hunger >= 92 {
		dmg += gh * 3
		if bleed == 0 {
			cause = "starvation"
		}
	}
	if c.Thirst >= 92 {
		dmg += gh * 7
		if bleed == 0 {
			cause = "thirst"
		}
	}
	if c.Sick > 55 {
		dmg += gh * (c.Sick - 50) * 0.12
	}
	for _, j := range c.Inj {
		if j.Wi != 0 {
			dmg += gh * 0.6
		}
	}
	if c.Infected {
		c.InfT += gh
		k := c.InfT / c.InfLen
		if k > 0.45 {
			dmg += gh * (k - 0.4) * 9
		}
		if k >= 1 {
			c.Die("the infection")
			return
		}
		if c.InfMsg == 0 && k > 0.2 {
			c.InfMsg = 1
			c.note("You feel queasy.", "bad")
		}
		if c.InfMsg == 1 && k > 0.5 {
			c.InfMsg = 2
			c.note("You are burning with fever.", "bad")
		}
		if dmg > 0 && k > 0.45 {
			cause = "the infection"
		}
	}
	if dmg > 0 {
		c.HP -= dmg
		if c.HP <= 0 {
			c.Die(cause)
			return
		}
	} else if c.Hunger < 60 && c.Thirst < 60 && !c.Infected {
		r := 1.3
		if c.Sleeping {
			r = 3.2
		}
		c.HP = math.Min(100, c.HP+gh*r)
	}
	if c.Infected {
		c.HP = math.Min(c.HP, 100-math.Max(0, math.Min(95, (c.InfT/c.InfLen-0.3)*110)))
	}
	if light == "flash" && c.Has("flashlight") {
		c.FlashBat -= gm * 0.14
		if c.FlashBat <= 0 {
			c.FlashBat = 0
			if c.Consume("battery", 1) {
				c.FlashBat = 100
				c.note("Swapped in fresh batteries.", "")
			} else {
				c.Notes = append(c.Notes, Note{Text: "The flashlight died.", Cls: "warn", Do: "lightoff"})
			}
		}
	}
}

// ------------------------------------------------------------------ actions

// freshness: 0 fresh, 1 stale, 2 rotten
func freshness(it *Item, day int) int {
	d := Items[it.ID]
	if d.Fresh == 0 || it.B == nil {
		return 0
	}
	age := float64(day - *it.B)
	if age >= d.Fresh {
		return 2
	}
	if age >= d.Fresh*0.6 {
		return 1
	}
	return 0
}

func (c *Char) canOpenCans() bool {
	for _, it := range c.Inv {
		if Items[it.ID].Opener != 0 {
			return true
		}
	}
	return false
}

// Use: eat, drink, take medicine, read, change batteries, patch a weapon, place a campfire kit. False when refused.
func (c *Char) Use(it *Item, day int, rng *rand.Rand) bool {
	d := Items[it.ID]
	switch {
	case d.T == "food" || d.T == "drink":
		if d.Opener != 0 && !c.canOpenCans() {
			c.note("You need a can opener or a knife.", "warn")
			return false
		}
		if d.Raw != 0 && d.Sick == 0 {
			c.note("It needs cooking.", "warn")
			return false
		}
		fr := freshness(it, day)
		mult := 1.0
		if fr == 1 {
			mult = 0.7
		} else if fr == 2 {
			mult = 0.4
		}
		cl := func(v float64) float64 { return math.Max(0, math.Min(100, v)) }
		if d.Hunger != 0 {
			c.Hunger = cl(c.Hunger - d.Hunger*mult*(1+float64(c.Lv("cooking"))*0.01))
		}
		c.Thirst = cl(c.Thirst + d.Thirst)
		c.Fatigue = cl(c.Fatigue + d.Fatigue)
		if d.Painkill != 0 {
			c.Painkill = math.Max(c.Painkill, d.Painkill)
		}
		c.Drunk = cl(c.Drunk + d.Drunk)
		sickP := d.Sick / 100
		if fr == 2 {
			sickP += 0.6
		}
		if rng.Float64() < sickP {
			c.Sick = cl(c.Sick + 45 + rng.Float64()*25)
			c.note("That did not sit well...", "bad")
		}
		if d.Mood != 0 {
			if it.ID == "plov" {
				c.note("For a moment, everything is all right.", "good")
			} else {
				c.note("That was good.", "good")
			}
		}
		c.useOne(it, true)
		return true
	case it.ID == "painkillers" || it.ID == "calmers":
		if d.Painkill != 0 {
			c.Painkill = math.Max(c.Painkill, d.Painkill)
		}
		c.useOne(it, false)
		return true
	case it.ID == "charcoal":
		c.Sick = math.Max(0, c.Sick-55)
		c.useOne(it, false)
		return true
	case it.ID == "antibiotics":
		for _, j := range c.Inj {
			j.Wi = 0
		}
		c.Sick = math.Max(0, c.Sick-15)
		c.useOne(it, false)
		c.note("The wound infection should clear.", "good")
		return true
	case it.ID == "battery":
		if c.FlashBat > 60 {
			c.note("The flashlight still has charge.", "")
			return false
		}
		c.useOne(it, false)
		c.FlashBat = 100
		c.note("Fresh batteries in the flashlight.", "good")
		return true
	case it.ID == "ducttape":
		w := c.Weapon()
		if w == nil || Items[w.ID].Dur == 0 || w.C == nil {
			c.note("Equip the weapon you want to repair.", "warn")
			return false
		}
		wd := Items[w.ID]
		v := math.Min(wd.Dur, *w.C+wd.Dur*0.4)
		w.C = &v
		c.useOne(it, false)
		c.note(wd.N+" patched up.", "good")
		return true
	case it.ID == "campfirekit":
		c.Remove(it, 1)
		return true
	case d.T == "book":
		if d.Lore != 0 {
			return true
		}
		if c.Read[it.ID] != 0 {
			c.note("You have already learned what this can teach.", "warn")
			return false
		}
		c.Read[it.ID] = 1
		c.AddXP(d.Skill, d.XP)
		c.Changed = true
		n := strings.TrimPrefix(strings.TrimPrefix(d.N, "Book: "), "Magazine: ")
		c.note("You studied "+n+".", "good")
		return true
	}
	return false
}

// Treat: what = bandage | unband | clean | stitch, on injury j.
func (c *Char) Treat(j int, what string) bool {
	if j < 0 || j >= len(c.Inj) {
		return false
	}
	w := c.Inj[j]
	fa := float64(c.Lv("firstaid"))
	switch what {
	case "bandage":
		it := c.first("bandage", "rag")
		if it == nil {
			c.note("No bandages. Rip a bed sheet.", "warn")
			return false
		}
		c.Consume(it.ID, 1)
		w.Band, w.Dirty = 1, 0
		if it.ID == "rag" {
			w.Dirty = 0.35
		}
		c.AddXP("firstaid", 12)
	case "unband":
		w.Band = 0
	case "clean":
		it := c.first("disinfectant", "vodka")
		if it == nil {
			c.note("No disinfectant or vodka.", "warn")
			return false
		}
		c.useOne(it, true)
		w.Clean, w.Wi = 1, 0
		c.Hurt(1, "")
		c.AddXP("firstaid", 10)
	case "stitch":
		it := c.first("suture")
		if it == nil {
			c.note("You need a needle and thread.", "warn")
			return false
		}
		c.useOne(it, false)
		w.Stitched = 1
		w.Bleed *= 0.3
		c.Hurt(3-fa*0.2, "")
		c.AddXP("firstaid", 25)
	default:
		return false
	}
	c.Changed = true
	return true
}

func (c *Char) first(ids ...string) *Item {
	for _, id := range ids {
		for _, it := range c.Inv {
			if it.ID == id {
				return it
			}
		}
	}
	return nil
}

// Craft a recipe. heat: the player stands by a lit fire or a working stove (the browser's claim, for now).
// worn: is the item on the body (crafting never uses up worn clothes)
func (c *Char) worn(it *Item) bool {
	for _, u := range c.Worn {
		if u != 0 && u == it.UID {
			return true
		}
	}
	return false
}

// countFree: Count without worn items.
func (c *Char) countFree(id string) float64 {
	n, alts := c.Count(id), "|"+strings.TrimSuffix(id, ":u")+"|"
	for _, it := range c.Inv {
		if !c.worn(it) || Items[it.ID] == nil || !strings.Contains(alts, "|"+it.ID+"|") {
			continue
		}
		if strings.HasSuffix(id, ":u") {
			n -= uses(it)
		} else {
			n-- // the one on the body (more of a stackable item are spares)
		}
	}
	return n
}

// Craft makes a recipe; pick (0 = any): the item the player chose for an ingredient (the item menu's "Rip into rags").
// Worn clothes are never used up.
func (c *Char) Craft(r *Recipe, heat bool, day int, pick ...int64) bool {
	var chosen *Item
	if len(pick) > 0 && pick[0] != 0 {
		for _, it := range c.Inv {
			if it.UID == pick[0] && (!c.worn(it) || Items[it.ID].Stackable() && it.Q > 1) { // a worn stack: its spare
				chosen = it
			}
		}
		if chosen == nil {
			c.note("You are missing ingredients.", "warn")
			return false
		}
	}
	if r.Heat != 0 && !heat {
		c.note("You need a fire or a working stove.", "warn")
		return false
	}
	for _, t := range r.Tools {
		if !c.Has(t) {
			c.note("You are missing a tool.", "warn")
			return false
		}
	}
	for _, n := range r.Needs {
		if len(n) < 2 || c.countFree(rawStr(n[0])) < rawNum(n[1]) {
			c.note("You are missing ingredients.", "warn")
			return false
		}
	}
	used := false
	for _, n := range r.Needs {
		id, q := rawStr(n[0]), rawNum(n[1])
		if chosen != nil && !used && q == 1 && strings.Contains("|"+id+"|", "|"+chosen.ID+"|") {
			c.Remove(chosen, 1) // the chosen item, not another of the same kind
			used = true
			continue
		}
		c.consumeFree(id, q)
	}
	if chosen != nil && !used { // the chosen item is not an ingredient of this recipe: nothing more is made
		c.note("That cannot be used for this.", "warn")
	}
	var made []string
	for _, o := range r.Out {
		if len(o) < 2 {
			continue
		}
		id, q := rawStr(o[0]), int(rawNum(o[1]))
		d := Items[id]
		if d == nil {
			continue
		}
		if d.Uses == nil && d.Dur == 0 {
			c.Add(MakeItem(id, q, day))
		} else {
			for k := 0; k < q; k++ {
				c.Add(MakeItem(id, 1, day))
			}
		}
		made = append(made, fmt.Sprintf("%d× %s", q, d.N))
	}
	c.AddXP(r.Skill, r.XP)
	c.note("Made: "+strings.Join(made, ", ")+".", "good")
	return true
}

func (c *Char) Reload() bool {
	w := c.Weapon()
	if w == nil || Items[w.ID].T != "gun" || w.M == nil {
		return false
	}
	d := Items[w.ID]
	need := float64(d.Mag - *w.M)
	n := math.Min(need, c.Count(d.Ammo))
	if n <= 0 {
		return false
	}
	c.Consume(d.Ammo, n)
	m := *w.M + int(n)
	w.M = &m
	return true
}

func (c *Char) Unload(it *Item) bool {
	d := Items[it.ID]
	if d.T != "gun" || it.M == nil || *it.M <= 0 {
		return false
	}
	if a := MakeItem(d.Ammo, *it.M, 0); a != nil {
		c.Add(a)
	}
	z := 0
	it.M = &z
	return true
}

// Fire one shot from the gun in hand; false when there is no loaded gun.
func (c *Char) Fire(rng *rand.Rand) bool {
	w := c.Weapon()
	if w == nil || Items[w.ID].T != "gun" || w.M == nil || *w.M <= 0 {
		return false
	}
	m := *w.M - 1
	w.M = &m
	if w.C != nil && rng.Float64() < 0.01 {
		v := math.Max(0, *w.C-2)
		w.C = &v
	}
	c.Changed = true
	return true
}

// WearWeapon: a melee blow landed; the weapon may lose condition and break (chance per blow).
func (c *Char) WearWeapon(p float64, rng *rand.Rand) {
	w := c.Weapon()
	if w == nil || w.C == nil || Items[w.ID].T != "melee" || rng.Float64() >= p {
		return
	}
	v := *w.C - 1
	w.C = &v
	c.Changed = true
	if v <= 0 {
		c.Remove(w, 1e9)
		c.Notes = append(c.Notes, Note{Text: "Your " + Items[w.ID].N + " broke!", Cls: "bad", Do: "broke"})
	}
}

// Fill: bottles at a working tap / sink ("sink") or in a canal ("canal"); a jerry can at a pump ("pump").
func (c *Char) Fill(what string) bool {
	switch what {
	case "pump":
		for _, it := range c.Inv {
			if it.ID == "gascan" && uses(it) < 10 {
				u := 10.0
				it.U = &u
				c.Changed = true
				c.note("Jerry can filled: 10 L.", "good")
				return true
			}
		}
		return false
	case "sink", "canal":
		sink := what == "sink"
		n := 0
		for _, it := range append([]*Item(nil), c.Inv...) {
			switch {
			case it.ID == "bottle":
				for k := 0; k < it.Q; k++ {
					id := "dirtywater"
					if sink {
						id = "water"
					}
					if w := MakeItem(id, 1, 0); w != nil {
						c.Inv = append(c.Inv, w)
						n++
					}
				}
				c.Remove(it, 1e9)
			case it.ID == "water" && sink && Items["water"].Uses != nil && uses(it) < float64(*Items["water"].Uses):
				u := float64(*Items["water"].Uses)
				it.U = &u
				n++
			case it.ID == "dirtywater" && uses(it) < 6:
				if sink {
					it.ID = "water"
				}
				u := 6.0
				it.U = &u
				n++
			case it.ID == "bucket" || it.ID == "bucketdirty" || (it.ID == "bucketwater" && sink && uses(it) < 40): // a fire bucket: 10 litres
				id := "bucketdirty"
				if sink || it.ID == "bucketwater" {
					id = "bucketwater"
				}
				for k := 0; k < it.Q; k++ {
					if w := MakeItem(id, 1, 0); w != nil {
						c.Inv = append(c.Inv, w)
						n++
					}
				}
				c.Remove(it, 1e9)
			}
		}
		if n == 0 {
			c.note("Nothing to fill.", "")
			return false
		}
		c.Changed = true
		if sink {
			c.note("Bottles filled with clean water.", "good")
		} else {
			c.note("Bottles filled with canal water. Boil it.", "warn")
		}
		return true
	}
	return false
}

// FillClean: fills empty and part-used bottles with clean water from a store of `have` litres (a rain barrel); returns the litres
// used. A bottle holds 1.5 litres (6 sips); dirty water is poured out first.
func (c *Char) FillClean(have float64) float64 {
	const bottle, sips = 1.5, 6.0
	used := 0.0
	for _, it := range append([]*Item(nil), c.Inv...) {
		switch {
		case it.ID == "bottle":
			for n := it.Q; n > 0 && have-used >= bottle; n-- {
				if w := MakeItem("water", 1, 0); w != nil {
					c.Inv = append(c.Inv, w)
					c.Remove(it, 1)
					used += bottle
				}
			}
		case it.ID == "bucket" || it.ID == "bucketdirty" || (it.ID == "bucketwater" && uses(it) < 40): // a fire bucket: 10 litres
			for n := it.Q; n > 0; n-- {
				need := 10.0
				if it.ID == "bucketwater" {
					need = (40 - uses(it)) / 40 * 10
				}
				if have-used < need {
					break
				}
				if w := MakeItem("bucketwater", 1, 0); w != nil {
					c.Inv = append(c.Inv, w)
					c.Remove(it, 1)
					used += need
				}
			}
		case (it.ID == "water" || it.ID == "dirtywater") && (it.ID == "dirtywater" || uses(it) < sips):
			need := bottle
			if it.ID == "water" {
				need = (sips - uses(it)) / sips * bottle
			}
			if have-used >= need {
				it.ID = "water"
				u := sips
				it.U = &u
				used += need
			}
		}
	}
	if used == 0 {
		c.note("Nothing to fill, or not enough water in the barrel.", "")
		return 0
	}
	c.Changed = true
	c.note(fmt.Sprintf("Bottles filled with rain water (%.1f L).", used), "good")
	return used
}

// MeleeCap: the most one blow with the weapon in hand can do (critical, downed target); stab: a silent kill is possible.
func (c *Char) MeleeCap() (cap float64, stab bool, skill string) {
	str := float64(c.Lv("strength"))
	w := c.Weapon()
	if w == nil || Items[w.ID].T != "melee" {
		return 44 * (1 + str*0.05) * 2 * 1.5, false, "" // a stomp on a downed one
	}
	d := Items[w.ID]
	_, hi := d.DmgRange()
	sk := float64(c.Lv(d.Skill))
	return hi * (1 + sk*0.08) * (1 + str*0.03) * 2 * 1.5 * 1.05, d.Stab != 0, d.Skill
}
