package game

import (
	"math"
	"strconv"
	"strings"
)

// Taking the city apart (Project Zomboid style "clear an area"). Every removable thing has a stable id; removing it is a diff
// in the tile state (`p`: id -> 0) applied again whenever the tile loads, here and in every browser (public/src/build.js):
//   wall piece      "bid:wK:i:j:axis"   (its door breaks and its window goes with it)
//   floor cell      "bid:fK:i:j"        level K of the building (K = index of the level, basement first), cell (i, j)
//   stair flight    "bid:sK:i:j"        the flight starting on cell (i, j) of level K
//   roof            "bid:roof"          the whole roof (drawn per building)
//   furniture       "bid:name@x,y,z"    the furniture's own id (collision segment pid; containers must be empty)
// The lowest floor of a building stays; a floor cell with furniture on it or a player standing on it cannot be broken up until
// they are gone; basement walls holding the earth back stay. What loses its support falls (support.go).

// Demolition kinds and what they take and give.
type DemoDef struct {
	Tools  []string // any one of them
	Time   float64  // seconds (strength shortens city structure work)
	Bricks int
	Planks int
	Nails  int
}

var DemoDefs = map[string]*DemoDef{
	"wall":  {Tools: []string{"sledgehammer"}, Time: 10, Bricks: 2},
	"floor": {Tools: []string{"sledgehammer"}, Time: 8, Bricks: 1},
	"stair": {Tools: []string{"sledgehammer"}, Time: 14, Bricks: 2},
	"roof":  {Tools: []string{"sledgehammer", "crowbar"}, Time: 25, Planks: 3, Nails: 4},
	"furn":  {Tools: []string{"hammer", "crowbar", "sledgehammer"}, Time: 6, Planks: 2, Nails: 2},
}

func DemoTime(kind string, strength int) float64 {
	d := DemoDefs[kind]
	if d == nil {
		return 10
	}
	if kind == "furn" {
		return d.Time
	}
	return d.Time * (1 - float64(strength)*0.05)
}

// WallKnockK: how much of the wall time a wall piece takes (owner, 2026-12-03: "Sledgehammer may break more doors, walls"): low walls,
// fences and railings (they block walking only) 0.4, yard walls and other pieces up to 2.8 m tall 0.6, storey walls 1.
// public/src/build.js wallKnockK repeats it from the browser's own segments.
func WallKnockK(segs []*Seg) float64 {
	walk, h := true, 0.0
	for _, sg := range segs {
		if sg.Block&2 != 0 {
			walk = false
		}
		h = math.Max(h, sg.Y1()-sg.Y0())
	}
	switch {
	case len(segs) == 0:
		return 1
	case walk:
		return 0.4
	case h <= 2.8:
		return 0.6
	}
	return 1
}

// DemoKind: what an id names ("" = not something that can be removed).
func DemoKind(id string) string {
	i := strings.IndexByte(id, ':')
	if i < 0 || strings.HasPrefix(id, "pb") {
		return ""
	}
	rest := id[i+1:]
	switch {
	case strings.Contains(rest, "@"):
		return "furn"
	case rest == "roof":
		return "roof"
	case len(rest) > 1 && rest[0] == 'w' && rest[1] >= '0' && rest[1] <= '9', len(rest) > 2 && rest[0] == 'w' && rest[1] == '-':
		return "wall"
	case len(rest) > 1 && rest[0] == 'f':
		return "floor"
	case len(rest) > 1 && rest[0] == 's':
		return "stair"
	}
	return ""
}

func ints(s string) []int {
	var out []int
	for _, p := range strings.Split(s, ":") {
		v, err := strconv.Atoi(p)
		if err != nil {
			return nil
		}
		out = append(out, v)
	}
	return out
}

func (t *Tile) building(id string) *Building {
	i := strings.IndexByte(id, ':')
	if i < 0 {
		return nil
	}
	for _, b := range t.Buildings {
		if b.ID == id[:i] {
			return b
		}
	}
	return nil
}

func (b *Building) level(y float64) int {
	for k, l := range b.Levels {
		if math.Abs(l[0]-y) < 0.12 {
			return k
		}
	}
	return -1
}

// ---------------------------------------------------------------------------------------------------- floors
// the floor surface (not a ramp) of tile t that covers (x, z) at height y
func (t *Tile) floorSurf(x, z, y float64) *Surf {
	for _, s := range t.surfs {
		if s.Gx != 0 || s.Gz != 0 || math.Abs(s.Y-y) > 0.06 {
			continue
		}
		dx, dz := x-s.Cx, z-s.Cz
		if math.Abs(dx*s.Ux+dz*s.Uz) < s.Hx && math.Abs(-dx*s.Uz+dz*s.Ux) < s.Hz {
			return s
		}
	}
	return nil
}

// cutFloor removes a 1.5 m cell from the floor surface under its centre: the rest of the rectangle stays as up to four
// rectangles (the outer edges keep the city's 0.13 m margin; the hole's edges are exact). Same in public/src/build.js.
func (m *Map) cutFloor(t *Tile, x, z, y float64) bool {
	s := t.floorSurf(x, z, y)
	if s == nil {
		return false
	}
	ex, ez := s.Hx-0.13, s.Hz-0.13
	dx, dz := x-s.Cx, z-s.Cz
	a, b := dx*s.Ux+dz*s.Uz, -dx*s.Uz+dz*s.Ux
	h := BCell / 2
	var parts [][4]float64 // x0, x1, z0, z1 in the surface's frame
	add := func(x0, x1, z0, z1 float64) {
		if x1-x0 > 0.05 && z1-z0 > 0.05 {
			parts = append(parts, [4]float64{x0, x1, z0, z1})
		}
	}
	add(-ex, a-h, -ez, ez)
	add(a+h, ex, -ez, ez)
	add(math.Max(-ex, a-h), math.Min(ex, a+h), -ez, b-h)
	add(math.Max(-ex, a-h), math.Min(ex, a+h), b+h, ez)
	m.removeSurf(s)
	for i, o := range t.surfs {
		if o == s {
			t.surfs = append(t.surfs[:i], t.surfs[i+1:]...)
			break
		}
	}
	for _, p := range parts {
		x0, x1, z0, z1 := p[0], p[1], p[2], p[3]
		if x0 <= -ex+1e-6 {
			x0 -= 0.13
		}
		if x1 >= ex-1e-6 {
			x1 += 0.13
		}
		if z0 <= -ez+1e-6 {
			z0 -= 0.13
		}
		if z1 >= ez-1e-6 {
			z1 += 0.13
		}
		ca, cb := (x0+x1)/2, (z0+z1)/2
		m.addSurf(t, &Surf{Cx: s.Cx + s.Ux*ca - s.Uz*cb, Cz: s.Cz + s.Uz*ca + s.Ux*cb, Ux: s.Ux, Uz: s.Uz, Hx: (x1 - x0) / 2, Hz: (z1 - z0) / 2, Y: s.Y})
	}
	return true
}

func (b *Building) cellCentre(i, j int) (float64, float64) {
	return b.fromCell(float64(i)+0.5, float64(j)+0.5)
}

// ---------------------------------------------------------------------------------------------------- stairs
// StairKey: "sK:i:j" of a ramp surface in building b (inverse of the flights in grid.js blueprintPhysics).
func (b *Building) StairKey(s *Surf) string {
	gl := math.Hypot(s.Gx, s.Gz)
	if gl < 0.3 {
		return ""
	}
	u, v := b.toCell(s.Cx, s.Cz)
	along := math.Abs(s.Ux*b.Ux+s.Uz*b.Uz) > 0.5 // the surface's x axis runs along the building's u
	hu, hv := s.Hx/BCell, s.Hz/BCell
	if !along {
		hu, hv = hv, hu
	}
	i0, i1, j0, j1 := int(math.Round(u-hu)), int(math.Round(u+hu)), int(math.Round(v-hv)), int(math.Round(v+hv))
	gu, gv := s.Gx*b.Ux+s.Gz*b.Uz, -s.Gx*b.Uz+s.Gz*b.Ux
	run := s.Hx
	if math.Abs(s.Gx*s.Ux+s.Gz*s.Uz) < 0.5*gl {
		run = s.Hz
	}
	k := b.level(s.Y - gl*run)
	if k < 0 {
		return ""
	}
	si, sj := i0, j0
	if math.Abs(gu) > math.Abs(gv) {
		if gu < 0 {
			si = i1 - 1
		}
	} else if gv < 0 {
		sj = j1 - 1
	}
	return "s" + strconv.Itoa(k) + ":" + strconv.Itoa(si) + ":" + strconv.Itoa(sj)
}

func (t *Tile) stairSurf(b *Building, key string) *Surf {
	for _, s := range t.surfs {
		if (s.Gx != 0 || s.Gz != 0) && b.contains(s.Cx, s.Cz) && b.StairKey(s) == key {
			return s
		}
	}
	return nil
}

func (m *Map) dropSurf(t *Tile, s *Surf) {
	m.removeSurf(s)
	for i, o := range t.surfs {
		if o == s {
			t.surfs = append(t.surfs[:i], t.surfs[i+1:]...)
			return
		}
	}
}

// ---------------------------------------------------------------------------------------------------- apply
// applyGone puts a removal into the loaded world (collision, surfaces, doors, windows, containers). Load and Demolish call it.
func (m *Map) applyGone(t *Tile, id string) {
	b := t.building(id)
	if t.gone == nil {
		t.gone = map[string]bool{}
	}
	t.gone[id] = true
	switch DemoKind(id) {
	case "wall", "furn":
		m.RemovePiece(t, id)
		if DemoKind(id) == "furn" {
			for i, c := range t.Furn {
				if c.ID == id {
					t.Furn = append(t.Furn[:i], t.Furn[i+1:]...)
					break
				}
			}
			return
		}
		i := strings.Index(id, ":w")
		key := id[:i] + ":" + id[i+2:]
		for _, d := range t.Doors {
			if d.ID == key || d.ID == key+"b" || d.ID == key+"w" {
				d.Broken, d.Open, d.Bars, d.Locked = true, true, 0, false
				d.Seg.Block = 0
			}
		}
		for _, w := range t.Wins {
			if w.ID == key {
				w.State, w.Bars = 2, 0
				w.Seg.Block = 0
			}
		}
	case "floor":
		v := ints(id[strings.IndexByte(id, ':')+2:])
		if b == nil || len(v) != 3 || v[0] < 0 || v[0] >= len(b.Levels) {
			return
		}
		x, z := b.cellCentre(v[1], v[2])
		m.cutFloor(t, x, z, b.Levels[v[0]][0])
		b.nav = nil
	case "stair":
		if b == nil {
			return
		}
		if s := t.stairSurf(b, id[strings.IndexByte(id, ':')+1:]); s != nil {
			m.dropSurf(t, s)
		}
		b.nav = nil
	case "roof":
		if t.roofless == nil {
			t.roofless = map[string]bool{}
		}
		if b != nil {
			t.roofless[b.ID] = true
		}
	}
}

// Covered: is (x, z) at height y under a roof (a building that still has its roof above that level, a metro room with a ceiling:
// tunnels, stations, the roof of an elevated station, or any floor / built roof over it)? Fires, rain and body heat use it.
func (m *Map) Covered(x, z, y float64) bool {
	if sp := m.SpaceAt(x, z, y+0.3); sp != nil && !sp.Open() {
		return true
	}
	if b := m.BuildingAt(x, z); b != nil {
		top := b.Top
		if len(b.Levels) > 0 {
			top = b.Levels[len(b.Levels)-1][0]
		}
		if !b.Tile.roofless[b.ID] || y < top-0.5 {
			return true
		}
	}
	h := m.top(x, z, y+12, 0)
	return h > y+1.8
}

// ---------------------------------------------------------------------------------------------------- checks
// CheckDemolish: "" when player p may remove `id` on tile t now (tools are checked by the caller).
func (s *Sim) CheckDemolish(t *Tile, id string, p *Player) string {
	kind := DemoKind(id)
	st := s.State(t.Key)
	if kind == "" {
		return "There is no wall there."
	}
	if v, ok := st.P[id]; ok && v == 0 {
		return "It is gone already."
	}
	b := t.building(id)
	switch kind {
	case "wall":
		return s.CheckKnock(t, id, p)
	case "furn":
		segs := t.Pieces(id)
		if len(segs) == 0 {
			return "There is nothing there."
		}
		sg := segs[0]
		if segDist(p.X, p.Z, sg) > 2.6 || math.Abs(sg.Y0()-p.Y) > 1.6 {
			return "Too far away."
		}
		return ""
	case "floor":
		v := ints(id[strings.IndexByte(id, ':')+2:])
		if b == nil || len(v) != 3 || v[0] < 0 || v[0] >= len(b.Levels) {
			return "There is no floor there."
		}
		if v[0] == 0 {
			return "The lowest floor stays."
		}
		y := b.Levels[v[0]][0]
		x, z := b.cellCentre(v[1], v[2])
		if t.floorSurf(x, z, y) == nil {
			return "There is no floor there."
		}
		if math.Hypot(x-p.X, z-p.Z) > 3.2 || p.Y-y > 1.0 || y-p.Y > 4.8 { // from below: up to a 4.5 m shop storey
			return "Too far away."
		}
		inCell := func(px, pz float64) bool {
			u, w := b.toCell(px, pz)
			return u > float64(v[1])-0.15 && u < float64(v[1])+1.15 && w > float64(v[2])-0.15 && w < float64(v[2])+1.15
		}
		for _, o := range s.Players {
			if !o.Dead && math.Abs(o.Y-y) < 0.5 && inCell(o.X, o.Z) {
				return "Someone is standing on it."
			}
		}
		for _, sg := range s.Map.Col.query(x-1, z-1, x+1, z+1) {
			if sg.Type == SegFurn && math.Abs(sg.Y0()-y) < 0.3 && inCell((sg.X0()+sg.X1())/2, (sg.Z0()+sg.Z1())/2) {
				return "Take the furniture off it first."
			}
		}
		return ""
	case "stair":
		if b == nil {
			return "There are no stairs there."
		}
		sf := t.stairSurf(b, id[strings.IndexByte(id, ':')+1:])
		if sf == nil {
			return "There are no stairs there."
		}
		if math.Hypot(sf.Cx-p.X, sf.Cz-p.Z) > 4.2 || math.Abs(sf.Y-p.Y) > 3 {
			return "Too far away."
		}
		for _, o := range s.Players {
			dx, dz := o.X-sf.Cx, o.Z-sf.Cz
			if !o.Dead && math.Abs(dx*sf.Ux+dz*sf.Uz) < sf.Hx && math.Abs(-dx*sf.Uz+dz*sf.Ux) < sf.Hz && math.Abs(o.Y-sf.Y) < 2.4 {
				return "Someone is on the stairs."
			}
		}
		return ""
	case "roof":
		if b == nil || len(b.Levels) == 0 {
			return "There is no roof there."
		}
		top := b.Levels[len(b.Levels)-1][0]
		if !b.contains(p.X, p.Z) || math.Abs(p.Y-top) > 0.6 {
			return "Stand on the top floor under the roof."
		}
		return ""
	}
	return "That cannot be taken down."
}

// Demolish removes a checked id: world, tile state, players near (event "bk"), noise; what it held is checked (support.go).
func (s *Sim) Demolish(t *Tile, id string, x, y, z float64) {
	kind := DemoKind(id)
	x0, z0, x1, z1, y0, y1, ok := s.cityBounds(t, id)
	s.takeCity(t, id)
	r := 40.0
	if kind == "furn" {
		r = 18
	}
	s.emit(Event{T: "sound", S: "woodBreak", X: x, Y: y + 1, Z: z, V: 1})
	s.Noise(x, z, r, "crash", math.NaN())
	if ok && kind != "furn" {
		s.wakeAround(x0, z0, x1, z1, y0, y1)
	}
}

// DemoPos: where a removable thing is (for events and reach).
func (t *Tile) DemoPos(id string) (x, y, z float64, ok bool) {
	b := t.building(id)
	switch DemoKind(id) {
	case "wall", "furn":
		if segs := t.Pieces(id); len(segs) > 0 {
			sg := segs[0]
			return (sg.X0() + sg.X1()) / 2, sg.Y0(), (sg.Z0() + sg.Z1()) / 2, true
		}
	case "floor":
		v := ints(id[strings.IndexByte(id, ':')+2:])
		if b != nil && len(v) == 3 && v[0] >= 0 && v[0] < len(b.Levels) {
			x, z := b.cellCentre(v[1], v[2])
			return x, b.Levels[v[0]][0], z, true
		}
	case "stair":
		if b != nil {
			if sf := t.stairSurf(b, id[strings.IndexByte(id, ':')+1:]); sf != nil {
				return sf.Cx, sf.Y, sf.Cz, true
			}
		}
	case "roof":
		if b != nil && len(b.Levels) > 0 {
			return b.Cx, b.Levels[len(b.Levels)-1][0] + 2.5, b.Cz, true
		}
	}
	return 0, 0, 0, false
}

// ---------------------------------------------------------------------------------------------------- repairs
// RepairBuilt: a plank's worth of hp back (up to the piece's full hp). false when it is already sound.
func (s *Sim) RepairBuilt(rt *BuiltRT) bool {
	d := PieceDefs[rt.P.K]
	if d == nil || rt.P.HP >= d.HP {
		return false
	}
	rt.P.HP = math.Min(d.HP, rt.P.HP+d.HP*0.5)
	s.dirty(rt.Tile.Key)
	mx, mz := rt.P.Mid()
	s.emit(Event{T: "bp", X: mx, Y: rt.P.Y, Z: mz, Tile: rt.Tile.Key, S: rt.ID, B: rt.P})
	return true
}

var doorMaxHP = []float64{90, 45, 240, 0, 70, 60, 160, 320, 450, 50, 200} // public/src/gamedata.js DOOR_HP by door kind (4.. yard gate leaves, 10 roller shutters)

// DoorMaxHP: a sound door of this kind.
func DoorMaxHP(kind int) float64 {
	if kind >= 0 && kind < len(doorMaxHP) && doorMaxHP[kind] > 0 {
		return doorMaxHP[kind]
	}
	return 90
}

// TakeDoor: the leaf comes off its hinges (the doorway stays open, like a broken door).
func (s *Sim) TakeDoor(d *Door) {
	d.Broken, d.Open, d.Locked, d.Bars, d.HP = true, true, false, 0, 0
	s.saveDoor(d)
	s.emit(DoorEvent(d))
	s.afterDoor(d)
	s.emit(Event{T: "sound", S: "doorOpen", X: d.CX, Y: d.Y + 1, Z: d.CZ, V: 0.8})
}

// HangDoor: a door hung in a broken doorway (closed, unlocked).
func (s *Sim) HangDoor(d *Door, hp float64) {
	d.Broken, d.Open, d.Locked, d.Bars, d.HP = false, false, false, 0, math.Round(hp)
	s.afterDoor(d)
	s.saveDoor(d)
	s.emit(DoorEvent(d))
	s.emit(Event{T: "sound", S: "doorClose", X: d.CX, Y: d.Y + 1, Z: d.CZ, V: 1})
}

// Doorway: is the wall the door hangs in still standing? (door "bid:K:i:j:axis[b|w]" -> wall piece "bid:wK:i:j:axis")
func (m *Map) Doorway(d *Door) bool {
	id := strings.TrimSuffix(strings.TrimSuffix(d.ID, "w"), "b")
	i := strings.IndexByte(id, ':')
	return i < 0 || !d.Tile.isGone(id[:i]+":w"+id[i+1:])
}

// RepairDoor: a city door (not broken) back toward full hp, or its barricade planks made sound again.
func (s *Sim) RepairDoor(d *Door) bool {
	max := 90.0
	if d.Kind >= 0 && d.Kind < len(doorMaxHP) {
		max = doorMaxHP[d.Kind]
	}
	if d.Bars > 0 && d.BarHP > 0 && d.BarHP < float64(d.Bars)*70 {
		d.BarHP = float64(d.Bars) * 70
		return true
	}
	if d.Broken || d.HP >= max {
		return false
	}
	d.HP = math.Min(max, d.HP+max*0.5)
	s.saveDoor(d)
	s.emit(DoorEvent(d))
	return true
}

// RepairWinBars: the planks over a window made sound again.
func (s *Sim) RepairWinBars(w *Window) bool {
	if w.Bars == 0 || w.BarHP <= 0 || w.BarHP >= float64(w.Bars)*70 {
		return false
	}
	w.BarHP = float64(w.Bars) * 70
	return true
}

// UnbarBuilt takes one plank off a built plank barricade; the last plank takes it down.
func (s *Sim) UnbarBuilt(rt *BuiltRT) {
	if rt.P.N <= 0 {
		rt.P.N = PieceDefs["barrier"].Planks
	}
	rt.P.N--
	if rt.P.N <= 0 {
		s.RemoveBuilt(rt, false)
		return
	}
	rt.P.HP = math.Min(rt.P.HP, PieceDefs["barrier"].HP*float64(rt.P.N)/float64(PieceDefs["barrier"].Planks))
	s.dirty(rt.Tile.Key)
	mx, mz := rt.P.Mid()
	s.emit(Event{T: "bp", X: mx, Y: rt.P.Y, Z: mz, Tile: rt.Tile.Key, S: rt.ID, B: rt.P})
}
