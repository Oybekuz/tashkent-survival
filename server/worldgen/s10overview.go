package worldgen

import (
	"bytes"
	"math"
	"os"
	"strconv"
	"strings"
)

// Overview (tools/world/s10_overview.py): the map screen's data (public/overview.json) from the map data with its patches,
// so the map follows map fixes. Coordinates are whole metres:
//
//	roads    [[cls, [x, z, ...]]]   trunk..tertiary (cls 0-3) simplified to 6 m, and runways (cls 9)
//	rails    [[x, z, ...]]          rail lines that are not service tracks or in tunnels
//	water    [[x, z, ...]]          water areas over 1500 m2, and rivers / canals 6 m or wider (buffered lines)
//	green    [[x, z, ...]]          parks, woods, cemeteries over 9000 m2
//	labels   [[x, z, name, big]]    places (big: suburbs, districts, towns)
//	metro    [[x, z, name]]         subway stations (English names)
//	streets  [[x, z, name, cls]]    one label per named main road over 250 m, at its longest piece's middle
//
// Lines are simplified as shapely's simplify(preserve_topology=False), areas as its topology preserving simplify, river
// buffers as its buffer (s11geos.go).

var (
	s10RoadCls = map[string]int{"motorway": 0, "trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3, "motorway_link": 0,
		"trunk_link": 0, "primary_link": 1, "secondary_link": 2, "tertiary_link": 3}
	s10Roads = map[string]bool{"residential": true, "unclassified": true, "living_street": true, "road": true, "service": true,
		"pedestrian": true, "footway": true, "path": true, "steps": true, "cycleway": true, "track": true}
	s10WaterW = map[string]float64{"river": 24, "canal": 9, "stream": 3.2, "drain": 2.4, "ditch": 1.4}
)

type s10Bound struct {
	r              Ring
	x0, z0, x1, z1 float64
}

func (b *s10Bound) inside(p Pt) bool {
	return b.x0 <= p.X && p.X <= b.x1 && b.z0 <= p.Y && p.Y <= b.z1 && inRing(b.r, p)
}

func s10Name(t map[string]string) string {
	for _, k := range []string{"name", "name:uz", "name:en", "name:ru"} {
		if t[k] != "" {
			return t[k]
		}
	}
	return ""
}
func s10NameEn(t map[string]string) string {
	for _, k := range []string{"name:en", "name", "name:uz", "name:ru"} {
		if t[k] != "" {
			return t[k]
		}
	}
	return ""
}

// s10Num: the number at the start of a tag value (first of a list, decimal comma), 0 when there is none.
func s10Num(s string) float64 {
	s = strings.ReplaceAll(strings.SplitN(s, ";", 2)[0], ",", ".")
	f := strings.Fields(s)
	if len(f) == 0 {
		return 0
	}
	v, err := strconv.ParseFloat(strings.ReplaceAll(f[0], "_", ""), 64)
	if err != nil {
		return 0
	}
	return v
}

// s10Simp: shapely LineString.simplify(tol, preserve_topology=False) (lines of two points stay).
func s10Simp(pts Line, tol float64) Line {
	if len(pts) <= 2 {
		return pts
	}
	keep := make([]bool, len(pts))
	keep[0], keep[len(pts)-1] = true, true
	dpRaw(pts, tol, keep, 0, len(pts)-1)
	var out Line
	for i, k := range keep {
		if k {
			out = append(out, pts[i])
		}
	}
	return out
}

func s10Proj(ll []LL) Line {
	out := make(Line, len(ll))
	for i, p := range ll {
		out[i] = Pt{(p[0] - Lon0) * KX, -(p[1] - Lat0) * KZ}
	}
	return out
}

// s10Len: GEOS line length (segment lengths summed in order).
func s10Len(l Line) float64 {
	s := 0.0
	for i := 1; i < len(l); i++ {
		dx, dy := l[i].X-l[i-1].X, l[i].Y-l[i-1].Y
		s += math.Sqrt(dx*dx + dy*dy)
	}
	return s
}

// s10Along: GEOS interpolate at a length from the start.
func s10Along(l Line, d float64) Pt {
	tot := 0.0
	for i := 1; i < len(l); i++ {
		p0, p1 := l[i-1], l[i]
		dx, dy := p1.X-p0.X, p1.Y-p0.Y
		sl := math.Sqrt(dx*dx + dy*dy)
		if tot+sl > d {
			f := (d - tot) / sl
			if f <= 0 {
				return p0
			}
			if f >= 1 {
				return p1
			}
			return Pt{(p1.X-p0.X)*f + p0.X, (p1.Y-p0.Y)*f + p0.Y}
		}
		tot += sl
	}
	return l[len(l)-1]
}

// s10Buf0: shapely buffer(0) of an invalid polygon, rings as GEOS writes them (shells clockwise, holes counter-clockwise),
// each started at the first input vertex on it.
func s10Buf0(p Poly) MPoly {
	m := s11BufPolys(MPoly{p}, 0, 0, false)
	first := map[Pt]int{}
	n := 0
	for _, r := range p {
		for _, q := range r {
			if _, ok := first[q]; !ok {
				first[q] = n
			}
			n++
		}
	}
	for i, pp := range m {
		for k, r := range pp {
			r = geosOrient(r, k == 0)
			best, bi := n, 0
			for j, q := range r {
				if f, ok := first[q]; ok && f < best {
					best, bi = f, j
				}
			}
			m[i][k] = append(append(Ring{}, r[bi:]...), r[:bi]...)
		}
	}
	return m
}

// s10LineBuf: shapely LineString.buffer(d, quad_segs=2), rings as GEOS's buffer builder writes them: clockwise, from a
// node of the offset curve (its start, or where it crosses itself): GEOS walks the curve's graph from the node with the
// least x (then y), so each ring starts at its least node.
func s10LineBuf(l Line, d float64) MPoly {
	b := &s11Bufr{d: d, quadSegs: 2}
	b.addLine(l)
	if len(b.curves) == 0 {
		return nil
	}
	start := b.curves[0][0][0]
	onCurve := map[Pt]bool{}
	for _, c := range b.curves {
		for _, q := range c[0] {
			onCurve[q] = true
		}
	}
	m := b.result()
	for i, p := range m {
		for k, r := range p {
			r = geosOrient(r, k == 0)
			bi := -1
			for j, q := range r {
				if q != start && onCurve[q] {
					continue
				}
				if bi < 0 || q.X < r[bi].X || (q.X == r[bi].X && q.Y < r[bi].Y) {
					bi = j
				}
			}
			if bi > 0 {
				r = append(append(Ring{}, r[bi:]...), r[:bi]...)
			}
			m[i][k] = r
		}
	}
	return m
}

type s10Road struct {
	cls  int
	pts  Line
	name string
}

// Overview: public/overview.json from the map (LoadMap) and the playable area's outline (data/meta.json boundary).
func Overview(m *Map, boundary []float64, logf func(...any)) []byte {
	var br Ring
	for i := 0; i+1 < len(boundary); i += 2 {
		br = append(br, Pt{boundary[i], boundary[i+1]})
	}
	bb := br.Box()
	B := &s10Bound{br, bb.X0, bb.Y0, bb.X1, bb.Y1}

	var roads []s10Road
	var rails []Line
	var waterLines []MPoly
	for _, ln := range m.Lines {
		t := ln.Tags
		hw := t["highway"]
		if _, isCls := s10RoadCls[hw]; (isCls || s10Roads[hw]) && t["area"] != "yes" {
			P := s10Proj(ln.Pts)
			step := max(1, len(P)/6)
			in := false
			for i := 0; i < len(P) && !in; i += step {
				in = B.inside(P[i])
			}
			if !in && !B.inside(P[len(P)-1]) {
				continue
			}
			if cls, ok := s10RoadCls[hw]; ok {
				roads = append(roads, s10Road{cls, s10Simp(s10Simp(P, 0.3), 6.0), s10Name(t)})
			}
			continue
		}
		if t["aeroway"] == "runway" {
			P := s10Simp(s10Proj(ln.Pts), 0.3)
			if B.inside(P[0]) {
				roads = append(roads, s10Road{9, P, "Runway"})
			}
			continue
		}
		rw, hasRw := t["railway"]
		layer, hasLayer := t["layer"]
		if !hasLayer {
			layer = "0"
		}
		if hasRw && (rw == "rail" || rw == "light_rail" || rw == "tram" || rw == "narrow_gauge" ||
			(rw == "subway" && t["tunnel"] != "yes" && layer != "-1" && layer != "-2" && layer != "-3")) {
			if t["tunnel"] == "yes" {
				continue
			}
			P := s10Simp(s10Proj(ln.Pts), 0.3)
			if !(B.inside(P[0]) || B.inside(P[len(P)-1])) {
				continue
			}
			if _, svc := t["service"]; rw != "tram" && !svc {
				rails = append(rails, s10Simp(P, 6.0))
			}
			continue
		}
		ww := t["waterway"]
		if _, tun := t["tunnel"]; s10WaterW[ww] > 0 && !tun {
			P := s10Proj(ln.Pts)
			if !(B.inside(P[0]) || B.inside(P[len(P)-1])) {
				continue
			}
			w := s10Num(t["width"])
			if w == 0 {
				w = s10WaterW[ww]
			}
			w = math.Min(w, 60)
			if (ww == "river" || ww == "canal") && w >= 6 {
				waterLines = append(waterLines, s10LineBuf(P, w/2))
			}
		}
	}

	var water, green []Poly
	for _, a := range m.Areas {
		t := a.Tags
		if _, ok := t["building"]; ok {
			continue
		}
		k := s10AreaKind(t)
		if k == 0 {
			continue
		}
		for _, rg := range a.Rings {
			P := s10Proj(rg.Outer)
			step := max(1, len(P)/8)
			in := false
			for i := 0; i < len(P) && !in; i += step {
				in = B.inside(P[i])
			}
			if !in {
				continue
			}
			g, ok := s10Polygon(P, rg.Holes)
			if !ok {
				continue
			}
			var gm MPoly
			if s11Valid(g) {
				gm = MPoly{g}
			} else {
				gm = s10Buf0(g)
			}
			gm = s10SimplifyM(gm, 0.5)
			area := 0.0
			for _, p := range gm {
				area += s11PolyArea(p)
			}
			if len(gm) == 0 || area < 6 {
				continue
			}
			for _, gg := range gm {
				if k == 'W' && s11PolyArea(gg) > 1500 {
					water = append(water, s11SimplifyPoly(gg, 5))
				} else if k == 'G' && s11PolyArea(gg) > 9000 {
					green = append(green, s11SimplifyPoly(gg, 8))
				}
			}
		}
	}
	for _, g := range waterLines {
		for _, gg := range g {
			water = append(water, s11SimplifyPoly(gg, 4))
		}
	}

	type label struct {
		x, z int64
		name string
		big  int
	}
	var labels []label
	var metro []label
	for _, n := range m.Nodes {
		p := Pt{(n.Lon - Lon0) * KX, -(n.Lat - Lat0) * KZ}
		if !B.inside(p) {
			continue
		}
		t := n.Tags
		if t["railway"] == "station" && (t["station"] == "subway" || t["subway"] == "yes") {
			metro = append(metro, label{pyRoundInt(p.X), pyRoundInt(p.Y), s10NameEn(t), -1})
		}
		switch pl := t["place"]; pl {
		case "suburb", "neighbourhood", "quarter", "city_district", "village", "town", "hamlet":
			if nm := s10Name(t); nm != "" {
				big := 0
				if pl == "suburb" || pl == "city_district" || pl == "town" {
					big = 1
				}
				labels = append(labels, label{pyRoundInt(p.X), pyRoundInt(p.Y), nm, big})
			}
		}
	}
	for _, a := range m.Areas {
		t := a.Tags
		pl := t["place"]
		if pl != "suburb" && pl != "neighbourhood" && pl != "quarter" && pl != "city_district" {
			continue
		}
		nm := s10Name(t)
		if _, b := t["building"]; nm == "" || b {
			continue
		}
		P := s10Proj(a.Rings[0].Outer)
		cx, cz := 0.0, 0.0
		for _, q := range P {
			cx += q.X
		}
		for _, q := range P {
			cz += q.Y
		}
		cx /= float64(len(P))
		cz /= float64(len(P))
		if B.inside(Pt{cx, cz}) {
			big := 0
			if pl == "suburb" || pl == "city_district" {
				big = 1
			}
			labels = append(labels, label{pyRoundInt(cx), pyRoundInt(cz), nm, big})
		}
	}

	// streets: the longest piece of each named main road
	type street struct {
		L    float64
		x, z int64
		cls  int
	}
	seen := map[string]*street{}
	var names []string
	for _, r := range roads {
		if r.name == "" || r.cls > 2 || len(r.pts) < 2 {
			continue
		}
		L := s10Len(r.pts)
		if s, ok := seen[r.name]; !ok || L > s.L {
			mp := s10Along(r.pts, 0.5*s10Len(r.pts))
			if !ok {
				names = append(names, r.name)
			}
			seen[r.name] = &street{L, pyRoundInt(mp.X), pyRoundInt(mp.Y), r.cls}
		}
	}

	var b bytes.Buffer
	ints := func(l Line) {
		b.WriteByte('[')
		for i, q := range l {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString(strconv.FormatInt(pyRoundInt(q.X), 10))
			b.WriteByte(',')
			b.WriteString(strconv.FormatInt(pyRoundInt(q.Y), 10))
		}
		b.WriteByte(']')
	}
	list := func(key string, n int, f func(i int)) {
		b.WriteString(`"` + key + `":[`)
		for i := 0; i < n; i++ {
			if i > 0 {
				b.WriteByte(',')
			}
			f(i)
		}
		b.WriteByte(']')
	}
	b.WriteByte('{')
	list("roads", len(roads), func(i int) {
		b.WriteString("[" + strconv.Itoa(roads[i].cls) + ",")
		ints(roads[i].pts)
		b.WriteByte(']')
	})
	b.WriteByte(',')
	list("rails", len(rails), func(i int) { ints(rails[i]) })
	b.WriteByte(',')
	var wout, gout []Ring
	for _, p := range water {
		if len(p) > 0 && len(p[0]) > 0 {
			wout = append(wout, p[0])
		}
	}
	for _, p := range green {
		if len(p) > 0 && len(p[0]) > 0 {
			gout = append(gout, p[0])
		}
	}
	list("water", len(wout), func(i int) { ints(Line(wout[i])) })
	b.WriteByte(',')
	list("green", len(gout), func(i int) { ints(Line(gout[i])) })
	b.WriteByte(',')
	lab := func(l label) {
		b.WriteString("[" + strconv.FormatInt(l.x, 10) + "," + strconv.FormatInt(l.z, 10) + ",")
		PyStr(&b, l.name)
		if l.big >= 0 {
			b.WriteString("," + strconv.Itoa(l.big))
		}
		b.WriteByte(']')
	}
	list("labels", len(labels), func(i int) { lab(labels[i]) })
	b.WriteByte(',')
	list("metro", len(metro), func(i int) { lab(metro[i]) })
	b.WriteByte(',')
	var sts []string
	for _, n := range names {
		if seen[n].L > 250 {
			sts = append(sts, n)
		}
	}
	list("streets", len(sts), func(i int) {
		s := seen[sts[i]]
		b.WriteString("[" + strconv.FormatInt(s.x, 10) + "," + strconv.FormatInt(s.z, 10) + ",")
		PyStr(&b, sts[i])
		b.WriteString("," + strconv.Itoa(s.cls) + "]")
	})
	b.WriteByte('}')
	if logf != nil {
		logf("overview", "roads", len(roads), "rails", len(rails), "water", len(wout), "green", len(gout), "labels", len(labels),
			"metro", len(metro), "streets", len(sts), "MB", math.Round(float64(b.Len())/1e4)/100)
	}
	return b.Bytes()
}

func s10AreaKind(t map[string]string) byte {
	lu, le, na, am := t["landuse"], t["leisure"], t["natural"], t["amenity"]
	switch {
	case na == "water" || lu == "reservoir" || lu == "basin" || t["waterway"] == "riverbank" || t["waterway"] == "dock" ||
		le == "swimming_pool" || am == "fountain":
		return 'W'
	case na == "wood" || na == "scrub" || lu == "forest" || lu == "orchard" || lu == "vineyard":
		return 'G'
	case le == "park" || le == "garden" || le == "golf_course" || le == "dog_park" || lu == "grass" || lu == "village_green" ||
		lu == "recreation_ground" || lu == "flowerbed" || lu == "plant_nursery":
		return 'G'
	case lu == "cemetery" || am == "grave_yard":
		return 'G'
	}
	return 0
}

// s10Polygon: shapely Polygon(P, holes) (closed rings given; false where shapely raises: a ring under 4 coordinates).
func s10Polygon(P Line, holes [][]LL) (Poly, bool) {
	ring := func(l Line) (Ring, bool) {
		if len(l) > 0 && l[0] != l[len(l)-1] {
			l = append(l, l[0])
		}
		if len(l) < 4 {
			return nil, false
		}
		return Ring(l[:len(l)-1]), true
	}
	sh, ok := ring(P)
	if !ok {
		return nil, false
	}
	p := Poly{sh}
	for _, h := range holes {
		hr, ok := ring(s10Proj(h))
		if !ok {
			return nil, false
		}
		p = append(p, hr)
	}
	return p, true
}

// s10SimplifyM: topology preserving simplification of a polygon or multipolygon (all rings together).
func s10SimplifyM(m MPoly, tol float64) MPoly {
	var rs []Ring
	for _, p := range m {
		rs = append(rs, p...)
	}
	out := s11SimplifyRings(rs, tol)
	res := make(MPoly, len(m))
	i := 0
	for k, p := range m {
		res[k] = Poly(out[i : i+len(p)])
		i += len(p)
	}
	return res
}

// OverviewFile writes the overview of the world at root (its map data with patches, data/meta.json's boundary) to out
// (the build writes public/overview.json).
func OverviewFile(root, out string, logf func(...any)) error {
	w, err := NewWorld(root)
	if err != nil {
		return err
	}
	m, err := LoadMap(root)
	if err != nil {
		return err
	}
	return os.WriteFile(out, Overview(m, w.Boundary, logf), 0o644)
}
