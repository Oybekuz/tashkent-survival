package worldgen

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"runtime"
	"sort"
	"sync"
)

// The raw extract: the features of greater Tashkent pulled out of an OpenStreetMap .osm.pbf file (only for writing
// map/data again; a newer extract is a new world). Nodes with the point-of-interest keys, ways with the line keys, and
// areas (closed ways and multipolygon / boundary relations) with the area keys; areas come as osmium assembles them:
// outer rings counter-clockwise, holes clockwise, every ring starting at its smallest (lon, lat) point.

var (
	extractBox  = [4]float64{69.05, 41.13, 69.50, 41.47} // generous; real clipping happens against the ring road later
	areaKeys    = []string{"building", "landuse", "leisure", "natural", "amenity", "waterway", "water", "place", "tourism", "historic", "man_made", "aeroway", "military", "shop", "railway"}
	lineKeys    = []string{"highway", "railway", "waterway", "barrier", "aeroway", "natural"}
	nodeKeys    = []string{"amenity", "shop", "tourism", "historic", "natural", "railway", "highway", "place", "office", "leisure", "man_made", "healthcare", "emergency", "military"}
	nodeHighway = map[string]bool{"bus_stop": true, "traffic_signals": true, "street_lamp": true}
)

func inBox(lon, lat float64) bool {
	return extractBox[0] < lon && lon < extractBox[2] && extractBox[1] < lat && lat < extractBox[3]
}
func hasAny(t map[string]string, keys []string) bool {
	for _, k := range keys {
		if _, ok := t[k]; ok {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------------------------------------- protobuf reading
type pb struct {
	b   []byte
	err error
}

func (p *pb) varint() uint64 {
	v, n := binary.Uvarint(p.b)
	if n <= 0 {
		p.err = errors.New("pbf: bad varint")
		p.b = nil
		return 0
	}
	p.b = p.b[n:]
	return v
}

// next: the next field number and wire type (ok false at the end).
func (p *pb) next() (int, int, bool) {
	if len(p.b) == 0 || p.err != nil {
		return 0, 0, false
	}
	k := p.varint()
	return int(k >> 3), int(k & 7), p.err == nil
}
func (p *pb) bytes() []byte {
	n := int(p.varint())
	if n > len(p.b) {
		p.err = errors.New("pbf: short field")
		p.b = nil
		return nil
	}
	v := p.b[:n]
	p.b = p.b[n:]
	return v
}
func (p *pb) skip(wt int) {
	switch wt {
	case 0:
		p.varint()
	case 1:
		p.b = p.b[min(8, len(p.b)):]
	case 2:
		p.bytes()
	case 5:
		p.b = p.b[min(4, len(p.b)):]
	default:
		p.err = fmt.Errorf("pbf: wire type %d", wt)
		p.b = nil
	}
}
func zig(v uint64) int64 { return int64(v>>1) ^ -int64(v&1) }

// packed: the values of a packed repeated varint field (signed: zigzag; delta: running sum).
func packed(b []byte, signed, delta bool) []int64 {
	out := make([]int64, 0, len(b))
	p := pb{b: b}
	var acc int64
	for len(p.b) > 0 && p.err == nil {
		v := p.varint()
		x := int64(v)
		if signed {
			x = zig(v)
		}
		if delta {
			acc += x
			x = acc
		}
		out = append(out, x)
	}
	return out
}

// ---------------------------------------------------------------------------------------------- file blocks
type pbfBlock struct {
	strs           [][]byte
	gran           int64
	latOff, lonOff int64
	groups         [][]byte
	kind           string
	err            error
}

// readBlobs: the raw (decompressed) OSMData blocks of the file in order, decompressed in parallel.
func readBlobs(path string, each func(i int, data []byte)) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	type job struct {
		i    int
		blob []byte
	}
	jobs := make(chan job, 64)
	var wg sync.WaitGroup
	var firstErr error
	var mu sync.Mutex
	for k := 0; k < runtime.GOMAXPROCS(0); k++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range jobs {
				data, err := unblob(j.blob)
				if err != nil {
					mu.Lock()
					if firstErr == nil {
						firstErr = err
					}
					mu.Unlock()
					continue
				}
				each(j.i, data)
			}
		}()
	}
	var hdr [4]byte
	i := 0
	for {
		if _, err := io.ReadFull(f, hdr[:]); err == io.EOF {
			break
		} else if err != nil {
			close(jobs)
			wg.Wait()
			return err
		}
		h := make([]byte, binary.BigEndian.Uint32(hdr[:]))
		if _, err := io.ReadFull(f, h); err != nil {
			close(jobs)
			wg.Wait()
			return err
		}
		var typ string
		var size int
		p := pb{b: h}
		for {
			fn, wt, ok := p.next()
			if !ok {
				break
			}
			switch {
			case fn == 1 && wt == 2:
				typ = string(p.bytes())
			case fn == 3 && wt == 0:
				size = int(p.varint())
			default:
				p.skip(wt)
			}
		}
		blob := make([]byte, size)
		if _, err := io.ReadFull(f, blob); err != nil {
			close(jobs)
			wg.Wait()
			return err
		}
		if typ == "OSMData" {
			jobs <- job{i, blob}
			i++
		}
	}
	close(jobs)
	wg.Wait()
	return firstErr
}

func unblob(b []byte) ([]byte, error) {
	p := pb{b: b}
	var raw, z []byte
	for {
		fn, wt, ok := p.next()
		if !ok {
			break
		}
		switch {
		case fn == 1 && wt == 2:
			raw = p.bytes()
		case fn == 3 && wt == 2:
			z = p.bytes()
		default:
			p.skip(wt)
		}
	}
	if raw != nil {
		return raw, nil
	}
	if z == nil {
		return nil, errors.New("pbf: unsupported blob compression")
	}
	r, err := zlib.NewReader(bytes.NewReader(z))
	if err != nil {
		return nil, err
	}
	return io.ReadAll(r)
}

func parseBlock(data []byte) *pbfBlock {
	blk := &pbfBlock{gran: 100}
	p := pb{b: data}
	for {
		fn, wt, ok := p.next()
		if !ok {
			break
		}
		switch {
		case fn == 1 && wt == 2:
			st := pb{b: p.bytes()}
			for {
				f2, w2, ok := st.next()
				if !ok {
					break
				}
				if f2 == 1 && w2 == 2 {
					blk.strs = append(blk.strs, st.bytes())
				} else {
					st.skip(w2)
				}
			}
		case fn == 2 && wt == 2:
			blk.groups = append(blk.groups, p.bytes())
		case fn == 17 && wt == 0:
			blk.gran = int64(p.varint())
		case fn == 19 && wt == 0:
			blk.latOff = int64(p.varint())
		case fn == 20 && wt == 0:
			blk.lonOff = int64(p.varint())
		default:
			p.skip(wt)
		}
	}
	blk.err = p.err
	return blk
}

func (blk *pbfBlock) tags(keys, vals []int64) map[string]string {
	if len(keys) == 0 {
		return nil
	}
	t := make(map[string]string, len(keys))
	for i := range keys {
		if i < len(vals) {
			t[string(blk.strs[keys[i]])] = string(blk.strs[vals[i]])
		}
	}
	return t
}

// coordinate in 1e-7 degrees (as osmium stores a location)
func (blk *pbfBlock) coord(off, v int64) int32 { return int32((off + blk.gran*v) / 100) }

type pbfWay struct {
	id   int64
	refs []int64
	tags map[string]string
}
type pbfMember struct {
	typ  int // 0 node, 1 way, 2 relation
	ref  int64
	role string
}
type pbfRel struct {
	id   int64
	tags map[string]string
	mem  []pbfMember
}

func groupItems(blk *pbfBlock, g []byte, node func(id int64, lon, lat int32, t map[string]string), way func(*pbfWay), rel func(*pbfRel)) {
	p := pb{b: g}
	for {
		fn, wt, ok := p.next()
		if !ok {
			return
		}
		if wt != 2 {
			p.skip(wt)
			continue
		}
		body := p.bytes()
		switch fn {
		case 1: // a plain node
			if node == nil {
				continue
			}
			q := pb{b: body}
			var id, lat, lon int64
			var keys, vals []int64
			for {
				f2, w2, ok := q.next()
				if !ok {
					break
				}
				switch {
				case f2 == 1 && w2 == 0:
					id = zig(q.varint())
				case f2 == 2 && w2 == 2:
					keys = packed(q.bytes(), false, false)
				case f2 == 3 && w2 == 2:
					vals = packed(q.bytes(), false, false)
				case f2 == 8 && w2 == 0:
					lat = zig(q.varint())
				case f2 == 9 && w2 == 0:
					lon = zig(q.varint())
				default:
					q.skip(w2)
				}
			}
			node(id, blk.coord(blk.lonOff, lon), blk.coord(blk.latOff, lat), blk.tags(keys, vals))
		case 2: // dense nodes
			if node == nil {
				continue
			}
			q := pb{b: body}
			var ids, lats, lons, kv []int64
			for {
				f2, w2, ok := q.next()
				if !ok {
					break
				}
				switch {
				case f2 == 1 && w2 == 2:
					ids = packed(q.bytes(), true, true)
				case f2 == 8 && w2 == 2:
					lats = packed(q.bytes(), true, true)
				case f2 == 9 && w2 == 2:
					lons = packed(q.bytes(), true, true)
				case f2 == 10 && w2 == 2:
					kv = packed(q.bytes(), false, false)
				default:
					q.skip(w2)
				}
			}
			k := 0
			for i, id := range ids {
				var t map[string]string
				for k < len(kv) && kv[k] != 0 {
					if t == nil {
						t = map[string]string{}
					}
					if k+1 < len(kv) {
						t[string(blk.strs[kv[k]])] = string(blk.strs[kv[k+1]])
					}
					k += 2
				}
				k++ // the 0 that ends this node's tags
				node(id, blk.coord(blk.lonOff, lons[i]), blk.coord(blk.latOff, lats[i]), t)
			}
		case 3: // way
			if way == nil {
				continue
			}
			q := pb{b: body}
			w := &pbfWay{}
			var keys, vals []int64
			for {
				f2, w2, ok := q.next()
				if !ok {
					break
				}
				switch {
				case f2 == 1 && w2 == 0:
					w.id = int64(q.varint())
				case f2 == 2 && w2 == 2:
					keys = packed(q.bytes(), false, false)
				case f2 == 3 && w2 == 2:
					vals = packed(q.bytes(), false, false)
				case f2 == 8 && w2 == 2:
					w.refs = packed(q.bytes(), true, true)
				default:
					q.skip(w2)
				}
			}
			w.tags = blk.tags(keys, vals)
			way(w)
		case 4: // relation
			if rel == nil {
				continue
			}
			q := pb{b: body}
			r := &pbfRel{}
			var keys, vals, roles, mids, types []int64
			for {
				f2, w2, ok := q.next()
				if !ok {
					break
				}
				switch {
				case f2 == 1 && w2 == 0:
					r.id = int64(q.varint())
				case f2 == 2 && w2 == 2:
					keys = packed(q.bytes(), false, false)
				case f2 == 3 && w2 == 2:
					vals = packed(q.bytes(), false, false)
				case f2 == 8 && w2 == 2:
					roles = packed(q.bytes(), false, false)
				case f2 == 9 && w2 == 2:
					mids = packed(q.bytes(), true, true)
				case f2 == 10 && w2 == 2:
					types = packed(q.bytes(), false, false)
				default:
					q.skip(w2)
				}
			}
			r.tags = blk.tags(keys, vals)
			for i := range mids {
				m := pbfMember{ref: mids[i]}
				if i < len(types) {
					m.typ = int(types[i])
				}
				if i < len(roles) {
					m.role = string(blk.strs[roles[i]])
				}
				r.mem = append(r.mem, m)
			}
			rel(r)
		}
	}
}

// eachInOrder: runs f over every block, then hands the per-block results to merge in file order.
func eachInOrder[T any](path string, f func(blk *pbfBlock) T, merge func(T)) error {
	var mu sync.Mutex
	res := map[int]T{}
	n := 0
	err := readBlobs(path, func(i int, data []byte) {
		blk := parseBlock(data)
		r := f(blk)
		mu.Lock()
		res[i] = r
		if i >= n {
			n = i + 1
		}
		mu.Unlock()
	})
	if err != nil {
		return err
	}
	for i := 0; i < n; i++ {
		merge(res[i])
	}
	return nil
}

// ---------------------------------------------------------------------------------------------- the extract
type nodeLoc struct {
	id       int64
	lon, lat int32
}

// Extract reads an .osm.pbf file: the raw features of the region (in file order: nodes, lines, then areas in the order
// osmium completes them).
func Extract(path string, log func(...any)) (*Features, error) {
	// pass 1: multipolygon and boundary relations with an area key; their member ways
	var rels []*pbfRel
	member := map[int64]bool{}
	err := eachInOrder(path, func(blk *pbfBlock) []*pbfRel {
		var out []*pbfRel
		for _, g := range blk.groups {
			groupItems(blk, g, nil, nil, func(r *pbfRel) {
				if r.tags["type"] != "multipolygon" && r.tags["type"] != "boundary" {
					return
				}
				out = append(out, r)
			})
		}
		return out
	}, func(rs []*pbfRel) { rels = append(rels, rs...) })
	if err != nil {
		return nil, err
	}
	for _, r := range rels {
		for _, m := range r.mem {
			if m.typ == 1 {
				member[m.ref] = true
			}
		}
	}
	// pass 2: the ways that matter (line keys, closed ways with area keys, relation members) in file order
	var ways []*pbfWay
	err = eachInOrder(path, func(blk *pbfBlock) []*pbfWay {
		var out []*pbfWay
		for _, g := range blk.groups {
			groupItems(blk, g, nil, func(w *pbfWay) {
				if member[w.id] || hasAny(w.tags, lineKeys) || (len(w.refs) > 3 && w.refs[0] == w.refs[len(w.refs)-1] && hasAny(w.tags, areaKeys)) {
					out = append(out, w)
				}
			}, nil)
		}
		return out
	}, func(ws []*pbfWay) { ways = append(ways, ws...) })
	if err != nil {
		return nil, err
	}
	need := map[int64]bool{}
	for _, w := range ways {
		for _, r := range w.refs {
			need[r] = true
		}
	}
	// pass 3: node locations (of the needed nodes) and the tagged nodes
	F := &Features{}
	var locs []nodeLoc
	type nodeRes struct {
		locs  []nodeLoc
		nodes []*Node
	}
	err = eachInOrder(path, func(blk *pbfBlock) nodeRes {
		var r nodeRes
		for _, g := range blk.groups {
			groupItems(blk, g, func(id int64, lon, lat int32, t map[string]string) {
				if need[id] {
					r.locs = append(r.locs, nodeLoc{id, lon, lat})
				}
				if len(t) == 0 {
					return
				}
				fl, fa := float64(lon)/1e7, float64(lat)/1e7
				if !inBox(fl, fa) || !hasAny(t, nodeKeys) {
					return
				}
				if hw, ok := t["highway"]; ok && !nodeHighway[hw] && len(t) == 1 {
					return
				}
				r.nodes = append(r.nodes, &Node{N: id, Lon: fl, Lat: fa, Tags: t})
			}, nil, nil)
		}
		return r
	}, func(r nodeRes) {
		locs = append(locs, r.locs...)
		F.Nodes = append(F.Nodes, r.nodes...)
	})
	if err != nil {
		return nil, err
	}
	sort.Slice(locs, func(i, j int) bool { return locs[i].id < locs[j].id })
	loc := func(id int64) (LL, [2]int32, bool) {
		i := sort.Search(len(locs), func(i int) bool { return locs[i].id >= id })
		if i < len(locs) && locs[i].id == id {
			l := locs[i]
			return LL{float64(l.lon) / 1e7, float64(l.lat) / 1e7}, [2]int32{l.lon, l.lat}, true
		}
		return LL{}, [2]int32{}, false
	}
	// lines and way areas, in way order; a relation's area right after the last of its member ways
	wayIdx := map[int64]int{}
	for i, w := range ways {
		wayIdx[w.id] = i
	}
	relAt := map[int][]*pbfRel{}
	for _, r := range rels {
		t := map[string]string{}
		for k, v := range r.tags {
			if k != "type" {
				t[k] = v
			}
		}
		if !hasAny(t, areaKeys) {
			continue
		}
		last, ok := -1, true
		for _, m := range r.mem {
			if m.typ != 1 {
				continue
			}
			i, found := wayIdx[m.ref]
			if !found {
				ok = false
				break
			}
			last = max(last, i)
		}
		if ok && last >= 0 {
			relAt[last] = append(relAt[last], r)
		}
	}
	for i, w := range ways {
		if hasAny(w.tags, lineKeys) {
			var pts []LL
			for _, r := range w.refs {
				if p, _, ok := loc(r); ok {
					pts = append(pts, p)
				}
			}
			if len(pts) >= 2 && inBox(pts[0][0], pts[0][1]) {
				F.Lines = append(F.Lines, &MapLine{N: w.id, Pts: pts, Tags: w.tags})
			}
		}
		if len(w.refs) > 3 && w.refs[0] == w.refs[len(w.refs)-1] && hasAny(w.tags, areaKeys) && w.tags["area"] != "no" {
			var segs [][][2]int32
			var pts [][2]int32
			for _, r := range w.refs {
				if _, c, ok := loc(r); ok {
					pts = append(pts, c)
				}
			}
			segs = append(segs, pts)
			if a := assembleArea(w.id, true, segs, w.tags); a != nil {
				F.Areas = append(F.Areas, a)
			}
		}
		for _, r := range relAt[i] {
			var segs [][][2]int32
			for _, m := range r.mem {
				if m.typ != 1 {
					continue
				}
				mw := ways[wayIdx[m.ref]]
				var pts [][2]int32
				for _, ref := range mw.refs {
					if _, c, ok := loc(ref); ok {
						pts = append(pts, c)
					}
				}
				segs = append(segs, pts)
			}
			t := map[string]string{}
			for k, v := range r.tags {
				if k != "type" {
					t[k] = v
				}
			}
			if a := assembleArea(r.id, false, segs, t); a != nil {
				F.Areas = append(F.Areas, a)
			}
		}
	}
	if log != nil {
		log(fmt.Sprintf("nodes %d lines %d areas %d", len(F.Nodes), len(F.Lines), len(F.Areas)))
	}
	return F, nil
}

// assembleArea: closed rings from the ways' point chains (joined end to end), outer rings counter-clockwise with their
// holes clockwise, every ring from its smallest point; nil when the rings do not close or the area is outside the box.
func assembleArea(id int64, fromWay bool, chains [][][2]int32, tags map[string]string) *Area {
	type ring struct {
		p    [][2]int32
		area float64
		box  Box
		pts  Ring
	}
	var open [][][2]int32
	var rings []*ring
	add := func(p [][2]int32) {
		// drop repeated points
		q := p[:1:1]
		for _, c := range p[1:] {
			if c != q[len(q)-1] {
				q = append(q, c)
			}
		}
		if len(q) < 4 || q[0] != q[len(q)-1] {
			return
		}
		r := &ring{p: q}
		for _, c := range q[:len(q)-1] {
			r.pts = append(r.pts, Pt{float64(c[0]) / 1e7, float64(c[1]) / 1e7})
		}
		r.area = r.pts.SignedArea()
		r.box = r.pts.Box()
		rings = append(rings, r)
	}
	for _, c := range chains {
		if len(c) < 2 {
			continue
		}
		if c[0] == c[len(c)-1] {
			add(c)
		} else {
			open = append(open, append([][2]int32{}, c...))
		}
	}
	// join the open chains end to end
	for len(open) > 0 {
		cur := open[0]
		open = open[1:]
		for cur[0] != cur[len(cur)-1] {
			joined := false
			for i, o := range open {
				switch {
				case o[0] == cur[len(cur)-1]:
					cur = append(cur, o[1:]...)
				case o[len(o)-1] == cur[len(cur)-1]:
					for k := len(o) - 2; k >= 0; k-- {
						cur = append(cur, o[k])
					}
				case o[len(o)-1] == cur[0]:
					cur = append(append([][2]int32{}, o...), cur[1:]...)
				case o[0] == cur[0]:
					r := make([][2]int32, 0, len(o)+len(cur))
					for k := len(o) - 1; k >= 0; k-- {
						r = append(r, o[k])
					}
					cur = append(r, cur[1:]...)
				default:
					continue
				}
				open = append(open[:i], open[i+1:]...)
				joined = true
				break
			}
			if !joined {
				return nil // a ring that does not close: osmium gives no area
			}
		}
		add(cur)
	}
	if len(rings) == 0 {
		return nil
	}
	// nesting: a ring inside an odd number of others is a hole of the smallest ring holding it
	inside := func(a, b *ring) bool { // a inside b
		if math.Abs(a.area) >= math.Abs(b.area) || a.box.X0 < b.box.X0 || a.box.Y0 < b.box.Y0 || a.box.X1 > b.box.X1 || a.box.Y1 > b.box.Y1 {
			return false
		}
		in, out := 0, 0
		for _, p := range a.pts {
			if b.pts.DistPt(p) < 1e-12 {
				continue
			}
			if inRing(b.pts, p) {
				in++
			} else {
				out++
			}
			if in+out >= 3 {
				break
			}
		}
		return in > out
	}
	depth := make([]int, len(rings))
	parent := make([]int, len(rings))
	for i, a := range rings {
		parent[i] = -1
		for j, b := range rings {
			if i != j && inside(a, b) {
				depth[i]++
				if parent[i] < 0 || math.Abs(b.area) < math.Abs(rings[parent[i]].area) {
					parent[i] = j
				}
			}
		}
	}
	orient := func(r *ring, ccw bool) [][2]int32 {
		p := r.p[:len(r.p)-1]
		if (r.area > 0) != ccw {
			q := make([][2]int32, len(p))
			for i := range p {
				q[i] = p[len(p)-1-i]
			}
			p = q
		}
		m := 0
		for i, c := range p {
			if c[0] < p[m][0] || (c[0] == p[m][0] && c[1] < p[m][1]) {
				m = i
			}
		}
		out := make([][2]int32, 0, len(p)+1)
		out = append(out, p[m:]...)
		out = append(out, p[:m]...)
		return append(out, out[0])
	}
	toLL := func(p [][2]int32) []LL {
		out := make([]LL, len(p))
		for i, c := range p {
			out[i] = LL{float64(c[0]) / 1e7, float64(c[1]) / 1e7}
		}
		return out
	}
	a := &Area{N: id, Way: fromWay, Tags: tags}
	idx := map[int]int{}
	for i, r := range rings {
		if depth[i]%2 == 0 {
			idx[i] = len(a.Rings)
			a.Rings = append(a.Rings, AreaRing{Outer: toLL(orient(r, true))})
		}
	}
	for i, r := range rings {
		if depth[i]%2 == 1 {
			if k, ok := idx[parent[i]]; ok {
				a.Rings[k].Holes = append(a.Rings[k].Holes, toLL(orient(r, false)))
			}
		}
	}
	if len(a.Rings) == 0 || !inBox(a.Rings[0].Outer[0][0], a.Rings[0].Outer[0][1]) {
		return nil
	}
	return a
}
