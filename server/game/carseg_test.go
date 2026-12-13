package game

import (
	"math"
	"testing"
)

// A car in the collision (as server/gamecar.go puts every car there) stands between a chasing zombie and a player: the zombie
// presses against it or goes round, never through.
func TestZombiesBumpCars(t *testing.T) {
	s := fixtureSim(t)
	n, tried := 0, 0
	for _, tl := range s.Map.Tiles {
		for i := 0; i+2 < len(tl.Cars) && n < 12; i += 4 {
			x, z, yaw := tl.Cars[i], tl.Cars[i+1], math.Pi/2-tl.Cars[i+2]
			if s.Map.BuildingAt(x, z) != nil {
				continue
			}
			L, W := 4.4, 1.72
			y := s.Map.FloorAt(x, z, 50)
			h, fx, fz := L/2-W/2, math.Sin(yaw), math.Cos(yaw)
			seg := &Seg{X0: x - fx*h, Z0: z - fz*h, X1: x + fx*h, Z1: z + fz*h, Y0: y, Y1: y + 1.6, Type: SegCar, Block: BlockMove, R: W / 2}
			// the player on one side, the zombie on the other, both on free ground
			lx, lz := math.Cos(yaw), -math.Sin(yaw)
			px, pz, zx, zz := x+lx*(W/2+1.2), z+lz*(W/2+1.2), x-lx*(W/2+1.0), z-lz*(W/2+1.0)
			tried++
			if !s.Map.Col.Free(px, pz, 0.4, y) || !s.Map.Col.Free(zx, zz, 0.4, y) || math.Abs(s.Map.FloorAt(px, pz, y+0.5)-y) > 0.3 || math.Abs(s.Map.FloorAt(zx, zz, y+0.5)-y) > 0.3 {
				continue
			}
			s.Map.Col.Add(seg)
			n++
			p := &Player{ID: 1, X: px, Y: y, Z: pz}
			s.Players = map[int64]*Player{1: p}
			s.Zombies = nil
			zb := s.makeZombie(zx, zz, y, s.rng, false)
			zb.Aware, zb.Mem, zb.State, zb.Tx, zb.Tz, zb.Ty, zb.Speed, zb.Target = true, 30, "chase", p.X, p.Z, p.Y, 1.6, p
			worst := 9.0
			for step := 0; step < 200; step++ { // 10 s
				s.updateZombies(0.05, 0)
				p.Hits = nil
				ex, ez := seg.X1-seg.X0, seg.Z1-seg.Z0
				u := math.Max(0, math.Min(1, ((zb.X-seg.X0)*ex+(zb.Z-seg.Z0)*ez)/(ex*ex+ez*ez)))
				d := math.Hypot(zb.X-(seg.X0+ex*u), zb.Z-(seg.Z0+ez*u)) - seg.R - zb.R
				worst = math.Min(worst, d)
			}
			s.Map.Col.Remove(seg)
			if worst < -0.08 {
				t.Errorf("car %s #%d: the zombie went %.2f m into the car", tl.Key, i/4, -worst)
			}
		}
	}
	if n < 3 {
		t.Skipf("only %d usable cars of %d", n, tried)
	}
	t.Logf("%d cars, zombies stayed outside", n)
}
