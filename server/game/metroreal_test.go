package game

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"testing"
)

// Building in the metro on the real city (HANDOFF 13i): the stair flights, the parked trains and the elevated stations of the
// tiles in METROTILES, generated with
//   node tools/gamegen.mjs -12,-1 -11,-1 -13,-1 -12,-8 13,7 14,7 -9,-2 22,5 24,8 --dir data/test_mg/gamedata
//   METROTILES=$PWD/../data/test_mg/gamedata go test ./game -run MetroReal -v        (METROPROBE=1: maps of every flight)
// (stations with stairs and escalators, trains in a tunnel, at a platform and at elevated stations, both kinds of elevated
// station). Without METROTILES they are skipped.

// realMetro loads the generated tiles of METROTILES
func realMetro(t *testing.T) (*Sim, []*Tile) {
	dir := os.Getenv("METROTILES")
	if dir == "" {
		t.Skip("METROTILES=<server tile cache folder> runs it on generated tiles")
	}
	files, _ := filepath.Glob(filepath.Join(dir, "*.json.gz"))
	s := NewSim("../..", nil, 1, &memStore{map[string]*TileState{}, map[string][]ZombieRec{}})
	var tiles []*Tile
	for _, fn := range files {
		raw, err := readGz(fn)
		if err != nil {
			continue
		}
		var f TileFile
		if json.Unmarshal(raw, &f) != nil {
			continue
		}
		var tx, tz int
		if _, err := fmt.Sscanf(filepath.Base(fn), "%d_%d.json.gz", &tx, &tz); err != nil {
			continue
		}
		terr, _ := LoadTerrain("../..", tx, tz)
		tiles = append(tiles, s.Map.Load(&f, terr, nil))
	}
	if len(tiles) == 0 {
		t.Skip("no tile in " + dir)
	}
	return s, tiles
}

// probe: why piece k may not go on (room grid g, i, j, a) at height y for a player standing beside it ("" = it may)
func probe(s *Sim, k, g string, i, j, a int, y float64) string {
	sp := firstRoom(s.Map, g)
	if sp == nil {
		return "no grid"
	}
	b := &Built{K: k, G: g, I: i, J: j, A: a, Y: y, HP: 100}
	GridFrame{sp.X, sp.Z, sp.UX, sp.UZ}.Place(b)
	mx, mz := b.Mid()
	p := &Player{ID: 1, X: mx + b.UZ*0.8, Y: y, Z: mz - b.UX*0.8}
	s.Players[1] = p
	defer delete(s.Players, 1)
	why, _ := s.CheckPlace(b, p)
	return why
}

func firstRoom(m *Map, g string) *Space {
	for _, t := range m.Tiles {
		for _, sp := range t.Spaces {
			if sp.ID == g {
				return sp
			}
		}
	}
	return nil
}

// floorsAt: the heights of the city / metro floors at (x, z)
func floorsAt(m *Map, x, z float64) []float64 {
	out := []float64{}
	for _, s := range m.surf[skey(int(math.Floor(x/16)), int(math.Floor(z/16)))] {
		dx, dz := x-s.Cx, z-s.Cz
		if s.built || math.Abs(dx*s.Ux+dz*s.Uz) > s.Hx || math.Abs(-dx*s.Uz+dz*s.Ux) > s.Hz {
			continue
		}
		h := math.Round((s.Y+dx*s.Gx+dz*s.Gz)*100) / 100
		dup := false
		for _, o := range out {
			dup = dup || math.Abs(o-h) < 0.3
		}
		if !dup {
			out = append(out, h)
		}
	}
	return out
}

func whyCode(w string) string {
	switch w {
	case "":
		return "."
	case "That would be inside the rock.":
		return "R"
	case "Too far away.":
		return "F"
	case "Something is in the way.":
		return "W"
	case "It needs a floor or the ground under it.":
		return "N"
	case "The ceiling is in the way.":
		return "C"
	case "There is a train in the way.":
		return "T"
	case "Walls on stairs go across them.":
		return "A"
	}
	return "?"
}

// every stair flight (station wells, escalators, elevated stations' flights and stair towers, stair legs of transfer passages)
// takes a full row of walls across it on every grid line along it, on the step there; walls along the steps are refused
func TestMetroRealFlights(t *testing.T) {
	s, tiles := realMetro(t)
	flights, rows := 0, 0
	for _, tl := range tiles {
		for _, sp := range tl.Spaces {
			if sp.Fl == 0 {
				continue
			}
			flights++
			f := GridFrame{sp.X, sp.Z, sp.UX, sp.UZ}
			j0, j1 := int(math.Ceil(sp.L0/BCell-0.02)), int(math.Floor(sp.L1/BCell+0.02)) // walls j0 .. j1-1 lie on the steps
			for i := int(math.Ceil((sp.A0 + 0.01) / BCell)); float64(i)*BCell < sp.A1-0.06; i++ {
				line, far := "", false
				for j := j0; j < j1; j++ {
					x, z := f.at(float64(i), float64(j)+0.5)
					y := math.Round(s.Map.FloorAt(x, z, sp.Y0+sp.GY*float64(i)*BCell+0.6)*100) / 100
					why := probe(s, "frame", sp.ID, i, j, 1, y)
					far = far || why == "Too far away."
					if why != "" && why != "Too far away." {
						t.Errorf("%s %s: a wall across the steps at a %.1f, row %d, y %.2f: %q", tl.Key, sp.ID, float64(i)*BCell, j, y, why)
					}
					line += whyCode(why)
				}
				if !far {
					rows++
				}
				if os.Getenv("METROPROBE") != "" {
					t.Logf("%s %s a %6.1f: %s", tl.Key, sp.ID, float64(i)*BCell, line)
				}
			}
			// along the steps (a grid line inside the flight, else its edge): refused
			i, j := int(math.Floor((sp.A0+sp.A1)/2/BCell)), j0
			want := ""
			if j0+1 < j1 {
				j, want = j0+1, "Walls on stairs go across them."
			}
			x, z := f.at(float64(i)+0.5, float64(j))
			y := math.Round(s.Map.FloorAt(x, z, sp.Y0+sp.GY*(float64(i)+0.5)*BCell+0.6)*100) / 100
			if why := probe(s, "frame", sp.ID, i, j, 0, y); why == "" || (want != "" && why != want && why != "Too far away.") {
				t.Errorf("%s %s: a wall along the steps: %q", tl.Key, sp.ID, why)
			}
		}
	}
	t.Logf("%d flights, %d full rows of walls across them", flights, rows)
	if flights == 0 {
		t.Error("no stair flight in the tiles")
	}
}

// walls at many points along and across every parked train car (half-metre steps over the car and a metre round it, both
// orientations, at every floor level there): none goes in, on or under a car
func TestMetroRealTrains(t *testing.T) {
	s, tiles := realMetro(t)
	cars := 0
	for _, tl := range tiles {
		for _, sf := range tl.surfs {
			if math.Abs(sf.Hx-9.5) > 0.01 || math.Abs(sf.Hz-1.25) > 0.01 { // a car's floor (fam_metro.js drawTrain)
				continue
			}
			cars++
			in, tried := 0, 0
			for da := -10.5; da <= 10.5; da += 0.5 {
				for dl := -2.0; dl <= 2.0; dl += 0.5 {
					x, z := sf.Cx+sf.Ux*da-sf.Uz*dl, sf.Cz+sf.Uz*da+sf.Ux*dl
					for _, y := range floorsAt(s.Map, x, z) {
						sp := s.Map.SpaceAt(x, z, y+0.3)
						g, f := "", GridFrame{0, 0, 1, 0}
						if sp != nil {
							g, f = sp.ID, GridFrame{sp.X, sp.Z, sp.UX, sp.UZ}
						}
						dx, dz := x-f.OX, z-f.OZ
						u, v := (dx*f.UX+dz*f.UZ)/BCell, (-dx*f.UZ+dz*f.UX)/BCell
						for a := 0; a < 2; a++ {
							i, j := int(math.Floor(u)), int(math.Round(v))
							if a == 1 {
								i, j = int(math.Round(u)), int(math.Floor(v))
							}
							b := &Built{K: "frame", G: g, I: i, J: j, A: a, Y: y}
							f.Place(b)
							inCar := false
							for k := 0; k < 9; k++ {
								u := 0.22 + 1.06*float64(k)/8
								ex, ez := b.X+b.UX*u-sf.Cx, b.Z+b.UZ*u-sf.Cz
								if math.Abs(ex*sf.Ux+ez*sf.Uz) < sf.Hx && math.Abs(-ex*sf.Uz+ez*sf.Ux) < sf.Hz && b.Y < sf.Y+2.5 && b.Y+3 > sf.Y-1.5 {
									inCar = true
								}
							}
							if !inCar {
								continue
							}
							tried++
							mx, mz := b.Mid()
							p := &Player{ID: 1, X: mx + b.UZ*0.8, Y: b.Y, Z: mz - b.UX*0.8}
							s.Players[1] = p
							if why, _ := s.CheckPlace(b, p); why == "" {
								in++
								t.Errorf("%s: a wall in the car at %.1f,%.1f floor %.2f: %s %d %d %d at %.2f", tl.Key, sf.Cx, sf.Cz, sf.Y, g, i, j, a, y)
							}
							delete(s.Players, 1)
						}
					}
				}
			}
			t.Logf("%s car at %.0f,%.0f floor %.2f: %d of %d walls through it built", tl.Key, sf.Cx, sf.Cz, sf.Y, in, tried)
		}
	}
	if cars == 0 {
		t.Error("no parked train in the tiles")
	}
}

// the elevated stations: their platforms are covered but in the outside air, their vestibules and stair towers sheltered;
// walls go on the platforms on the station's grid (METROPROBE=1 prints a map of the middle of each)
func TestMetroRealElevated(t *testing.T) {
	s, tiles := realMetro(t)
	rooms, built := 0, 0
	for _, tl := range tiles {
		for _, sp := range tl.Spaces {
			if sp.E == 0 || sp.Fl != 0 {
				continue
			}
			rooms++
			f := GridFrame{sp.X, sp.Z, sp.UX, sp.UZ}
			cx, cz := f.at((sp.A0+sp.A1)/2/BCell, (sp.L0+0.3*(sp.L1-sp.L0))/BCell) // a floor near the middle
			y := s.Map.FloorAt(cx, cz, sp.C[len(sp.C)/2]-0.5)
			cv, sh := s.Map.Covered(cx, cz, y), s.Map.Sheltered(cx, cz, y)
			t.Logf("%s room %s a %.1f..%.1f l %.1f..%.1f floor %.1f out %d: covered %v sheltered %v", tl.Key, sp.ID, sp.A0, sp.A1, sp.L0, sp.L1, y, sp.Ou, cv, sh)
			if !cv || sh != (sp.Ou == 0) {
				t.Errorf("%s %s at %.1f: covered %v sheltered %v (outside air %d)", tl.Key, sp.ID, y, cv, sh, sp.Ou)
			}
			i0 := int((sp.A0+sp.A1)/2/BCell) - 3
			for i := i0; i < i0+6; i++ {
				for a := 0; a < 2; a++ {
					line := ""
					for j := int(math.Floor(sp.L0 / BCell)); j <= int(math.Ceil(sp.L1/BCell)); j++ {
						x, z := f.at(float64(i)+0.5*float64(1-a), float64(j)+0.5*float64(a))
						c := ""
						for _, y := range floorsAt(s.Map, x, z) {
							if y > sp.Y0-1 && y < sp.C[0] {
								why := probe(s, "frame", sp.ID, i, j, a, y)
								if why == "" {
									built++
								}
								c += fmt.Sprintf("%s%.1f", whyCode(why), y)
							}
						}
						line += fmt.Sprintf(" %-12s", c)
					}
					if os.Getenv("METROPROBE") != "" {
						t.Logf("  i %3d a %d:%s", i, a, line)
					}
				}
			}
		}
	}
	t.Logf("%d rooms of elevated stations, %d walls could go in their middles", rooms, built)
	if rooms == 0 || built == 0 {
		t.Errorf("elevated stations: %d rooms, %d walls", rooms, built)
	}
}
