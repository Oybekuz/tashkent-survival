package game

import (
	"encoding/json"
	"fmt"
	"math"
	"testing"
)

// a room of frames 3 x 3 on a ground slab (cells 2..4)
func slopeRoom(t *testing.T) (*Sim, *Tile) {
	s, tile := supSim()
	s.Map.addSurf(tile, &Surf{Cx: 15, Cz: 15, Ux: 1, Hx: 15, Hz: 15, Y: 0})
	n := 0
	for k := 2; k <= 4; k++ {
		for _, w := range [][3]int{{k, 2, 0}, {k, 5, 0}, {2, k, 1}, {5, k, 1}} {
			n++
			put(s, tile, fmt.Sprintf("pbw%d", n), &Built{K: "frame", I: w[0], J: w[1], A: w[2], Y: 0, HP: 60})
		}
	}
	return s, tile
}

// Built doors and windows take planks, bolts and window states; blows go to the planks first; a broken or open window can be
// climbed through, a closed or planked one cannot; zombies climb through open ones.
func TestBuiltOpenings(t *testing.T) {
	s, tile := slopeRoom(t)
	door := &Built{K: "door", I: 3, J: 2, A: 0, Y: 0, HP: 140}
	win := &Built{K: "window", I: 3, J: 5, A: 0, Y: 0, HP: 90}
	put(s, tile, "pbdoor", door)
	put(s, tile, "pbwin", win)
	drt, wrt := tile.built["pbdoor"], tile.built["pbwin"]
	mx, mz := door.Mid()
	in, out := door.SideOf(mx, mz+1), door.SideOf(mx, mz-1) // the room is at +z of the door's edge (j = 2 .. 5)
	if in == out {
		t.Fatal("sides not told apart")
	}
	// bolt from inside: cannot open, the other side cannot unbolt, the builder can
	if why := s.LockBuilt(drt, true, in, false); why != "" {
		t.Fatal(why)
	}
	if s.SetBuiltDoor(drt, true) {
		t.Fatal("a bolted door opened")
	}
	if why := s.LockBuilt(drt, false, out, false); why == "" {
		t.Fatal("unbolted from the wrong side")
	}
	if why := s.LockBuilt(drt, false, out, true); why != "" {
		t.Fatal("the builder could not unbolt it: " + why)
	}
	if !s.SetBuiltDoor(drt, true) || drt.leaf.Block != 0 {
		t.Fatal("an unbolted door did not open")
	}
	if CheckBarBuilt(drt) == "" {
		t.Fatal("planks across an open door")
	}
	s.SetBuiltDoor(drt, false)
	// planks: two across the door; it stays shut, a blow takes the planks first
	for k := 0; k < 2; k++ {
		if why := CheckBarBuilt(drt); why != "" {
			t.Fatal(why)
		}
		s.BarBuilt(drt, out, 0)
	}
	if door.Bars != 2 || door.BS != out || s.SetBuiltDoor(drt, true) {
		t.Fatalf("barricaded door: bars %d side %d", door.Bars, door.BS)
	}
	hp := door.HP
	s.BashBuilt(drt, 75, "blunt")
	if door.HP != hp || door.Bars != 1 {
		t.Fatalf("blow on the planks: hp %.0f -> %.0f, bars %d", hp, door.HP, door.Bars)
	}
	s.UnbarOpening(drt)
	if door.Bars != 0 || door.BS != 0 {
		t.Fatal("the last plank did not come off")
	}
	s.BashBuilt(drt, 40, "blunt")
	if door.HP >= hp {
		t.Fatal("a blow on a bare door did nothing")
	}
	// the window: closed stops a climb, open lets it, planks stop it again
	wx, wz := win.Mid()
	if s.windowPass(wx, wz, 0) {
		t.Fatal("climbed through a closed window")
	}
	if !BuiltWindowMove(wrt, 1) {
		t.Fatal("cannot open a built window")
	}
	s.SetBuiltWindow(wrt, 1)
	if !s.windowPass(wx, wz, 0) {
		t.Fatal("cannot climb through an open built window")
	}
	s.BarBuilt(wrt, 1, 0)
	if s.windowPass(wx, wz, 0) || BuiltWindowMove(wrt, 0) {
		t.Fatal("a planked window let a climb or a close through")
	}
	s.UnbarOpening(wrt)
	// a zombie at an open window climbs through it to the other side
	climb, x, z := s.zombieOnBuilt(wrt, wx, wz+0.6)
	if !climb || win.SideOf(x, z) == win.SideOf(wx, wz+0.6) {
		t.Fatalf("zombie at the open window: climb %v to %.2f,%.2f", climb, x, z)
	}
	// smashed by a blow when closed
	s.SetBuiltWindow(wrt, 0)
	s.BashBuilt(wrt, 10, "hand")
	if win.W != 2 {
		t.Fatal("a blow did not break the glass")
	}
	// the state survives a save: everything is in the tile state's piece
	b, _ := json.Marshal(s.States["0_0"].B["pbdoor"])
	var back Built
	_ = json.Unmarshal(b, &back)
	if back.HP != door.HP || back.Lock != door.Lock {
		t.Fatal("door state lost in the saved record")
	}
}

// A pitched roof: slopes on the side walls of a room rising to a ridge, held by the walls, walked on, keeping the rain off;
// a gable's top follows the slope; when the walls go, the slopes fall.
func TestSlopedRoof(t *testing.T) {
	s, tile := slopeRoom(t)
	F := GridFrame{0, 0, 1, 0}
	// row j = 2..4: west half rises east (A 0), east half rises west (A 2) on a 3-cell room: cells i = 2 (up east), 4 (up west),
	// the middle cell i = 3 is a second row on top of cell 2's high edge
	n := 0
	add := func(i, j, a int, y float64) (*Built, string) {
		b := &Built{K: "slope", I: i, J: j, A: a, Y: y, HP: 130}
		F.Place(b)
		if why := s.checkSlope(b); why != "" {
			return b, why
		}
		n++
		put(s, tile, fmt.Sprintf("pbs%d", n), b)
		return b, ""
	}
	for j := 2; j <= 4; j++ {
		if _, why := add(2, j, 0, 3); why != "" {
			t.Fatalf("west slope %d: %s", j, why)
		}
		if _, why := add(4, j, 2, 3); why != "" {
			t.Fatalf("east slope %d: %s", j, why)
		}
	}
	mid, why := add(3, 3, 0, 3+SlopeRise)
	if why != "" {
		t.Fatalf("second row: %s", why)
	}
	// a slope in the air, far from any wall
	if _, why := add(12, 12, 0, 3); why == "" {
		t.Fatal("a slope in the air was accepted")
	}
	// walkable: the height rises across the cell; covered under it
	x0, z0 := F.at(2.05, 3.5)
	x1, z1 := F.at(2.95, 3.5)
	h0, h1 := s.Map.FloorAt(x0, z0, 3.2), s.Map.FloorAt(x1, z1, 3.9)
	if math.Abs(h0-(3+0.05*SlopeRise)) > 0.03 || math.Abs(h1-(3+0.95*SlopeRise)) > 0.03 {
		t.Fatalf("slope heights %.3f .. %.3f", h0, h1)
	}
	if !s.Map.Covered(x0, z0, 0) {
		t.Fatal("not covered under a sloped roof")
	}
	if h := s.Map.FloorAt(mid.X, mid.Z, 4.3); math.Abs(h-(3+SlopeRise*1.5)) > 0.03 {
		t.Fatalf("second row at the middle: %.3f", h)
	}
	// a gable on the north wall under the west slope (edge i = 2, j = 2, axis 0), high end east: its top follows the slope
	g := &Built{K: "gable", I: 2, J: 2, A: 0, Y: 3, HP: 140}
	F.Place(g)
	if !s.builtHeld(g, true) {
		t.Fatal("a gable on a wall top is not held")
	}
	segs := gableSegs(g)
	if segs[0].y1 >= segs[2].y1 || math.Abs(segs[2].y1-SlopeRise*5/6) > 0.01 {
		t.Fatalf("gable steps %.2f %.2f %.2f", segs[0].y1, segs[1].y1, segs[2].y1)
	}
	// take the room's walls down: the slopes come down with them (wave by wave)
	for id, rt := range tile.built {
		if rt.P.K == "frame" {
			s.RemoveBuilt(tile.built[id], false)
		}
	}
	settle(s)
	for _, rt := range tile.built {
		if rt.P.IsSlope() {
			t.Fatalf("slope %s still stands without walls", rt.ID)
		}
	}
}

// City doors: locked only from inside, shut and whole; the crowbar forces a locked one open at a little cost.
func TestCityDoorLock(t *testing.T) {
	s, tile := supSim()
	d := &Door{ID: "b1:door", Tile: tile, Kind: 0, HP: DoorMaxHP(0)}
	if why := s.LockDoor(d, true, true); why == "" {
		t.Fatal("locked from outside")
	}
	d.Open = true
	if why := s.LockDoor(d, true, false); why == "" {
		t.Fatal("an open door locked")
	}
	d.Open = false
	if why := s.LockDoor(d, true, false); why != "" || !d.Locked {
		t.Fatal("not locked from inside: " + why)
	}
	if s.SetDoorOpen(d, true) {
		t.Fatal("a locked door opened")
	}
	if why := s.LockDoor(d, false, true); why == "" {
		t.Fatal("unlocked from outside without forcing")
	}
	s.ForceDoor(d)
	if d.Locked || !d.Open || d.HP >= DoorMaxHP(0) {
		t.Fatalf("forced: locked %v open %v hp %.0f", d.Locked, d.Open, d.HP)
	}
	if st := s.States[tile.Key].D[d.ID]; st[0] != 1 || st[1] != 0 {
		t.Fatal("forced state not saved")
	}
}
