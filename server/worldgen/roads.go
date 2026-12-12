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

// Way: a road, street or path of world/build/roads (stage 3).
type Way struct {
	ID       OID        `json:"id"`
	Cls      int        `json:"cls"`
	Hw       string     `json:"hw"`
	W        float64    `json:"w"`
	Lanes    int        `json:"lanes"`
	Oneway   bool       `json:"oneway"`
	Bridge   bool       `json:"bridge"`
	Tunnel   bool       `json:"tunnel"`
	Under    bool       `json:"under"`
	Layer    int        `json:"layer"`
	Name     string     `json:"name"`
	Surface  string     `json:"surface"`
	Lit      bool       `json:"lit"`
	Sidewalk string     `json:"sidewalk"`
	P        *ND        `json:"P"`
	Lift     float64    `json:"lift"`
	D        *ND        `json:"D"`
	E        *ND        `json:"e"`
	Dr       *ND        `json:"dr"`
	Ys       *ND        `json:"ys"`
	Y        *ND        `json:"y"`
	Kerb     bool       `json:"kerb"`
	R        [3]float64 `json:"R"`
	L        [3]float64 `json:"L"`
	Cov      *ND        `json:"cov"` // covered road tunnel: per point, under a roof
	Tp       []float64  `json:"tp"`  // tunnel clear height and roof thickness
	dline    Line
}

// Line: the dense centre line (D).
func (w *Way) Line() Line {
	if w.dline == nil && w.D != nil {
		w.dline = w.D.Pts()
	}
	return w.dline
}

// SideHalf: half the carriageway plus kerb, parking, verge and pavement on one side ('R' or 'L').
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

type Roads struct {
	Ways  []*Way          `json:"ways"`
	Rails json.RawMessage `json:"rails"`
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
