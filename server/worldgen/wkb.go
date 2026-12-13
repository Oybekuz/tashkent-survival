package worldgen

import (
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
)

// UnmarshalJSON: a geometry as {"_g": type, "c": coords}, or as WKB bytes {"_b": hex} (pickled shapely.to_wkb output).
func (g *Geom) UnmarshalJSON(b []byte) error {
	var raw struct {
		T string          `json:"_g"`
		C json.RawMessage `json:"c"`
		B *string         `json:"_b"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return err
	}
	if raw.B == nil {
		g.T, g.C = raw.T, raw.C
		return nil
	}
	data, err := hex.DecodeString(*raw.B)
	if err != nil {
		return err
	}
	r := &wkbReader{b: data}
	t, c := r.geom()
	if r.err != nil {
		return r.err
	}
	g.T, g.C = t, rawJSON(c)
	return nil
}

type wkbReader struct {
	b   []byte
	o   binary.ByteOrder
	err error
}

func (r *wkbReader) u32() uint32 {
	if len(r.b) < 4 {
		r.err = fmt.Errorf("wkb: short")
		return 0
	}
	v := r.o.Uint32(r.b)
	r.b = r.b[4:]
	return v
}
func (r *wkbReader) f64() float64 {
	if len(r.b) < 8 {
		r.err = fmt.Errorf("wkb: short")
		return 0
	}
	v := math.Float64frombits(r.o.Uint64(r.b))
	r.b = r.b[8:]
	return v
}
func (r *wkbReader) pts() []float64 {
	n := int(r.u32())
	f := make([]float64, 0, 2*n)
	for i := 0; i < n && r.err == nil; i++ {
		f = append(f, r.f64(), r.f64())
	}
	return f
}
func (r *wkbReader) geom() (string, any) {
	if len(r.b) < 5 {
		r.err = fmt.Errorf("wkb: short")
		return "", nil
	}
	r.o = binary.LittleEndian
	if r.b[0] == 0 {
		r.o = binary.BigEndian
	}
	r.b = r.b[1:]
	switch r.u32() {
	case 1:
		return "Point", []float64{r.f64(), r.f64()}
	case 2:
		return "LineString", r.pts()
	case 3:
		n := int(r.u32())
		c := [][]float64{}
		for i := 0; i < n && r.err == nil; i++ {
			c = append(c, r.pts())
		}
		return "Polygon", c
	case 4, 5, 6:
		var name string
		n := int(r.u32())
		c := []any{}
		for i := 0; i < n && r.err == nil; i++ {
			t, pc := r.geom()
			name = "Multi" + t
			c = append(c, pc)
		}
		if name == "" {
			name = "MultiPolygon"
		}
		return name, c
	case 7:
		n := int(r.u32())
		c := []*Geom{}
		for i := 0; i < n && r.err == nil; i++ {
			t, pc := r.geom()
			c = append(c, &Geom{T: t, C: rawJSON(pc)})
		}
		return "GeometryCollection", c
	}
	r.err = fmt.Errorf("wkb: unsupported type")
	return "", nil
}
