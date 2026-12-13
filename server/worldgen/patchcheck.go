package worldgen

import (
	"fmt"
	"io"
	"sort"
	"strings"
)

// CheckPatches validates map/patches and prints what each patch touches; bad counts the entries that do not fit the map
// data (an unknown id, an id already taken, a reshape with the wrong kind of geometry).
func CheckPatches(root string, out io.Writer) (bad int, err error) {
	P, err := LoadPatches(PatchDir(root))
	if err != nil {
		return 0, err
	}
	fmt.Fprintf(out, "%d patch(es) in map/patches/, all valid.\n", len(P))
	if len(P) == 0 {
		return 0, nil
	}
	m, err := LoadMapRaw(root)
	if err != nil {
		return 0, err
	}
	type obj struct {
		kind string
		tags map[string]string
	}
	found := map[string]obj{}
	for _, a := range m.Areas {
		found[a.Key()] = obj{"area", a.Tags}
	}
	for _, l := range m.Lines {
		if _, ok := found[l.Key()]; !ok {
			found[l.Key()] = obj{"line", l.Tags}
		}
	}
	for _, n := range m.Nodes {
		found[n.Key()] = obj{"node", n.Tags}
	}
	gtype := map[string]string{"area": "Polygon", "line": "LineString", "node": "Point"}
	for _, e := range P {
		var o obj
		if e.Op == "add" {
			kind, _, err := patchGeom(e.Geometry, e.ID, "")
			if err != nil {
				return bad, err
			}
			if _, ok := found[e.ID]; ok {
				bad++
				fmt.Fprintf(out, "  %16s  ALREADY USED by an object of the map data\n", e.ID)
				continue
			}
			o = obj{kind, e.Tags}
		} else {
			f, ok := found[e.OSM]
			if !ok {
				bad++
				fmt.Fprintf(out, "  %16s  NOT IN THE MAP DATA (wrong id, outside the city, or nothing the generator uses)\n", e.OSM)
				continue
			}
			if e.Op == "reshape" {
				kind, _, err := patchGeom(e.Geometry, e.OSM, "")
				if err != nil {
					return bad, err
				}
				if kind != f.kind {
					bad++
					an := ""
					if f.kind == "area" {
						an = "n"
					}
					fmt.Fprintf(out, "  %16s  is a%s %s: reshape it with a %s\n", e.OSM, an, f.kind, gtype[f.kind])
					continue
				}
			}
			o = f
		}
		t := o.tags
		name := t["name"]
		if name == "" {
			name = t["name:en"]
		}
		if name == "" {
			name = t["name:uz"]
		}
		var what []string
		for _, k := range []string{"building", "amenity", "shop", "highway", "landuse", "natural", "leisure", "waterway"} {
			if v, ok := t[k]; ok {
				what = append(what, k+"="+v)
			}
		}
		var op string
		switch e.Op {
		case "remove":
			op = "remove"
		case "reshape":
			op = "new " + o.kind + " outline"
		case "add":
			op = "add " + o.kind
		default:
			keys := make([]string, 0, len(e.Set))
			for k := range e.Set {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			var s []string
			for _, k := range keys {
				v := "None"
				if e.Set[k] != nil {
					v = *e.Set[k]
				}
				s = append(s, k+"="+v)
			}
			op = "set " + strings.Join(s, ", ")
		}
		key := e.OSM
		if key == "" {
			key = e.ID
		}
		nm := ""
		if name != "" {
			nm = "“" + name + "”"
		}
		fmt.Fprintf(out, "  %16s  %-32s %s %s\n", key, op, strings.Join(what, ", "), nm)
	}
	return bad, nil
}
