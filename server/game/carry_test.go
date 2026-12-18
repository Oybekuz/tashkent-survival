package game

import (
	"math"
	"testing"
)

// Bodies (owner, 2026-12-18): they stay unless the config says otherwise, and players carry them, put them down and throw them.
func TestCarryBody(t *testing.T) {
	s := &Sim{Map: NewMap(), Players: map[int64]*Player{}, States: map[string]*TileState{"0_0": {}}, Dirty: map[string]bool{}, grid: map[int64][]*Zombie{}}
	s.Map.Load(&TileFile{Tx: 0, Tz: 0}, &Terrain{H: make([]float32, terrNA*terrNA)}, nil)
	z := &Zombie{ID: 5, X: 10, Z: 10, R: 0.3, Dead: true, State: "dead"}
	live := &Zombie{ID: 6, X: 40, Z: 40, R: 0.3}
	s.Zombies = []*Zombie{z, live}
	p := &Player{ID: 1, X: 11, Z: 10}
	q := &Player{ID: 2, X: 9, Z: 10}
	s.Players[1], s.Players[2] = p, q
	if s.living() != 1 {
		t.Fatal("bodies count toward the living")
	}
	if s.PickUpBody(p, live) {
		t.Fatal("picked up a living zombie")
	}
	far := &Player{ID: 3, X: 30, Z: 10}
	if s.PickUpBody(far, z) {
		t.Fatal("picked up a body out of reach")
	}
	if !s.PickUpBody(p, z) || s.PickUpBody(q, z) {
		t.Fatal("one carrier at a time")
	}
	p.X, p.Z = 20, 20
	s.stepBody(z, 0.1)
	if z.X != 20 || z.Z != 20 || math.Abs(z.Y-carryY) > 1e-9 {
		t.Fatalf("carried body at %.2f %.2f %.2f, want on the carrier's shoulders", z.X, z.Y, z.Z)
	}
	// thrown east: lands a few metres off, on the ground
	s.DropBody(p, true, 1, 0)
	if p.Carry != 0 || z.CarriedBy != 0 {
		t.Fatal("still carried after the throw")
	}
	for i := 0; i < 40; i++ {
		s.stepBody(z, 0.1)
	}
	if z.Falling || math.Abs(z.Y) > 1e-6 || z.X < 22 || z.X > 26 || math.Abs(z.Z-20) > 0.2 {
		t.Fatalf("thrown body at %.2f %.2f %.2f falling %v", z.X, z.Y, z.Z, z.Falling)
	}
	// the carrier leaves: the body drops where they were
	p.X, p.Z = z.X+1, z.Z
	if !s.PickUpBody(p, z) {
		t.Fatal("pick up again")
	}
	delete(s.Players, 1)
	for i := 0; i < 20; i++ {
		s.stepBody(z, 0.1)
	}
	if z.CarriedBy != 0 || z.Y != 0 {
		t.Fatalf("body of a carrier who left: carried by %d at height %.2f", z.CarriedBy, z.Y)
	}
	// how long bodies stay
	CorpseLife = 0
	if !s.stepBody(z, 1e6) {
		t.Fatal("with corpseMinutes 0 a body should stay")
	}
	CorpseLife = 60
	z.CorpseT = 0
	if !s.stepBody(z, 30) || s.stepBody(z, 31) {
		t.Fatal("with a 1-minute life the body should go after 60 s")
	}
	CorpseLife = 0
	// too many bodies: the oldest goes, the carried one never
	old := MaxCorpses
	defer func() { MaxCorpses = old }()
	MaxCorpses = 2
	a := &Zombie{ID: 7, Dead: true, CorpseT: 500}
	b := &Zombie{ID: 8, Dead: true, CorpseT: 900, CarriedBy: 2}
	c := &Zombie{ID: 9, Dead: true, CorpseT: 100}
	d := &Zombie{ID: 10, Dead: true, CorpseT: 50}
	s.Zombies = []*Zombie{a, b, c, d, live}
	s.keepCorpses()
	if a.CorpseT < corpseGone || b.CorpseT >= corpseGone || c.CorpseT >= corpseGone || d.CorpseT >= corpseGone {
		t.Fatalf("kept the wrong bodies: %v %v %v %v", a.CorpseT, b.CorpseT, c.CorpseT, d.CorpseT)
	}
}
