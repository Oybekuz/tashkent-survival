package game

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// Player building (Project Zomboid style) on the construction grid of public/src/kit/grid.js: 1.5 m cells, 3.0 m storeys, walls on
// cell edges, floors on cells, stairs three cells long. A piece snaps to the grid of the building it touches (that building's
// own rotated grid) or, in the open, to the world grid (axis-aligned, origin 0, 0). The server computes every piece's geometry
// from (grid, cell / edge, height), checks the place (reach, nothing in the way, supported) and keeps it in the tile state
// (`b`, by stable id); collision and surfaces follow from the record, exactly as public/src/build.js derives them in the browser.
// City wall pieces (`bid:wLevel:i:j:axis`) can be knocked down with a sledgehammer (tile state `p`, RemovePiece).

const (
	BCell   = 1.5
	BStorey = 3.0
)

// Built is one player-made piece as stored and sent to clients.
type Built struct {
	K    string  `json:"k"`           // frame | wall | door | window | barrier | floor | stairs
	G    string  `json:"g,omitempty"` // grid: "<tile>/<building id>", "" = the world grid
	I    int     `json:"i"`           // cell (floors, stairs: the foot cell) or edge start vertex (walls) on that grid
	J    int     `json:"j"`
	A    int     `json:"a"` // walls: 0 along the grid's u axis, 1 along v; stairs: direction up 0 +u, 1 +v, 2 -u, 3 -v
	X    float64 `json:"x"` // walls: start vertex of the edge; floors: cell centre; stairs: centre of the flight
	Z    float64 `json:"z"`
	Y    float64 `json:"y"`  // floor level the piece stands on
	UX   float64 `json:"ux"` // walls: along the edge; floors: the grid's u axis; stairs: up the flight
	UZ   float64 `json:"uz"`
	HP   float64 `json:"hp"`
	Open bool    `json:"open,omitempty"` // doors
	N    int     `json:"n,omitempty"`    // plank barricades: planks left (taken off one at a time)
	By   int64   `json:"by,omitempty"`   // who built it
	Bars int     `json:"bars,omitempty"` // doors, windows: planks nailed across (0..4, builtopen.go)
	BS   int     `json:"bs,omitempty"`   // the side the planks are on: 1 the piece's normal side (-UZ, UX), -1 the other
	Lock int     `json:"lock,omitempty"` // doors: bolted from this side (1 / -1, as BS); 0 not locked
	W    int     `json:"w,omitempty"`    // windows: 0 closed, 1 open, 2 broken, 3 broken with the glass cleared out
	H    int     `json:"h,omitempty"`    // gables: slope rows under it (its low corner is H x SlopeRise above its foot)
}

// BuiltRT: a loaded piece with its collision and surfaces.
type BuiltRT struct {
	ID    string
	P     *Built
	Tile  *Tile
	Segs  []*Seg
	Surfs []*Surf
	leaf  *Seg    // doors: the leaf (blocks when closed); windows: the sash (blocks walking always, climbed through when open)
	barHP float64 // doors, windows: what the planks across it still take (0: not hit yet, Bars x 70)
}

// PieceDef: what a piece costs and needs (public/src/build.js has the same table for the menu).
type PieceDef struct {
	Name    string
	Planks  int
	Nails   int
	Tools   []string // each entry may list alternatives "a|b"
	Skill   int      // carpentry level needed
	Time    float64  // seconds at carpentry 0
	XP      float64
	HP      float64
	OnFrame bool // replaces a wall frame on the same edge (the frame's materials are already in it)
	Wall    bool // stands on a cell edge
}

var PieceDefs = map[string]*PieceDef{
	"frame":   {Name: "Wall frame", Planks: 2, Nails: 4, Tools: []string{"hammer"}, Time: 5, XP: 10, HP: 60, Wall: true},
	"wall":    {Name: "Wooden wall", Planks: 3, Nails: 6, Tools: []string{"hammer"}, Skill: 1, Time: 6, XP: 15, HP: 200, OnFrame: true, Wall: true},
	"window":  {Name: "Window", Planks: 2, Nails: 4, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 7, XP: 20, HP: 90, OnFrame: true, Wall: true},
	"door":    {Name: "Doorway with a door", Planks: 4, Nails: 6, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 9, XP: 25, HP: 140, OnFrame: true, Wall: true},
	"barrier": {Name: "Plank barricade", Planks: 3, Nails: 4, Tools: []string{"hammer"}, Time: 5, XP: 10, HP: 120, Wall: true},
	"floor":   {Name: "Floor", Planks: 2, Nails: 4, Tools: []string{"hammer"}, Skill: 1, Time: 5, XP: 12, HP: 150},
	"roof":    {Name: "Plank roof", Planks: 3, Nails: 4, Tools: []string{"hammer"}, Skill: 1, Time: 6, XP: 14, HP: 120},
	"roof2":   {Name: "Plank roof 2 x 2", Planks: 10, Nails: 14, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 16, XP: 40, HP: 360},
	"roof3":   {Name: "Plank roof 3 x 3", Planks: 21, Nails: 30, Tools: []string{"hammer", "saw"}, Skill: 3, Time: 30, XP: 80, HP: 700},
	"stairs":  {Name: "Wooden stairs", Planks: 8, Nails: 12, Tools: []string{"hammer", "saw"}, Skill: 3, Time: 14, XP: 40, HP: 200},
	// pitched roofs per cell (slope.go): a sloped cell of roof rising SlopeRise across the cell in direction A, and the gable that
	// closes the end of a row of slopes (a wall piece whose top follows the slope; A: bit 0 the axis, bit 1 the end that is high)
	"slope": {Name: "Sloped roof", Planks: 3, Nails: 5, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 7, XP: 16, HP: 130},
	"gable": {Name: "Gable end", Planks: 2, Nails: 4, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 6, XP: 12, HP: 140, Wall: true},
	// hip roofs (slope.go roofPlanes): the outer corner of a roof sloping on all sides, the inner corner of an L (valley), a cell
	// with a ridge along its middle (roofs an odd number of cells wide) and the end of such a ridge (hip end)
	"hip":    {Name: "Hip corner", Planks: 3, Nails: 5, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 7, XP: 16, HP: 130},
	"valley": {Name: "Valley corner", Planks: 3, Nails: 5, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 7, XP: 16, HP: 130},
	"ridge":  {Name: "Ridge cell", Planks: 3, Nails: 5, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 7, XP: 16, HP: 130},
	"hipend": {Name: "Hip end", Planks: 3, Nails: 5, Tools: []string{"hammer", "saw"}, Skill: 2, Time: 7, XP: 16, HP: 130},
}

// Size: cells along each side of a floor / roof piece (roof2 = 2 x 2, roof3 = 3 x 3; others 1).
func (b *Built) Size() int {
	switch b.K {
	case "roof2":
		return 2
	case "roof3":
		return 3
	}
	return 1
}

// IsDeck: a flat piece on cells (floor or roof) that can be walked on and built on, like the floor of the next level.
func (b *Built) IsDeck() bool {
	return b.K == "floor" || b.K == "roof" || b.K == "roof2" || b.K == "roof3"
}

// Action times (the browser shows the same progress bar; the server refuses a finish that comes too early).
func BuildTime(kind string, carpentry int) float64 {
	d := PieceDefs[kind]
	if d == nil {
		return 5
	}
	return d.Time * (1 - float64(carpentry)*0.05)
}
func DismantleTime(carpentry int) float64 { return 4 * (1 - float64(carpentry)*0.05) }

// ---------------------------------------------------------------------------------------------------- grids
// GridFrame: origin (corner of cell 0, 0) and the u axis; v = (-UZ, UX).
type GridFrame struct{ OX, OZ, UX, UZ float64 }

// Frame finds the grid `g` near (x, z): the world grid, the grid of a loaded building or of a metro room (metrobuild.go).
func (m *Map) Frame(g string, x, z float64) (GridFrame, bool) {
	if g == "" {
		return GridFrame{0, 0, 1, 0}, true
	}
	if IsRoomGrid(g) {
		return m.roomFrame(g, x, z)
	}
	b := m.findBuilding(g, x, z)
	if b == nil {
		return GridFrame{}, false
	}
	hx, hz := float64(b.Nx)*0.75, float64(b.Nz)*0.75
	return GridFrame{b.Cx - b.Ux*hx + b.Uz*hz, b.Cz - b.Uz*hx - b.Ux*hz, b.Ux, b.Uz}, true
}

// findBuilding: g = "<tile key>/<building id>" (building ids are per tile)
func (m *Map) findBuilding(g string, x, z float64) *Building {
	i := strings.IndexByte(g, '/')
	if i < 0 {
		return nil
	}
	t := m.Tiles[g[:i]]
	if t == nil || math.Abs((float64(t.Tx)+0.5)*TileSize-x) > TileSize || math.Abs((float64(t.Tz)+0.5)*TileSize-z) > TileSize {
		return nil
	}
	for _, b := range t.Buildings {
		if b.ID == g[i+1:] {
			return b
		}
	}
	return nil
}

func (f GridFrame) at(u, v float64) (float64, float64) {
	return f.OX + f.UX*u*BCell - f.UZ*v*BCell, f.OZ + f.UZ*u*BCell + f.UX*v*BCell
}

var stairDir = [4][2]float64{{1, 0}, {0, 1}, {-1, 0}, {0, -1}}

// Place computes a piece's world geometry from its grid position (the client never sends coordinates).
func (f GridFrame) Place(b *Built) {
	switch {
	case PieceDefs[b.K] != nil && PieceDefs[b.K].Wall:
		b.X, b.Z = f.at(float64(b.I), float64(b.J))
		if b.A&1 == 0 {
			b.UX, b.UZ = f.UX, f.UZ
		} else {
			b.UX, b.UZ = -f.UZ, f.UX
		}
	case b.IsDeck():
		h := float64(b.Size()) / 2
		b.X, b.Z = f.at(float64(b.I)+h, float64(b.J)+h)
		b.UX, b.UZ = f.UX, f.UZ
	case b.K == "stairs":
		d := stairDir[b.A&3]
		b.X, b.Z = f.at(float64(b.I)+0.5+d[0], float64(b.J)+0.5+d[1])
		b.UX, b.UZ = f.UX*d[0]-f.UZ*d[1], f.UZ*d[0]+f.UX*d[1]
	case b.IsSlope(): // the cell's centre; u up the slope (direction A)
		d := stairDir[b.A&3]
		b.X, b.Z = f.at(float64(b.I)+0.5, float64(b.J)+0.5)
		b.UX, b.UZ = f.UX*d[0]-f.UZ*d[1], f.UZ*d[0]+f.UX*d[1]
	}
	b.X, b.Z = math.Round(b.X*1000)/1000, math.Round(b.Z*1000)/1000
	b.UX, b.UZ = math.Round(b.UX*1e6)/1e6, math.Round(b.UZ*1e6)/1e6
}

// slots a piece takes on its grid (one edge, one cell, or the three cells of a flight)
func (b *Built) slots() []string {
	y := strconv.Itoa(int(math.Round(b.Y * 10)))
	if d := PieceDefs[b.K]; d != nil && d.Wall {
		return []string{fmt.Sprintf("%s|%s|e|%d|%d|%d", b.G, y, b.I, b.J, b.A&1)}
	}
	if b.K == "stairs" {
		d := stairDir[b.A&3]
		out := []string{}
		for k := 0; k < 3; k++ {
			out = append(out, fmt.Sprintf("%s|%s|c|%d|%d", b.G, y, b.I+k*int(d[0]), b.J+k*int(d[1])))
		}
		return out
	}
	out := []string{}
	for _, c := range b.cells() {
		out = append(out, fmt.Sprintf("%s|%s|c|%d|%d", b.G, y, c[0], c[1]))
	}
	return out
}

// ---------------------------------------------------------------------------------------------------- geometry
type segSpec struct {
	u0, u1, y0, y1 float64
	block          int
	r              float64
	leaf           bool
}

// collision of a wall-type piece along its edge (u in metres from the start vertex, y above the piece's floor)
func wallSegs(b *Built) []segSpec {
	switch b.K {
	case "frame":
		return []segSpec{{0, BCell, 0, BStorey, BlockMove, 0.08, false}}
	case "wall":
		return []segSpec{{0, BCell, 0, BStorey, 7, 0.13, false}}
	case "barrier":
		return []segSpec{{0, BCell, 0, 1.2, BlockMove, 0.12, false}}
	case "window": // the last one is the sash: it always stops walking; an open or broken window is climbed through (windowPass)
		sash := BlockMove
		if b.Bars >= 2 {
			sash |= BlockSight
		}
		return []segSpec{{0, BCell, 0, 0.95, 7, 0.13, false}, {0, 0.3, 0.95, BStorey, 7, 0.13, false}, {1.2, BCell, 0.95, BStorey, 7, 0.13, false},
			{0.3, 1.2, 2.35, BStorey, 7, 0.13, false}, {0.3, 1.2, 0.95, 2.35, sash, 0.1, true}}
	case "gable":
		return gableSegs(b)
	case "door":
		blk := 7
		if b.Open {
			blk = 0
		}
		return []segSpec{{0, 0.25, 0, BStorey, 7, 0.13, false}, {1.25, BCell, 0, BStorey, 7, 0.13, false}, {0.25, 1.25, 2.1, BStorey, 7, 0.13, false},
			{0.25, 1.25, 0, 2.1, blk, 0.07, true}}
	}
	return nil
}

// surfaces of floors and stairs (same layout as the city's floors and ramps)
func pieceSurfs(b *Built) []*Surf {
	switch b.K {
	case "floor", "roof", "roof2", "roof3":
		h := float64(b.Size())*BCell/2 + 0.01
		return []*Surf{{Cx: b.X, Cz: b.Z, Ux: b.UX, Uz: b.UZ, Hx: h, Hz: h, Y: b.Y}}
	case "stairs":
		k := BStorey / (3 * BCell)
		return []*Surf{{Cx: b.X, Cz: b.Z, Ux: b.UX, Uz: b.UZ, Hx: 1.5 * BCell, Hz: 0.72, Y: b.Y + BStorey/2, Gx: b.UX * k, Gz: b.UZ * k}}
	}
	if b.IsSlope() {
		return slopeSurfs(b)
	}
	return nil
}

// mid: a point that identifies where the piece is (which tile keeps it, reach checks)
func (b *Built) Mid() (float64, float64) {
	if d := PieceDefs[b.K]; d != nil && d.Wall {
		return b.X + b.UX*BCell/2, b.Z + b.UZ*BCell/2
	}
	return b.X, b.Z
}

// addBuilt puts a piece into the world (collision, surfaces) on tile t.
func (m *Map) addBuilt(t *Tile, id string, b *Built) *BuiltRT {
	rt := &BuiltRT{ID: id, P: b, Tile: t}
	for _, sp := range wallSegs(b) {
		s := NewSeg(b.X+b.UX*sp.u0, b.Z+b.UZ*sp.u0, b.X+b.UX*sp.u1, b.Z+b.UZ*sp.u1, b.Y+sp.y0, b.Y+sp.y1, sp.r, SegWall, uint8(sp.block)).With(rt, id)
		s.Tile = t
		m.Col.Add(s)
		t.segs = append(t.segs, s)
		rt.Segs = append(rt.Segs, s)
		if sp.leaf {
			rt.leaf = s
		}
	}
	for _, s := range pieceSurfs(b) {
		s.built = true
		m.addSurf(t, s)
		rt.Surfs = append(rt.Surfs, s)
	}
	if t.built == nil {
		t.built = map[string]*BuiltRT{}
	}
	t.built[id] = rt
	m.clearNav(b.Mid())
	return rt
}

func (m *Map) removeBuilt(rt *BuiltRT) {
	t := rt.Tile
	for _, s := range rt.Segs {
		m.Col.Remove(s)
		for i, o := range t.segs {
			if o == s {
				t.segs = append(t.segs[:i], t.segs[i+1:]...)
				break
			}
		}
	}
	for _, s := range rt.Surfs {
		m.removeSurf(s)
		for i, o := range t.surfs {
			if o == s {
				t.surfs = append(t.surfs[:i], t.surfs[i+1:]...)
				break
			}
		}
	}
	delete(t.built, rt.ID)
	m.clearNav(rt.P.Mid())
}

// zombie paths of the building under a changed piece are recomputed
func (m *Map) clearNav(x, z float64) {
	if b := m.BuildingAt(x, z); b != nil {
		b.nav = nil
	}
}

// loadBuilt: the saved pieces of a tile (Load calls it).
func (m *Map) loadBuilt(t *Tile, st *TileState) {
	for id, v := range st.P { // city pieces players removed (demolish.go)
		if v == 0 {
			m.applyGone(t, id)
		}
	}
	for id, b := range st.B {
		if b != nil && PieceDefs[b.K] != nil {
			m.addBuilt(t, id, b)
		}
	}
}

// FindBuilt: a loaded piece by id (near x, z).
func (m *Map) FindBuilt(id string, x, z float64) *BuiltRT {
	tx, tz := int(math.Floor(x/TileSize)), int(math.Floor(z/TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			if t := m.Tiles[TileKey(tx+dx, tz+dz)]; t != nil && t.built[id] != nil {
				return t.built[id]
			}
		}
	}
	return nil
}

// slotOwner: the loaded piece taking one of these slots (near x, z), if any.
func (m *Map) slotOwner(slots []string, x, z float64) *BuiltRT {
	want := map[string]bool{}
	for _, s := range slots {
		want[s] = true
	}
	tx, tz := int(math.Floor(x/TileSize)), int(math.Floor(z/TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			if t := m.Tiles[TileKey(tx+dx, tz+dz)]; t != nil {
				for _, rt := range t.built {
					for _, s := range rt.P.slots() {
						if want[s] {
							return rt
						}
					}
				}
			}
		}
	}
	return nil
}

// ---------------------------------------------------------------------------------------------------- checks
func segDist(x, z float64, s *Seg) float64 {
	ex, ez := s.X1()-s.X0(), s.Z1()-s.Z0()
	l2 := ex*ex + ez*ez
	t := 0.0
	if l2 > 0 {
		t = math.Max(0, math.Min(1, ((x-s.X0())*ex+(z-s.Z0())*ez)/l2))
	}
	return math.Hypot(x-s.X0()-ex*t, z-s.Z0()-ez*t)
}

// blockedAt: a blocking segment (not one of `skip`'s) within r of (x, z) overlapping heights y0..y1
func (m *Map) blockedAt(x, z, r, y0, y1 float64, skip *BuiltRT) *Seg {
	for _, s := range m.Col.query(x-r-0.6, z-r-0.6, x+r+0.6, z+r+0.6) {
		if (s.Block&BlockMove == 0 && s.Type != SegDoor && s.Type != SegWindow) || s.Y1() <= y0 || s.Y0() >= y1 || (skip != nil && s.Owner() == skip) {
			continue
		}
		if segDist(x, z, s) < r+s.R() {
			return s
		}
	}
	return nil
}

// wallTopAt: a blocking wall (city or built) under the point whose top is at about y
func (m *Map) wallTopAt(x, z, y float64) bool {
	for _, s := range m.Col.query(x-0.8, z-0.8, x+0.8, z+0.8) {
		if s.Type == SegWall && s.Block&BlockMove != 0 && math.Abs(s.Y1()-y) < 0.45 && segDist(x, z, s) < 0.3 {
			return true
		}
	}
	return false
}

// surfAt: a floor / stair surface (not the terrain) within dy of y at (x, z)
func (m *Map) surfAt(x, z, y, dy float64) bool {
	h := m.top(x, z, y+dy, 0)
	return h > -1e8 && h >= y-dy
}

// CheckPlace: "" when the piece may go there, else why not. b has its geometry (GridFrame.Place) and height.
// replace: the frame a wall / door / window goes on (its slot is taken by it).
func (s *Sim) CheckPlace(b *Built, by *Player) (why string, replace *BuiltRT) {
	m := s.Map
	d := PieceDefs[b.K]
	mx, mz := b.Mid()
	if m.TileAt(mx, mz) == nil {
		return "Too far away.", nil
	}
	up := 3.3 // (a roof goes on wall tops: at most a storey above; slopes and gables a row or two of slope higher)
	if b.IsSlope() || b.K == "gable" {
		up += 2 * SlopeRise
	}
	if math.Hypot(mx-by.X, mz-by.Z) > 3.6 || b.Y-by.Y > up || by.Y-b.Y > 1.6 {
		return "Too far away.", nil
	}
	// the slot: free, or (walls on frames) taken by a frame
	if own := m.slotOwner(b.slots(), mx, mz); own != nil {
		if d.OnFrame && own.P.K == "frame" {
			replace = own
		} else {
			return "Something is already built there.", nil
		}
	} else if d.OnFrame {
		return "Build a wall frame there first.", nil
	}
	h := BStorey
	if b.K == "barrier" {
		h = 1.2
	} else if b.K == "gable" {
		h = b.gableTop()
	}
	if why := m.trainAt(b, h); why != "" { // parked trains (metrobuild.go)
		return why, nil
	}
	// in the metro: the piece's room, and the rules of building underground (metrobuild.go)
	var sp *Space
	if IsRoomGrid(b.G) {
		if sp = m.roomOf(b.G, mx, mz, b.Y+0.3); sp == nil {
			return "That would be inside the rock.", nil
		}
		if why := s.roomCheck(sp, b, d, h, replace); why != "" {
			return why, nil
		}
	}
	if d.Wall {
		for _, u := range []float64{0.22, 0.75, 1.28} {
			x, z := b.X+b.UX*u, b.Z+b.UZ*u
			if sg := m.blockedAt(x, z, 0.06, b.Y+0.3, b.Y+h-0.2, replace); sg != nil && sp == nil { // (a metro room: roomWallClear)
				return "Something is in the way.", nil
			}
		}
		// standing on something: a floor, the ground or a wall below, on either side of the edge
		nx, nz := -b.UZ, b.UX
		ok := false
		for _, sg := range []float64{0.45, -0.45} {
			x, z := mx+nx*sg, mz+nz*sg
			f := m.FloorAt(x, z, b.Y+0.3)
			// a floor at the foot (as wallHeld holds it: within 0.15), or the ground up to 0.6 below (the wall's foot runs into it)
			if f >= b.Y-0.15 && f <= b.Y+0.3 {
				ok = true
			} else if g, gok := m.Ground(x, z); gok && sp == nil && f >= b.Y-0.6 && f <= b.Y+0.3 && math.Abs(f-g) < 0.05 {
				ok = true
			}
		}
		if !ok && !m.wallTopAt(mx, mz, b.Y) {
			return "It needs a floor or the ground under it.", nil
		}
		if g, ok := m.Ground(mx, mz); ok && g > b.Y+0.4 && sp == nil && m.BuildingAt(mx, mz) == nil {
			return "The ground is in the way.", nil
		}
	} else if b.IsSlope() {
		if why := s.checkSlope(b); why != "" {
			return why, nil
		}
	} else {
		cx, cz := b.X, b.Z
		ux, uz, vx, vz := b.UX, b.UZ, -b.UZ, b.UX
		cells := [][2]float64{{0, 0}}
		if b.K == "stairs" {
			cells = [][2]float64{{-1, 0}, {0, 0}, {1, 0}}
		} else if n := b.Size(); n > 1 {
			cells = nil
			for dj := 0; dj < n; dj++ {
				for di := 0; di < n; di++ {
					cells = append(cells, [2]float64{float64(di) - float64(n-1)/2, float64(dj) - float64(n-1)/2})
				}
			}
		}
		for k, c := range cells {
			x, z := cx+ux*c[0]*BCell+vx*c[1]*BCell, cz+uz*c[0]*BCell+vz*c[1]*BCell
			if b.IsDeck() {
				for k, o := range [][2]float64{{0, 0}, {0.45, 0.45}, {-0.45, 0.45}, {0.45, -0.45}, {-0.45, -0.45}} {
					if k > 0 && sp != nil {
						break // in the metro a deck may reach over a platform edge (only its middle counts)
					}
					if m.surfAt(x+ux*o[0]+vx*o[1], z+uz*o[0]+vz*o[1], b.Y, 0.15) {
						return "There is a floor here already.", nil
					}
				}
				continue
			}
			// stairs: room for the flight (no wall across it, no floor over a walker's head)
			ry := b.Y + BStorey*(float64(k)+0.5)/3
			for _, o := range []float64{-0.4, 0, 0.4} {
				px, pz := x+vx*o, z+vz*o
				if m.blockedAt(px, pz, 0.3, ry+0.2, ry+1.8, nil) != nil {
					return "Something is in the way.", nil
				}
				if h := m.top(px, pz, ry+2.0, 0); h > ry+0.35 && h < ry+2.0+1e-6 {
					return "There is no headroom for stairs here.", nil
				}
			}
		}
		if b.K == "stairs" { // the foot stands on something
			fx, fz := cx-ux*BCell, cz-uz*BCell
			f := m.FloorAt(fx, fz, b.Y+0.3)
			if f < b.Y-0.4 || f > b.Y+0.3 {
				return "The stairs need a floor or the ground at the foot.", nil
			}
		} else { // a floor: on the ground, or next to a floor, or on a wall; a roof: on walls (or next to a roof / floor)
			ok := false
			n := float64(b.Size())
			if g, okg := m.Ground(cx, cz); okg && g >= b.Y-0.8 && g <= b.Y+0.15 && b.K == "floor" {
				ok = true
			}
			for _, e := range [][2]float64{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				for _, o := range []float64{-0.35, 0, 0.35} { // along the edge
					ax, az := (ux*e[0]+vx*e[1])*0.75*n, (uz*e[0]+vz*e[1])*0.75*n
					sx, sz := (-uz*e[0]+ux*e[1])*0.75*n*o*2, (ux*e[0]+uz*e[1])*0.75*n*o*2
					if m.wallTopAt(cx+ax+sx, cz+az+sz, b.Y) {
						ok = true
					}
					k := (0.75*n + 0.3) / (0.75 * n) // just beyond the edge
					if m.surfAt(cx+ax*k+sx, cz+az*k+sz, b.Y, 0.25) {
						ok = true
					}
				}
			}
			if sp != nil { // in the metro the room itself holds it: on its floor, under the vault, against its walls
				for _, c := range b.cells() {
					if m.roomHolds(sp, GridFrame{sp.X, sp.Z, sp.UX, sp.UZ}, c[0], c[1], b.Y) {
						ok = true
					}
				}
			}
			if !ok {
				if b.K != "floor" {
					return "A roof needs walls under it (or a roof next to it).", nil
				}
				return "A floor needs the ground, a wall or another floor next to it.", nil
			}
		}
	}
	// held: walls under it within reach (decks), the general rule of support.go
	if b.IsDeck() && !s.builtHeld(b, true) {
		return "Too far from the walls holding it up. Build a wall under it first.", nil
	}
	// bodies in the way
	inPiece := func(x, z, y float64) bool {
		if d.Wall {
			if y > b.Y+2.9 || y < b.Y-1.6 {
				return false
			}
			ex, ez := x-b.X, z-b.Z
			u := ex*b.UX + ez*b.UZ
			return u > -0.3 && u < BCell+0.3 && math.Abs(-ex*b.UZ+ez*b.UX) < 0.45
		}
		if (b.IsDeck() || b.IsSlope()) && (y >= b.Y-0.05 || y < b.Y-1.9) {
			return false // standing on it is fine
		}
		if b.K == "stairs" && (y < b.Y-1.6 || y > b.Y+BStorey) {
			return false
		}
		hx, hz := 0.75*float64(b.Size()), 0.75*float64(b.Size())+0.3
		if b.K == "stairs" {
			hx, hz = 2.25, 1.05
		}
		ex, ez := x-b.X, z-b.Z
		return math.Abs(ex*b.UX+ez*b.UZ) < hx+0.3 && math.Abs(-ex*b.UZ+ez*b.UX) < hz
	}
	for _, p := range s.Players {
		if !p.Dead && !p.Ghost && inPiece(p.X, p.Z, p.Y) && !(b.K == "stairs" && p == by) {
			if p == by {
				return "You are standing in the way.", nil
			}
			return "Someone is in the way.", nil
		}
	}
	for _, z := range s.Zombies {
		if !z.Dead && inPiece(z.X, z.Z, z.Y) {
			return "One of them is in the way.", nil
		}
	}
	return "", replace
}

// AddBuilt stores and loads a new piece (after CheckPlace) and tells players near.
func (s *Sim) AddBuilt(id string, b *Built, replace *BuiltRT) {
	if replace != nil {
		s.RemoveBuilt(replace, false)
	}
	mx, mz := b.Mid()
	t := s.Map.TileAt(mx, mz)
	st := s.State(t.Key)
	if st.B == nil {
		st.B = map[string]*Built{}
	}
	st.B[id] = b
	s.dirty(t.Key)
	s.Map.addBuilt(t, id, b)
	s.emit(Event{T: "bp", X: mx, Y: b.Y, Z: mz, Tile: t.Key, S: id, B: b})
}

// RemoveBuilt takes a piece out of the world and the saved state; broke: zombies did it (a crash).
func (s *Sim) RemoveBuilt(rt *BuiltRT, broke bool) {
	t := rt.Tile
	x0, z0, x1, z1, y0, y1 := rt.P.bounds()
	s.Map.removeBuilt(rt)
	defer s.wakeAround(x0, z0, x1, z1, y0, y1) // what it held checks whether something else still does
	if st := s.State(t.Key); st.B != nil {
		delete(st.B, rt.ID)
	}
	s.dirty(t.Key)
	mx, mz := rt.P.Mid()
	s.emit(Event{T: "bx", X: mx, Y: rt.P.Y, Z: mz, Tile: t.Key, S: rt.ID})
	if broke {
		s.emit(Event{T: "sound", S: "woodBreak", X: mx, Y: rt.P.Y + 1, Z: mz, V: 1})
		s.Noise(mx, mz, 30, "crash", math.NaN())
	}
}

// HitBuilt: zombies batter a built piece; it breaks at 0 hp.
func (s *Sim) HitBuilt(rt *BuiltRT, dmg float64) {
	if rt.Tile == nil || rt.Tile.built[rt.ID] != rt {
		return
	}
	rt.P.HP -= dmg
	mx, mz := rt.P.Mid()
	s.emit(Event{T: "sound", S: "thump", X: mx, Y: rt.P.Y + 1.2, Z: mz, V: 0.75})
	s.Noise(mx, mz, 16, "thump", math.NaN())
	if rt.P.HP <= 0 {
		s.RemoveBuilt(rt, true)
	} else {
		s.dirty(rt.Tile.Key)
	}
}

// ThumpsBuilt: is this segment part of a built piece zombies may batter (anything but a floor or stairs)?
func ThumpsBuilt(sg *Seg) bool {
	rt, ok := sg.Owner().(*BuiltRT)
	return ok && rt.Tile != nil && rt.Tile.built[rt.ID] == rt
}

// ---------------------------------------------------------------------------------------------------- city walls
// CheckKnock: "" when the city wall piece pid on tile t may be knocked down by player p.
func (s *Sim) CheckKnock(t *Tile, pid string, p *Player) string {
	segs := t.Pieces(pid)
	if len(segs) == 0 || strings.HasPrefix(pid, "pb") {
		return "There is no wall there."
	}
	near := false
	y0, y1 := 1e9, -1e9
	for _, sg := range segs {
		if segDist(p.X, p.Z, sg) < 2.4 && p.Y+1.0 > sg.Y0() && p.Y+1.0 < sg.Y1() {
			near = true
		}
		y0, y1 = math.Min(y0, sg.Y0()), math.Max(y1, sg.Y1())
	}
	if !near {
		return "Too far away."
	}
	// a piece with a door or window in it goes with them (demolish.go applyGone breaks the door, takes the window out)
	if !strings.Contains(pid, ":w") {
		return "That cannot be knocked down."
	}
	// basement walls hold the earth back
	sg := segs[0]
	mx, mz := (sg.X0()+sg.X1())/2, (sg.Z0()+sg.Z1())/2
	if g, ok := s.Map.Ground(mx, mz); ok && g > y0+1.2 {
		return "This wall holds the earth back."
	}
	_ = y1
	return ""
}
