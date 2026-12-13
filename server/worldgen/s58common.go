package worldgen

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"fmt"
	"math"
	"math/big"
	"os"
	"path/filepath"
	"strconv"
	"unicode/utf8"
)

// Helpers shared by stage 5 (ground cover, trees, street furniture) and stage 8 (buildings): line measures done the way
// GEOS does them (so that points placed along map lines land on the same decimetre), numpy's arange and floor division,
// a robust orientation test, and the per-tile record lists both stages write.

// s58Dist: GEOS Coordinate::distance.
func s58Dist(a, b Pt) float64 {
	dx, dy := a.X-b.X, a.Y-b.Y
	return math.Sqrt(float64(dx*dx) + float64(dy*dy))
}

// s58Len: the length of a line as GEOS measures it.
func s58Len(l Line) float64 {
	s := 0.0
	for i := 1; i < len(l); i++ {
		s += s58Dist(l[i], l[i-1])
	}
	return s
}

// s58Interp: shapely line.interpolate(d) (GEOS LengthIndexedLine.extractPoint).
func s58Interp(l Line, d float64) Pt {
	if len(l) == 0 {
		return Pt{math.NaN(), math.NaN()}
	}
	if d < 0 {
		d += s58Len(l)
	}
	if d <= 0 {
		return l[0]
	}
	tot := 0.0
	for i := 1; i < len(l); i++ {
		p0, p1 := l[i-1], l[i]
		sl := s58Dist(p1, p0)
		if tot+sl > d {
			f := (d - tot) / sl
			if f < 0 {
				f = 0
			}
			if f >= 1 {
				return p1
			}
			if f <= 0 {
				return p0
			}
			return Pt{(p1.X-p0.X)*f + p0.X, (p1.Y-p0.Y)*f + p0.Y}
		}
		tot += sl
	}
	return l[len(l)-1]
}

// s58SegDist: GEOS Distance::pointToSegment.
func s58SegDist(p, a, b Pt) float64 {
	if a == b {
		return s58Dist(p, a)
	}
	dx, dy := b.X-a.X, b.Y-a.Y
	len2 := float64(dx*dx) + float64(dy*dy)
	r := (float64((p.X-a.X)*dx) + float64((p.Y-a.Y)*dy)) / len2
	if r <= 0 {
		return s58Dist(p, a)
	}
	if r >= 1 {
		return s58Dist(p, b)
	}
	s := (float64((a.Y-p.Y)*dx) - float64((a.X-p.X)*dy)) / len2
	return math.Abs(s) * math.Sqrt(len2)
}

// s58LineDist: the distance from p to the line (GEOS: the smallest segment distance).
func s58LineDist(l Line, p Pt) float64 {
	if len(l) == 1 {
		return s58Dist(p, l[0])
	}
	d := math.Inf(1)
	for i := 1; i < len(l); i++ {
		if v := s58SegDist(p, l[i-1], l[i]); v < d {
			d = v
		}
	}
	return d
}

// s58ProjFactor: GEOS LineSegment::projectionFactor.
func s58ProjFactor(a, b, p Pt) float64 {
	if p == a {
		return 0
	}
	if p == b {
		return 1
	}
	dx, dy := b.X-a.X, b.Y-a.Y
	len2 := float64(dx*dx) + float64(dy*dy)
	return (float64((p.X-a.X)*dx) + float64((p.Y-a.Y)*dy)) / len2
}

// s58Project: shapely line.project(p) / line_locate_point (GEOS LengthIndexOfPoint).
func s58Project(l Line, p Pt) float64 {
	best, at, start := math.Inf(1), -1.0, 0.0
	for i := 1; i < len(l); i++ {
		a, b := l[i-1], l[i]
		d := s58SegDist(p, a, b)
		sl := s58Dist(a, b)
		var m float64
		switch f := s58ProjFactor(a, b, p); {
		case f <= 0:
			m = start
		case f <= 1:
			m = start + f*sl
		default:
			m = start + sl
		}
		if d < best && m > -1 {
			best, at = d, m
		}
		start += sl
	}
	return at
}

// s58Closest: the point of the line nearest to p (shapely nearest_points(p, line)[1]; the first segment wins ties).
func s58Closest(l Line, p Pt) Pt {
	if len(l) == 1 {
		return l[0]
	}
	best, q := math.Inf(1), l[0]
	for i := 1; i < len(l); i++ {
		a, b := l[i-1], l[i]
		d := s58SegDist(p, a, b)
		if d < best {
			best = d
			f := s58ProjFactor(a, b, p)
			if f > 0 && f < 1 {
				q = Pt{a.X + f*(b.X-a.X), a.Y + f*(b.Y-a.Y)}
			} else if s58Dist(a, p) < s58Dist(b, p) {
				q = a
			} else {
				q = b
			}
		}
	}
	return q
}

// s58Orient: the sign of the turn a -> b -> c (1 left / counter-clockwise, -1 right, 0 straight), exact (GEOS
// Orientation::index: a floating filter, then exact arithmetic).
func s58Orient(a, b, c Pt) int {
	detl := (a.X - c.X) * (b.Y - c.Y)
	detr := (a.Y - c.Y) * (b.X - c.X)
	det := detl - detr
	var detsum float64
	switch {
	case detl > 0:
		if detr <= 0 {
			return s58Sign(det)
		}
		detsum = detl + detr
	case detl < 0:
		if detr >= 0 {
			return s58Sign(det)
		}
		detsum = -detl - detr
	default:
		return s58Sign(det)
	}
	if math.Abs(det) >= 1e-15*detsum {
		return s58Sign(det)
	}
	f := func(v float64) *big.Float { return new(big.Float).SetPrec(0).SetFloat64(v) }
	sub := func(x, y float64) *big.Float { return new(big.Float).SetPrec(2000).Sub(f(x), f(y)) }
	dx1, dy1 := sub(b.X, a.X), sub(b.Y, a.Y)
	dx2, dy2 := sub(c.X, b.X), sub(c.Y, b.Y)
	l := new(big.Float).SetPrec(2000).Mul(dx1, dy2)
	r := new(big.Float).SetPrec(2000).Mul(dy1, dx2)
	return l.Sub(l, r).Sign()
}
func s58Sign(v float64) int {
	if v > 0 {
		return 1
	}
	if v < 0 {
		return -1
	}
	return 0
}

// s58Arange: numpy.arange(start, stop, step) for floats (the first two values exact, then start + i * (second - first)).
func s58Arange(start, stop, step float64) []float64 {
	n := math.Ceil((stop - start) / step)
	if !(n > 0) {
		return nil
	}
	out := make([]float64, int(n))
	out[0] = start
	if len(out) > 1 {
		out[1] = start + step
		d := out[1] - start
		for i := 2; i < len(out); i++ {
			out[i] = start + float64(i)*d
		}
	}
	return out
}

// s58FloorDiv: Python / numpy a // b for floats.
func s58FloorDiv(a, b float64) float64 {
	mod := math.Mod(a, b)
	div := (a - mod) / b
	if mod != 0 && (b < 0) != (mod < 0) {
		div -= 1
	}
	if div != 0 {
		fd := math.Floor(div)
		if div-fd > 0.5 {
			fd++
		}
		return fd
	}
	return math.Copysign(0, a/b)
}

// s58Searchsorted: numpy.searchsorted(s, v) (side 'left': the first index with s[i] >= v).
func s58Searchsorted(s []float64, v float64) int {
	lo, hi := 0, len(s)
	for lo < hi {
		m := (lo + hi) / 2
		if s[m] < v {
			lo = m + 1
		} else {
			hi = m
		}
	}
	return lo
}

// s58Interp1: numpy.interp(x, xp, fp) for one value (xp increasing, possibly with repeats).
func s58Interp1(x float64, xp, fp []float64) float64 {
	n := len(xp)
	if x < xp[0] {
		return fp[0]
	}
	if x > xp[n-1] {
		return fp[n-1]
	}
	// largest j with xp[j] <= x
	lo, hi := 0, n
	for lo < hi {
		m := (lo + hi) / 2
		if xp[m] <= x {
			lo = m + 1
		} else {
			hi = m
		}
	}
	j := lo - 1
	if j >= n-1 || xp[j] == x {
		return fp[j]
	}
	slope := (fp[j+1] - fp[j]) / (xp[j+1] - xp[j])
	return float64(slope*(x-xp[j])) + fp[j]
}

// s58Cum: the running lengths along a polyline (numpy: hypot of the steps, cumsum, 0 first).
func s58Cum(D []Pt) (seg, s []float64) {
	seg = make([]float64, len(D)-1)
	s = make([]float64, len(D))
	for i := range seg {
		seg[i] = s5Hypot(D[i+1].X-D[i].X, D[i+1].Y-D[i].Y)
		s[i+1] = s[i] + seg[i]
	}
	return seg, s
}

func s58Round(v float64) int { return int(PyRound(v)) }

// ---------------------------------------------------------------------------------------------------- tile records
// s58Tile: one tile's lists under their keys, in the order the keys were first used.
type s58Tile struct {
	keys []string
	vals map[string]*[]any
}

type s58Tiles struct {
	order [][2]int
	m     map[[2]int]*s58Tile
}

func newS58Tiles() *s58Tiles { return &s58Tiles{m: map[[2]int]*s58Tile{}} }

// list: the list under key k of tile t (created empty, at the end of the tile's keys, on first use).
func (ts *s58Tiles) list(t [2]int, k string) *[]any {
	tl := ts.m[t]
	if tl == nil {
		tl = &s58Tile{vals: map[string]*[]any{}}
		ts.m[t] = tl
		ts.order = append(ts.order, t)
	}
	l := tl.vals[k]
	if l == nil {
		l = &[]any{}
		tl.vals[k] = l
		tl.keys = append(tl.keys, k)
	}
	return l
}

// stage: the records as the pack reads them (JSON text of each key's list, as Python writes it).
func (ts *s58Tiles) stage(keep func(k string, v []any) bool) *StageTiles {
	st := &StageTiles{Recs: map[[2]int]*TileDoc{}}
	for _, t := range ts.order {
		tl := ts.m[t]
		doc := &TileDoc{}
		for _, k := range tl.keys {
			v := *tl.vals[k]
			if keep != nil && !keep(k, v) {
				continue
			}
			doc.Set(k, PyJSON(v, false, -1))
		}
		if len(doc.Keys) == 0 {
			continue
		}
		st.Tiles = append(st.Tiles, t)
		st.Recs[t] = doc
	}
	return st
}

// s58ASCII: JSON text with every character from U+007F up written as \uXXXX escapes (Python's ensure_ascii form).
func s58ASCII(b []byte) []byte {
	ascii := true
	for _, c := range b {
		if c >= 0x7f {
			ascii = false
			break
		}
	}
	if ascii {
		return b
	}
	out := make([]byte, 0, len(b)+16)
	for i := 0; i < len(b); {
		c := b[i]
		if c < 0x7f {
			out = append(out, c)
			i++
			continue
		}
		r, n := utf8.DecodeRune(b[i:])
		if r >= 0x10000 {
			r -= 0x10000
			out = fmt.Appendf(out, `\u%04x\u%04x`, 0xd800|(r>>10)&0x3ff, 0xdc00|r&0x3ff)
		} else {
			out = fmt.Appendf(out, `\u%04x`, r)
		}
		i += n
	}
	return out
}

// s58WriteStageTiles: a stage's tile records as the neutral dump of its pickle ({"_kv": [[[tx, tz], {key: list}], ...]},
// gzipped, ASCII), the form ReadStageTilesJSON reads.
func s58WriteStageTiles(path string, st *StageTiles) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tmp"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	bw := bufio.NewWriterSize(f, 1<<20)
	z, _ := gzip.NewWriterLevel(bw, 3)
	var b bytes.Buffer
	b.WriteString(`{"_kv":[`)
	for i, t := range st.Tiles {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString("[[" + strconv.Itoa(t[0]) + "," + strconv.Itoa(t[1]) + "],{")
		d := st.Recs[t]
		for j, k := range d.Keys {
			if j > 0 {
				b.WriteByte(',')
			}
			b.Write(s58ASCII(PyJSON(k, true, -1)))
			b.WriteByte(':')
			b.Write(s58ASCII(d.Vals[k]))
		}
		b.WriteString("}]")
		if b.Len() > 1<<20 {
			if _, err := z.Write(b.Bytes()); err != nil {
				f.Close()
				return err
			}
			b.Reset()
		}
	}
	b.WriteString("]}")
	z.Write(b.Bytes())
	if err := z.Close(); err != nil {
		f.Close()
		return err
	}
	if err := bw.Flush(); err != nil {
		f.Close()
		return err
	}
	f.Close()
	return os.Rename(tmp, path)
}

// s58Visit: calls f for every item whose box contains p until f returns true; reports whether one did.
func (t *STRTree) s58Visit(p Pt, f func(i int) bool) bool {
	if t.root < 0 {
		return false
	}
	stack := [64]int{t.root}
	sp := 1
	var more []int
	for sp > 0 || len(more) > 0 {
		var n int
		if len(more) > 0 {
			n, more = more[len(more)-1], more[:len(more)-1]
		} else {
			sp--
			n = stack[sp]
		}
		nd := &t.nodes[n]
		if !nd.box.Contains(p) {
			continue
		}
		for _, k := range nd.kids {
			if nd.leaf {
				if t.boxes[k].Contains(p) && f(k) {
					return true
				}
			} else if sp < len(stack) {
				stack[sp] = k
				sp++
			} else {
				more = append(more, k)
			}
		}
	}
	return false
}
