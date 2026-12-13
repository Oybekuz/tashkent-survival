package worldgen

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"testing"
	"time"
)

// s11Recs: an `ap` value as records {b index: [terrace polygons, car park polygons]} of tile-local dm rings.
func s11Recs(b []byte) map[int][2]MPoly {
	var raw [][]json.RawMessage
	must(json.Unmarshal(b, &raw))
	out := map[int][2]MPoly{}
	for _, r := range raw {
		var bi int
		must(json.Unmarshal(r[0], &bi))
		var v [2]MPoly
		for s := 0; s < 2; s++ {
			var ps [][][]float64
			must(json.Unmarshal(r[1+s], &ps))
			for _, pc := range ps {
				var p Poly
				for _, rc := range pc {
					var ring Ring
					for i := 0; i+1 < len(rc); i += 2 {
						ring = append(ring, Pt{rc[i], rc[i+1]})
					}
					p = append(p, ring)
				}
				v[s] = append(v[s], p)
			}
		}
		out[bi] = v
	}
	return out
}

func s11Area(m MPoly) float64 {
	a := 0.0
	for _, p := range m {
		a += s11PolyArea(p)
	}
	return a
}

// s11RecOrdered: the two records' polygons and rings in the same order, rings from the same start.
func s11RecOrdered(a, b [2]MPoly) bool {
	for s := 0; s < 2; s++ {
		if len(a[s]) != len(b[s]) {
			return false
		}
		for i := range a[s] {
			if len(a[s][i]) != len(b[s][i]) {
				return false
			}
			for k := range a[s][i] {
				x, y := a[s][i][k], b[s][i][k]
				if len(x) != len(y) {
					return false
				}
				for j := range x {
					if x[j] != y[j] {
						return false
					}
				}
			}
		}
	}
	return true
}

// The aprons against the Python build: the `ap` key of every tile of data/worldref/public_world, and the tile files they
// are written to.
func TestApronsAgainstPython(t *testing.T) {
	dir := filepath.Join(refDir, "public_world")
	mb, err := os.ReadFile(filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Skip("no reference")
	}
	var meta struct {
		Kinds []string `json:"kinds"`
	}
	must(json.Unmarshal(mb, &meta))
	t0 := time.Now()
	tiles, err := ReadTileDocs(dir)
	must(err)
	ref := map[[2]int][]byte{}
	for k, d := range tiles {
		if v, ok := d.Vals["ap"]; ok {
			ref[k] = v
		}
	}
	ApplyAprons(tiles, nil) // the pack's tiles have no `ap`
	t.Logf("%d tiles read in %.1fs, %d with aprons", len(tiles), time.Since(t0).Seconds(), len(ref))
	t1 := time.Now()
	o := Aprons(&ApronIn{Tiles: tiles, Kinds: meta.Kinds, Log: func(a ...any) { t.Log(a...) }})
	t.Logf("stage %.1fs", time.Since(t1).Seconds())
	changed := ApplyAprons(tiles, o.AP)
	sameFiles := 0
	for _, k := range changed {
		want, err := os.ReadFile(filepath.Join(dir, "tiles", fmt.Sprintf("%d_%d.json", k[0], k[1])))
		must(err)
		if bytes.Equal(tiles[k].JSON(), want) {
			sameFiles++
		}
	}
	t.Logf("tiles written %d (python %d), byte-identical %d", len(changed), len(ref), sameFiles)

	var keys [][2]int
	for k := range ref {
		keys = append(keys, k)
	}
	for k := range o.AP {
		if ref[k] == nil {
			keys = append(keys, k)
		}
	}
	sort.Slice(keys, func(i, j int) bool {
		return keys[i][0] < keys[j][0] || (keys[i][0] == keys[j][0] && keys[i][1] < keys[j][1])
	})
	tileSame, recPy, recGo, recBoth, recSame, recExact, recGeo := 0, 0, 0, 0, 0, 0, 0
	polyPy, polySame, startSame, ringPy, ringSame := 0, 0, 0, 0, 0
	var aPy, aGo, aDiff float64
	var worst []string
	for _, k := range keys {
		g, r := o.AP[k], ref[k]
		if bytes.Equal(g, r) {
			tileSame++
		}
		var G, R map[int][2]MPoly
		if g != nil {
			G = s11Recs(g)
		}
		if r != nil {
			R = s11Recs(r)
		}
		recPy += len(R)
		recGo += len(G)
		for bi, rv := range R {
			gv, ok := G[bi]
			if !ok {
				aPy += s11Area(rv[0]) + s11Area(rv[1])
				worst = append(worst, fmt.Sprintf("%v b%d only in python", k, bi))
				continue
			}
			recBoth++
			same, geo := true, true
			for s := 0; s < 2; s++ {
				ap, ag := s11Area(rv[s])/100, s11Area(gv[s])/100
				aPy += ap
				aGo += ag
				aDiff += math.Abs(ap - ag)
				if math.Abs(ap-ag) > 0.01*ap+1 {
					geo = false
					worst = append(worst, fmt.Sprintf("%v b%d side %d: python %.1f m2 go %.1f m2", k, bi, s, ap, ag))
				}
				if !s11SameMPoly(gv[s], rv[s], 0) {
					same = false
				}
				var gr []Ring
				for _, gp := range gv[s] {
					gr = append(gr, gp...)
				}
				for _, rp := range rv[s] {
					for _, rr := range rp {
						ringPy++
						for _, h := range gr {
							if s11SameRing(h, rr, 0) {
								ringSame++
								break
							}
						}
					}
				}
				used := map[int]bool{}
				for _, rp := range rv[s] {
					polyPy++
					for j, gp := range gv[s] {
						if !used[j] && s11SamePoly(gp, rp, 0) {
							used[j] = true
							polySame++
							if gp[0][0] == rp[0][0] {
								startSame++
							}
							break
						}
					}
				}
			}
			if same {
				recSame++
				if s11RecOrdered(gv, rv) {
					recExact++
				}
			}
			if geo {
				recGeo++
			}
		}
		for bi, gv := range G {
			if _, ok := R[bi]; !ok {
				aGo += s11Area(gv[0]) + s11Area(gv[1])
				worst = append(worst, fmt.Sprintf("%v b%d only in go", k, bi))
			}
		}
	}
	t.Logf("tiles with aprons: python %d, go %d; `ap` byte-identical %d", len(ref), len(o.AP), tileSame)
	t.Logf("records (buildings): python %d, go %d, in both %d; byte-identical %d; the same polygons (any order, ring start) %d; "+
		"areas within 1%% %d", recPy, recGo, recBoth, recExact, recSame, recGeo)
	t.Logf("polygons: python %d, identical in go (any ring start) %d, of them from the same start %d; rings identical %d of %d",
		polyPy, polySame, startSame, ringSame, ringPy)
	t.Logf("area python %.0f m2, go %.0f m2, sum of |differences| per record and side %.0f m2 (%.3f%%)", aPy, aGo, aDiff, 100*aDiff/aPy)
	sort.Strings(worst)
	for i, w := range worst {
		if i >= 15 {
			break
		}
		t.Log("  ", w)
	}
	if recBoth < recPy || recGo != recPy || recGeo < recPy*99/100 || polySame < polyPy*9/10 || aDiff > 0.002*aPy {
		t.Errorf("too many differences")
	}
}
