package worldgen

import (
	"encoding/json"
	"math"
	"os"
	"testing"
)

// The geometry kit against shapely (testdata/geom_cases.json from tools/world/geom_fixture.py): areas within 0.5 % (buffers:
// 1 %, the arcs are approximated differently), distances and positions within 1 mm.
func TestGeomAgainstShapely(t *testing.T) {
	b, err := os.ReadFile("testdata/geom_cases.json")
	if err != nil {
		t.Skip("no fixture")
	}
	var cases []struct {
		A, B, L                                   [][2]float64
		P                                         [2]float64
		D, S                                      float64
		Union, Inter, Diff, Buf, Bufneg, Bufmitre float64
		Lbuf, Lbufflat                            float64
		DistAb, DistLp, DistLa, DistPa, Locate    float64 `json:"-"`
		Interp, Cent                              [2]float64
		Mrr, Hull, Simp, Lclip                    float64
		Contains, Intersects                      bool
	}
	must(json.Unmarshal(b, &cases))
	var raw []map[string]any
	must(json.Unmarshal(b, &raw))
	ring := func(c [][2]float64) Ring {
		r := Ring{}
		for _, p := range c[:len(c)-1] {
			r = append(r, Pt{p[0], p[1]})
		}
		return r
	}
	rel := func(name string, k int, got, want, tol float64) {
		if math.Abs(got-want) > tol*math.Max(1, math.Abs(want)) {
			t.Errorf("case %d %s: got %.4f want %.4f", k, name, got, want)
		}
	}
	abs := func(name string, k int, got, want float64) {
		if math.Abs(got-want) > 1e-3 {
			t.Errorf("case %d %s: got %.5f want %.5f", k, name, got, want)
		}
	}
	for k, c := range cases {
		f := func(n string) float64 { return raw[k][n].(float64) }
		A, B := MPoly{Poly{ring(c.A)}}, MPoly{Poly{ring(c.B)}}
		var L Line
		for _, p := range c.L {
			L = append(L, Pt{p[0], p[1]})
		}
		P := Pt{c.P[0], c.P[1]}
		rel("union", k, Union(A, B).Area(), c.Union, 0.005)
		rel("inter", k, Intersection(A, B).Area(), c.Inter, 0.005)
		rel("diff", k, Difference(A, B).Area(), c.Diff, 0.005)
		rel("buffer", k, A.Buffer(c.D, BufferOpt{}).Area(), c.Buf, 0.01)
		rel("buffer -", k, A.Buffer(-c.D/3, BufferOpt{}).Area(), c.Bufneg, 0.01)
		rel("buffer mitre", k, A.Buffer(c.D, BufferOpt{Join: JoinMitre}).Area(), c.Bufmitre, 0.01)
		rel("line buffer", k, L.Buffer(c.D, BufferOpt{}).Area(), c.Lbuf, 0.01)
		rel("line buffer flat", k, L.Buffer(c.D, BufferOpt{Cap: CapFlat}).Area(), c.Lbufflat, 0.01)
		abs("dist a b", k, MPolyDist(A, B), f("dist_ab"))
		abs("dist l p", k, L.DistPt(P), f("dist_lp"))
		abs("dist l a", k, LinePolyDist(L, A[0]), f("dist_la"))
		abs("dist p a", k, A.DistPt(P), f("dist_pa"))
		abs("locate", k, L.Locate(P), f("locate"))
		ip := L.Interpolate(c.S)
		abs("interp x", k, ip.X, c.Interp[0])
		abs("interp y", k, ip.Y, c.Interp[1])
		ce := A.Centroid()
		abs("centroid x", k, ce.X, c.Cent[0])
		abs("centroid y", k, ce.Y, c.Cent[1])
		rel("min rect", k, MinRotatedRect(A[0][0]).Area(), c.Mrr, 1e-6)
		rel("hull", k, ConvexHull(A[0][0]).Area(), c.Hull, 1e-6)
		rel("simplify", k, A.Simplify(2).Area(), c.Simp, 0.25) // GEOS keeps more points on tiny rings (minimum ring size rules)
		if A.Contains(P) != c.Contains {
			t.Errorf("case %d contains", k)
		}
		if PolysIntersect(A[0], B[0]) != c.Intersects {
			t.Errorf("case %d intersects", k)
		}
		ll := 0.0
		for _, s := range ClipLines([]Line{L}, A, true) {
			ll += s.Length()
		}
		abs("line clip", k, ll, c.Lclip)
	}
}

func TestSTRTree(t *testing.T) {
	var boxes []Box
	for i := 0; i < 1000; i++ {
		x, y := float64(i%37)*3, float64(i/37)*3
		boxes = append(boxes, Box{x, y, x + 2, y + 2})
	}
	tr := NewSTRTree(boxes)
	q := Box{10, 10, 20, 20}
	got := tr.Query(q)
	var want []int
	for i, b := range boxes {
		if b.Intersects(q) {
			want = append(want, i)
		}
	}
	if len(got) != len(want) {
		t.Fatalf("query: %d vs %d", len(got), len(want))
	}
	for i := range got {
		if got[i] != want[i] {
			t.Fatalf("query order")
		}
	}
	p := Pt{50.5, 7}
	i, d := tr.NearestPt(p, func(i int) float64 { return boxes[i].Dist(p) }, -1)
	bi, bd := -1, math.Inf(1)
	for k, b := range boxes {
		if e := b.Dist(p); e < bd {
			bi, bd = k, e
		}
	}
	if i != bi || d != bd {
		t.Fatalf("nearest %d %.3f want %d %.3f", i, d, bi, bd)
	}
}
