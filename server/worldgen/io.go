package worldgen

import (
	"bufio"
	"compress/gzip"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// The neutral file format shared with tools/world/dump_json.py while both pipelines exist: gzipped JSON; a geometry is
// {"_g": type, "c": coords} (Point [x, y], LineString / LinearRing [x0, y0, ...] closed rings repeat the first point,
// Polygon [ring, ...], Multi* [part coords, ...], GeometryCollection [geom, ...]); a numpy array {"_nd": dtype, "shape", "data"};
// a set {"_set": [...]}; a dict with non-string keys {"_kv": [[k, v], ...]}.

type Geom struct {
	T string          `json:"_g"`
	C json.RawMessage `json:"c"`
}

func flatPts(f []float64, dropClose bool) []Pt {
	n := len(f) / 2
	if dropClose && n > 1 && f[0] == f[2*n-2] && f[1] == f[2*n-1] {
		n--
	}
	ps := make([]Pt, n)
	for i := range ps {
		ps[i] = Pt{f[2*i], f[2*i+1]}
	}
	return ps
}
func ptsFlat(ps []Pt, close bool) []float64 {
	f := make([]float64, 0, 2*len(ps)+2)
	for _, p := range ps {
		f = append(f, p.X, p.Y)
	}
	if close && len(ps) > 0 {
		f = append(f, ps[0].X, ps[0].Y)
	}
	return f
}
func decPoly(c [][]float64) Poly {
	var p Poly
	for _, r := range c {
		p = append(p, Ring(flatPts(r, true)))
	}
	return p
}

// MPoly: any areal geometry (Polygon, MultiPolygon, or the areal parts of a collection); lines and points give nothing.
func (g *Geom) MPoly() MPoly {
	if g == nil {
		return nil
	}
	switch g.T {
	case "Polygon":
		var c [][]float64
		must(json.Unmarshal(g.C, &c))
		if len(c) == 0 {
			return nil
		}
		return MPoly{decPoly(c)}
	case "MultiPolygon":
		var c [][][]float64
		must(json.Unmarshal(g.C, &c))
		var m MPoly
		for _, p := range c {
			m = append(m, decPoly(p))
		}
		return m
	case "GeometryCollection":
		var parts []*Geom
		must(json.Unmarshal(g.C, &parts))
		var m MPoly
		for _, p := range parts {
			m = append(m, p.MPoly()...)
		}
		return m
	}
	return nil
}

// Poly: the first polygon (for geometries known to be single polygons).
func (g *Geom) Poly() Poly {
	m := g.MPoly()
	if len(m) == 0 {
		return nil
	}
	return m[0]
}

// Lines: LineString / LinearRing / MultiLineString (and the lines of a collection).
func (g *Geom) Lines() []Line {
	if g == nil {
		return nil
	}
	switch g.T {
	case "LineString", "LinearRing":
		var c []float64
		must(json.Unmarshal(g.C, &c))
		return []Line{Line(flatPts(c, false))}
	case "MultiLineString":
		var c [][]float64
		must(json.Unmarshal(g.C, &c))
		var ls []Line
		for _, l := range c {
			ls = append(ls, Line(flatPts(l, false)))
		}
		return ls
	case "GeometryCollection":
		var parts []*Geom
		must(json.Unmarshal(g.C, &parts))
		var ls []Line
		for _, p := range parts {
			ls = append(ls, p.Lines()...)
		}
		return ls
	}
	return nil
}
func (g *Geom) Line() Line {
	ls := g.Lines()
	if len(ls) == 0 {
		return nil
	}
	return ls[0]
}
func (g *Geom) Pt() Pt {
	var c []float64
	if g != nil && g.T == "Point" {
		must(json.Unmarshal(g.C, &c))
	}
	if len(c) < 2 {
		return Pt{math.NaN(), math.NaN()}
	}
	return Pt{c[0], c[1]}
}

func rawJSON(v any) json.RawMessage { b, err := json.Marshal(v); must(err); return b }
func polyCoords(p Poly) [][]float64 {
	c := make([][]float64, len(p))
	for i, r := range p {
		c[i] = ptsFlat(r, true)
	}
	return c
}

// GPoly / GMPoly / GLine / GLines / GPt: geometries to write. GMPoly writes a Polygon for one part, else a MultiPolygon.
func GPoly(p Poly) *Geom { return &Geom{T: "Polygon", C: rawJSON(polyCoords(p))} }
func GMPoly(m MPoly) *Geom {
	if len(m) == 1 {
		return GPoly(m[0])
	}
	c := make([][][]float64, len(m))
	for i, p := range m {
		c[i] = polyCoords(p)
	}
	return &Geom{T: "MultiPolygon", C: rawJSON(c)}
}
func GLine(l Line) *Geom { return &Geom{T: "LineString", C: rawJSON(ptsFlat(l, false))} }
func GLines(ls []Line) *Geom {
	if len(ls) == 1 {
		return GLine(ls[0])
	}
	c := make([][]float64, len(ls))
	for i, l := range ls {
		c[i] = ptsFlat(l, false)
	}
	return &Geom{T: "MultiLineString", C: rawJSON(c)}
}
func GPt(p Pt) *Geom { return &Geom{T: "Point", C: rawJSON([]float64{p.X, p.Y})} }

// ND: a numpy array in the neutral format (numbers as float64; bools as 0 / 1).
type ND struct {
	Dtype string    `json:"_nd"`
	Shape []int     `json:"shape"`
	Data  []float64 `json:"data"`
}

func (n *ND) UnmarshalJSON(b []byte) error {
	var raw struct {
		Dtype string            `json:"_nd"`
		Shape []int             `json:"shape"`
		Data  []json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return err
	}
	n.Dtype, n.Shape = raw.Dtype, raw.Shape
	n.Data = make([]float64, len(raw.Data))
	for i, d := range raw.Data {
		s := string(d)
		switch s {
		case "true":
			n.Data[i] = 1
		case "false":
			n.Data[i] = 0
		default:
			v, err := strconv.ParseFloat(s, 64)
			if err != nil {
				return fmt.Errorf("nd: %v", err)
			}
			n.Data[i] = v
		}
	}
	return nil
}

// Set: {"_set": [...]} as a list.
type Set[T any] struct {
	S []T `json:"_set"`
}

// KV: {"_kv": [[k, v], ...]}.
type KV[K, V any] struct {
	KV []struct {
		K K
		V V
	}
}

func (kv *KV[K, V]) UnmarshalJSON(b []byte) error {
	var raw struct {
		KV [][2]json.RawMessage `json:"_kv"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return err
	}
	kv.KV = make([]struct {
		K K
		V V
	}, len(raw.KV))
	for i, e := range raw.KV {
		if err := json.Unmarshal(e[0], &kv.KV[i].K); err != nil {
			return err
		}
		if err := json.Unmarshal(e[1], &kv.KV[i].V); err != nil {
			return err
		}
	}
	return nil
}
func (kv KV[K, V]) MarshalJSON() ([]byte, error) {
	l := make([][2]any, len(kv.KV))
	for i, e := range kv.KV {
		l[i] = [2]any{e.K, e.V}
	}
	return json.Marshal(map[string]any{"_kv": l})
}

// ReadJSON / WriteJSON: gzipped JSON files.
func ReadJSON(path string, v any) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	var r io.Reader = bufio.NewReaderSize(f, 1<<20)
	if strings.HasSuffix(path, ".gz") {
		z, err := gzip.NewReader(r)
		if err != nil {
			return err
		}
		defer z.Close()
		r = z
	}
	return json.NewDecoder(r).Decode(v)
}
func WriteJSON(path string, v any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tmp"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	w := bufio.NewWriterSize(f, 1<<20)
	var out io.Writer = w
	var z *gzip.Writer
	if strings.HasSuffix(path, ".gz") {
		z, _ = gzip.NewWriterLevel(w, 3)
		out = z
	}
	enc := json.NewEncoder(out)
	if err := enc.Encode(v); err != nil {
		f.Close()
		return err
	}
	if z != nil {
		z.Close()
	}
	if err := w.Flush(); err != nil {
		f.Close()
		return err
	}
	f.Close()
	return os.Rename(tmp, path)
}

// ---------------------------------------------------------------------------------------------------- npy
// Grid: a 2D array (row = y / z), as numpy saves it (C order).
type Grid struct {
	NX, NY int
	V      []float64
}

func NewGrid(nx, ny int) *Grid          { return &Grid{nx, ny, make([]float64, nx*ny)} }
func (g *Grid) At(x, y int) float64     { return g.V[y*g.NX+x] }
func (g *Grid) Set(x, y int, v float64) { g.V[y*g.NX+x] = v }
func (g *Grid) Clone() *Grid            { return &Grid{g.NX, g.NY, append([]float64(nil), g.V...)} }

// ReadNpy: a 2D (or 1D) .npy array of float32 / float64 / integers / bool.
func ReadNpy(path string) (*Grid, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if len(b) < 10 || string(b[1:6]) != "NUMPY" {
		return nil, fmt.Errorf("%s: not npy", path)
	}
	var hl, off int
	if b[6] == 1 {
		hl, off = int(binary.LittleEndian.Uint16(b[8:])), 10
	} else {
		hl, off = int(binary.LittleEndian.Uint32(b[8:])), 12
	}
	h := string(b[off : off+hl])
	data := b[off+hl:]
	descr := between(h, "'descr': '", "'")
	shape := between(h, "'shape': (", ")")
	if strings.Contains(h, "'fortran_order': True") {
		return nil, fmt.Errorf("%s: fortran order", path)
	}
	var dims []int
	for _, s := range strings.Split(shape, ",") {
		if s = strings.TrimSpace(s); s != "" {
			n, _ := strconv.Atoi(s)
			dims = append(dims, n)
		}
	}
	g := &Grid{}
	switch len(dims) {
	case 1:
		g.NX, g.NY = dims[0], 1
	case 2:
		g.NX, g.NY = dims[1], dims[0]
	default:
		return nil, fmt.Errorf("%s: %d dims", path, len(dims))
	}
	n := g.NX * g.NY
	g.V = make([]float64, n)
	le := binary.LittleEndian
	switch descr {
	case "<f8":
		for i := range g.V {
			g.V[i] = math.Float64frombits(le.Uint64(data[8*i:]))
		}
	case "<f4":
		for i := range g.V {
			g.V[i] = float64(math.Float32frombits(le.Uint32(data[4*i:])))
		}
	case "<i8":
		for i := range g.V {
			g.V[i] = float64(int64(le.Uint64(data[8*i:])))
		}
	case "<i4":
		for i := range g.V {
			g.V[i] = float64(int32(le.Uint32(data[4*i:])))
		}
	case "<i2":
		for i := range g.V {
			g.V[i] = float64(int16(le.Uint16(data[2*i:])))
		}
	case "|u1", "|b1":
		for i := range g.V {
			g.V[i] = float64(data[i])
		}
	default:
		return nil, fmt.Errorf("%s: dtype %s", path, descr)
	}
	return g, nil
}

// WriteNpy: the grid as a 2D .npy of the given dtype ("<f4", "<f8", "|u1", "<i2").
func WriteNpy(path string, g *Grid, dtype string) error {
	h := fmt.Sprintf("{'descr': '%s', 'fortran_order': False, 'shape': (%d, %d), }", dtype, g.NY, g.NX)
	pad := 64 - (10+len(h)+1)%64
	h += strings.Repeat(" ", pad%64) + "\n"
	buf := []byte("\x93NUMPY\x01\x00")
	buf = binary.LittleEndian.AppendUint16(buf, uint16(len(h)))
	buf = append(buf, h...)
	le := binary.LittleEndian
	for _, v := range g.V {
		switch dtype {
		case "<f8":
			buf = le.AppendUint64(buf, math.Float64bits(v))
		case "<f4":
			buf = le.AppendUint32(buf, math.Float32bits(float32(v)))
		case "<i2":
			buf = le.AppendUint16(buf, uint16(int16(v)))
		case "|u1":
			buf = append(buf, byte(v))
		default:
			return fmt.Errorf("dtype %s", dtype)
		}
	}
	return os.WriteFile(path, buf, 0o644)
}

func between(s, a, b string) string {
	i := strings.Index(s, a)
	if i < 0 {
		return ""
	}
	s = s[i+len(a):]
	if j := strings.Index(s, b); j >= 0 {
		return s[:j]
	}
	return s
}

func must(err error) {
	if err != nil {
		panic(err)
	}
}
