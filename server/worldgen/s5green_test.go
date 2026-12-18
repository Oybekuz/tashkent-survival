package worldgen

import (
	"bytes"
	"compress/gzip"
	"io"
	"math"
	"os"
	"runtime/pprof"
	"testing"
	"time"
)

// Stage 5 against the Python build: tiles, trees, street furniture and paved pieces per tile, ground cover areas.
// Only on request (PYREF=1), for work on the parts that did not change.
func TestGreenAgainstPython(t *testing.T) {
	if os.Getenv("PYREF") == "" {
		t.Skip("trees differ from the Python build by design since parks mapped tree by tree get no generated trees; PYREF=1 to compare anyway")
	}
	in := s58Load(t)
	ref := s58RefTiles(t, "s5_street_tiles")
	if f := os.Getenv("S58_PROF"); f != "" {
		pf, _ := os.Create(f)
		pprof.StartCPUProfile(pf)
		defer pprof.StopCPUProfile()
	}
	t0 := time.Now()
	o := in.W.Green(&GreenIn{Map: in.M, C: in.C, Roads: in.R, Plots: in.Plots, Water: in.Wt, Log: func(a ...any) { t.Log(a...) }})
	t.Logf("stage 5 in %.1fs", time.Since(t0).Seconds())

	// written and read back as the consumers read it
	dir := t.TempDir()
	w2 := *in.W
	w2.Build = dir
	must(w2.WriteGreen(o))
	got, err := ReadStageTilesJSON(dir + "/s5_street_tiles.json.gz")
	must(err)
	t.Logf("tiles: go %d python %d", len(got.Tiles), len(ref.Tiles))
	sameOrder := len(got.Tiles) == len(ref.Tiles)
	for i := range got.Tiles {
		if !sameOrder || got.Tiles[i] != ref.Tiles[i] {
			sameOrder = false
			break
		}
	}
	t.Logf("tile order identical: %v", sameOrder)
	for _, k := range []struct {
		key string
		n   int
	}{{"t", 4}, {"f", 4}} {
		eq, ng, nr, cat := s58FlatCompare(got, ref, k.key, k.n)
		t.Logf("%s: go %d python %d, identical %d (%.2f %% of python)", k.key, ng, nr, eq, 100*float64(eq)/math.Max(1, float64(nr)))
		for _, c := range s58SortedKeys(cat) {
			t.Logf("   %s type %d: go %d python %d", k.key, c, cat[c][0], cat[c][1])
		}
		if math.Abs(float64(ng-nr)) > 0.01*float64(nr) {
			t.Errorf("%s count off", k.key)
		}
	}
	{
		// the tiles both have, in the same order?
		inG, inR := map[[2]int]bool{}, map[[2]int]bool{}
		for _, k := range got.Tiles {
			inG[k] = true
		}
		for _, k := range ref.Tiles {
			inR[k] = true
		}
		var a, b [][2]int
		for _, k := range got.Tiles {
			if inR[k] {
				a = append(a, k)
			}
		}
		for _, k := range ref.Tiles {
			if inG[k] {
				b = append(b, k)
			}
		}
		same := len(a) == len(b)
		for i := range a {
			same = same && a[i] == b[i]
		}
		t.Logf("tiles in both: %d, in the same order: %v", len(a), same)
	}
	// trees that differ: canal-bank trees follow the outline of the canal grown by 4.5 m from a start point GEOS picks
	// (Clipper's outline starts elsewhere), and the thinning then differs round them; count the differing trees near a canal
	{
		var canal MPoly
		for _, wb := range in.Wt.Water {
			if wb.Kind == "flow" && clsNum(wb.Cls, 0) >= 2 {
				canal = append(canal, wb.Poly()...)
			}
		}
		bx := make([]Box, len(canal))
		for i, p := range canal {
			bx[i] = p.Box()
		}
		tr := NewSTRTree(bx)
		near := func(p Pt) bool {
			return len(tr.QueryFn(Box{p.X - 30, p.Y - 30, p.X + 30, p.Y + 30}, func(i int) bool { return canal[i].DistPt(p) < 30 })) > 0
		}
		var cNear, cFar [2]int
		done := map[[2]int]bool{}
		for _, tk := range append(append([][2]int{}, got.Tiles...), ref.Tiles...) {
			if done[tk] {
				continue
			}
			done[tk] = true
			var a, b []int
			if d := got.Recs[tk]; d != nil && d.Vals["t"] != nil {
				a = s58Ints(d.Vals["t"])
			}
			if d := ref.Recs[tk]; d != nil && d.Vals["t"] != nil {
				b = s58Ints(d.Vals["t"])
			}
			for side, pair := range [][2][]int{{a, b}, {b, a}} {
				seen := map[[4]int]int{}
				for i := 0; i+4 <= len(pair[1]); i += 4 {
					seen[[4]int(pair[1][i:i+4])]++
				}
				for i := 0; i+4 <= len(pair[0]); i += 4 {
					r := [4]int(pair[0][i : i+4])
					if seen[r] > 0 {
						seen[r]--
						continue
					}
					if near(Pt{float64(tk[0])*T + float64(r[1])/10, float64(tk[1])*T + float64(r[2])/10}) {
						cNear[side]++
					} else {
						cFar[side]++
					}
				}
			}
		}
		t.Logf("trees only in go / only in python: within 30 m of a canal %d / %d, elsewhere %d / %d", cNear[0], cNear[1], cFar[0], cFar[1])
		if cFar[0]+cFar[1] > 20 {
			t.Errorf("trees away from the canals differ")
		}
	}
	for _, key := range []string{"pa", "pp"} {
		var ag, ar float64
		var ng, nr, off, ident int
		for _, tk := range append(append([][2]int{}, got.Tiles...), ref.Tiles...) {
			_ = tk
		}
		seen := map[[2]int]bool{}
		for _, tk := range append(append([][2]int{}, got.Tiles...), ref.Tiles...) {
			if seen[tk] {
				continue
			}
			seen[tk] = true
			var a, b float64
			var na, nb int
			if d := got.Recs[tk]; d != nil && d.Vals[key] != nil {
				a, na = s58PolyArea(d.Vals[key])
			}
			if d := ref.Recs[tk]; d != nil && d.Vals[key] != nil {
				b, nb = s58PolyArea(d.Vals[key])
			}
			ag, ar, ng, nr = ag+a, ar+b, ng+na, nr+nb
			if na > 0 && nb > 0 { // records equal up to where their rings start
				ga, _ := recordSet(got.Recs[tk].Vals[key])
				ra, _ := recordSet(ref.Recs[tk].Vals[key])
				seen := map[string]int{}
				for _, x := range ra {
					seen[x]++
				}
				for _, x := range ga {
					if seen[x] > 0 {
						seen[x]--
						ident++
					}
				}
			}
			if math.Abs(a-b) > math.Max(2, 0.02*b) {
				off++
			}
		}
		t.Logf("%s: pieces go %d python %d (identical up to the ring start %d), area go %.0f python %.0f (%.3f %%), tiles off by > 2 %%: %d",
			key, ng, nr, ident, ag, ar, 100*(ag-ar)/math.Max(1, ar), off)
		if math.Abs(ag-ar) > 0.01*ar {
			t.Errorf("%s area off", key)
		}
	}
	// ground cover
	ra, err := ReadAreasJSON(s58Ref + "/json/areas.json.gz")
	must(err)
	ga, err := ReadAreasJSON(dir + "/areas.json.gz")
	must(err)
	sum := func(l []CoverArea) (map[int]int, map[int]float64) {
		n, a := map[int]int{}, map[int]float64{}
		for _, c := range l {
			n[c.C]++
			a[c.C] += c.G.Area()
		}
		return n, a
	}
	gn, gA := sum(ga)
	rn, rA := sum(ra)
	same := 0
	for i := range ga {
		if i < len(ra) && ga[i].C == ra[i].C && math.Abs(ga[i].G.Area()-ra[i].G.Area()) < 1e-6*math.Max(1, ra[i].G.Area()) {
			same++
		}
	}
	t.Logf("areas: go %d python %d, same class and area in the same place %d", len(ga), len(ra), same)
	for _, c := range s58SortedKeys(rn) {
		t.Logf("   class %d: go %d %.0f m2, python %d %.0f m2", c, gn[c], gA[c], rn[c], rA[c])
	}
	if len(ga) != len(ra) || same < len(ra)*999/1000 {
		t.Errorf("areas differ")
	}
	// the file against the Python dump, byte for byte
	if os.Getenv("S58_BYTES") != "" {
		a, b := s58Gunzip(dir+"/s5_street_tiles.json.gz"), s58Gunzip(s58Ref+"/json/s5_street_tiles.json.gz")
		t.Logf("s5_street_tiles.json identical: %v (%d / %d bytes)", bytes.Equal(a, b), len(a), len(b))
	}
}

func s58Gunzip(p string) []byte {
	f, err := os.Open(p)
	must(err)
	defer f.Close()
	z, err := gzip.NewReader(f)
	must(err)
	b, err := io.ReadAll(z)
	must(err)
	return b
}
