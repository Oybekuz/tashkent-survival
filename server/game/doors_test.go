package game

import "testing"

// Gate and door strength (owner, 2026-12-03): weak gates break fast, steel slowly; the sledgehammer beats everything else.
func TestDoorStrength(t *testing.T) {
	blows := func(kind int, tool string, dmg float64) float64 { return DoorMaxHP(kind) / DoorBlow(kind, tool, dmg) }
	if !(blows(4, "blunt", 30) < blows(6, "blunt", 30) && blows(6, "blunt", 30) < blows(7, "blunt", 30) && blows(7, "blunt", 30) < blows(8, "blunt", 30)) {
		t.Fatal("sheet < timber < steel < forged in blows needed")
	}
	sledge, bat, axe := 55*SledgeDoorK, 39*0.8, 64*1.6
	for _, k := range []int{0, 2, 4, 5, 6, 7, 8} {
		if blows(k, "sledge", sledge) >= blows(k, "blunt", bat) || (DoorClass(k) == 2 && blows(k, "sledge", sledge) >= blows(k, "chop", math75(axe))) {
			t.Fatalf("kind %d: the sledgehammer should be the fastest", k)
		}
	}
	if n := blows(8, "zombie", 8); n < 80 {
		t.Fatalf("one zombie through a forged gate in %.0f blows: too easy", n)
	}
	if n := blows(4, "zombie", 8); n > 12 {
		t.Fatalf("a sheet gate takes %.0f zombie blows: too strong", n)
	}
	if WallKnockK([]*Seg{{Y0: 0, Y1: 1.1, Block: 1}}) != 0.4 || WallKnockK([]*Seg{{Y0: 0, Y1: 2.4, Block: 7}}) != 0.6 || WallKnockK([]*Seg{{Y0: 0, Y1: 3.0, Block: 7}}) != 1 {
		t.Fatal("wall knock factors")
	}
}

func math75(v float64) float64 {
	if v > 75 {
		return 75
	}
	return v
}
