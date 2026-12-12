package worldgen

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"testing"
)

// ReadFeaturesJSON: the raw extract as dumped from features.pkl (tools/world/dump_json.py).
func readFeaturesJSON(path string) (*Features, error) {
	var raw struct {
		Areas [][4]json.RawMessage `json:"areas"`
		Lines [][3]json.RawMessage `json:"lines"`
		Nodes [][4]json.RawMessage `json:"nodes"`
	}
	if err := ReadJSON(path, &raw); err != nil {
		return nil, err
	}
	F := &Features{}
	for _, a := range raw.Areas {
		o := &Area{}
		must(json.Unmarshal(a[0], &o.N))
		must(json.Unmarshal(a[1], &o.Way))
		var rings []struct {
			O []LL
			H [][]LL
		}
		var rr [][2]json.RawMessage
		must(json.Unmarshal(a[2], &rr))
		for _, r := range rr {
			var x struct {
				O []LL
				H [][]LL
			}
			must(json.Unmarshal(r[0], &x.O))
			must(json.Unmarshal(r[1], &x.H))
			rings = append(rings, x)
		}
		for _, r := range rings {
			o.Rings = append(o.Rings, AreaRing{Outer: r.O, Holes: r.H})
		}
		must(json.Unmarshal(a[3], &o.Tags))
		F.Areas = append(F.Areas, o)
	}
	for _, l := range raw.Lines {
		o := &MapLine{}
		must(json.Unmarshal(l[0], &o.N))
		must(json.Unmarshal(l[1], &o.Pts))
		must(json.Unmarshal(l[2], &o.Tags))
		F.Lines = append(F.Lines, o)
	}
	for _, n := range raw.Nodes {
		o := &Node{}
		must(json.Unmarshal(n[0], &o.N))
		must(json.Unmarshal(n[1], &o.Lon))
		must(json.Unmarshal(n[2], &o.Lat))
		must(json.Unmarshal(n[3], &o.Tags))
		F.Nodes = append(F.Nodes, o)
	}
	return F, nil
}

func gunzip(b []byte) []byte {
	r, err := gzip.NewReader(bytes.NewReader(b))
	must(err)
	out, err := io.ReadAll(r)
	must(err)
	return out
}

// map/data written from the Python extract's output is the map data in git, byte for byte.
func TestWriteMapDataLikePython(t *testing.T) {
	F, err := readFeaturesJSON("../../data/worldref/raw/features.json.gz")
	if err != nil {
		t.Skip("no raw extract dump:", err)
	}
	root := t.TempDir()
	must(os.MkdirAll(filepath.Join(root, "data"), 0o755))
	must(os.MkdirAll(filepath.Join(root, "tools"), 0o755))
	b, _ := os.ReadFile("../../data/meta.json")
	must(os.WriteFile(filepath.Join(root, "data", "meta.json"), b, 0o644))
	dem, _ := filepath.Abs("../../tools/dem")
	must(os.Symlink(dem, filepath.Join(root, "tools", "dem")))
	w, err := NewWorld(root)
	must(err)
	must(w.WriteMapData(F))
	want, _ := filepath.Glob("../../map/data/osm/*.jsonl")
	got, _ := filepath.Glob(filepath.Join(root, "map", "data", "osm", "*.jsonl"))
	if len(got) != len(want) {
		t.Errorf("cell files: go %d, git %d", len(got), len(want))
	}
	diff := 0
	for _, f := range want {
		a, _ := os.ReadFile(filepath.Join(root, "map", "data", "osm", filepath.Base(f)))
		b, _ := os.ReadFile(f)
		if !bytes.Equal(a, b) {
			diff++
			if diff <= 3 {
				t.Logf("differs: %s", filepath.Base(f))
			}
		}
	}
	a, _ := os.ReadFile(filepath.Join(root, "map", "data", "relief.json"))
	b, _ = os.ReadFile("../../map/data/relief.json")
	ra, _ := os.ReadFile(filepath.Join(root, "map", "data", "relief.i16.gz"))
	rb, _ := os.ReadFile("../../map/data/relief.i16.gz")
	t.Logf("cell files %d, differing %d; relief.json same %v; relief window same %v", len(want), diff, bytes.Equal(a, b), bytes.Equal(gunzip(ra), gunzip(rb)))
	if diff > 0 || !bytes.Equal(a, b) || !bytes.Equal(gunzip(ra), gunzip(rb)) {
		t.Fail()
	}
}
