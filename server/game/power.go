package game

// The city power grid, decided by the server: the same schedule as public/src/w/power.js (the browser draws lights from the same
// numbers, so both must agree: TestPowerParity). Every district runs through normal -> rolling outages -> brownout -> blackout;
// the outskirts fail first, the government centre last. The server's config can switch the whole grid on or off, move the
// days, or force single districts on or off (PowerConf).

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sync"
)

const hourDay = 1.0 / 24

var lastDistricts = []string{"Mirobod", "Yakkasaroy", "Shayxontohur"}

// PowerConf: how the grid behaves (server config "power").
//
//	mode:   "schedule" (districts fail one by one), "on" (never fails), "off" (no power from the start)
//	first / last: day range of the final blackouts (schedule)
//	seed:   0 = the world seed
//	over:   district name -> "on" | "off": forced, whatever the mode
type PowerConf struct {
	Mode  string            `json:"mode"`
	First float64           `json:"first"`
	Last  float64           `json:"last"`
	Seed  uint32            `json:"seed"`
	Over  map[string]string `json:"over,omitempty"`
}

type district struct {
	Name        string
	Fail, Brown float64
	Outs        [][2]float64
}

type Power struct {
	Conf  PowerConf
	Names []string
	seed  uint32
	d     []district
	over  map[int]float64
}

func powerHash(a, b, c uint32) float64 {
	h := a*374761393 + b*668265263 + c*2246822519
	h = (h ^ (h >> 13)) * 1274126177
	return float64(h^(h>>16)) / 4294967296
}

// NewPower makes the schedule for these districts (index 0 = the outskirts).
func NewPower(names []string, conf PowerConf, worldSeed uint32) *Power {
	p := &Power{Conf: conf, Names: names, seed: conf.Seed, over: map[int]float64{}}
	if p.seed == 0 {
		p.seed = worldSeed
	}
	first, last := conf.First, conf.Last
	if first <= 0 && last <= 0 {
		first, last = 3, 21
	}
	R := mulberry32(p.seed ^ 0x9e3779b9)
	isLast := func(n string) bool {
		for _, l := range lastDistricts {
			if l == n {
				return true
			}
		}
		return false
	}
	var mid, late []int
	for i, n := range names {
		if i > 0 && !isLast(n) {
			mid = append(mid, i)
		}
		if isLast(n) {
			late = append(late, i)
		}
	}
	for i := len(mid) - 1; i > 0; i-- {
		j := int(math.Floor(R() * float64(i+1)))
		mid[i], mid[j] = mid[j], mid[i]
	}
	order := append(append([]int{0}, mid...), late...)
	n := len(order)
	p.d = make([]district, len(names))
	for k, di := range order {
		var fail float64
		if di == 0 {
			fail = first + R()*1.5
		} else {
			fail = first + 1.5 + (last-first-1.5)*(float64(k)/math.Max(1, float64(n-1))) + (R()-0.5)*1.2
		}
		brown := fail - (0.6 + R()*1.0)
		var outs [][2]float64
		t := 1.5 + R()*1.5
		for t < brown-0.4 {
			l := (2 + R()*7) * hourDay
			outs = append(outs, [2]float64{t, t + l})
			t += l + 0.8 + R()*2.5
		}
		p.d[di] = district{Name: names[di], Fail: fail, Brown: brown, Outs: outs}
	}
	for name, v := range conf.Over {
		for i, nm := range names {
			if nm == name {
				if v == "on" {
					p.over[i] = 1
				} else if v == "off" {
					p.over[i] = 0
				}
			}
		}
	}
	return p
}

// Level: supply of a district at time t (days since the outbreak): 0 dark .. 1 normal.
func (p *Power) Level(di int, t float64) float64 {
	if v, ok := p.over[di]; ok {
		return v
	}
	switch p.Conf.Mode {
	case "on":
		return 1
	case "off":
		return 0
	}
	if di < 0 || di >= len(p.d) {
		di = 0
	}
	if len(p.d) == 0 {
		return 1
	}
	d := p.d[di]
	if t >= d.Fail {
		return 0
	}
	for _, o := range d.Outs {
		if t >= o[0] && t < o[1] {
			return 0
		}
	}
	if t >= d.Brown {
		slot := uint32(math.Floor(t * 144))
		r, k := powerHash(p.seed, uint32(di), slot), (t-d.Brown)/(d.Fail-d.Brown)
		if r < 0.12+0.45*k {
			return 0
		}
		return 0.45 + 0.4*powerHash(p.seed, uint32(di), slot+99991)
	}
	return 1
}

// State: on | outage | brownout | blackout (for notices).
func (p *Power) State(di int, t float64) string {
	if p.Level(di, t) <= 0 {
		if _, ok := p.over[di]; ok || p.Conf.Mode == "off" {
			return "blackout"
		}
		if di >= 0 && di < len(p.d) && t >= p.d[di].Fail {
			return "blackout"
		}
		return "outage"
	}
	if p.Conf.Mode == "schedule" || p.Conf.Mode == "" {
		if di >= 0 && di < len(p.d) && t >= p.d[di].Brown {
			if _, ok := p.over[di]; !ok {
				return "brownout"
			}
		}
	}
	return "on"
}

// FailDay: when a district goes dark for good (loot in fridges spoils from then on); a big number if never.
func (p *Power) FailDay(di int) float64 {
	if v, ok := p.over[di]; ok {
		if v > 0 {
			return 1e6
		}
		return 0
	}
	switch p.Conf.Mode {
	case "on":
		return 1e6
	case "off":
		return 0
	}
	if di < 0 || di >= len(p.d) {
		di = 0
	}
	if len(p.d) == 0 {
		return 1e6
	}
	return p.d[di].Fail
}

// ---------------------------------------------------------------------------------------------------- districts
// District rasters per tile (16 m cells, run-length coded) from public/world/tiles/<tx>_<tz>.json "dz", read on demand.
type Districts struct {
	root  string
	mu    sync.Mutex
	tiles map[string][]int
}

func NewDistricts(root string) *Districts { return &Districts{root: root, tiles: map[string][]int{}} }

// At: the district index at a world position (0 = outskirts or unknown).
func (d *Districts) At(x, z float64) int {
	tx, tz := int(math.Floor(x/TileSize)), int(math.Floor(z/TileSize))
	k := fmt.Sprintf("%d_%d", tx, tz)
	d.mu.Lock()
	dz, ok := d.tiles[k]
	if !ok {
		var f struct {
			Dz []int `json:"dz"`
		}
		if b, err := os.ReadFile(filepath.Join(d.root, "public", "world", "tiles", k+".json")); err == nil {
			_ = json.Unmarshal(b, &f)
		}
		dz = f.Dz
		d.tiles[k] = dz
	}
	d.mu.Unlock()
	if dz == nil {
		return 0
	}
	lx, lz := x-float64(tx)*TileSize, z-float64(tz)*TileSize
	i := int(math.Min(15, math.Max(0, math.Floor(lx/16))))
	j := int(math.Min(15, math.Max(0, math.Floor(lz/16))))
	c := j*16 + i
	for p := 0; p+1 < len(dz); p += 2 {
		if c < dz[p+1] {
			return dz[p]
		}
		c -= dz[p+1]
	}
	return 0
}
