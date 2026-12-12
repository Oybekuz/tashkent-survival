package worldgen

import (
	"bytes"
	"compress/gzip"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// MapKeys: the only OSM tag keys the generator reads; everything else is left out of map/data. A stage that starts reading
// another key needs it added here and map/data written again (tools/tests/mapkeys_test.mjs fails when a stage reads a key
// not listed).
var MapKeys = sortedFields(`aeroway amenity area brand brand:en bridge building building:levels cuisine fuel:cng fuel:lpg healthcare height
	highway landuse lanes layer leisure lit military name name:en name:ru name:uz natural office oneway operator place
	railway ref service shop sidewalk station subway surface tourism tunnel water waterway width`)

func sortedFields(s string) []string {
	f := strings.Fields(s)
	sort.Strings(f)
	return f
}

const mapCell = 2000.0 // game metres per map data file (cells of the map, by an object's first point)

// Features: the raw extract (tools/extract output): every area, line and point of interest of the region, in file order.
type Features struct {
	Areas []*Area
	Lines []*MapLine
	Nodes []*Node
}

func q7(v float64) int64 { return int64(math.RoundToEven(v * 1e7)) }

// encLL: [(lon, lat), ...] -> [lon7, lat7, dlon, dlat, ...] (first point absolute, then differences).
func encLL(pts []LL) []int64 {
	out := make([]int64, 0, 2*len(pts))
	var px, py int64
	for i, p := range pts {
		x, y := q7(p[0]), q7(p[1])
		if i == 0 {
			out = append(out, x, y)
		} else {
			out = append(out, x-px, y-py)
		}
		px, py = x, y
	}
	return out
}

func writeInts(b *bytes.Buffer, a []int64) {
	b.WriteByte('[')
	for i, v := range a {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(strconv.FormatInt(v, 10))
	}
	b.WriteByte(']')
}

// WriteMapData writes map/data/osm/*.jsonl (the kept objects, by 2 km cell) and the relief window (relief.i16.gz,
// relief.json) from the raw extract and the SRTM tile tools/dem/N41E069.hgt. map/data/districts.json (drawn by hand) is kept.
func (w *World) WriteMapData(F *Features) error {
	// keep what lies on the relief grid (the whole area the generator ever looks at) plus 500 m
	x0, z0 := w.BX0-500, w.BZ0-500
	x1, z1 := w.BX0+float64(w.BNX-1)*BCell+500, w.BZ0+float64(w.BNZ-1)*BCell+500
	// the metro runs past the relief grid: widen the area to its tracks and stations + 500 m (the metro stage reads the
	// buildings and streets around them)
	mx0, mz0, mx1, mz1 := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, l := range F.Lines {
		if l.Tags["railway"] != "subway" {
			continue
		}
		for _, p := range l.Pts {
			q := ProjLL(p)
			if x0-3000 <= q.X && q.X <= x1+3000 && z0-3000 <= q.Y && q.Y <= z1+3000 {
				mx0, mx1 = math.Min(mx0, q.X), math.Max(mx1, q.X)
				mz0, mz1 = math.Min(mz0, q.Y), math.Max(mz1, q.Y)
			}
		}
	}
	if mx0 <= mx1 {
		x0, z0, x1, z1 = math.Min(x0, mx0-500), math.Min(z0, mz0-500), math.Max(x1, mx1+500), math.Max(z1, mz1+500)
	}
	near := func(pts []LL) bool { // the object's bounding box overlaps the area (a long road may cross it between its ends)
		b := PtsBox(ProjAll(pts))
		return b.X0 <= x1 && b.X1 >= x0 && b.Y0 <= z1 && b.Y1 >= z0
	}
	type rec struct {
		kind int // 0 area, 1 node, 2 line: the order within a file ('anl')
		n    int
		line []byte
	}
	cells := map[string][]rec{}
	var cellOrder []string
	put := func(p LL, r rec) {
		q := ProjLL(p)
		k := fmt.Sprintf("%d_%d", int(math.Floor(q.X/mapCell)), int(math.Floor(q.Y/mapCell)))
		if _, ok := cells[k]; !ok {
			cellOrder = append(cellOrder, k)
		}
		cells[k] = append(cells[k], r)
	}
	head := func(b *bytes.Buffer, k string, n int, id string, t map[string]string) bool {
		var keep []string
		for _, key := range MapKeys {
			if _, ok := t[key]; ok {
				keep = append(keep, key)
			}
		}
		if len(keep) == 0 {
			return false
		}
		fmt.Fprintf(b, `{"k":"%s","n":%d,"id":"%s","t":{`, k, n, id)
		for i, key := range keep {
			if i > 0 {
				b.WriteByte(',')
			}
			PyStr(b, key)
			b.WriteByte(':')
			PyStr(b, t[key])
		}
		b.WriteString(`},"g":`)
		return true
	}
	kept := [3]int{}
	for n, a := range F.Areas {
		var b bytes.Buffer
		id := "r"
		if a.Way {
			id = "w"
		}
		if !near(a.Rings[0].Outer) || !head(&b, "a", n, id+strconv.FormatInt(a.N, 10), a.Tags) {
			continue
		}
		kept[0]++
		b.WriteByte('[')
		for i, r := range a.Rings {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteByte('[')
			writeInts(&b, encLL(r.Outer))
			b.WriteString(",[")
			for j, h := range r.Holes {
				if j > 0 {
					b.WriteByte(',')
				}
				writeInts(&b, encLL(h))
			}
			b.WriteString("]]")
		}
		b.WriteString("]}\n")
		put(a.Rings[0].Outer[0], rec{0, n, b.Bytes()})
	}
	for n, l := range F.Lines {
		var b bytes.Buffer
		if !near(l.Pts) || !head(&b, "l", n, "w"+strconv.FormatInt(l.N, 10), l.Tags) {
			continue
		}
		kept[1]++
		writeInts(&b, encLL(l.Pts))
		b.WriteString("}\n")
		put(l.Pts[0], rec{2, n, b.Bytes()})
	}
	for n, o := range F.Nodes {
		var b bytes.Buffer
		p := LL{o.Lon, o.Lat}
		if !near([]LL{p}) || !head(&b, "n", n, "n"+strconv.FormatInt(o.N, 10), o.Tags) {
			continue
		}
		kept[2]++
		writeInts(&b, encLL([]LL{p}))
		b.WriteString("}\n")
		put(p, rec{1, n, b.Bytes()})
	}
	dir := filepath.Join(w.Root, "map", "data")
	if err := os.MkdirAll(filepath.Join(dir, "osm"), 0o755); err != nil {
		return err
	}
	old, _ := filepath.Glob(filepath.Join(dir, "osm", "*.jsonl"))
	for _, f := range old {
		os.Remove(f)
	}
	for _, k := range cellOrder {
		rs := cells[k]
		sort.SliceStable(rs, func(i, j int) bool {
			if rs[i].kind != rs[j].kind {
				return rs[i].kind < rs[j].kind
			}
			return rs[i].n < rs[j].n
		})
		var b bytes.Buffer
		for _, r := range rs {
			b.Write(r.line)
		}
		if err := os.WriteFile(filepath.Join(dir, "osm", k+".jsonl"), b.Bytes(), 0o644); err != nil {
			return err
		}
	}
	// relief: the window of the SRTM tile the relief stage crops
	hgt, err := os.ReadFile(filepath.Join(w.Root, "tools", "dem", "N41E069.hgt"))
	if err != nil {
		return err
	}
	if len(hgt) != 3601*3601*2 {
		return fmt.Errorf("tools/dem/N41E069.hgt: %d bytes, not a 3601 x 3601 SRTM tile", len(hgt))
	}
	lonA, latA := Unproj(w.BX0, w.BZ0+float64(w.BNZ-1)*BCell)
	lonB, latB := Unproj(w.BX0+float64(w.BNX-1)*BCell, w.BZ0)
	r0, r1 := int((42-latB)*3600)-12, int((42-latA)*3600)+12
	c0, c1 := int((lonA-69)*3600)-12, int((lonB-69)*3600)+12
	var win bytes.Buffer
	for r := r0; r < r1; r++ {
		win.Write(hgt[(r*3601+c0)*2 : (r*3601+c1)*2]) // big-endian int16 as in the tile
	}
	var gz bytes.Buffer
	zw, _ := gzip.NewWriterLevel(&gz, gzip.BestCompression)
	zw.Write(win.Bytes())
	zw.Close()
	if err := os.WriteFile(filepath.Join(dir, "relief.i16.gz"), gz.Bytes(), 0o644); err != nil {
		return err
	}
	meta := fmt.Sprintf("{\n \"source\": \"SRTM 1 arc-second tile N41E069 (public domain), rows r0.. and columns c0.. of the 3601 x 3601 tile\",\n"+
		" \"r0\": %d,\n \"c0\": %d,\n \"rows\": %d,\n \"cols\": %d,\n \"dtype\": \"int16 big-endian, metres\"\n}", r0, c0, r1-r0, c1-c0)
	if err := os.WriteFile(filepath.Join(dir, "relief.json"), []byte(meta), 0o644); err != nil {
		return err
	}
	w.Logf("kept areas %d of %d, lines %d of %d, nodes %d of %d; %d cell files", kept[0], len(F.Areas), kept[1], len(F.Lines), kept[2], len(F.Nodes), len(cells))
	return nil
}
