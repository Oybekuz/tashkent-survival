package game

import "math"

// Doors and windows players built (build.go pieces "door" and "window") work like the city's: planks nailed across them
// (barricades, up to 4, on the side the first one was nailed from), pried off one at a time, battered by zombies and players
// (the planks take the blows first); a built door can be bolted from the side the player stands on (Lock) and unbolted from
// there, or from either side by the player who built it (they have the key); a locked door is forced by battering it down or
// prying it (the same as a city door). A built window opens, closes, breaks and is cleared of its glass like a city window;
// an open, broken or cleared one without planks is climbed through (Sim.windowPass).

const builtBarHP = 70 // what one plank takes, as on city doors and windows

// SideOf: which side of the piece's edge (x, z) is on: 1 its normal side (-UZ, UX), -1 the other.
func (b *Built) SideOf(x, z float64) int {
	if (x-b.X)*-b.UZ+(z-b.Z)*b.UX >= 0 {
		return 1
	}
	return -1
}

// Opening: doors and windows (the pieces that take planks).
func (b *Built) Opening() bool { return b.K == "door" || b.K == "window" }

func (s *Sim) builtChanged(rt *BuiltRT) {
	s.dirty(rt.Tile.Key)
	mx, mz := rt.P.Mid()
	s.emit(Event{T: "bp", X: mx, Y: rt.P.Y, Z: mz, Tile: rt.Tile.Key, S: rt.ID, B: rt.P})
}

// builtBlock: the leaf / sash follows the piece's state.
func builtBlock(rt *BuiltRT) {
	if rt.leaf == nil {
		return
	}
	switch rt.P.K {
	case "door":
		if rt.P.Open && rt.P.Bars == 0 {
			rt.leaf.Block = 0
		} else {
			rt.leaf.Block = 7
		}
	case "window":
		rt.leaf.Block = BlockMove
		if rt.P.Bars >= 2 {
			rt.leaf.Block |= BlockSight
		}
	}
}

// CheckBarBuilt: "" when one more plank may go across built door / window rt.
func CheckBarBuilt(rt *BuiltRT) string {
	switch {
	case !rt.P.Opening():
		return "Only doors and windows take planks."
	case rt.P.Bars >= 4:
		return "It cannot take more planks."
	case rt.P.K == "door" && rt.P.Open:
		return "Close it first."
	}
	return ""
}

// BarBuilt nails one more plank across a built door / window (CheckBarBuilt first). side: where the player stands.
func (s *Sim) BarBuilt(rt *BuiltRT, side int, carpentry int) {
	if rt.P.Bars == 0 {
		rt.P.BS = side
	}
	rt.P.Bars++
	rt.barHP = float64(rt.P.Bars) * builtBarHP * (1 + float64(carpentry)*0.12)
	builtBlock(rt)
	s.builtChanged(rt)
}

// UnbarOpening takes one plank off a built door / window.
func (s *Sim) UnbarOpening(rt *BuiltRT) {
	if rt.P.Bars <= 0 {
		return
	}
	rt.P.Bars--
	if rt.P.Bars == 0 {
		rt.P.BS, rt.barHP = 0, 0
	} else if rt.barHP > float64(rt.P.Bars)*builtBarHP {
		rt.barHP = float64(rt.P.Bars) * builtBarHP
	}
	builtBlock(rt)
	s.builtChanged(rt)
}

// hitBuiltBars: a blow on the planks across a built door / window; they come off one by one.
func (s *Sim) hitBuiltBars(rt *BuiltRT, dmg float64) {
	if rt.barHP <= 0 {
		rt.barHP = float64(rt.P.Bars) * builtBarHP
	}
	rt.barHP -= dmg
	mx, mz := rt.P.Mid()
	s.emit(Event{T: "sound", S: "thump", X: mx, Y: rt.P.Y + 1.2, Z: mz, V: 0.8})
	s.Noise(mx, mz, 16, "thump", math.NaN())
	if left := int(math.Max(0, math.Ceil(rt.barHP/builtBarHP))); left < rt.P.Bars {
		rt.P.Bars = left
		if left == 0 {
			rt.P.BS, rt.barHP = 0, 0
		}
		builtBlock(rt)
		s.builtChanged(rt)
		s.emit(Event{T: "sound", S: "woodBreak", X: mx, Y: rt.P.Y + 1.4, Z: mz, V: 0.7})
	}
}

// RepairBuiltBars: the planks across a built door / window made sound again.
func (s *Sim) RepairBuiltBars(rt *BuiltRT) bool {
	full := float64(rt.P.Bars) * builtBarHP
	if rt.P.Bars == 0 || rt.barHP <= 0 || rt.barHP >= full {
		return false
	}
	rt.barHP = full
	return true
}

// BashBuilt: a player's blow (already capped by the weapon, tool as in DoorBlow) on a built door, window, barricade or wall.
// Planks across it take it first; a closed window's glass breaks; otherwise the piece loses hp as a wooden door would.
func (s *Sim) BashBuilt(rt *BuiltRT, dmg float64, tool string) {
	p := rt.P
	if p.Opening() && p.Bars > 0 {
		s.hitBuiltBars(rt, dmg)
		return
	}
	if p.K == "window" && p.W < 2 {
		s.SetBuiltWindow(rt, 2)
		return
	}
	if p.K == "door" && p.Open {
		return
	}
	mx, mz := p.Mid()
	s.emit(Event{T: "sound", S: "thump", X: mx, Y: p.Y + 1.2, Z: mz, V: 0.9})
	s.Noise(mx, mz, 24, "thump", math.NaN())
	p.HP -= DoorBlow(0, tool, dmg)
	if p.HP <= 0 {
		s.RemoveBuilt(rt, true)
	} else {
		s.dirty(rt.Tile.Key)
	}
}

// SetBuiltDoor opens / closes a built door: not across planks, not open while bolted (unlock first).
func (s *Sim) SetBuiltDoor(rt *BuiltRT, open bool) bool {
	p := rt.P
	if p.K != "door" || p.Open == open || rt.leaf == nil || p.Bars > 0 || (open && p.Lock != 0) {
		return false
	}
	p.Open = open
	builtBlock(rt)
	s.builtChanged(rt)
	return true
}

// LockBuilt bolts (on) or unbolts a built door. side: where the player stands; owner: the player built it (holds the key).
// "" when done, else why not.
func (s *Sim) LockBuilt(rt *BuiltRT, on bool, side int, owner bool) string {
	p := rt.P
	switch {
	case p.K != "door":
		return "There is no lock on it."
	case on && p.Open:
		return "Close it first."
	case on && p.Lock != 0:
		return "It is locked already."
	case !on && p.Lock == 0:
		return "It is not locked."
	case !on && p.Lock != side && !owner:
		return "It is bolted from the other side."
	}
	if on {
		p.Lock = side
	} else {
		p.Lock = 0
	}
	s.builtChanged(rt)
	mx, mz := p.Mid()
	s.emit(Event{T: "sound", S: "locked", X: mx, Y: p.Y + 1, Z: mz, V: 0.4})
	return ""
}

// ForceBuilt: a bolted built door pried open with a crowbar (the bolt gives).
func (s *Sim) ForceBuilt(rt *BuiltRT) {
	rt.P.Lock = 0
	rt.P.HP = math.Max(1, rt.P.HP-PieceDefs["door"].HP*0.1) // the frame splinters a little
	s.builtChanged(rt)
}

// SetBuiltWindow: a built window's state (0 closed, 1 open, 2 broken, 3 cleared); the caller checks the move is allowed
// (BuiltWindowMove).
func (s *Sim) SetBuiltWindow(rt *BuiltRT, st int) {
	p := rt.P
	if p.K != "window" || p.W == st {
		return
	}
	p.W = st
	s.builtChanged(rt)
	if st == 2 {
		mx, mz := p.Mid()
		s.emit(Event{T: "sound", S: "glass", X: mx, Y: p.Y + 1.6, Z: mz, V: 1})
		s.Noise(mx, mz, 32, "glass", math.NaN())
	}
}

// BuiltWindowMove: may a player take built window rt from its state to st? (open a closed one, close an open one, smash a
// whole one, clear the glass of a broken one; planks stop opening and closing.)
func BuiltWindowMove(rt *BuiltRT, st int) bool {
	p := rt.P
	if p.K != "window" {
		return false
	}
	switch {
	case st == 1:
		return p.W == 0 && p.Bars == 0
	case st == 0:
		return p.W == 1 && p.Bars == 0
	case st == 2:
		return p.W < 2
	case st == 3:
		return p.W == 2
	}
	return false
}

// builtWindowPass: is (hx, hz) in the opening of a built window that is open, broken or cleared, with no planks, climbable by a
// body with feet at y?
func (s *Sim) builtWindowPass(t *Tile, hx, hz, y float64) bool {
	for _, rt := range t.built {
		p := rt.P
		if p.K != "window" || p.W == 0 || p.Bars > 0 {
			continue
		}
		mx, mz := p.Mid()
		if math.Abs(mx-hx) > 2 || math.Abs(mz-hz) > 2 {
			continue
		}
		along, across := (hx-mx)*p.UX+(hz-mz)*p.UZ, (hx-mx)*-p.UZ+(hz-mz)*p.UX
		if math.Abs(across) < 0.45 && math.Abs(along) < 0.45+0.3 && y <= p.Y+2.35 && y+2.0 >= p.Y+0.95 {
			return true
		}
	}
	return false
}

// zombieOnBuilt: a zombie's blow on a built piece (zombies.go doThump). Planks first; a closed window's glass may break; an
// open, broken or cleared window is climbed through (true: the zombie climbs, to x, z).
func (s *Sim) zombieOnBuilt(rt *BuiltRT, zx, zz float64) (climb bool, x, z float64) {
	p := rt.P
	if p.Opening() && p.Bars > 0 {
		s.hitBuiltBars(rt, 7+s.rng.Float64()*6)
		return false, 0, 0
	}
	if p.K == "window" {
		mx, mz := p.Mid()
		if p.W == 0 {
			if s.rng.Float64() < 0.55 {
				s.SetBuiltWindow(rt, 2)
			} else {
				s.emit(Event{T: "sound", S: "thump", X: mx, Y: p.Y + 1.4, Z: mz, V: 0.6})
				s.Noise(mx, mz, 14, "thump", math.NaN())
			}
			return false, 0, 0
		}
		side := float64(p.SideOf(zx, zz))
		return true, mx + p.UZ*0.9*side, mz - p.UX*0.9*side // to the other side: the normal is (-UZ, UX)
	}
	s.HitBuilt(rt, 5+s.rng.Float64()*6)
	return false, 0, 0
}

// BarsWorn: are the planks across a built door / window damaged (a repair makes them sound)?
func BarsWorn(rt *BuiltRT) bool {
	return rt.P.Bars > 0 && rt.barHP > 0 && rt.barHP < float64(rt.P.Bars)*builtBarHP
}

// ---------------------------------------------------------------------------------------------------- city doors
// LockDoor: a city door locked / unlocked from the inside (outside: the player stands on its outer side, where it only opens with
// a key nobody has: forced with a crowbar (ForceDoor) or battered down). "" when done.
func (s *Sim) LockDoor(d *Door, on, outside bool) string {
	switch {
	case d.Broken:
		return "There is no door left on it."
	case !WicketFree(d):
		return "The gate holds it."
	case on && d.Open:
		return "Close it first."
	case on && d.Locked:
		return "It is locked already."
	case !on && !d.Locked:
		return "It is not locked."
	case outside:
		return "The lock is on the other side."
	}
	d.Locked = on
	s.saveDoor(d)
	s.emit(DoorEvent(d))
	s.emit(Event{T: "sound", S: "locked", X: d.CX, Y: d.Y + 1, Z: d.CZ, V: 0.4})
	return ""
}

// ForceDoor: a locked city door pried open with a crowbar (the lock gives; the door opens and takes a little damage).
func (s *Sim) ForceDoor(d *Door) {
	d.Locked = false
	d.HP = math.Max(1, d.HP-DoorMaxHP(d.Kind)*0.1)
	d.Open = true
	s.afterDoor(d)
	s.saveDoor(d)
	s.emit(DoorEvent(d))
	s.emit(Event{T: "sound", S: "woodBreak", X: d.CX, Y: d.Y + 1, Z: d.CZ, V: 0.5})
}
