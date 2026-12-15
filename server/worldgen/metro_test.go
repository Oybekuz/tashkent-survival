package worldgen

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"
)

// jsonDiff: compares two decoded JSON values; numbers may differ by tol. Counts the differing leaves and keeps the worst
// numeric difference and the first few paths.
type jsonDiff struct {
	tol         float64
	n, nums     int
	worst       float64
	worstPath   string
	first       []string
	ignoreOrder map[string]bool
}

func (d *jsonDiff) bad(path, what string) {
	d.n++
	if len(d.first) < 40 {
		d.first = append(d.first, path+": "+what)
	}
}

func (d *jsonDiff) cmp(path string, a, b any) {
	switch x := a.(type) {
	case map[string]any:
		y, ok := b.(map[string]any)
		if !ok {
			d.bad(path, "type")
			return
		}
		var ks []string
		for k := range x {
			ks = append(ks, k)
		}
		for k := range y {
			if _, ok := x[k]; !ok {
				ks = append(ks, k)
			}
		}
		sort.Strings(ks)
		for _, k := range ks {
			va, oka := x[k]
			vb, okb := y[k]
			if !oka || !okb {
				d.bad(path+"."+k, "missing")
				continue
			}
			d.cmp(path+"."+k, va, vb)
		}
	case []any:
		y, ok := b.([]any)
		if !ok {
			d.bad(path, "type")
			return
		}
		if len(x) != len(y) {
			d.bad(path, fmt.Sprintf("length %d vs %d", len(x), len(y)))
			return
		}
		for i := range x {
			d.cmp(fmt.Sprintf("%s[%d]", path, i), x[i], y[i])
		}
	case json.Number:
		y, ok := b.(json.Number)
		if !ok {
			d.bad(path, "type")
			return
		}
		fa, _ := x.Float64()
		fb, _ := y.Float64()
		d.nums++
		if e := math.Abs(fa - fb); e > d.worst {
			d.worst, d.worstPath = e, path
		}
		if math.Abs(fa-fb) > d.tol {
			d.bad(path, fmt.Sprintf("%s vs %s", x, y))
		}
	default:
		if fmt.Sprint(a) != fmt.Sprint(b) {
			d.bad(path, fmt.Sprintf("%v vs %v", a, b))
		}
	}
}

func readJSONNum(path string) (any, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.UseNumber()
	var v any
	return v, dec.Decode(&v)
}

// Stage 9 against the Python build (data/worldref): every output file compared value by value. The metro left that
// build on purpose with the real-size tunnels (wider cell, higher crown, shallow stations set deeper), so this runs
// only on request (METRO_PYREF=1), for work on the parts that did not change.
func TestMetroAgainstPython(t *testing.T) {
	if os.Getenv("METRO_PYREF") == "" {
		t.Skip("the metro differs from the Python build by design since the real-size tunnels; METRO_PYREF=1 to compare anyway")
	}
	ref := "../../data/worldref"
	if _, err := os.Stat(filepath.Join(ref, "build", "metro.json")); err != nil {
		t.Skip("no reference:", err)
	}
	var R Roads
	must(ReadJSON(filepath.Join(ref, "json", "roads.json.gz"), &R))
	w, err := NewWorld("../..")
	must(err)
	w.Build = filepath.Join(ref, "build")
	m, err := LoadMap("../..")
	must(err)
	t0 := time.Now()
	log := func(a ...any) { fmt.Printf("[%6.1fs] %s\n", time.Since(t0).Seconds(), fmt.Sprint(a...)) }
	o, err := Metro(MetroIn{Root: "../..", Map: m, Roads: &R, TilesDir: filepath.Join(ref, "public_world", "tiles"), Ground: w.Ground, Log: log})
	if err != nil {
		t.Fatal(err)
	}
	dt := time.Since(t0)
	out := t.TempDir()
	must(o.Write(out, filepath.Join(out, "install")))
	t.Logf("stage 9 in %.2fs (files written in %.2fs)", dt.Seconds(), time.Since(t0).Seconds()-dt.Seconds())

	fail := false
	check := func(name string, tol float64) *jsonDiff {
		a, err := readJSONNum(filepath.Join(out, name))
		must(err)
		b, err := readJSONNum(filepath.Join(ref, "build", name))
		must(err)
		d := &jsonDiff{tol: tol}
		d.cmp(name, a, b)
		same := ""
		ga, _ := os.ReadFile(filepath.Join(out, name))
		gb, _ := os.ReadFile(filepath.Join(ref, "build", name))
		if bytes.Equal(ga, gb) {
			same = ", byte for byte the same"
		}
		t.Logf("%s: %d numbers, %d differ by more than %g (worst %.4g at %s)%s", name, d.nums, d.n, tol, d.worst, d.worstPath, same)
		for _, f := range d.first {
			t.Log("   ", f)
		}
		if d.n > 0 {
			fail = true
		}
		return d
	}
	tol := 0.011
	if os.Getenv("METRO_TOL") != "" {
		fmt.Sscan(os.Getenv("METRO_TOL"), &tol)
	}
	check("metro.json", tol)
	check("metro_exclude.json", 0)
	check("metro_openings.json", tol)

	// per-tile records
	ga, _ := filepath.Glob(filepath.Join(out, "metro_tiles", "*.json"))
	gb, _ := filepath.Glob(filepath.Join(ref, "build", "metro_tiles", "*.json"))
	names := map[string]int{}
	for _, f := range ga {
		names[filepath.Base(f)] |= 1
	}
	for _, f := range gb {
		names[filepath.Base(f)] |= 2
	}
	only := []string{}
	d := &jsonDiff{tol: tol}
	identical := 0
	for n, v := range names {
		if v != 3 {
			only = append(only, fmt.Sprint(n, v))
			continue
		}
		a, err := readJSONNum(filepath.Join(out, "metro_tiles", n))
		must(err)
		b, err := readJSONNum(filepath.Join(ref, "build", "metro_tiles", n))
		must(err)
		d.cmp(n, a, b)
		x, _ := os.ReadFile(filepath.Join(out, "metro_tiles", n))
		y, _ := os.ReadFile(filepath.Join(ref, "build", "metro_tiles", n))
		if bytes.Equal(x, y) {
			identical++
		}
	}
	sort.Strings(only)
	t.Logf("metro_tiles: go %d python %d files, only in one: [%s]; %d numbers, %d differ by more than %g (worst %.4g at %s); %d files byte for byte the same",
		len(ga), len(gb), strings.Join(only, " "), d.nums, d.n, tol, d.worst, d.worstPath, identical)
	for _, f := range d.first {
		t.Log("   ", f)
	}
	if len(only) > 0 || d.n > 0 {
		fail = true
	}
	if inst, _ := filepath.Glob(filepath.Join(out, "install", "*.json")); len(inst) != len(ga) {
		t.Errorf("install copy: %d files, %d tiles", len(inst), len(ga))
	}
	if fail {
		t.Fatal("outputs differ from the Python build")
	}
}
