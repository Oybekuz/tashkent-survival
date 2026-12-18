package game

import "math"

// Bodies: how long they stay and carrying them.
//
// A dead zombie stays where it fell for CorpseLife seconds of server time while its tile is loaded (0 = for ever; config
// zombies.corpseMinutes) and is saved with its tile like the living. At most MaxCorpses lie in the loaded world at once
// (config zombies.maxCorpses): beyond that the one dead longest goes. Bodies do not count toward MaxZombies.
//
// A player can pick a body up (PickUpBody: within reach, nobody else carrying it, not in a car), carry it across the shoulders
// (both hands: the browser allows no weapon, no sprint, no climbing meanwhile), then put it down in front or throw it a few
// metres (DropBody). Put down and thrown bodies slide along the ground and fall from ledges, roofs and bridges. Clients learn
// who carries what from {t:"carry", id: zombie, v: player id or 0}.
var (
	CorpseLife float64 = 0    // seconds; 0 = bodies stay for ever
	MaxCorpses         = 3000 // in the loaded world at once
)

const (
	carryReach = 2.2  // metres from the player to the body (its middle)
	carryY     = 1.3  // the body's middle above the carrier's feet: across the shoulders
	throwSpeed = 4.2  // m/s forward of a thrown body
	throwUp    = 1.6  // m/s upward
	corpseGone = 1e12 // CorpseT of a body that must go (too many bodies)
)

// Carried: the body this player carries, or nil.
func (s *Sim) Carried(p *Player) *Zombie {
	if p == nil || p.Carry == 0 {
		return nil
	}
	for _, z := range s.near(p.X, p.Z, 3) {
		if z.ID == p.Carry && z.Dead && z.CarriedBy == p.ID {
			return z
		}
	}
	for _, z := range s.Zombies {
		if z.ID == p.Carry && z.Dead && z.CarriedBy == p.ID {
			return z
		}
	}
	return nil
}

// PickUpBody: p lifts dead zombie z onto the shoulders; false if it cannot.
func (s *Sim) PickUpBody(p *Player, z *Zombie) bool {
	if p == nil || z == nil || p.Dead || p.Ghost || p.InCar || p.Carry != 0 || !z.Dead || z.CarriedBy != 0 || z.CorpseT >= corpseGone {
		return false
	}
	if math.Hypot(z.X-p.X, z.Z-p.Z) > carryReach || math.Abs(z.Y-p.Y) > 1.6 {
		return false
	}
	p.Carry, z.CarriedBy = z.ID, p.ID
	z.Vx, z.Vz, z.Vy, z.Falling = 0, 0, 0, false
	s.carryPose(z, p)
	s.emit(Event{T: "carry", ID: z.ID, V: float64(p.ID), X: z.X, Y: z.Y, Z: z.Z})
	return true
}

// DropBody: p puts the body down in front (throw: throws it) toward (dx, dz), the direction the player faces.
func (s *Sim) DropBody(p *Player, throw bool, dx, dz float64) {
	z := s.Carried(p)
	p.Carry = 0
	if z == nil {
		return
	}
	l := math.Hypot(dx, dz)
	if l < 1e-6 {
		dx, dz, l = 0, 1, 1
	}
	dx, dz = dx/l, dz/l
	s.release(z, p.X, p.Y, p.Z)
	// slide out to the front from the carrier's middle, so it never ends inside a wall the player stands against
	if s.Map != nil && s.Map.Col != nil {
		b := Body{z.X, z.Y, z.Z}
		s.Map.Col.Move(&b, 0.25, dx*0.7, dz*0.7, nil)
		z.X, z.Z = b.X, b.Z
	}
	z.Yaw = math.Atan2(dx, dz) + math.Pi/2 // lands across the way it went
	if throw {
		z.Vx, z.Vz, z.Vy = dx*throwSpeed, dz*throwSpeed, throwUp
	}
}

// release: the body leaves the carrier's shoulders at (x, y, z) feet height of the carrier; it falls from there.
func (s *Sim) release(z *Zombie, x, y, zz float64) {
	z.CarriedBy = 0
	z.X, z.Y, z.Z = x, y+carryY, zz
	z.Vx, z.Vz, z.Vy, z.Falling = 0, 0, 0, true
	s.emit(Event{T: "carry", ID: z.ID, X: z.X, Y: z.Y, Z: z.Z})
}

// carryPose: the body on p's shoulders, lying across the way p faces.
func (s *Sim) carryPose(z *Zombie, p *Player) {
	z.X, z.Y, z.Z = p.X, p.Y+carryY, p.Z
	z.Yaw = p.Yaw + math.Pi/2
}

// stepBody: one step of a dead zombie (Sim.Step); false if it is gone.
func (s *Sim) stepBody(z *Zombie, dt float64) bool {
	if z.CarriedBy != 0 {
		p := s.Players[z.CarriedBy]
		if p == nil || p.Dead || p.InCar || p.Carry != z.ID {
			if p != nil && p.Carry == z.ID {
				p.Carry = 0
			}
			x, y, zz := z.X, z.Y-carryY, z.Z
			if p != nil {
				x, y, zz = p.X, p.Y, p.Z
			}
			s.release(z, x, y, zz)
		} else {
			s.carryPose(z, p)
			return true
		}
	}
	z.CorpseT += dt
	if z.CorpseT >= corpseGone || (CorpseLife > 0 && z.CorpseT > CorpseLife) {
		s.emit(Event{T: "gone", ID: z.ID, X: z.X, Y: z.Y, Z: z.Z})
		return false
	}
	col := s.Map.Col
	if math.Abs(z.Vx)+math.Abs(z.Vz) > 0.05 {
		b := Body{z.X, z.Y, z.Z}
		col.Move(&b, z.R, z.Vx*dt, z.Vz*dt, nil)
		z.X, z.Z = b.X, b.Z
		if !z.Falling { // on the ground: friction
			k := 1 - clamp(dt*7, 0, 1)
			z.Vx *= k
			z.Vz *= k
		}
	}
	if z.Falling {
		fy := s.Map.FloorAt(z.X, z.Z, z.Y+0.3)
		if fy > z.Y+0.29 { // nothing known under it (FloorAt answers the height asked): it stays where it is
			fy = z.Y
		}
		z.Vy -= 9.8 * dt
		z.Y += z.Vy * dt
		if z.Y <= fy {
			if z.Vy < -2.5 { // a real fall, not a body settling where it lay
				s.emit(Event{T: "thud", X: z.X, Y: fy, Z: z.Z, ID: z.ID})
			}
			z.Y, z.Vy, z.Falling = fy, 0, false
		}
	}
	return true
}

// living: zombies that are not bodies (MaxZombies counts these).
func (s *Sim) living() int {
	n := 0
	for _, z := range s.Zombies {
		if !z.Dead {
			n++
		}
	}
	return n
}

// keepCorpses: the oldest bodies beyond MaxCorpses go (not one being carried).
func (s *Sim) keepCorpses() {
	var dead []*Zombie
	for _, z := range s.Zombies {
		if z.Dead && z.CarriedBy == 0 && z.CorpseT < corpseGone {
			dead = append(dead, z)
		}
	}
	for over := len(dead) - MaxCorpses; over > 0; over-- {
		var oldest *Zombie
		for _, z := range dead {
			if z.CorpseT < corpseGone && (oldest == nil || z.CorpseT > oldest.CorpseT) {
				oldest = z
			}
		}
		if oldest == nil {
			return
		}
		oldest.CorpseT = corpseGone
	}
}
