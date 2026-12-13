package worldgen

import (
	"fmt"
	"reflect"
	"testing"
)

// The Go extract against pyosmium's on a small file made from map/data (testdata/extract_make.py): the same nodes, lines and
// areas with the same rings point for point.
func TestExtractLikeOsmium(t *testing.T) {
	want, err := readFeaturesJSON("testdata/extract_want.json.gz")
	if err != nil {
		t.Fatal(err)
	}
	got, err := Extract("testdata/extract.osm.pbf", nil)
	if err != nil {
		t.Fatal(err)
	}
	key := func(kind string, n int64, way bool) string { return fmt.Sprintf("%s%v%d", kind, way, n) }
	idx := map[string]any{}
	for _, o := range got.Nodes {
		idx[key("n", o.N, false)] = o
	}
	for _, o := range got.Lines {
		idx[key("l", o.N, false)] = o
	}
	for _, o := range got.Areas {
		idx[key("a", o.N, o.Way)] = o
	}
	bad := 0
	check := func(k string, w any) {
		g, ok := idx[k]
		delete(idx, k)
		if !ok {
			bad++
			if bad < 10 {
				t.Errorf("missing %s", k)
			}
			return
		}
		if !reflect.DeepEqual(g, w) {
			bad++
			if bad < 10 {
				t.Errorf("%s differs:\n got  %+v\n want %+v", k, g, w)
			}
		}
	}
	for _, o := range want.Nodes {
		check(key("n", o.N, false), o)
	}
	for _, o := range want.Lines {
		check(key("l", o.N, false), o)
	}
	for _, F := range []*Features{got, want} {
		for _, a := range F.Areas {
			for i := range a.Rings {
				if len(a.Rings[i].Holes) == 0 {
					a.Rings[i].Holes = nil
				}
			}
		}
	}
	for _, o := range want.Areas {
		check(key("a", o.N, o.Way), o)
	}
	for k := range idx {
		bad++
		if bad < 20 {
			t.Errorf("extra %s", k)
		}
	}
	t.Logf("nodes %d lines %d areas %d; %d differences", len(want.Nodes), len(want.Lines), len(want.Areas), bad)
}
