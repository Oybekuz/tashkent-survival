package main

// Zombies near a game client, as a binary websocket message (the largest part of what a player receives). Each client is
// sent what changed since what it was last sent, at a rate that falls with distance, in small integers:
//
//	byte 1 (message kind: zombies), uint32 server tick (10 per second), then one record per zombie:
//	  uvarint id, byte flags, then the fields the flags name, in this order:
//	    zFull   int32 x, y, z (cm), uint8 yaw (1/256 turn), uint8 state, int8 pitch (1/50 rad), uint8 type, uint32 look,
//	            uint8 vs (what it wears: variant * 2 + 1 for a woman)      first sight (or a jump too long for a delta)
//	    zPos    int16 dx, dy, dz (cm, from the last position sent)
//	    zYaw    uint8 yaw
//	    zSt     uint8 state
//	    zPitch  int8 pitch
//	    zGone   (no fields) out of range or gone: forget it
//	  bits 6..7 of flags: how often this zombie is sent now (0 every tick, 1 every 2nd, 2 every 4th), so the client knows
//	  how long it stood still when nothing came.
//
// Rates: every tick within ZNEAR1, every 2nd tick to ZNEAR2, every 4th beyond (to ZFAR, config distance.zombies) and for
// bodies lying still. A changed state goes at once. One that did not change is not sent, except a bare record every 2 s so the client
// can tell it is still there. Messages from the server are JSON text otherwise; the writer sends a message whose first
// byte is not '{' as binary (world.go).
import (
	"encoding/binary"
	"math"

	"tashkent/server/game"
)

const (
	zFull  = 1
	zPos   = 2
	zYaw   = 4
	zSt    = 8
	zPitch = 16
	zGone  = 32

	ZNEAR1 = 30.0 // every tick
	ZNEAR2 = 60.0 // every 2nd tick
	zKeep  = 20   // ticks between records of a zombie that did not change
	zMsg   = 1    // first byte of the binary zombie message
)

// what a client was last told about one zombie
type zsent struct {
	x, y, z   int32
	yaw, st   uint8
	pitch     int8
	mark, out uint32 // tick it was last in range; tick its last record went out
}

func zq(z *game.Zombie) (x, y, zz int32, yaw, st uint8, pitch int8) {
	x, y, zz = int32(math.Round(z.X*100)), int32(math.Round(z.Y*100)), int32(math.Round(z.Z*100))
	a := math.Mod(z.Yaw/(2*math.Pi), 1)
	if a < 0 {
		a++
	}
	yaw = uint8(int(math.Round(a*256)) & 255)
	s := zstate[z.State]
	if z.Thump != nil {
		s = 5
	}
	st = uint8(s)
	pitch = int8(math.Max(-127, math.Min(127, math.Round(z.Pitch*50))))
	return
}

// zombieMsg: the binary zombie message for one client this tick (nil when there is nothing to say).
func (w *World) zombieMsg(g *gstate, tick uint32) []byte {
	p := g.p
	if g.zk == nil {
		g.zk = map[int64]*zsent{}
	}
	b := make([]byte, 5, 256)
	b[0] = zMsg
	binary.LittleEndian.PutUint32(b[1:], tick)
	n := 0
	for _, z := range w.sim.Zombies {
		dx, dz := z.X-p.X, z.Z-p.Z
		d2 := dx*dx + dz*dz
		if d2 > (ZFAR+10)*(ZFAR+10) {
			continue
		}
		k := g.zk[z.ID]
		if k == nil && d2 > ZFAR*ZFAR { // one it knows is dropped a little farther out
			continue
		}
		per, code := uint32(4), byte(2)
		moving := !z.Dead || z.CarriedBy != 0 || z.Falling // a body on someone's shoulders or in the air goes at the full rate
		if moving && d2 < ZNEAR1*ZNEAR1 {
			per, code = 1, 0
		} else if moving && d2 < ZNEAR2*ZNEAR2 {
			per, code = 2, 1
		}
		x, y, zz, yaw, st, pitch := zq(z)
		var fl byte
		if k == nil {
			k = &zsent{}
			g.zk[z.ID] = k
			fl = zFull
		} else {
			k.mark = tick
			due := (tick+uint32(z.ID))%per == 0
			if st != k.st {
				fl |= zSt
			}
			if fl != 0 || due {
				if x != k.x || y != k.y || zz != k.z {
					if dx, dy, dz := x-k.x, y-k.y, zz-k.z; dx < -32768 || dx > 32767 || dy < -32768 || dy > 32767 || dz < -32768 || dz > 32767 {
						fl = zFull
					} else {
						fl |= zPos
					}
				}
				if fl != zFull {
					if yaw != k.yaw {
						fl |= zYaw
					}
					if pitch != k.pitch {
						fl |= zPitch
					}
				}
			}
			if fl == 0 && !(due && tick-k.out >= zKeep) {
				continue
			}
		}
		k.mark, k.out = tick, tick
		b = binary.AppendUvarint(b, uint64(z.ID))
		b = append(b, fl|code<<6)
		switch {
		case fl&zFull != 0:
			b = binary.LittleEndian.AppendUint32(b, uint32(x))
			b = binary.LittleEndian.AppendUint32(b, uint32(y))
			b = binary.LittleEndian.AppendUint32(b, uint32(zz))
			b = append(b, yaw, st, byte(pitch), byte(ztype[z.Type]))
			b = binary.LittleEndian.AppendUint32(b, uint32(int32(z.Look)))
			b = append(b, byte(int8(z.Var*2+game.VariantSex(z.Seed, z.Var))))
		default:
			if fl&zPos != 0 {
				b = binary.LittleEndian.AppendUint16(b, uint16(int16(x-k.x)))
				b = binary.LittleEndian.AppendUint16(b, uint16(int16(y-k.y)))
				b = binary.LittleEndian.AppendUint16(b, uint16(int16(zz-k.z)))
			}
			if fl&zYaw != 0 {
				b = append(b, yaw)
			}
			if fl&zSt != 0 {
				b = append(b, st)
			}
			if fl&zPitch != 0 {
				b = append(b, byte(pitch))
			}
		}
		k.x, k.y, k.z, k.yaw, k.st, k.pitch = x, y, zz, yaw, st, pitch
		n++
	}
	for id, k := range g.zk { // out of range, or no longer simulated (killed and cleared, walked off)
		if k.mark != tick {
			b = binary.AppendUvarint(b, uint64(id))
			b = append(b, zGone)
			delete(g.zk, id)
			n++
		}
	}
	if n == 0 {
		return nil
	}
	return b
}

// Players near a game client, the same way (message kind 2): byte 2, uint32 tick, then per player
//
//	uvarint id, byte flags (pFull | pPos | pAng | pFl, or pGone alone), then
//	  pFull  int32 x, y, z (cm)              first sight (or a jump too long for a delta)
//	  pPos   int16 dx, dy, dz (cm)
//	  pAng   uint16 yaw (1/65536 turn), int16 pitch (1/10000 rad)
//	  pFl    uint16 flags (client.flags)
//
// Rates as before (every tick within 120 m, every 2nd to 250 m, every 4th to VIEW); unchanged players only every 2 s.
const (
	pFull = 1
	pPos  = 2
	pAng  = 4
	pFl   = 8
	pGone = 32
	pMsg  = 2
)

type psent struct {
	x, y, z   int32
	yaw       uint16
	pitch     int16
	fl        uint16
	mark, out uint32
}

// playersMsg: the binary player message for client c this tick (nil when there is nothing to say), and the ids in range.
func (w *World) playersMsg(c *client, tick uint32) ([]byte, []int64) {
	if c.pk == nil {
		c.pk = map[int64]*psent{}
	}
	b := make([]byte, 5, 64)
	b[0] = pMsg
	binary.LittleEndian.PutUint32(b[1:], tick)
	n := 0
	var near []int64
	for _, o := range w.clients {
		if o == c {
			continue
		}
		d := math.Hypot(o.x-c.x, o.z-c.z)
		k := c.pk[o.id]
		if d > VIEW+20 || (k == nil && d > VIEW) {
			continue
		}
		near = append(near, o.id)
		per := uint32(1)
		if d > 250 {
			per = 4
		} else if d > 120 {
			per = 2
		}
		x, y, z := int32(math.Round(o.x*100)), int32(math.Round(o.y*100)), int32(math.Round(o.z*100))
		a := math.Mod(o.yaw/(2*math.Pi), 1)
		if a < 0 {
			a++
		}
		yaw := uint16(int(math.Round(a*65536)) & 65535)
		pitch := int16(math.Max(-32767, math.Min(32767, math.Round(o.pitch*10000))))
		fl := uint16(o.flags())
		var f byte
		if k == nil {
			k = &psent{}
			c.pk[o.id] = k
			f = pFull | pAng | pFl
		} else {
			k.mark = tick
			due := (tick+uint32(o.id))%per == 0
			if fl != k.fl {
				f |= pFl
			}
			if f != 0 || due {
				if dx, dy, dz := x-k.x, y-k.y, z-k.z; dx != 0 || dy != 0 || dz != 0 {
					if dx < -32768 || dx > 32767 || dy < -32768 || dy > 32767 || dz < -32768 || dz > 32767 {
						f |= pFull
					} else {
						f |= pPos
					}
				}
				if yaw != k.yaw || pitch != k.pitch {
					f |= pAng
				}
			}
			if f == 0 && !(due && tick-k.out >= zKeep) {
				continue
			}
		}
		k.mark, k.out = tick, tick
		b = binary.AppendUvarint(b, uint64(o.id))
		b = append(b, f)
		if f&pFull != 0 {
			b = binary.LittleEndian.AppendUint32(b, uint32(x))
			b = binary.LittleEndian.AppendUint32(b, uint32(y))
			b = binary.LittleEndian.AppendUint32(b, uint32(z))
		} else if f&pPos != 0 {
			b = binary.LittleEndian.AppendUint16(b, uint16(int16(x-k.x)))
			b = binary.LittleEndian.AppendUint16(b, uint16(int16(y-k.y)))
			b = binary.LittleEndian.AppendUint16(b, uint16(int16(z-k.z)))
		}
		if f&pAng != 0 {
			b = binary.LittleEndian.AppendUint16(b, yaw)
			b = binary.LittleEndian.AppendUint16(b, uint16(pitch))
		}
		if f&pFl != 0 {
			b = binary.LittleEndian.AppendUint16(b, fl)
		}
		k.x, k.y, k.z, k.yaw, k.pitch, k.fl = x, y, z, yaw, pitch, fl
		n++
	}
	for id, k := range c.pk { // out of range or gone
		if k.mark != tick {
			b = binary.AppendUvarint(b, uint64(id))
			b = append(b, pGone)
			delete(c.pk, id)
			n++
		}
	}
	if n == 0 {
		return nil, near
	}
	return b, near
}
