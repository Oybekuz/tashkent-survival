package worldgen

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"sort"
	"strings"
	"testing"
)

// s11SameRing: the same vertices in the same direction (any start), each within tol.
func s11SameRing(a, b Ring, tol float64) bool {
	if len(a) != len(b) {
		return false
	}
	if len(a) == 0 {
		return true
	}
	for s := range b {
		ok := true
		for i := range a {
			q := b[(s+i)%len(b)]
			if math.Abs(a[i].X-q.X) > tol || math.Abs(a[i].Y-q.Y) > tol {
				ok = false
				break
			}
		}
		if ok {
			return true
		}
	}
	return false
}

// s11SamePoly / s11SameMPoly: rings (holes and polygons in any order) the same within tol.
func s11SamePoly(a, b Poly, tol float64) bool {
	if len(a) != len(b) || !s11SameRing(a[0], b[0], tol) {
		return false
	}
	used := make([]bool, len(b))
	for _, h := range a[1:] {
		f := false
		for j := 1; j < len(b); j++ {
			if !used[j] && s11SameRing(h, b[j], tol) {
				used[j], f = true, true
				break
			}
		}
		if !f {
			return false
		}
	}
	return true
}
func s11SameMPoly(a, b MPoly, tol float64) bool {
	if len(a) != len(b) {
		return false
	}
	used := make([]bool, len(b))
	for _, p := range a {
		f := false
		for j := range b {
			if !used[j] && s11SamePoly(p, b[j], tol) {
				used[j], f = true, true
				break
			}
		}
		if !f {
			return false
		}
	}
	return true
}

// s11Canon: a polygon's rings as text, each ring started at its smallest vertex (direction kept), holes sorted, rounded.
func s11Canon(p Poly, nd float64) string {
	var rs []string
	for k, r := range p {
		if len(r) == 0 {
			continue
		}
		best := 0
		for i, q := range r {
			if q.X < r[best].X || (q.X == r[best].X && q.Y < r[best].Y) {
				best = i
			}
		}
		var b strings.Builder
		for i := range r {
			q := r[(best+i)%len(r)]
			fmt.Fprintf(&b, "%.*f,%.*f;", int(nd), q.X, int(nd), q.Y)
		}
		if k == 0 {
			rs = append(rs, "S"+b.String())
		} else {
			rs = append(rs, "H"+b.String())
		}
	}
	sort.Strings(rs[min(1, len(rs)):])
	return strings.Join(rs, "|")
}

func s11FixPolys(c [][][][2]float64) MPoly {
	var m MPoly
	for _, pc := range c {
		var p Poly
		for _, rc := range pc {
			r := Ring{}
			for _, q := range rc {
				r = append(r, Pt{q[0], q[1]})
			}
			p = append(p, r)
		}
		m = append(m, p)
	}
	return m
}

// GEOS-like buffers and simplification against shapely (testdata/s11_geos.json, written by testdata/s11_geos.py).
func TestS11GeosLike(t *testing.T) {
	b, err := os.ReadFile("testdata/s11_geos.json")
	if err != nil {
		t.Skip("no fixture")
	}
	var cases []struct {
		K     string           `json:"k"`
		In    json.RawMessage  `json:"in"`
		D     float64          `json:"d"`
		Q     int              `json:"q"`
		Mitre bool             `json:"mitre"`
		Out   [][][][2]float64 `json:"out"`
	}
	must(json.Unmarshal(b, &cases))
	bad := map[string]int{}
	all := map[string]int{}
	areaOff := 0
	for ci, c := range cases {
		want := s11FixPolys(c.Out)
		var got MPoly
		switch c.K {
		case "poly":
			var in [][][][2]float64
			must(json.Unmarshal(c.In, &in))
			got = s11BufPolys(s11FixPolys(in), c.D, c.Q, c.Mitre)
		case "line":
			var in [][][2]float64
			must(json.Unmarshal(c.In, &in))
			var l Line
			for _, q := range in[0] {
				l = append(l, Pt{q[0], q[1]})
			}
			got = s11BufLines([]Line{l}, c.D, c.Q)
		case "tps":
			var in [][][][2]float64
			must(json.Unmarshal(c.In, &in))
			got = MPoly{s11SimplifyPoly(s11FixPolys(in)[0], c.D)}
		}
		all[c.K]++
		if math.Abs(got.Area()-want.Area()) > 1e-3*want.Area()+1e-3 {
			areaOff++
		}
		if c.K != "tps" {
			for i, p := range got {
				q := Poly{geosOrient(p[0], true)}
				for _, h := range p[1:] {
					q = append(q, geosOrient(h, false))
				}
				got[i] = q
			}
		}
		if !s11SameMPoly(got, want, 1e-3) {
			bad[c.K]++
			if bad[c.K] <= 3 {
				t.Logf("case %d %s d=%v q=%d mitre=%v:\n go  %.600v\n geos %.600v", ci, c.K, c.D, c.Q, c.Mitre, got, want)
			}
		}
		if c.K == "tps" && len(got) == 1 && len(want) == 1 && len(got[0]) > 0 && len(want[0]) > 0 && got[0][0][0] != want[0][0][0] {
			bad["tps start"]++
		}
	}
	t.Logf("cases %v; differing vertices %v; areas off %d", all, bad, areaOff)
	if areaOff > 0 || bad["poly"]+bad["line"]+bad["tps"] > len(cases)/50 {
		t.Errorf("too many differences")
	}
}
