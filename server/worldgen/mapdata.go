package worldgen

import (
	"bufio"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// The compact map data in git (map/data/, tools/world/mapdata.py) with the map patches applied (map/patches/*.json,
// tools/world/patches.py): every stage reads the map through LoadMap.

type LL [2]float64 // longitude, latitude

type AreaRing struct {
	Outer []LL
	Holes [][]LL
}

// ID: an object of the map data ("w123", "r45", "n6": N = 123 ...) or an added one ("x-school-110": X set, N 0).
type Area struct {
	N     int64
	X     string
	Way   bool
	Rings []AreaRing
	Tags  map[string]string
}
type MapLine struct {
	N    int64
	X    string
	Pts  []LL
	Tags map[string]string
}
type Node struct {
	N        int64
	X        string
	Lon, Lat float64
	Tags     map[string]string
}

// Key: the patch key of an object ("w123" / "r123" / "n123" / "x-...").
func (a *Area) Key() string {
	if a.X != "" {
		return a.X
	}
	if a.Way {
		return "w" + strconv.FormatInt(a.N, 10)
	}
	return "r" + strconv.FormatInt(a.N, 10)
}
func (l *MapLine) Key() string {
	if l.X != "" {
		return l.X
	}
	return "w" + strconv.FormatInt(l.N, 10)
}
func (n *Node) Key() string {
	if n.X != "" {
		return n.X
	}
	return "n" + strconv.FormatInt(n.N, 10)
}

// IDValue: the id as the Python lists hold it (an int, or the "x-..." string).
func idValue(n int64, x string) any {
	if x != "" {
		return x
	}
	return n
}
func (a *Area) ID() any    { return idValue(a.N, a.X) }
func (l *MapLine) ID() any { return idValue(l.N, l.X) }
func (n *Node) ID() any    { return idValue(n.N, n.X) }

type Map struct {
	Areas []*Area
	Lines []*MapLine
	Nodes []*Node
	Log   string // the patch summary line
}

const e7 = 10_000_000

func decLL(a []int64) []LL {
	pts := make([]LL, 0, len(a)/2)
	var x, y int64
	for i := 0; i+1 < len(a); i += 2 {
		if i == 0 {
			x, y = a[0], a[1]
		} else {
			x, y = x+a[i], y+a[i+1]
		}
		pts = append(pts, LL{float64(x) / e7, float64(y) / e7})
	}
	return pts
}

// LoadMapRaw: map/data/osm/*.jsonl in the original order of the raw extract.
func LoadMapRaw(root string) (*Map, error) {
	files, _ := filepath.Glob(filepath.Join(root, "map", "data", "osm", "*.jsonl"))
	sort.Strings(files)
	type ent struct {
		n int64
		a *Area
		l *MapLine
		d *Node
	}
	var A, L, N []ent
	for _, f := range files {
		fh, err := os.Open(f)
		if err != nil {
			return nil, err
		}
		sc := bufio.NewScanner(fh)
		sc.Buffer(make([]byte, 1<<20), 1<<28)
		for sc.Scan() {
			var o struct {
				K  string            `json:"k"`
				N  int64             `json:"n"`
				ID string            `json:"id"`
				T  map[string]string `json:"t"`
				G  json.RawMessage   `json:"g"`
			}
			if err := json.Unmarshal(sc.Bytes(), &o); err != nil {
				fh.Close()
				return nil, fmt.Errorf("%s: %v", f, err)
			}
			id, _ := strconv.ParseInt(o.ID[1:], 10, 64)
			switch o.K {
			case "a":
				var g [][2]json.RawMessage
				must(json.Unmarshal(o.G, &g))
				a := &Area{N: id, Way: o.ID[0] == 'w', Tags: o.T}
				for _, r := range g {
					var outer []int64
					var holes [][]int64
					must(json.Unmarshal(r[0], &outer))
					must(json.Unmarshal(r[1], &holes))
					ar := AreaRing{Outer: decLL(outer)}
					for _, h := range holes {
						ar.Holes = append(ar.Holes, decLL(h))
					}
					a.Rings = append(a.Rings, ar)
				}
				A = append(A, ent{n: o.N, a: a})
			case "l":
				var g []int64
				must(json.Unmarshal(o.G, &g))
				L = append(L, ent{n: o.N, l: &MapLine{N: id, Pts: decLL(g), Tags: o.T}})
			default:
				var g []int64
				must(json.Unmarshal(o.G, &g))
				p := decLL(g)[0]
				N = append(N, ent{n: o.N, d: &Node{N: id, Lon: p[0], Lat: p[1], Tags: o.T}})
			}
		}
		fh.Close()
		if err := sc.Err(); err != nil {
			return nil, err
		}
	}
	for _, X := range [][]ent{A, L, N} {
		sort.SliceStable(X, func(i, j int) bool { return X[i].n < X[j].n })
	}
	m := &Map{}
	for _, e := range A {
		m.Areas = append(m.Areas, e.a)
	}
	for _, e := range L {
		m.Lines = append(m.Lines, e.l)
	}
	for _, e := range N {
		m.Nodes = append(m.Nodes, e.d)
	}
	return m, nil
}

// LoadMap: the map the generator builds from (the compact data with the map patches applied).
func LoadMap(root string) (*Map, error) {
	m, err := LoadMapRaw(root)
	if err != nil {
		return nil, err
	}
	P, err := LoadPatches(PatchDir(root))
	if err != nil {
		return nil, err
	}
	return m, ApplyPatches(m, P)
}

// Relief: the SRTM window of map/data (heights in metres, row-major, rows x cols) and its first row / column in the tile.
func Relief(root string) (h []float64, rows, cols, r0, c0 int, err error) {
	var meta struct{ R0, C0, Rows, Cols int }
	b, err := os.ReadFile(filepath.Join(root, "map", "data", "relief.json"))
	if err != nil {
		return
	}
	must(json.Unmarshal(b, &meta))
	f, err := os.Open(filepath.Join(root, "map", "data", "relief.i16.gz"))
	if err != nil {
		return
	}
	defer f.Close()
	z, err := gzip.NewReader(f)
	if err != nil {
		return
	}
	raw, err := io.ReadAll(z)
	if err != nil {
		return
	}
	h = make([]float64, meta.Rows*meta.Cols)
	for i := range h {
		h[i] = float64(int16(uint16(raw[2*i])<<8 | uint16(raw[2*i+1])))
	}
	return h, meta.Rows, meta.Cols, meta.R0, meta.C0, nil
}

// ---------------------------------------------------------------------------------------------------- patches
type Patch struct {
	Op       string             `json:"op"`
	Why      string             `json:"why"`
	OSM      string             `json:"osm,omitempty"`
	ID       string             `json:"id,omitempty"`
	Set      map[string]*string `json:"set,omitempty"`
	Tags     map[string]string  `json:"tags,omitempty"`
	Geometry *GeoJSON           `json:"geometry,omitempty"`
	raw      map[string]json.RawMessage
}
type GeoJSON struct {
	Type        string          `json:"type"`
	Coordinates json.RawMessage `json:"coordinates"`
}

func PatchDir(root string) string {
	if d := os.Getenv("MAP_PATCHES"); d != "" {
		return d
	}
	return filepath.Join(root, "map", "patches")
}

var (
	patchID  = regexp.MustCompile(`^[nwr][1-9][0-9]{0,15}$`)
	patchNew = regexp.MustCompile(`^x-[a-z0-9][a-z0-9-]{2,47}$`)
)

const lonMin, lonMax, latMin, latMax = 69.05, 69.50, 41.15, 41.45

// patchGeom: ("area", ring) / ("line", pts) / ("node", [pt]).
func patchGeom(g *GeoJSON, where, kind string) (string, []LL, error) {
	if g == nil || (g.Type != "Polygon" && g.Type != "LineString" && g.Type != "Point") {
		return "", nil, fmt.Errorf(`%s: "geometry" must be a GeoJSON Polygon, LineString or Point`, where)
	}
	pt := func(p []float64) (LL, error) {
		if len(p) != 2 && len(p) != 3 {
			return LL{}, fmt.Errorf("%s: a coordinate must be [longitude, latitude]", where)
		}
		if !(lonMin <= p[0] && p[0] <= lonMax && latMin <= p[1] && p[1] <= latMax) {
			return LL{}, fmt.Errorf("%s: [%v, %v] is outside Tashkent (GeoJSON is [longitude, latitude], longitude first)", where, p[0], p[1])
		}
		return LL{p[0], p[1]}, nil
	}
	var out []LL
	var k string
	switch g.Type {
	case "Point":
		var c []float64
		if json.Unmarshal(g.Coordinates, &c) != nil {
			return "", nil, fmt.Errorf("%s: a coordinate must be [longitude, latitude]", where)
		}
		p, err := pt(c)
		if err != nil {
			return "", nil, err
		}
		k, out = "node", []LL{p}
	case "LineString":
		var c [][]float64
		if json.Unmarshal(g.Coordinates, &c) != nil || len(c) < 2 {
			return "", nil, fmt.Errorf("%s: a LineString needs at least 2 points", where)
		}
		for _, q := range c {
			p, err := pt(q)
			if err != nil {
				return "", nil, err
			}
			out = append(out, p)
		}
		k = "line"
	default:
		var c [][][]float64
		if json.Unmarshal(g.Coordinates, &c) != nil || len(c) != 1 || len(c[0]) < 4 {
			return "", nil, fmt.Errorf("%s: a Polygon needs one outline (no holes) of at least 3 corners, closed (last point = first)", where)
		}
		for _, q := range c[0] {
			p, err := pt(q)
			if err != nil {
				return "", nil, err
			}
			out = append(out, p)
		}
		if out[0] != out[len(out)-1] {
			return "", nil, fmt.Errorf("%s: the Polygon outline must be closed (its last point equal to its first)", where)
		}
		k = "area"
	}
	if kind != "" && k != kind {
		return "", nil, fmt.Errorf("%s: %s expected for this object, got a %s", where, kind, g.Type)
	}
	return k, out, nil
}

// LoadPatches: every entry, in file then list order, validated as patches.py does.
func LoadPatches(dir string) ([]*Patch, error) {
	files, _ := filepath.Glob(filepath.Join(dir, "*.json"))
	sort.Strings(files)
	var out []*Patch
	seen := map[string]string{}
	for _, f := range files {
		rel := filepath.Base(f)
		b, err := os.ReadFile(f)
		if err != nil {
			return nil, err
		}
		var d struct {
			Patches []json.RawMessage `json:"patches"`
		}
		if err := json.Unmarshal(b, &d); err != nil || d.Patches == nil {
			return nil, fmt.Errorf(`%s: must be an object with a "patches" list`, rel)
		}
		for i, raw := range d.Patches {
			where := fmt.Sprintf("%s entry %d", rel, i+1)
			e := &Patch{}
			if err := json.Unmarshal(raw, &e.raw); err != nil {
				return nil, fmt.Errorf("%s: must be an object", where)
			}
			if err := json.Unmarshal(raw, e); err != nil {
				return nil, fmt.Errorf("%s: %v", where, err)
			}
			allowed := map[string]bool{"op": true, "why": true, "source": true, "by": true}
			switch e.Op {
			case "add":
				allowed["id"], allowed["tags"], allowed["geometry"] = true, true, true
			case "remove", "tags", "reshape":
				allowed["osm"], allowed["set"], allowed["geometry"] = true, true, true
			default:
				return nil, fmt.Errorf(`%s: "op" must be one of remove, tags, reshape, add`, where)
			}
			for k := range e.raw {
				if !allowed[k] {
					return nil, fmt.Errorf(`%s: field %q not allowed for op "%s"`, where, k, e.Op)
				}
			}
			if len(strings.TrimSpace(e.Why)) < 10 {
				return nil, fmt.Errorf(`%s: "why" must explain the change (at least a short sentence)`, where)
			}
			var key string
			if e.Op == "add" {
				key = e.ID
				if !patchNew.MatchString(key) {
					return nil, fmt.Errorf(`%s: "id" must look like "x-school-110"`, where)
				}
				if len(e.Tags) == 0 {
					return nil, fmt.Errorf(`%s: "tags" must map OSM tag names to strings`, where)
				}
				if _, _, err := patchGeom(e.Geometry, where, ""); err != nil {
					return nil, err
				}
			} else {
				key = e.OSM
				if !patchID.MatchString(key) {
					return nil, fmt.Errorf(`%s: "osm" must look like "w123456" (w = way, r = relation, n = node)`, where)
				}
				if e.Op == "tags" && len(e.Set) == 0 {
					return nil, fmt.Errorf(`%s: "set" must map tag names to strings (or null to delete a tag)`, where)
				}
				if e.Op != "tags" && e.Set != nil {
					return nil, fmt.Errorf(`%s: "set" is only for op "tags"`, where)
				}
				if e.Op == "reshape" {
					kind := ""
					if key[0] == 'n' {
						kind = "node"
					}
					if _, _, err := patchGeom(e.Geometry, where, kind); err != nil {
						return nil, err
					}
				} else if e.Geometry != nil {
					return nil, fmt.Errorf(`%s: "geometry" is only for ops "reshape" and "add"`, where)
				}
			}
			if w, ok := seen[key]; ok {
				return nil, fmt.Errorf("%s: %s is already used in %s; keep one entry per object", where, key, w)
			}
			seen[key] = where
			out = append(out, e)
		}
	}
	return out, nil
}

// PatchDigest: a checksum of what the patches change (the world's source hash includes it).
func PatchDigest(P []*Patch) string {
	h := sha256.New()
	for _, e := range P {
		for _, k := range []string{"osm", "id", "op", "set", "tags", "geometry"} {
			if v, ok := e.raw[k]; ok {
				var x any
				must(json.Unmarshal(v, &x))
				b, _ := json.Marshal(x) // maps marshal with sorted keys
				fmt.Fprintf(h, "%s=%s;", k, b)
			}
		}
		h.Write([]byte{'\n'})
	}
	return hex.EncodeToString(h.Sum(nil))
}

func copyTags(t map[string]string) map[string]string {
	c := make(map[string]string, len(t))
	for k, v := range t {
		c[k] = v
	}
	return c
}

// ApplyPatches: removed objects dropped, tags / geometry changed, added objects at the end in patch order.
func ApplyPatches(m *Map, entries []*Patch) error {
	if len(entries) == 0 {
		return nil
	}
	P := map[string]*Patch{}
	for _, e := range entries {
		if e.OSM != "" {
			P[e.OSM] = e
		}
	}
	hit := map[string]bool{}
	nop := map[string]int{}
	fix := func(key string, t map[string]string) (map[string]string, string, []LL, bool, error) {
		e := P[key]
		if e == nil {
			return t, "", nil, true, nil
		}
		hit[key] = true
		nop[e.Op]++
		switch e.Op {
		case "remove":
			return nil, "", nil, false, nil
		case "reshape":
			k, g, err := patchGeom(e.Geometry, key, "")
			return t, k, g, true, err
		}
		t = copyTags(t)
		for k, v := range e.Set {
			if v == nil {
				delete(t, k)
			} else {
				t[k] = *v
			}
		}
		return t, "", nil, true, nil
	}
	var A []*Area
	for _, a := range m.Areas {
		t, k, g, keep, err := fix(a.Key(), a.Tags)
		if err != nil {
			return err
		}
		if !keep {
			continue
		}
		c := *a
		c.Tags = t
		if g != nil {
			if k != "area" {
				return fmt.Errorf("%s: it is an area; reshape it with a Polygon", a.Key())
			}
			c.Rings = []AreaRing{{Outer: g}}
		}
		A = append(A, &c)
	}
	var L []*MapLine
	for _, l := range m.Lines {
		t, k, g, keep, err := fix(l.Key(), l.Tags)
		if err != nil {
			return err
		}
		if !keep {
			continue
		}
		c := *l
		c.Tags = t
		if g != nil {
			if k != "line" {
				return fmt.Errorf("%s: it is a line; reshape it with a LineString", l.Key())
			}
			c.Pts = g
		}
		L = append(L, &c)
	}
	var N []*Node
	for _, n := range m.Nodes {
		t, _, g, keep, err := fix(n.Key(), n.Tags)
		if err != nil {
			return err
		}
		if !keep {
			continue
		}
		c := *n
		c.Tags = t
		if g != nil {
			c.Lon, c.Lat = g[0][0], g[0][1]
		}
		N = append(N, &c)
	}
	added := 0
	for _, e := range entries {
		if e.Op != "add" {
			continue
		}
		k, g, err := patchGeom(e.Geometry, e.ID, "")
		if err != nil {
			return err
		}
		t := copyTags(e.Tags)
		switch k {
		case "area":
			A = append(A, &Area{X: e.ID, Way: true, Rings: []AreaRing{{Outer: g}}, Tags: t})
		case "line":
			L = append(L, &MapLine{X: e.ID, Pts: g, Tags: t})
		default:
			N = append(N, &Node{X: e.ID, Lon: g[0][0], Lat: g[0][1], Tags: t})
		}
		added++
	}
	var miss []string
	for k := range P {
		if !hit[k] {
			miss = append(miss, k)
		}
	}
	sort.Strings(miss)
	m.Log = fmt.Sprintf("map patches: %d (%d remove, %d tags, %d reshape, %d added)", len(entries), nop["remove"], nop["tags"], nop["reshape"], added)
	if len(miss) > 0 {
		m.Log += "; not in the map data: " + strings.Join(miss, " ")
	}
	m.Areas, m.Lines, m.Nodes = A, L, N
	return nil
}

var _ = math.Abs
