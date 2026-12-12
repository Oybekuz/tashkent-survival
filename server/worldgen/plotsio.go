package worldgen

import (
	"encoding/json"
	"sort"
)

// plots.json.gz (stage 7, as plots.pkl): {"plots": [...], "handled": set of building indices, "arch": archetype names}.
type plotJSON struct {
	X      float64 `json:"x"`
	Z      float64 `json:"z"`
	Y      float64 `json:"y"`
	Ang    float64 `json:"ang"`
	W      float64 `json:"W"`
	D      float64 `json:"D"`
	Arch   int     `json:"arch"`
	Seed   int64   `json:"seed"`
	Flags  int     `json:"flags"`
	Verge  float64 `json:"verge"`
	Poly   *Geom   `json:"poly"`
	Bid    int     `json:"bid"`
	Ty     string  `json:"ty"`
	Pass   int     `json:"pass"`
	Cut    int     `json:"cut,omitempty"`
	Turned int     `json:"turned,omitempty"`
	Grown  int     `json:"grown,omitempty"`
	ID     string  `json:"id"`
}

func b01(b bool) int {
	if b {
		return 1
	}
	return 0
}

func (p *Plot) MarshalJSON() ([]byte, error) {
	return json.Marshal(plotJSON{p.X, p.Z, p.Y, p.Ang, p.W, p.D, p.Arch, p.Seed, p.Flags, p.Verge, GPoly(Poly{p.Poly}), p.Bid, p.Ty, p.Pass,
		b01(p.Cut), b01(p.Turned), b01(p.Grown), p.ID})
}
func (p *Plot) UnmarshalJSON(b []byte) error {
	var j plotJSON
	if err := json.Unmarshal(b, &j); err != nil {
		return err
	}
	var ring Ring
	if pp := j.Poly.Poly(); len(pp) > 0 {
		ring = pp[0]
	}
	*p = Plot{X: j.X, Z: j.Z, Y: j.Y, Ang: j.Ang, W: j.W, D: j.D, Arch: j.Arch, Seed: j.Seed, Flags: j.Flags, Verge: j.Verge, Poly: ring,
		Bid: j.Bid, Ty: j.Ty, Pass: j.Pass, ID: j.ID, Grown: j.Grown != 0, Cut: j.Cut != 0, Turned: j.Turned != 0}
	return nil
}

type plotsFile struct {
	Plots   []*Plot  `json:"plots"`
	Handled Set[int] `json:"handled"`
	Arch    []string `json:"arch"`
}

func (o *PlotsOut) MarshalJSON() ([]byte, error) {
	f := plotsFile{Plots: o.Plots, Arch: Arch}
	for k := range o.Handled {
		f.Handled.S = append(f.Handled.S, k)
	}
	sort.Ints(f.Handled.S)
	return json.Marshal(f)
}
func (o *PlotsOut) UnmarshalJSON(b []byte) error {
	var f plotsFile
	if err := json.Unmarshal(b, &f); err != nil {
		return err
	}
	o.Plots, o.Handled = f.Plots, map[int]bool{}
	for _, k := range f.Handled.S {
		o.Handled[k] = true
	}
	return nil
}
