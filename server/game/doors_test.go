package game

import (
	"encoding/json"
	"testing"
)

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
	if WallKnockK([]*Seg{NewSeg(0, 0, 0, 0, 0, 1.1, 0, 0, 1)}) != 0.4 || WallKnockK([]*Seg{NewSeg(0, 0, 0, 0, 0, 2.4, 0, 0, 7)}) != 0.6 || WallKnockK([]*Seg{NewSeg(0, 0, 0, 0, 0, 3.0, 0, 0, 7)}) != 1 {
		t.Fatal("wall knock factors")
	}
}

func math75(v float64) float64 {
	if v > 75 {
		return 75
	}
	return v
}

// Wickets (owner, 2026-12-03): a gate leaf and the wicket in it, as tools/gamegen.mjs writes them (the wicket's 15th value is its
// leaf's index). The leaf carries the wicket; planks on the leaf hold it; a broken leaf takes it; states are saved by id.
func TestWicket(t *testing.T) {
	raw := func(v ...any) []json.RawMessage {
		out := make([]json.RawMessage, len(v))
		for i, x := range v {
			out[i], _ = json.Marshal(x)
		}
		return out
	}
	file := &TileFile{Tx: 0, Tz: 0, Doors: [][]json.RawMessage{
		raw("b:0:2:0:0", 10.0, 5.0, 11.25, 5.0, 0.0, 1.25, 7, 0.0, 1.0, 1, 0, 320, 0, -1),
		raw("b:0:2:0:0b", 12.5, 5.0, 11.25, 5.0, 0.0, 1.25, 7, 0.0, -1.0, 1, 0, 320, 0, -1),
		raw("b:0:2:0:0w", 12.4, 5.0, 11.65, 5.0, 0.08, 0.75, 7, 0.0, -1.0, 1, 0, 320, 0, 1),
	}}
	terr := &Terrain{H: make([]float32, terrNA*terrNA)}
	s := &Sim{Map: NewMap(), Players: map[int64]*Player{}, States: map[string]*TileState{"0_0": {}}, Dirty: map[string]bool{}, grid: map[int64][]*Zombie{}}
	tl := s.Map.Load(file, terr, nil)
	a, leaf, wk := tl.Doors[0], tl.Doors[1], tl.Doors[2]
	if wk.Parent != leaf || leaf.Wicket != wk || a.Wicket != nil || a.Parent != nil {
		t.Fatal("parent / wicket links")
	}
	if leaf.Seg.X0() != wk.EX || leaf.Seg.X1() != leaf.EX || wk.Seg.X0() != wk.X {
		t.Fatalf("the leaf's segment should start past the wicket: %.2f..%.2f", leaf.Seg.X0(), leaf.Seg.X1())
	}
	blk := func(lab string, l, w int) {
		t.Helper()
		if int(leaf.Seg.Block) != l || int(wk.Seg.Block) != w {
			t.Fatalf("%s: leaf %d wicket %d, want %d %d", lab, leaf.Seg.Block, wk.Seg.Block, l, w)
		}
	}
	blk("shut", 7, 7)
	if !s.SetDoorOpen(wk, true) {
		t.Fatal("open the wicket")
	}
	blk("wicket open", 7, 0)
	if !s.SetDoorOpen(leaf, true) {
		t.Fatal("open the leaf with its wicket open")
	}
	blk("leaf open", 0, 0)
	if s.SetDoorOpen(wk, false) || !wk.Open {
		t.Fatal("the wicket cannot be used while its leaf is open (it is carried as it is)")
	}
	s.SetDoorOpen(leaf, false)
	blk("leaf shut, wicket still open", 7, 0)
	s.SetDoorOpen(wk, false)
	blk("both shut again", 7, 7)
	// planks across the leaf: the wicket stays shut and takes no blows of its own
	s.SetDoorOpen(wk, true)
	s.SetBars(tl, "door", 1, 2)
	blk("leaf planked, wicket open behind the planks", 7, 7)
	if s.SetDoorOpen(wk, false) || WicketFree(wk) {
		t.Fatal("a planked leaf holds its wicket")
	}
	hp := wk.HP
	s.HitDoor(wk, 80, "blunt")
	if wk.HP != hp || leaf.Bars != 1 {
		t.Fatalf("a blow on the wicket should land on the leaf's planks: wicket hp %.0f, planks %d", wk.HP, leaf.Bars)
	}
	s.SetBars(tl, "door", 1, 0)
	blk("planks off, wicket open", 7, 0)
	// the wicket breaks alone; a broken leaf takes its wicket
	s.SetDoorOpen(wk, false)
	s.HitDoor(wk, 1000, "sledge")
	if !wk.Broken || leaf.Broken {
		t.Fatal("the wicket breaks on its own")
	}
	blk("wicket broken", 7, 0)
	wk.Broken, wk.Open, wk.HP = false, false, 320
	setDoorSeg(wk)
	s.BreakDoor(leaf)
	if !wk.Broken {
		t.Fatal("a broken leaf takes its wicket")
	}
	blk("leaf broken", 0, 0)
	if sv := s.States["0_0"].D["b:0:2:0:0w"]; sv[4] != 1 {
		t.Fatalf("the broken wicket is saved: %v", sv)
	}
	tl2 := NewMap().Load(file, terr, s.States["0_0"])
	if !tl2.Doors[2].Broken || tl2.Doors[2].Seg.Block != 0 || tl2.Doors[1].Seg.Block != 0 {
		t.Fatal("saved state applied on load")
	}
	if !s.Map.Doorway(wk) {
		t.Fatal("the wicket's doorway is its gate's wall piece")
	}
}
