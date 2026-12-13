package worldgen

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

// LoadMap gives what mapdata.load() gave (data/worldref/json/features.json.gz, tools/world/dump_json.py --features).
func TestLoadMapAgainstPython(t *testing.T) {
	var ref struct {
		Areas, Lines, Nodes [][]json.RawMessage
	}
	if err := ReadJSON("../../data/worldref/json/features.json.gz", &ref); err != nil {
		t.Skip("no reference:", err)
	}
	m, err := LoadMap("../..")
	if err != nil {
		t.Fatal(err)
	}
	if len(m.Areas) != len(ref.Areas) || len(m.Lines) != len(ref.Lines) || len(m.Nodes) != len(ref.Nodes) {
		t.Fatalf("counts: go %d %d %d, python %d %d %d", len(m.Areas), len(m.Lines), len(m.Nodes), len(ref.Areas), len(ref.Lines), len(ref.Nodes))
	}
	id := func(r json.RawMessage) string { return strings.Trim(string(r), `"`) }
	bad := 0
	for i, a := range m.Areas {
		r := ref.Areas[i]
		var tags map[string]string
		json.Unmarshal(r[3], &tags)
		var rings [][2]json.RawMessage
		json.Unmarshal(r[2], &rings)
		var outer [][2]float64
		json.Unmarshal(rings[0][0], &outer)
		if id(r[0]) != fmt.Sprint(a.ID()) || len(tags) != len(a.Tags) || len(rings) != len(a.Rings) || len(outer) != len(a.Rings[0].Outer) || outer[0][0] != a.Rings[0].Outer[0][0] {
			bad++
		}
	}
	for i, l := range m.Lines {
		r := ref.Lines[i]
		var pts [][2]float64
		json.Unmarshal(r[1], &pts)
		if id(r[0]) != fmt.Sprint(l.ID()) || len(pts) != len(l.Pts) || pts[len(pts)-1] != [2]float64(l.Pts[len(l.Pts)-1]) {
			bad++
		}
	}
	for i, n := range m.Nodes {
		r := ref.Nodes[i]
		var lon float64
		json.Unmarshal(r[1], &lon)
		if id(r[0]) != fmt.Sprint(n.ID()) || lon != n.Lon {
			bad++
		}
	}
	if bad > 0 {
		t.Fatalf("%d objects differ", bad)
	}
	t.Log(m.Log)
}
