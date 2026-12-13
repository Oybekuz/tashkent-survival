package worldgen

import (
	"encoding/json"
	"strconv"
)

// OID: a map object id as the Python stages keep it: an OSM number, or the "x-..." id of an object added by a map patch.
type OID struct {
	N int64
	X string
}

func (o *OID) UnmarshalJSON(b []byte) error {
	if len(b) > 0 && b[0] == '"' {
		return json.Unmarshal(b, &o.X)
	}
	return json.Unmarshal(b, &o.N)
}
func (o OID) MarshalJSON() ([]byte, error) {
	if o.X != "" {
		return json.Marshal(o.X)
	}
	return json.Marshal(o.N)
}

// String: as Python str() of the id.
func (o OID) String() string {
	if o.X != "" {
		return o.X
	}
	return strconv.FormatInt(o.N, 10)
}

// Way: a road, street or path (stage 3, completed by stage 3b).
type Way struct {
	ID       OID
	Cls      int
	Hw       string
	W        float64
	Lanes    int
	Oneway   bool
	Bridge   bool
	Tunnel   bool
	Under    bool
	Layer    int
	Name     string
	Surface  string
	Lit      bool
	Sidewalk string
	P        []Pt // map vertices
	Lift     float64
	Comp     int // bridge structure (bridges only: HasComp)
	HasComp  bool
	D        []Pt      // dense profile samples
	E        []float64 // ramp lift per sample
	Dr       []float64 // depth under the at-grade surface
	Ys       []float64 // that surface
	Y        []float64 // road level
	Tp       *[2]float64
	Cov      []bool
	// stage 3b
	Kerb bool
	R, L [3]float64
	Wf   float64
	// stage 3 working data
	keys []llKey
	n    []int
	drv  []float64
}

type wayJSON struct {
	ID       OID         `json:"id"`
	Cls      int         `json:"cls"`
	Hw       string      `json:"hw"`
	W        float64     `json:"w"`
	Lanes    int         `json:"lanes"`
	Oneway   bool        `json:"oneway"`
	Bridge   bool        `json:"bridge"`
	Tunnel   bool        `json:"tunnel"`
	Under    bool        `json:"under"`
	Layer    int         `json:"layer"`
	Name     string      `json:"name"`
	Surface  string      `json:"surface"`
	Lit      bool        `json:"lit"`
	Sidewalk string      `json:"sidewalk"`
	P        *ND         `json:"P"`
	Lift     float64     `json:"lift"`
	Comp     *int        `json:"comp,omitempty"`
	D        *ND         `json:"D"`
	E        *ND         `json:"e"`
	Dr       *ND         `json:"dr"`
	Ys       *ND         `json:"ys"`
	Y        *ND         `json:"y"`
	Tp       *[2]float64 `json:"tp,omitempty"`
	Cov      *ND         `json:"cov,omitempty"`
	Kerb     bool        `json:"kerb"`
	R        [3]float64  `json:"R"`
	L        [3]float64  `json:"L"`
	Wf       *float64    `json:"wf,omitempty"`
}

func ptsND(ps []Pt) *ND {
	n := &ND{Dtype: "float64", Shape: []int{len(ps), 2}, Data: make([]float64, 0, 2*len(ps))}
	for _, p := range ps {
		n.Data = append(n.Data, p.X, p.Y)
	}
	return n
}
func vecND(v []float64) *ND { return &ND{Dtype: "float64", Shape: []int{len(v)}, Data: v} }
func boolND(v []bool) *ND {
	n := &ND{Dtype: "bool", Shape: []int{len(v)}, Data: make([]float64, len(v))}
	for i, b := range v {
		if b {
			n.Data[i] = 1
		}
	}
	return n
}
func (n *ND) vec() []float64 {
	if n == nil {
		return nil
	}
	return n.Data
}
func (n *ND) bools() []bool {
	if n == nil {
		return nil
	}
	b := make([]bool, len(n.Data))
	for i, v := range n.Data {
		b[i] = v != 0
	}
	return b
}

func (n ND) MarshalJSON() ([]byte, error) {
	type nd struct {
		Dtype string `json:"_nd"`
		Shape []int  `json:"shape"`
		Data  any    `json:"data"`
	}
	if n.Dtype == "bool" {
		b := make([]bool, len(n.Data))
		for i, v := range n.Data {
			b[i] = v != 0
		}
		return json.Marshal(nd{n.Dtype, n.Shape, b})
	}
	return json.Marshal(nd{n.Dtype, n.Shape, n.Data})
}

func (w *Way) UnmarshalJSON(b []byte) error {
	var j wayJSON
	if err := json.Unmarshal(b, &j); err != nil {
		return err
	}
	*w = Way{ID: j.ID, Cls: j.Cls, Hw: j.Hw, W: j.W, Lanes: j.Lanes, Oneway: j.Oneway, Bridge: j.Bridge, Tunnel: j.Tunnel, Under: j.Under,
		Layer: j.Layer, Name: j.Name, Surface: j.Surface, Lit: j.Lit, Sidewalk: j.Sidewalk, P: j.P.Pts(), Lift: j.Lift, D: j.D.Pts(),
		E: j.E.vec(), Dr: j.Dr.vec(), Ys: j.Ys.vec(), Y: j.Y.vec(), Tp: j.Tp, Cov: j.Cov.bools(), Kerb: j.Kerb, R: j.R, L: j.L}
	if j.Comp != nil {
		w.Comp, w.HasComp = *j.Comp, true
	}
	if j.Wf != nil {
		w.Wf = *j.Wf
	}
	return nil
}

func (w *Way) MarshalJSON() ([]byte, error) {
	j := wayJSON{ID: w.ID, Cls: w.Cls, Hw: w.Hw, W: w.W, Lanes: w.Lanes, Oneway: w.Oneway, Bridge: w.Bridge, Tunnel: w.Tunnel, Under: w.Under,
		Layer: w.Layer, Name: w.Name, Surface: w.Surface, Lit: w.Lit, Sidewalk: w.Sidewalk, P: ptsND(w.P), Lift: w.Lift, D: ptsND(w.D),
		E: vecND(w.E), Dr: vecND(w.Dr), Ys: vecND(w.Ys), Y: vecND(w.Y), Tp: w.Tp, Kerb: w.Kerb, R: w.R, L: w.L}
	if w.HasComp {
		c := w.Comp
		j.Comp = &c
	}
	if w.Cov != nil {
		j.Cov = boolND(w.Cov)
	}
	if w.Wf != 0 {
		wf := w.Wf
		j.Wf = &wf
	}
	return json.Marshal(j)
}

// Line: the dense centre line (D).
func (w *Way) Line() Line { return Line(w.D) }

// SideHalf: half the carriageway plus kerb, ariq, verge and pavement on one side ('R' or 'L').
func (w *Way) SideHalf(side byte) float64 {
	s := w.R
	if side == 'L' {
		s = w.L
	}
	k := 0.0
	if w.Kerb {
		k = 0.15
	}
	return w.W/2 + k + s[0] + s[1] + s[2]
}

// Rail: a railway line (stage 3).
type Rail struct {
	ID      OID
	Kind    string
	Bridge  bool
	Layer   int
	P       []Pt
	Service string
	D       []Pt
	Y       []float64
	keys    []llKey
}

type railJSON struct {
	ID      OID    `json:"id"`
	Kind    string `json:"kind"`
	Bridge  bool   `json:"bridge"`
	Layer   int    `json:"layer"`
	P       *ND    `json:"P"`
	Service string `json:"service"`
	D       *ND    `json:"D"`
	Y       *ND    `json:"y"`
}

func (r *Rail) UnmarshalJSON(b []byte) error {
	var j railJSON
	if err := json.Unmarshal(b, &j); err != nil {
		return err
	}
	*r = Rail{ID: j.ID, Kind: j.Kind, Bridge: j.Bridge, Layer: j.Layer, P: j.P.Pts(), Service: j.Service, D: j.D.Pts(), Y: j.Y.vec()}
	return nil
}
func (r *Rail) MarshalJSON() ([]byte, error) {
	return json.Marshal(railJSON{r.ID, r.Kind, r.Bridge, r.Layer, ptsND(r.P), r.Service, ptsND(r.D), vecND(r.Y)})
}

type Roads struct {
	Ways  []*Way  `json:"ways"`
	Rails []*Rail `json:"rails"`
}

type WaterBody struct {
	G     *Geom   `json:"g"`
	Kind  string  `json:"kind"`
	Cls   any     `json:"cls"`
	Level float64 `json:"level"` // still water: surface height
	m     MPoly
}

func (w *WaterBody) Poly() MPoly {
	if w.m == nil {
		w.m = w.G.MPoly()
	}
	return w.m
}

type Water struct {
	Water []*WaterBody    `json:"water"`
	Flow  json.RawMessage `json:"FLOW"`
	Still json.RawMessage `json:"STILL"`
}

// Pts: an (n, 2) array as points.
func (n *ND) Pts() []Pt {
	if n == nil {
		return nil
	}
	ps := make([]Pt, len(n.Data)/2)
	for i := range ps {
		ps[i] = Pt{n.Data[2*i], n.Data[2*i+1]}
	}
	return ps
}
