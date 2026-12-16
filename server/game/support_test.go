package game

import (
	"fmt"
	"strings"
	"testing"
)

func supSim() (*Sim, *Tile) {
	s := &Sim{Map: NewMap(), Players: map[int64]*Player{}, States: map[string]*TileState{"0_0": {}}, Dirty: map[string]bool{}, grid: map[int64][]*Zombie{}}
	t := &Tile{Key: "0_0"}
	s.Map.Tiles["0_0"] = t
	return s, t
}

func settle(s *Sim) {
	for i := 0; i < 400; i++ {
		s.clock += 0.1
		s.supportStep()
	}
}

func put(s *Sim, t *Tile, id string, b *Built) {
	GridFrame{0, 0, 1, 0}.Place(b)
	s.Map.addBuilt(t, id, b)
	if s.States[t.Key].B == nil {
		s.States[t.Key].B = map[string]*Built{}
	}
	s.States[t.Key].B[id] = b
}

// a 3 x 3 room of wall frames on a floor, a 3 x 3 roof on it and a row of one-cell roofs reaching out east
func TestBuiltSupport(t *testing.T) {
	s, tile := supSim()
	s.Map.addSurf(tile, &Surf{Cx: 15, Cz: 15, Ux: 1, Hx: 15, Hz: 15, Y: 0}) // a slab on the ground
	n := 0
	wall := func(i, j, a int) string {
		n++
		id := fmt.Sprintf("pbw%d", n)
		put(s, tile, id, &Built{K: "frame", I: i, J: j, A: a, Y: 0, HP: 60})
		return id
	}
	var east []string
	for k := 2; k <= 4; k++ {
		wall(k, 2, 0)
		wall(k, 5, 0)
		wall(2, k, 1)
		east = append(east, wall(5, k, 1))
	}
	big := &Built{K: "roof3", I: 2, J: 2, Y: 3, HP: 700}
	GridFrame{0, 0, 1, 0}.Place(big)
	if !s.builtHeld(big, true) {
		t.Fatal("a 3 x 3 roof on four walls is not held")
	}
	put(s, tile, "pbroof", big)
	for i := 5; i <= 8; i++ {
		r := &Built{K: "roof", I: i, J: 3, Y: 3, HP: 120}
		GridFrame{0, 0, 1, 0}.Place(r)
		held := s.builtHeld(r, true)
		if want := i <= 7; held != want { // (5, 3) on the east wall, then two cells of reach
			t.Fatalf("roof cell %d: held %v, want %v", i, held, want)
		}
		if held {
			put(s, tile, fmt.Sprintf("pbr%d", i), r)
		}
	}
	// someone standing under the far end
	p := &Player{ID: 1, X: 7*1.5 + 0.75, Z: 3*1.5 + 0.75, Y: 0}
	s.Players[1] = p
	// the east wall goes: (5, 3) now hangs from the big roof (two steps to a held cell), (6, 3) and (7, 3) are too far
	for _, id := range east {
		s.RemoveBuilt(tile.built[id], false)
	}
	settle(s)
	if tile.built["pbr5"] == nil || tile.built["pbroof"] == nil {
		t.Fatal("pieces still within reach fell")
	}
	if tile.built["pbr6"] != nil || tile.built["pbr7"] != nil {
		t.Fatal("pieces out of reach did not fall")
	}
	if p.Crush <= 0 {
		t.Error("nobody was hurt under the falling roof")
	}
	// every wall goes: everything falls
	for id, rt := range tile.built {
		if strings.HasPrefix(id, "pbw") {
			s.RemoveBuilt(rt, false)
		}
	}
	settle(s)
	if len(tile.built) != 0 {
		t.Fatalf("%d pieces float in the air", len(tile.built))
	}
}

// a three-storey city building, 4 x 4 cells, walls on the outside only: knocking down the ground floor walls side by side
// leaves the slabs above standing while one side holds them, then everything above comes down
func TestCitySupport(t *testing.T) {
	s, _ := supSim()
	delete(s.Map.Tiles, "0_0")
	f := &TileFile{Tx: 0, Tz: 0, Buildings: []FileBuilding{{ID: "b1", Cx: 3, Cz: 3, Ux: 1, Uz: 0, Nx: 4, Nz: 4, Mask: strings.Repeat("1", 16), Levels: [][2]float64{{0, 3}, {3, 3}, {6, 3}}, Top: 9}}}
	for k := 0; k < 3; k++ {
		y := float64(k) * 3
		f.Surfs = append(f.Surfs, 3, 3, 1, 0, 3.13, 3.13, y, 0, 0)
		for e := 0; e < 4; e++ {
			for c := 0; c < 4; c++ {
				var i, j, a int
				switch e {
				case 0:
					i, j, a = c, 0, 0
				case 1:
					i, j, a = c, 4, 0
				case 2:
					i, j, a = 0, c, 1
				default:
					i, j, a = 4, c, 1
				}
				x0, z0 := float64(i)*1.5, float64(j)*1.5
				x1, z1 := x0+1.5, z0
				if a == 1 {
					x1, z1 = x0, z0+1.5
				}
				f.Segs = append(f.Segs, x0, z0, x1, z1, y, y+3, SegWall, 0, 7, 0.13)
				f.SegPids = append(f.SegPids, fmt.Sprintf("b1:w%d:%d:%d:%d", k, i, j, a))
			}
		}
	}
	tile := s.Map.Load(f, nil, s.States["0_0"])
	if s.Map.flatAt(3.75, 3.75, 3, 0.07) == false {
		t.Fatal("no first floor")
	}
	// three sides of the ground floor knocked down (the city's own removal path)
	for _, side := range []string{"%d:0:0", "%d:4:0", "0:%d:1"} {
		for c := 0; c < 4; c++ {
			id := "b1:w0:" + fmt.Sprintf(side, c)
			s.Demolish(tile, id, 0, 0, 0)
		}
	}
	settle(s)
	if !s.Map.flatAt(0.75, 0.75, 3, 0.07) || !s.Map.flatAt(3.75, 3.75, 6, 0.07) {
		t.Fatal("slabs fell while one wall still holds them within reach")
	}
	for c := 0; c < 4; c++ {
		s.Demolish(tile, fmt.Sprintf("b1:w0:4:%d:1", c), 0, 0, 0)
	}
	settle(s)
	for _, y := range []float64{3, 6} {
		for _, p := range [][2]float64{{0.75, 0.75}, {3.75, 3.75}, {5.25, 2.25}} {
			if s.Map.flatAt(p[0], p[1], y, 0.07) {
				t.Errorf("floor at %v, %.0f m still hangs in the air", p, y)
			}
		}
	}
	standing := 0
	tile.eachPiece("", func(string) bool { standing++; return true })
	if standing != 0 {
		t.Errorf("%d wall pieces still stand on nothing", standing)
	}
	if !tile.roofless["b1"] {
		t.Error("the roof did not come down")
	}
	if v, ok := s.States["0_0"].P["b1:f1:2:2"]; !ok || v != 0 {
		t.Error("the fallen cell is not in the saved state")
	}
	if !s.Map.flatAt(3.75, 3.75, 0, 0.07) {
		t.Error("the lowest floor went too")
	}
}
