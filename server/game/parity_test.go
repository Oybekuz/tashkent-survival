package game

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"testing"
)

// The Go map answers floor / collision / ray / path queries exactly as the browser does (fixture: tools/tests/parity_fixture.mjs).
func TestParity(t *testing.T) {
	b, err := os.ReadFile("testdata/parity.json")
	if err != nil {
		t.Skip("no fixture: node tools/tests/parity_fixture.mjs")
	}
	var fx struct {
		Seed  int64
		Tiles [][2]int
		Floor [][4]float64
		Free  [][5]any
		Ray   [][6]float64
		Path  [][9]any
	}
	if err := json.Unmarshal(b, &fx); err != nil {
		t.Fatal(err)
	}
	m := NewMap()
	for _, tz := range fx.Tiles {
		raw, err := readGz(filepath.Join("testdata", "tiles", fmt.Sprintf("%d_%d.json.gz", tz[0], tz[1])))
		if err != nil {
			t.Fatal(err)
		}
		var f TileFile
		if err := json.Unmarshal(raw, &f); err != nil {
			t.Fatal(err)
		}
		terr, err := LoadTerrain("../..", tz[0], tz[1])
		if err != nil {
			t.Fatal(err)
		}
		m.Load(&f, terr, nil)
	}
	bad := 0
	report := func(f string, a ...any) {
		if bad++; bad <= 12 {
			t.Errorf(f, a...)
		}
	}
	for _, q := range fx.Floor {
		if got := m.FloorAt(q[0], q[1], q[2]); math.Abs(got-q[3]) > 0.01 {
			report("floorAt(%.2f, %.2f, %.2f) = %.3f, browser %.3f", q[0], q[1], q[2], got, q[3])
		}
	}
	for _, q := range fx.Free {
		x, z, r, y, want := q[0].(float64), q[1].(float64), q[2].(float64), q[3].(float64), q[4].(bool)
		if m.Col.Free(x, z, r-0.01, y) != m.Col.Free(x, z, r+0.01, y) {
			continue // within 1 cm of touching: tile files round to millimetres
		}
		if got := m.Col.Free(x, z, r, y); got != want {
			report("free(%.2f, %.2f, y %.2f) = %v, browser %v", x, z, y, got, want)
		}
	}
	for _, q := range fx.Ray {
		h, got := m.Col.Ray(q[0], q[1], q[2], q[3], 1, nil, q[4]), -1.0
		if h != nil {
			got = h.T
		}
		if math.Abs(got-q[5]) > 0.002 {
			report("ray(%.2f, %.2f -> %.2f, %.2f) t = %.4f, browser %.4f", q[0], q[1], q[2], q[3], got, q[5])
		}
	}
	for _, q := range fx.Path {
		id, tk := q[0].(string), TileKey(int(q[1].(float64)), int(q[2].(float64)))
		var bl *Building
		for _, x := range m.Tiles[tk].Buildings {
			if x.ID == id {
				bl = x
			}
		}
		pts, want := m.NavPath(bl, q[3].(float64), q[4].(float64), q[5].(float64), q[6].(float64), q[7].(float64)), int(q[8].(float64))
		got := len(pts)
		if pts == nil {
			got = -1
		}
		if got != want {
			report("navPath %s/%s y %.2f: %d points, browser %d", tk, id, q[3], got, want)
		}
	}
	t.Logf("%d floor, %d free, %d ray, %d path queries; %d differ", len(fx.Floor), len(fx.Free), len(fx.Ray), len(fx.Path), bad)
}
