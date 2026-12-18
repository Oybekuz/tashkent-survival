package game

// Door strength by material and by what hits it (owner, 2026-12-03: "if they are made from weak materials they must get broken when
// players hit them with something. Sledgehammer may break more doors"). Door kinds are public/src/gamedata.js DOOR_KIND:
// 0 wood, 1 glass, 2 steel, 4.. yard gate leaves (4 sheet metal, 5 planks, 6 timber / yard door, 7 steel, 8 forged, 9 railing),
// 10 roller shutters (shop units, loading bays; steel, never taken off like a gate).
// Hit points per kind are doorMaxHP (demolish.go); a blow's damage (already capped by the weapon in hand) is scaled here.

const GateKind0 = 4

// IsGate: a yard gate leaf (darvoza) or yard door.
func IsGate(kind int) bool { return kind >= GateKind0 }

// DoorClass: 0 weak (glass, sheet metal, planks, railing), 1 wood, 2 steel.
func DoorClass(kind int) int {
	switch kind {
	case 1, 4, 5, 9:
		return 0
	case 2, 7, 8, 10:
		return 2
	}
	return 1
}

// Tools: "hand" (kick, shoulder), "blade", "blunt", "chop" (axe), "sledge", "zombie".
var doorBlowK = map[string][3]float64{
	"hand":   {1.0, 1.0, 0.5},
	"blade":  {0.8, 1.0, 0.3},
	"blunt":  {1.2, 1.0, 0.7},
	"chop":   {1.2, 1.0, 0.5},
	"sledge": {1.5, 1.0, 0.5}, // the sledgehammer's own factor is in its cap (gamenet.go): it beats steel too, slowly
	"zombie": {1.0, 1.0, 0.6},
}

// DoorBlow: the damage a blow of `tool` does to a door of `kind`.
func DoorBlow(kind int, tool string, dmg float64) float64 {
	k, ok := doorBlowK[tool]
	if !ok {
		k = doorBlowK["hand"]
	}
	return dmg * k[DoorClass(kind)]
}

// Sledgehammer: a blow on a door is worth this many times its damage before the material (the browser proposes the same).
const SledgeDoorK = 2.0

// Wickets (owner, 2026-12-03): the small door in the right leaf of a steel yard gate is a door of its own (Parent = the gate leaf,
// the leaf's Wicket = it; ids key + "w"). The leaf carries it: while the leaf is open or broken the wicket never blocks and cannot be
// used; planks on the leaf hold the wicket shut too; a broken leaf takes its wicket with it. The leaf's own segment starts past the
// wicket, the wicket's segment covers the rest. public/src/gamedata.js doorBlocks / wicketFree are the same rules.

// DoorBlocks: does the door's (closed) segment stop walking?
func DoorBlocks(d *Door) bool {
	if p := d.Parent; p != nil {
		if p.Open || p.Broken {
			return false
		}
		if p.Bars > 0 {
			return true
		}
	}
	return !d.Open && !d.Broken
}

// WicketFree: can the door be used at all (open, lock, barricade, hit)? Only a wicket in a leaf that is open, broken or planked cannot.
func WicketFree(d *Door) bool {
	p := d.Parent
	return p == nil || (!p.Open && !p.Broken && p.Bars == 0)
}

func setDoorSeg(d *Door) {
	if d.Seg == nil {
		return
	}
	if DoorBlocks(d) {
		d.Seg.Block = 7
	} else {
		d.Seg.Block = 0
	}
}

// afterDoor: after a change to d, its segment and its wicket's follow; a broken leaf breaks its wicket (saved and sent).
func (s *Sim) afterDoor(d *Door) {
	setDoorSeg(d)
	k := d.Wicket
	if k == nil {
		return
	}
	if d.Broken && !k.Broken {
		k.Broken, k.Open, k.Bars, k.Locked = true, true, 0, false
		s.saveDoor(k)
		s.emit(DoorEvent(k))
	}
	setDoorSeg(k)
}
