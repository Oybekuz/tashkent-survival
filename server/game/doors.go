package game

// Door strength by material and by what hits it (owner, 2026-12-03: "if they are made from weak materials they must get broken when
// players hit them with something. Sledgehammer may break more doors"). Door kinds are public/src/gamedata.js DOOR_KIND:
// 0 wood, 1 glass, 2 steel, 4.. yard gate leaves (4 sheet metal, 5 planks, 6 timber / yard door, 7 steel, 8 forged, 9 railing).
// Hit points per kind are doorMaxHP (demolish.go); a blow's damage (already capped by the weapon in hand) is scaled here.

const GateKind0 = 4

// IsGate: a yard gate leaf (darvoza) or yard door.
func IsGate(kind int) bool { return kind >= GateKind0 }

// DoorClass: 0 weak (glass, sheet metal, planks, railing), 1 wood, 2 steel.
func DoorClass(kind int) int {
	switch kind {
	case 1, 4, 5, 9:
		return 0
	case 2, 7, 8:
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
