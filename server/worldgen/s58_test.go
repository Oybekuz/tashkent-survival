package worldgen

import (
	"encoding/json"
	"fmt"
	"sort"
	"testing"
	"time"
)

// Inputs of stages 5 and 8 from the Python build's reference dumps (data/worldref): the map and its buildings (classified
// here, as the Go build does), roads, water, road cuts and the house plots of stage 7.
type s58Inputs struct {
	W     *World
	M     *Map
	C     *Classified
	R     *Roads
	Wt    *Water
	Cuts  *RoadCuts
	Plots *PlotsOut
	Arch  []string
}

const s58Ref = "../../data/worldref"

func s58Load(t *testing.T) *s58Inputs {
	in := &s58Inputs{R: &Roads{}, Wt: &Water{}, Cuts: &RoadCuts{}}
	if err := ReadJSON(s58Ref+"/json/roads.json.gz", in.R); err != nil {
		t.Skip("no reference:", err)
	}
	t0 := time.Now()
	must(ReadJSON(s58Ref+"/json/water.json.gz", in.Wt))
	must(ReadJSON(s58Ref+"/json/roadcuts.json.gz", in.Cuts))
	var ref struct {
		Plots []struct {
			X, Z, Y, Ang, W, D float64
			Arch, Flags        int
			Seed               int64
			Verge              float64
			Poly               *Geom
			Bid                *int
			ID                 string
		}
		Handled Set[int]
		Arch    []string
	}
	must(ReadJSON(s58Ref+"/json/plots.json.gz", &ref))
	in.Plots = &PlotsOut{Handled: map[int]bool{}}
	for _, p := range ref.Plots {
		q := &Plot{X: p.X, Z: p.Z, Y: p.Y, Ang: p.Ang, W: p.W, D: p.D, Arch: p.Arch, Flags: p.Flags, Seed: p.Seed, Verge: p.Verge,
			ID: p.ID, Bid: -1}
		if p.Bid != nil {
			q.Bid = *p.Bid
		}
		if pp := p.Poly.Poly(); len(pp) > 0 {
			q.Poly = pp[0]
		}
		in.Plots.Plots = append(in.Plots.Plots, q)
	}
	for _, i := range ref.Handled.S {
		in.Plots.Handled[i] = true
	}
	in.Arch = ref.Arch
	w, err := NewWorld("../..")
	must(err)
	w.Build = s58Ref + "/build"
	in.W = w
	in.M, err = LoadMap("../..")
	must(err)
	// the Python building list (the Go classification differs for a few buildings, which would shift the plots' indices)
	in.C = s58RefClassified(in.M)
	// the plots name their houses by index into the building list: it must be the Python one
	bad := 0
	for _, p := range in.Plots.Plots {
		if p.Bid < 0 || p.Bid >= len(in.C.B) || "h"+in.C.B[p.Bid].SID != p.ID {
			bad++
		}
	}
	if bad > 0 {
		for _, p := range in.Plots.Plots[:3] {
			t.Log(p.Bid, p.ID, in.C.B[p.Bid].SID, in.C.B[p.Bid].N)
		}
		t.Fatalf("%d plots do not name the same house as in Python (building order differs)", bad)
	}
	t.Logf("inputs loaded in %.1fs (%d buildings, %d plots)", time.Since(t0).Seconds(), len(in.C.B), len(in.Plots.Plots))
	return in
}

// s58RefClassified: the buildings of classify.py (classify.json.gz).
func s58RefClassified(m *Map) *Classified {
	var ref struct {
		B []struct {
			P                               *Geom
			T                               map[string]string
			ID                              int64
			SID                             string `json:"sid"`
			A                               float64
			K, S, L                         int
			N, Tag, Brand, Cuisine, Sub, LM string
			PP                              [][5]json.RawMessage
			TN, CH                          int
		}
	}
	must(ReadJSON(s58Ref+"/json/classify.json.gz", &ref))
	C := &Classified{Map: m}
	for _, r := range ref.B {
		b := &Bldg{P: r.P.Poly(), T: r.T, N: r.ID, A: r.A, SID: r.SID, K: r.K, S: r.S, L: r.L, Name: r.N, Tag: r.Tag,
			Brand: r.Brand, Cuisine: r.Cuisine, Sub: r.Sub, TN: r.TN == 1, CH: r.CH == 1, LM: r.LM}
		for _, q := range r.PP {
			var pp PlacePt
			json.Unmarshal(q[0], &pp.Tag)
			json.Unmarshal(q[1], &pp.Name)
			json.Unmarshal(q[2], &pp.Chain)
			json.Unmarshal(q[3], &pp.X)
			json.Unmarshal(q[4], &pp.Z)
			b.PP = append(b.PP, pp)
		}
		C.B = append(C.B, b)
	}
	return C
}

// s58RefTiles: a stage's reference tile records, each key's list parsed.
func s58RefTiles(t *testing.T, name string) *StageTiles {
	st, err := ReadStageTilesJSON(s58Ref + "/json/" + name + ".json.gz")
	if err != nil || st == nil {
		t.Fatal("no reference tiles", name, err)
	}
	return st
}

func s58Ints(b []byte) []int {
	var v []int
	must(json.Unmarshal(b, &v))
	return v
}

// s58FlatCompare: flat records of n ints (trees, furniture) of all tiles: how many are equal (as a multiset per tile).
func s58FlatCompare(got, ref *StageTiles, key string, n int) (eq, ng, nr int, cat map[int][2]int) {
	cat = map[int][2]int{}
	tiles := map[[2]int]bool{}
	for _, t := range got.Tiles {
		tiles[t] = true
	}
	for _, t := range ref.Tiles {
		tiles[t] = true
	}
	for t := range tiles {
		var a, b []int
		if d := got.Recs[t]; d != nil && d.Vals[key] != nil {
			a = s58Ints(d.Vals[key])
		}
		if d := ref.Recs[t]; d != nil && d.Vals[key] != nil {
			b = s58Ints(d.Vals[key])
		}
		seen := map[string]int{}
		for i := 0; i+n <= len(b); i += n {
			seen[fmt.Sprint(b[i:i+n])]++
			c := cat[b[i]]
			cat[b[i]] = [2]int{c[0], c[1] + 1}
		}
		for i := 0; i+n <= len(a); i += n {
			if s := fmt.Sprint(a[i : i+n]); seen[s] > 0 {
				seen[s]--
				eq++
			}
			c := cat[a[i]]
			cat[a[i]] = [2]int{c[0] + 1, c[1]}
		}
		ng += len(a) / n
		nr += len(b) / n
	}
	return
}

// s58PolyArea: the area (m2) and count of polygon records ([outer, hole, ...] of decimetre rings).
func s58PolyArea(b []byte) (float64, int) {
	var v [][][]int
	must(json.Unmarshal(b, &v))
	s := 0.0
	for _, p := range v {
		for k, r := range p {
			var ring Ring
			for i := 0; i+1 < len(r); i += 2 {
				ring = append(ring, Pt{float64(r[i]), float64(r[i+1])})
			}
			if k == 0 {
				s += ring.Area() / 100
			} else {
				s -= ring.Area() / 100
			}
		}
	}
	return s, len(v)
}

func s58SortedKeys[V any](m map[int]V) []int {
	var ks []int
	for k := range m {
		ks = append(ks, k)
	}
	sort.Ints(ks)
	return ks
}
