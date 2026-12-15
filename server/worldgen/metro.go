package worldgen

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"strings"
)

// Stage 9: the metro: alignments, vertical profiles, stations, vestibules, portals, viaducts, depots, parked trains
// (tools/world/s9_metro.py).
//   -> world/build/metro.json            whole network (alignments, stations, vestibule openings, portals; for tests and tools)
//      world/build/metro_exclude.json    map buildings that stand in the metro (stage 8 skips them)
//      world/build/metro_openings.json   vestibule openings for the street entrances
//      world/build/metro_tiles/<k>.json  per-tile records (key `mt` of the tile; read by public/src/kit/fam_metro.js)
//   install copies the per-tile records to public/world/metro/<k>.json, where the tile loaders pick them up.
// Run after the terrain bake (heights are read from public/world/tiles/*.bin.gz).
//
// Model (see design/wip/metro/NOTES.md):
//   - OSM running tracks (railway=subway, no service tag) are chained, paired with the parallel track and averaged into one
//     centreline per line, smoothed (Gaussian, sigma 14 m), stations straightened over the platform, then resampled every 3 m.
//     Our own track spacing replaces the mapped one (5.4 m between twin cells, wider at island platforms).
//   - Kind per sample from the mapped tags: tunnel / surface / bridge. The rail level comes from a profile solve: tunnels at
//     least 7 m under the (street-sunk) ground except near a portal, stations flat at ground - 11.6 m (underground) or on the
//     viaduct, viaducts 9.5 m above ground (at least 7 m), canal bridges between tunnels free, gradient at most 40 per mille.
//   - Yard tracks (service=yard/siding/spur) become single surface tracks in the depots.

const (
	mD          = 3.0  // final sample spacing along a centreline (m)
	mSEP        = 5.4  // running track spacing (twin cells of 5.2 m clear, central wall 0.5 m; public/src/kit/fam_metro.js CELL_*)
	mDepthSt    = 11.6 // underground station: rail top below the street (wanted)
	mDepthMin   = 10.2 // shallowest station (hall ceiling stays under the vestibule floor)
	mDepthDeep  = 21.0 // deepest station, only next to a crossing under another line
	mCrossGap   = 8.0  // rail of the lower line at least this far under the rail of the upper line where lines cross
	mPlatH      = 1.1  // platform above rail top
	mVestFloor  = 4.5  // vestibule floor below the ground (interface with the street entrances)
	mViaH       = 9.5  // viaduct rail above the ground: wanted
	mViaMin     = 7.2  // ... least
	mGrade      = 0.040
	mRailDepMin = 7.45 // least depth of the rail under the ground where the tunnel is covered
	mMouthDepth = 6.05 // rail depth at a tunnel mouth (box top flush with the ground: crown 5.3 m over the rail, roof 0.75 m)
	mCrown      = 5.3  // a running cell's crown over the rail top (fam_metro.js CROWN)
	mCellOut    = 2.75 // a cell's outer wall from its track centre (fam_metro.js CELL_OUT): the open cut's half width is sep/2 + this
)

// MetroIn: what the stage reads.
type MetroIn struct {
	Root     string // project root (public/src/kit/metro_styles.js, metroentry_data.js)
	Map      *Map
	Roads    *Roads // stage 3 (road tunnels the lines pass under); nil: none
	TilesDir string // the baked terrain, public/world/tiles
	Ground   func(x, z float64) float64
	Log      func(...any)
}

// MetroOut: the stage's files, ready to write.
type MetroOut struct {
	Net      OD
	Exclude  OD
	Openings OD
	Tiles    map[[2]int]OD
	TileKeys [][2]int // in the order Python creates them (tile files are independent; only for a stable write order)
}

type mPiece struct {
	P    []Pt
	K    []int
	Pair bool
	// after the final resampling
	Q, T             []Pt // centre points, unit tangents
	S                []float64
	KS               []int // kind per sample: 0 tunnel, 1 surface, 2 bridge
	Sep, G, Gs, Gmax []float64
	Y                []float64
	Typ              []int
	Ln               string
}

type mStation struct {
	Osm          OID
	Name, NameEn string
	X, Z         float64
	Piece        int
	S            float64
	Kind         string
	Lp, Wp, Sep  float64
	Island, Esc  bool
	Ground       float64
	S0, S1       float64
	K0, K1       int
	A0, A1       float64
	ID           string
	Cx, Cz       float64
	Ax, Az, Yr   float64
	Xfer         []mXferEnd
	Vest         []*mVest
	Phole        []OD
}

type mXferEnd struct {
	E    int
	Side string
	To   string
}

type metro struct {
	in     MetroIn
	log    func(...any)
	tiles  map[[2]int]*mTile
	run    []*mWay
	yard   []*mWay
	pieces []*mPiece
	stn    []*mStation
	byName map[string]*mStation
	xf     []mXF
	bldg   []*mBldg
}

// ------------------------------------------------------------------------------------------ baked terrain (public/world/tiles/*.bin.gz)
const mNA = 131

type mTile struct {
	h   []float64 // mNA x mNA, row = z
	cov []byte
}

func (m *metro) tileH(tx, tz int) *mTile {
	k := [2]int{tx, tz}
	if t, ok := m.tiles[k]; ok {
		return t
	}
	var t *mTile
	f, err := os.Open(filepath.Join(m.in.TilesDir, fmt.Sprintf("%d_%d.bin.gz", tx, tz)))
	if err == nil {
		z, err := gzip.NewReader(f)
		must(err)
		raw, err := io.ReadAll(z)
		must(err)
		f.Close()
		n := mNA * mNA
		t = &mTile{h: make([]float64, n), cov: raw[2*n : 3*n]}
		d := make([]int64, n)
		for i := 0; i < n; i++ {
			d[i] = int64(int16(binary.LittleEndian.Uint16(raw[2*i:])))
		}
		// column 0 summed down the rows, then every row summed along
		c0 := int64(0)
		for j := 0; j < mNA; j++ {
			c0 += d[j*mNA]
			acc := c0
			t.h[j*mNA] = float64(acc) / 100.0
			for i := 1; i < mNA; i++ {
				acc += d[j*mNA+i]
				t.h[j*mNA+i] = float64(acc) / 100.0
			}
		}
	}
	m.tiles[k] = t
	return t
}

// height: terrain height as the tile builder draws it (bilinear on the 2 m raster); sink: street corridors 0.7 m lower.
func (m *metro) height(x, z float64, sink bool) float64 {
	tx, tz := int(math.Floor(x/T)), int(math.Floor(z/T))
	t := m.tileH(tx, tz)
	if t == nil {
		return m.in.Ground(x, z)
	}
	lx, lz := x-float64(tx)*T, z-float64(tz)*T
	fx := math.Min(math.Max(lx/FCell, 0), 128-1e-4) + 1
	fz := math.Min(math.Max(lz/FCell, 0), 128-1e-4) + 1
	i, j := int(fx), int(fz)
	a, b := fx-float64(i), fz-float64(j)
	h := t.h
	v := (h[j*mNA+i]*(1-a)+h[j*mNA+i+1]*a)*(1-b) + (h[(j+1)*mNA+i]*(1-a)+h[(j+1)*mNA+i+1]*a)*b
	if sink && t.cov[j*mNA+i] == 4 {
		v -= 0.7
	}
	return v
}

// streetAt: true where the baked ground cover is a street corridor.
func (m *metro) streetAt(x, z float64) bool {
	tx, tz := int(math.Floor(x/T)), int(math.Floor(z/T))
	t := m.tileH(tx, tz)
	if t == nil {
		return false
	}
	lx, lz := x-float64(tx)*T, z-float64(tz)*T
	i, j := int(math.RoundToEven(lx/FCell))+1, int(math.RoundToEven(lz/FCell))+1
	j = min(max(j, 0), mNA-1)
	i = min(max(i, 0), mNA-1)
	return t.cov[j*mNA+i] == 4
}

// ------------------------------------------------------------------------------------------ inputs from the game's js files
// metroStyles: the JSON block of public/src/kit/metro_styles.js.
func metroStyles(root string) (map[string]any, error) {
	b, err := os.ReadFile(filepath.Join(root, "public", "src", "kit", "metro_styles.js"))
	if err != nil {
		return nil, err
	}
	i, j := bytes.Index(b, []byte("/*JSON*/")), bytes.Index(b, []byte("/*END*/"))
	if i < 0 || j < i {
		return nil, fmt.Errorf("metro_styles.js: no /*JSON*/ ... /*END*/ block")
	}
	var v map[string]any
	return v, json.Unmarshal(b[i+8:j], &v)
}

type mEntSurvey struct {
	ID       OID      `json:"id"`
	B        *float64 `json:"b"`
	T        *string  `json:"t"`
	Lon, Lat *float64
}

// metroEntrances: ENTRANCES of public/src/kit/metroentry_data.js (the street-entrance survey). The array is plain JSON with
// one record per line and a trailing comma.
func metroEntrances(root string) ([]mEntSurvey, error) {
	b, err := os.ReadFile(filepath.Join(root, "public", "src", "kit", "metroentry_data.js"))
	if err != nil {
		return nil, err
	}
	i := bytes.Index(b, []byte("export const ENTRANCES = ["))
	if i < 0 {
		return nil, fmt.Errorf("metroentry_data.js: no ENTRANCES")
	}
	b = b[i+len("export const ENTRANCES = "):]
	j := bytes.Index(b, []byte("\n];"))
	if j < 0 {
		return nil, fmt.Errorf("metroentry_data.js: ENTRANCES not closed")
	}
	s := strings.TrimRight(strings.TrimSpace(string(b[1:j])), ",")
	var out []mEntSurvey
	if err := json.Unmarshal([]byte("["+s+"]"), &out); err != nil {
		return nil, fmt.Errorf("metroentry_data.js: %v", err)
	}
	return out, nil
}

func tagSet(t map[string]string, k string) bool { v, ok := t[k]; return ok && v != "no" }

// ------------------------------------------------------------------------------------------ the stage
// Metro: stage 9 on the map (with patches), the stage 3 roads and the baked terrain.
func Metro(in MetroIn) (*MetroOut, error) {
	m := &metro{in: in, log: in.Log, tiles: map[[2]int]*mTile{}}
	if m.log == nil {
		m.log = func(...any) {}
	}
	// OSM
	for _, l := range in.Map.Lines {
		t := l.Tags
		if t["railway"] != "subway" {
			continue
		}
		kind := 1
		if tagSet(t, "tunnel") {
			kind = 0
		} else if tagSet(t, "bridge") {
			kind = 2
		}
		w := &mWay{P: ProjAll(l.Pts), kind: kind}
		w.k0, w.k1 = metroLLKey(l.Pts[0]), metroLLKey(l.Pts[len(l.Pts)-1])
		if t["service"] != "" {
			m.yard = append(m.yard, w)
		} else {
			m.run = append(m.run, w)
		}
	}
	m.log("running ways ", len(m.run), " service ways ", len(m.yard))
	m.centrelines()
	m.stations()
	m.alignments()
	if err := m.stationKinds(); err != nil {
		return nil, err
	}
	m.profiles()
	m.structures()
	if err := m.vestibules(); err != nil {
		return nil, err
	}
	holes := m.openCutHoles()
	transfers := m.transfers(holes)
	trains := m.trains()
	yards := m.yards()
	excl := m.exclusions()
	return m.outputs(holes, transfers, trains, yards, excl), nil
}

// Write: the files into buildDir (world/build); installDir (public/world/metro) gets a copy of the tile records when not "".
func (o *MetroOut) Write(buildDir, installDir string) error {
	if err := WritePyJSON(filepath.Join(buildDir, "metro_exclude.json"), o.Exclude, true, 0); err != nil {
		return err
	}
	if err := WritePyJSON(filepath.Join(buildDir, "metro.json"), o.Net, false, -1); err != nil {
		return err
	}
	if err := WritePyJSON(filepath.Join(buildDir, "metro_openings.json"), o.Openings, false, 1); err != nil {
		return err
	}
	for _, dir := range []string{filepath.Join(buildDir, "metro_tiles"), installDir} {
		if dir == "" {
			continue
		}
		os.RemoveAll(dir)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
		for _, k := range o.TileKeys {
			b := PyJSON(o.Tiles[k], false, -1)
			if err := os.WriteFile(filepath.Join(dir, fmt.Sprintf("%d_%d.json", k[0], k[1])), b, 0o644); err != nil {
				return err
			}
		}
	}
	return nil
}

// RunMetro: the stage on a world (map, roads of stage 3, terrain of public/world/tiles), files into world/build and, with
// install, public/world/metro.
func RunMetro(w *World, mp *Map, R *Roads, install bool) error {
	o, err := Metro(MetroIn{Root: w.Root, Map: mp, Roads: R, TilesDir: filepath.Join(w.Out, "tiles"), Ground: w.Ground, Log: w.Log})
	if err != nil {
		return err
	}
	inst := ""
	if install {
		inst = filepath.Join(w.Out, "metro")
	}
	if err := o.Write(w.Build, inst); err != nil {
		return err
	}
	if install {
		w.Log("installed -> ", inst)
	}
	return nil
}
