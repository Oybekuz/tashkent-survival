package game

import (
	"encoding/json"
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
)

// The server's map: tiles near players are loaded (gameplay data + terrain) into one collision world and one surface
// index, the same way public/src/gworld.js does it in the browser. Everything here runs on the simulation goroutine.

const stepUp = 0.55 // highest step a body walks up without climbing

// basementDrop: a floor below the terrain inside a building (a basement, a metro entrance's stair or underpass) is taken only
// within this drop of the feet: stairs lead down to it a step at a time, while the street over an underpass stays the street
// (gworld.js BASEMENT_DROP)
const basementDrop = 1.2

type Surf struct {
	Cx, Cz, Ux, Uz, Hx, Hz, Y, Gx, Gz float64
	Cut                               []float64 // half-planes (ax, az, c): only where ax*(x-Cx) + az*(z-Cz) <= c (hip roof faces)
	cells                             []int64
	built                             bool // a piece players built (build.go addBuilt)
}

type Stair struct{ Bx, Bz, By, Tx, Tz, Ty, Dx, Dz float64 }

type Building struct {
	ID                     string
	Cx, Cz, Ux, Uz         float64
	Nx, Nz                 int
	Mask                   []bool
	Y0, Base, Top          float64
	Levels                 [][2]float64
	K                      int
	Kind                   string
	Doors, Wins            []int
	Stairs                 []Stair
	MinX, MaxX, MinZ, MaxZ float64
	Tile                   *Tile
	nav                    map[int]*navGrid
}

type Door struct {
	ID                         string
	X, Z, EX, EZ, CX, CZ, Y, W float64
	Kind                       int
	NX, NZ                     float64
	Outside                    bool
	Open, Locked, Broken       bool
	HP                         float64
	Bars                       int
	BarHP                      float64
	Seg                        *Seg
	Tile                       *Tile
	Idx                        int
	Parent, Wicket             *Door // a wicket's gate leaf / a gate leaf's wicket (doors.go)
}

type Window struct {
	ID                      string
	X, Z, Y0, Y1, W, NX, NZ float64
	State                   int  // 0 closed, 1 open, 2 broken, 3 broken with the glass cleared out
	Lock                    int  // 0 opens easily, 1 stiff (each try may fail), 2 shut fast (never opens)
	Grille                  bool // iron bars outside the glass: opens, breaks, but nobody climbs through
	Bars                    int
	BarHP                   float64
	Seg                     *Seg
	Tile                    *Tile
	Idx                     int
}

type Container struct {
	ID, Type, Piece string
	X, Z, Y, Yaw    float64
	B               int
	Tile            *Tile
}

type Tile struct {
	Key       string
	Tx, Tz    int
	Terr      *Terrain
	Buildings []*Building
	Doors     []*Door
	Wins      []*Window
	Furn      []*Container
	Zout, Zin []float64
	Cars      []float64
	Pop       float64
	segs      []*Seg
	surfs     []*Surf
	holes     []float64           // terrain holes, 6 per hole: cx cz ux uz hx hz (world metres)
	pidBlob   string              // generated piece ids, one after another (piece i: pidBlob[pidOff[i]:pidOff[i+1]])
	pidOff    []uint32            // piece i's id starts at pidOff[i] (one more entry at the end)
	pidSort   []int32             // piece indices sorted by id (Pieces looks ids up by binary search)
	pstart    []int32             // piece i's segments are pseg[pstart[i]:pstart[i+1]]
	pgone     []bool              // piece i was knocked down (or was already gone when the tile loaded)
	pseg      []*Seg              // the segments of the generated pieces, each piece's together, in the order pieces first appear
	built     map[string]*BuiltRT // pieces players built (build.go)
	roofless  map[string]bool     // buildings whose roof players took down (demolish.go)
	walls0    []*Seg              // support.go: the building walls as generated (knocked-down ones too)
	floors0   []*Surf             // support.go: the flat floors as generated (removed ones too)
	pdist     map[string][]int16  // support.go: reach of each floor cell as generated, per building level
	gone      map[string]bool     // city ids removed (applyGone)
	Links     []*Link             // ladders and lifts (gametower.go)
	Zmet      []float64           // metro spawn points (spawnTile, first visit only)
	Zev       []float64           // event scene: x z variant (spawnTile, first visit only)
	Spaces    []*Space            // metro rooms players build in (metrobuild.go)
	Nobuild   []NoBuild           // boxes nothing may be built in: parked train cars (metrobuild.go trainAt)
}

// Link: a ladder or a lift of a set piece. A, B: bottom and top (world metres, y absolute); lifts stop at Stops.
type Link struct {
	ID    string    `json:"id"`
	Type  string    `json:"type"`
	A     []float64 `json:"a"`
	B     []float64 `json:"b"`
	Stops []float64 `json:"stops"`
	Power bool      `json:"power"`
}

// Map holds the loaded tiles.
type Map struct {
	Col   *Collision
	surf  map[int64][]*Surf
	Tiles map[string]*Tile
	byXZ  map[int64]*Tile // the same tiles by number (skey): TileAt runs for every floor lookup
}

func NewMap() *Map {
	return &Map{Col: NewCollision(), surf: map[int64][]*Surf{}, Tiles: map[string]*Tile{}, byXZ: map[int64]*Tile{}}
}

func TileKey(tx, tz int) string { return strconv.Itoa(tx) + "_" + strconv.Itoa(tz) }

func skey(cx, cz int) int64 { return int64(cx+1<<20)<<32 | int64(cz+1<<20) }

// inCut: is the offset (dx, dz) from the surface's centre inside its cut half-planes?
func (s *Surf) inCut(dx, dz float64) bool {
	for i := 0; i+2 < len(s.Cut); i += 3 {
		if s.Cut[i]*dx+s.Cut[i+1]*dz > s.Cut[i+2] {
			return false
		}
	}
	return true
}

func (m *Map) addSurf(t *Tile, s *Surf) {
	r := math.Hypot(s.Hx, s.Hz) + 0.1
	for cz := int(math.Floor((s.Cz - r) / 16)); cz <= int(math.Floor((s.Cz+r)/16)); cz++ {
		for cx := int(math.Floor((s.Cx - r) / 16)); cx <= int(math.Floor((s.Cx+r)/16)); cx++ {
			k := skey(cx, cz)
			m.surf[k] = append(m.surf[k], s)
			s.cells = append(s.cells, k)
		}
	}
	t.surfs = append(t.surfs, s)
}

func (m *Map) removeSurf(s *Surf) {
	for _, k := range s.cells {
		a := m.surf[k]
		for i, o := range a {
			if o == s {
				a[i] = a[len(a)-1]
				a = a[:len(a)-1]
				break
			}
		}
		if len(a) == 0 {
			delete(m.surf, k)
		} else {
			m.surf[k] = a
		}
	}
	s.cells = nil
}

// top: highest surface at (x, z) at most `up` above y; -1e9 if none.
func (m *Map) top(x, z, y, up float64) float64 {
	best := -1e9
	for _, s := range m.surf[skey(int(math.Floor(x/16)), int(math.Floor(z/16)))] {
		dx, dz := x-s.Cx, z-s.Cz
		lx, lz := dx*s.Ux+dz*s.Uz, -dx*s.Uz+dz*s.Ux
		if math.Abs(lx) > s.Hx || math.Abs(lz) > s.Hz || !s.inCut(dx, dz) {
			continue
		}
		if h := s.Y + dx*s.Gx + dz*s.Gz; h <= y+up && h > best {
			best = h
		}
	}
	return best
}

func (m *Map) TileAt(x, z float64) *Tile {
	return m.byXZ[skey(int(math.Floor(x/TileSize)), int(math.Floor(z/TileSize)))]
}

// Ground: terrain height, ok=false where no tile is loaded.
func (m *Map) Ground(x, z float64) (float64, bool) {
	t := m.TileAt(x, z)
	if t == nil || t.Terr == nil {
		return 0, false
	}
	return t.Terr.At(x-float64(t.Tx)*TileSize, z-float64(t.Tz)*TileSize), true
}

// Soil: bare earth, grass, woodland, fields, yards and banks can be dug and planted (not streets, paving, pads, sand, water beds).
func (m *Map) Soil(x, z float64) bool {
	t := m.TileAt(x, z)
	if t == nil || t.Terr == nil {
		return false
	}
	switch t.Terr.CoverAt(x-float64(t.Tx)*TileSize, z-float64(t.Tz)*TileSize) {
	case 0, 1, 2, 3, 9, 11: // earth, grass, wood, field, bank, yard (tilebuild.js COVER)
		return true
	}
	return false
}

// InHole: is (x, z) in a hole of the terrain (gworld.inHole): no ground there, only the floors below it.
func (m *Map) InHole(x, z float64) bool {
	tx, tz := int(math.Floor(x/TileSize)), int(math.Floor(z/TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			t := m.Tiles[TileKey(tx+dx, tz+dz)]
			if t == nil {
				continue
			}
			H := t.holes
			for i := 0; i+5 < len(H); i += 6 {
				ex, ez := x-H[i], z-H[i+1]
				if math.Abs(ex*H[i+2]+ez*H[i+3]) < H[i+4] && math.Abs(-ex*H[i+3]+ez*H[i+2]) < H[i+5] {
					return true
				}
			}
		}
	}
	return false
}

// FloorAt: walkable height under a body whose feet are at y (floors, stairs, entrance steps, terrain); gworld.floorAt.
func (m *Map) FloorAt(x, z, y float64) float64 {
	terr, ok := m.Ground(x, z)
	best := m.top(x, z, y, stepUp)
	if best > -1e8 && (!ok || best >= terr-0.05 || terr > y+stepUp) {
		return best
	}
	if best > -1e8 && y-best <= basementDrop && m.BuildingAt(x, z) != nil { // below the terrain inside a building: a basement
		return best
	}
	if best > -1e8 && m.InHole(x, z) { // an opening in the terrain (a stairwell, a metro entrance pit): the floor below
		return best
	}
	if ok {
		return terr
	}
	if best > -1e8 {
		return best
	}
	return y
}

// SpawnFloor: the highest ground-level surface (floorAt with no height given).
func (m *Map) SpawnFloor(x, z float64) float64 {
	terr, ok := m.Ground(x, z)
	if !ok {
		return 0
	}
	return m.FloorAt(x, z, terr+0.3)
}

func (b *Building) contains(x, z float64) bool {
	if x < b.MinX || x > b.MaxX || z < b.MinZ || z > b.MaxZ {
		return false
	}
	dx, dz := x-b.Cx, z-b.Cz
	lx, lz := dx*b.Ux+dz*b.Uz+float64(b.Nx)*0.75, -dx*b.Uz+dz*b.Ux+float64(b.Nz)*0.75
	i, j := int(math.Floor(lx/1.5)), int(math.Floor(lz/1.5))
	return lx >= 0 && lz >= 0 && i < b.Nx && j < b.Nz && b.Mask[i+j*b.Nx]
}

func (m *Map) BuildingAt(x, z float64) *Building {
	tx, tz := int(math.Floor(x/TileSize)), int(math.Floor(z/TileSize))
	for dz := -1; dz <= 1; dz++ {
		for dx := -1; dx <= 1; dx++ {
			if t := m.Tiles[TileKey(tx+dx, tz+dz)]; t != nil {
				for _, b := range t.Buildings {
					if b.contains(x, z) {
						return b
					}
				}
			}
		}
	}
	return nil
}

// ---------------------------------------------------------------------------------------------------- load / unload
// TileState: what players changed on a tile (persisted). Doors / windows by id, removed wall pieces, containers rolled.
type TileState struct {
	D map[string][5]float64      `json:"d,omitempty"` // door id -> open, locked, hp, bars, broken
	W map[string][2]float64      `json:"w,omitempty"` // window id -> state, bars
	P map[string]int             `json:"p,omitempty"` // wall piece id -> 0 removed
	C map[string]json.RawMessage `json:"c,omitempty"` // container id -> items (rolled on first search)
	K int                        `json:"k,omitempty"` // zombies killed here (fewer respawn)
	G map[string]*Pile           `json:"g,omitempty"` // things dropped on the ground: pile id -> pile
	V map[string]*CarState       `json:"v,omitempty"` // parked cars players changed: car id -> locks, key
	B map[string]*Built          `json:"b,omitempty"` // pieces players built: piece id -> piece (build.go)
	M bool                       `json:"m,omitempty"` // the metro under the tile got its zombies (once ever: zombies.go spawnMetro)
}

// Pile: items a player dropped on the ground.
type Pile struct {
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Z     float64 `json:"z"`
	Items []*Item `json:"items"`
}

func rawNum(r json.RawMessage) float64 { var v float64; _ = json.Unmarshal(r, &v); return v }
func rawStr(r json.RawMessage) string  { var v string; _ = json.Unmarshal(r, &v); return v }

// Load puts a tile into the world (collision, surfaces) with the saved state applied.
func (m *Map) Load(f *TileFile, terr *Terrain, st *TileState) *Tile {
	if st == nil {
		st = &TileState{}
	}
	k := TileKey(f.Tx, f.Tz)
	if old := m.Tiles[k]; old != nil {
		m.Unload(k)
	}
	t := &Tile{Key: k, Tx: f.Tx, Tz: f.Tz, Terr: terr, Zout: f.Zout, Zin: f.Zin, Cars: f.Cars, Pop: f.Pop}
	for _, fb := range f.Buildings {
		b := &Building{ID: fb.ID, Cx: fb.Cx, Cz: fb.Cz, Ux: fb.Ux, Uz: fb.Uz, Nx: fb.Nx, Nz: fb.Nz, Y0: fb.Y0, Base: fb.Base, Top: fb.Top, Levels: fb.Levels, K: fb.K, Kind: fb.Kind, Doors: fb.Doors, Wins: fb.Wins, Tile: t}
		b.Mask = make([]bool, len(fb.Mask))
		for i := range fb.Mask {
			b.Mask[i] = fb.Mask[i] == '1'
		}
		hx, hz := float64(b.Nx)*0.75, float64(b.Nz)*0.75
		b.MinX, b.MaxX, b.MinZ, b.MaxZ = 1e18, -1e18, 1e18, -1e18
		for _, sz := range [4][2]float64{{-1, -1}, {1, -1}, {1, 1}, {-1, 1}} {
			x, z := b.Cx+b.Ux*sz[0]*hx-b.Uz*sz[1]*hz, b.Cz+b.Uz*sz[0]*hx+b.Ux*sz[1]*hz
			b.MinX, b.MaxX, b.MinZ, b.MaxZ = math.Min(b.MinX, x), math.Max(b.MaxX, x), math.Min(b.MinZ, z), math.Max(b.MaxZ, z)
		}
		for _, s := range fb.Stairs {
			b.Stairs = append(b.Stairs, Stair{s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]})
		}
		t.Buildings = append(t.Buildings, b)
	}
	addSeg := func(s *Seg) *Seg { s.Tile = t; m.Col.Add(s); t.segs = append(t.segs, s); return s }
	S := f.Segs
	// the piece table: every piece id once, in the order the pieces first appear in the file
	pidx := make([]int32, len(S)/10) // per file segment: its piece index + 1 (0 = no piece)
	{
		seen := make(map[string]int32, len(f.SegPids))
		var blob strings.Builder
		t.pidOff = []uint32{0}
		for i := range pidx {
			if i >= len(f.SegPids) || f.SegPids[i] == "" {
				continue
			}
			pid := f.SegPids[i]
			k, ok := seen[pid]
			if !ok {
				k = int32(len(seen))
				seen[pid] = k
				blob.WriteString(pid)
				t.pidOff = append(t.pidOff, uint32(blob.Len()))
			}
			pidx[i] = k + 1
		}
		t.pidBlob = blob.String()
		t.pidOff = slices.Clip(t.pidOff)
	}
	np := len(t.pidOff) - 1
	t.pgone = make([]bool, np)
	t.pstart = make([]int32, np+1)
	count := make([]int32, np)
	slab := make([]Seg, 0, len(S)/10) // the tile's segments in one block (they live and go with the tile)
	newSeg := func(v Seg) *Seg { slab = append(slab, v); return &slab[len(slab)-1] }
	for i := 0; i+9 < len(S); i += 10 {
		pi := pidx[i/10]
		pid := ""
		if pi > 0 {
			pid = t.pidAt(pi - 1)
		}
		wall := pid != "" && int(S[i+6]) == SegWall && int(S[i+8])&BlockMove != 0
		if v, gone := st.P[pid]; pid != "" && gone && v == 0 { // knocked down earlier
			t.pgone[pi-1] = true
			if wall {
				w := NewSeg(S[i], S[i+1], S[i+2], S[i+3], S[i+4], S[i+5], 0, SegWall, uint8(S[i+8]))
				w.Tile, w.pid = t, pi
				t.walls0 = append(t.walls0, w)
			}
			continue
		}
		v := Seg{Type: uint8(S[i+6]), Block: uint8(S[i+8]), pid: pi}
		v.set(S[i], S[i+1], S[i+2], S[i+3], S[i+4], S[i+5], S[i+9])
		s := addSeg(newSeg(v))
		if wall {
			t.walls0 = append(t.walls0, s)
		}
		if pi > 0 {
			count[pi-1]++
		}
	}
	// each piece's segments together (in the order the pieces first appear, file order within a piece)
	for k := 0; k < np; k++ {
		t.pstart[k+1] = t.pstart[k] + count[k]
	}
	t.pseg = make([]*Seg, t.pstart[np])
	fill := slices.Clone(t.pstart[:np])
	for i := range slab {
		if s := &slab[i]; s.pid > 0 {
			t.pseg[fill[s.pid-1]] = s
			fill[s.pid-1]++
		}
	}
	t.pidSort = make([]int32, np)
	for k := range t.pidSort {
		t.pidSort[k] = int32(k)
	}
	sort.Slice(t.pidSort, func(a, b int) bool { return t.pidAt(t.pidSort[a]) < t.pidAt(t.pidSort[b]) })
	t.holes = f.Holes
	U := f.Surfs
	for i := 0; i+8 < len(U); i += 9 {
		sf := &Surf{Cx: U[i], Cz: U[i+1], Ux: U[i+2], Uz: U[i+3], Hx: U[i+4], Hz: U[i+5], Y: U[i+6], Gx: U[i+7], Gz: U[i+8]}
		m.addSurf(t, sf)
		if sf.Gx == 0 && sf.Gz == 0 {
			t.floors0 = append(t.floors0, sf)
		}
	}
	segFrom := map[int][2]float64{} // a gate leaf's segment starts past its wicket (the wicket's far edge)
	for _, r := range f.Doors {
		if len(r) > 14 {
			if pi := int(rawNum(r[14])); pi >= 0 {
				segFrom[pi] = [2]float64{rawNum(r[3]), rawNum(r[4])}
			}
		}
	}
	for i, r := range f.Doors {
		d := &Door{ID: rawStr(r[0]), X: rawNum(r[1]), Z: rawNum(r[2]), EX: rawNum(r[3]), EZ: rawNum(r[4]), Y: rawNum(r[5]), W: rawNum(r[6]), Kind: int(rawNum(r[7])), NX: rawNum(r[8]), NZ: rawNum(r[9]),
			Outside: rawNum(r[10]) != 0, Locked: rawNum(r[11]) != 0, HP: rawNum(r[12]), Tile: t, Idx: i}
		d.CX, d.CZ = (d.X+d.EX)/2, (d.Z+d.EZ)/2
		if len(r) > 13 { // planks a barricaded home starts with (public/src/gamedata.js; owner, 2026-12-03)
			d.Bars = int(rawNum(r[13]))
		}
		if sv, ok := st.D[d.ID]; ok {
			d.Open, d.Locked, d.HP, d.Bars, d.Broken = sv[0] != 0, sv[1] != 0, sv[2], int(sv[3]), sv[4] != 0
		}
		if len(r) > 14 {
			if pi := int(rawNum(r[14])); pi >= 0 && pi < len(t.Doors) {
				d.Parent, t.Doors[pi].Wicket = t.Doors[pi], d
			}
		}
		x0, z0 := d.X, d.Z
		if p, ok := segFrom[i]; ok {
			x0, z0 = p[0], p[1]
		}
		blk := 0
		if DoorBlocks(d) {
			blk = 7
		}
		d.Seg = addSeg(NewSeg(x0, z0, d.EX, d.EZ, d.Y, d.Y+2.2, 0.07, SegDoor, uint8(blk)).With(d, ""))
		t.Doors = append(t.Doors, d)
	}
	for i, r := range f.Wins {
		w := &Window{ID: rawStr(r[0]), X: rawNum(r[1]), Z: rawNum(r[2]), Y0: rawNum(r[3]), Y1: rawNum(r[4]), W: rawNum(r[5]), NX: rawNum(r[6]), NZ: rawNum(r[7]), Tile: t, Idx: i}
		if rawNum(r[8]) != 0 {
			w.State = 2
		}
		if len(r) > 9 {
			w.Lock = int(rawNum(r[9]))
		}
		if len(r) > 10 {
			w.Grille = rawNum(r[10]) != 0
		}
		if len(r) > 11 {
			w.Bars = int(rawNum(r[11]))
		}
		if sv, ok := st.W[w.ID]; ok {
			w.State, w.Bars = int(sv[0]), int(sv[1])
		}
		c, s := w.NZ, w.NX
		blk := 1
		if w.Bars >= 2 {
			blk |= 2
		}
		w.Seg = addSeg(NewSeg(w.X-c*w.W/2, w.Z+s*w.W/2, w.X+c*w.W/2, w.Z-s*w.W/2, w.Y0-1.2, w.Y1, 0.13, SegWindow, uint8(blk)).With(w, ""))
		t.Wins = append(t.Wins, w)
	}
	for _, r := range f.Furn {
		t.Furn = append(t.Furn, &Container{ID: rawStr(r[0]), Type: rawStr(r[1]), X: rawNum(r[2]), Z: rawNum(r[3]), Y: rawNum(r[4]), Yaw: rawNum(r[5]), B: int(rawNum(r[6])), Piece: rawStr(r[7]), Tile: t})
	}
	t.Links = f.Links
	t.Zmet = f.Zmet
	t.Zev = f.Zev
	t.Spaces = f.Spaces
	t.Nobuild = f.Nobuild
	m.loadBuilt(t, st)
	m.Tiles[k] = t
	m.byXZ[skey(t.Tx, t.Tz)] = t
	return t
}

func (m *Map) Unload(k string) {
	t := m.Tiles[k]
	if t == nil {
		return
	}
	for _, s := range t.segs {
		m.Col.Remove(s)
	}
	for _, s := range t.surfs {
		m.removeSurf(s)
	}
	delete(m.Tiles, k)
	delete(m.byXZ, skey(t.Tx, t.Tz))
}

func (t *Tile) pidAt(i int32) string { return t.pidBlob[t.pidOff[i]:t.pidOff[i+1]] }

// pieceIndex: the index of a generated piece in the piece table (-1 when the tile has no such piece).
func (t *Tile) pieceIndex(pid string) int32 {
	n := len(t.pidSort)
	i := sort.Search(n, func(k int) bool { return t.pidAt(t.pidSort[k]) >= pid })
	if i < n && t.pidAt(t.pidSort[i]) == pid {
		return t.pidSort[i]
	}
	return -1
}

// Pieces: the collision segments of a wall piece (nil when gone).
func (t *Tile) Pieces(pid string) []*Seg {
	i := t.pieceIndex(pid)
	if i < 0 || t.pgone[i] || t.pstart[i] == t.pstart[i+1] {
		return nil
	}
	a, b := t.pstart[i], t.pstart[i+1]
	return t.pseg[a:b:b]
}

// eachPiece calls fn with the id of every generated piece still standing whose id starts with pre (in id order) until fn
// returns false.
func (t *Tile) eachPiece(pre string, fn func(pid string) bool) {
	n := len(t.pidSort)
	for k := sort.Search(n, func(k int) bool { return t.pidAt(t.pidSort[k]) >= pre }); k < n; k++ {
		i := t.pidSort[k]
		pid := t.pidAt(i)
		if !strings.HasPrefix(pid, pre) {
			return
		}
		if !t.pgone[i] && t.pstart[i] < t.pstart[i+1] && !fn(pid) {
			return
		}
	}
}

// RemovePiece knocks a wall piece down (collision only; the clients hide its triangles). Returns false if unknown.
func (m *Map) RemovePiece(t *Tile, pid string) bool {
	segs := t.Pieces(pid)
	if len(segs) == 0 {
		return false
	}
	for _, s := range segs {
		m.Col.Remove(s)
	}
	t.pgone[t.pieceIndex(pid)] = true
	bid := pid
	for i := range pid {
		if pid[i] == ':' {
			bid = pid[:i]
			break
		}
	}
	for _, b := range t.Buildings {
		if b.ID == bid {
			b.nav = nil
		}
	}
	return true
}
