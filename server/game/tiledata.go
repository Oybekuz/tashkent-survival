package game

import (
	"bufio"
	"compress/gzip"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

const TileSize = 256.0

// TileFile is the gameplay data of one tile as written by tools/gamegen.mjs (format version 1, see that file).
type TileFile struct {
	V         int                 `json:"v"`
	Tx        int                 `json:"tx"`
	Tz        int                 `json:"tz"`
	Seed      int64               `json:"seed"`
	Buildings []FileBuilding      `json:"buildings"`
	Segs      []float64           `json:"segs"`    // 10 per segment: x0 z0 x1 z1 y0 y1 type ref block r
	SegPids   []string            `json:"segPids"` // wall piece of each segment ('' = none)
	Surfs     []float64           `json:"surfs"`   // 9 per surface: cx cz ux uz hx hz y gx gz
	Holes     []float64           `json:"holes"`   // 6 per terrain hole (a stair opening, a metro entrance pit): cx cz ux uz hx hz
	Doors     [][]json.RawMessage `json:"doors"`   // id x z ex ez y w kind nx nz outside locked hp [bars [parent]]
	Wins      [][]json.RawMessage `json:"wins"`    // id x z y0 y1 w nx nz broken lock grille [bars]
	Furn      [][]json.RawMessage `json:"furn"`    // id type x z y yaw building piece
	Switches  [][]json.RawMessage `json:"switches"`
	Zout      []float64           `json:"zout"`
	Links     []*Link             `json:"links"`   // ladders and lifts of set pieces (the TV tower)
	Zmet      []float64           `json:"zmet"`    // metro spawn points x y z kind (1 station, 2 tunnel): first population only
	Zev       []float64           `json:"zev"`     // an event scene's infected: x z variant (public/src/events.js): first population only
	Spaces    []*Space            `json:"spaces"`  // metro rooms players build in (metrobuild.go)
	Nobuild   []NoBuild           `json:"nobuild"` // boxes nothing may be built in: parked train cars (metrobuild.go)
	Zin       []float64           `json:"zin"`
	Cars      []float64           `json:"cars"`
	Pop       float64             `json:"pop"`
}

type FileBuilding struct {
	ID     string       `json:"id"`
	Cx     float64      `json:"cx"`
	Cz     float64      `json:"cz"`
	Ux     float64      `json:"ux"`
	Uz     float64      `json:"uz"`
	Nx     int          `json:"nx"`
	Nz     int          `json:"nz"`
	Mask   string       `json:"mask"`
	Y0     float64      `json:"y0"`
	Base   float64      `json:"base"`
	Top    float64      `json:"top"`
	Levels [][2]float64 `json:"levels"`
	K      int          `json:"k"`
	Kind   string       `json:"kind"`
	Doors  []int        `json:"doors"`
	Wins   []int        `json:"wins"`
	Stairs [][8]float64 `json:"stairs"` // bx bz by tx tz ty dx dz
}

func readGz(path string) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	z, err := gzip.NewReader(f)
	if err != nil {
		return nil, err
	}
	defer z.Close()
	return io.ReadAll(z)
}

// ---------------------------------------------------------------------------------------------------- terrain
const (
	terrCell = 2.0
	terrNS   = 129
	terrNA   = 131
)

// Terrain heights of one tile (public/world/tiles/<tx>_<tz>.bin.gz: int16 centimetre deltas with an apron), as decodeBin in tilebuild.js.
type Terrain struct {
	H     []float32
	Cover []uint8 // ground cover class per sample (tilebuild.js COVER), nil in old files
}

func LoadTerrain(root string, tx, tz int) (*Terrain, error) {
	b, err := readGz(filepath.Join(root, "public", "world", "tiles", fmt.Sprintf("%d_%d.bin.gz", tx, tz)))
	if err != nil {
		return nil, err
	}
	if len(b) < terrNA*terrNA*2 {
		return nil, fmt.Errorf("terrain %d_%d: short file", tx, tz)
	}
	d := func(i int) int { return int(int16(binary.LittleEndian.Uint16(b[i*2:]))) }
	h := make([]float32, terrNA*terrNA)
	for j := 0; j < terrNA; j++ {
		var q int
		if j == 0 {
			q = d(0)
		} else {
			q = int(math.Round(float64(h[(j-1)*terrNA])*100)) + d(j*terrNA)
		}
		h[j*terrNA] = float32(q) / 100
		for i := 1; i < terrNA; i++ {
			q += d(j*terrNA + i)
			h[j*terrNA+i] = float32(q) / 100
		}
	}
	t := &Terrain{H: h}
	if len(b) >= terrNA*terrNA*3 {
		t.Cover = append([]uint8(nil), b[terrNA*terrNA*2:terrNA*terrNA*3]...)
	}
	return t, nil
}

// At returns the height at tile-local metres (bilinear), as heightAt in tilebuild.js.
func (t *Terrain) At(x, z float64) float64 {
	fx := math.Min(math.Max(x/terrCell, 0), terrNS-1.0001) + 1
	fz := math.Min(math.Max(z/terrCell, 0), terrNS-1.0001) + 1
	i, j := math.Floor(fx), math.Floor(fz)
	a, b := fx-i, fz-j
	o := int(j)*terrNA + int(i)
	h := t.H
	return (float64(h[o])*(1-a)+float64(h[o+1])*a)*(1-b) + (float64(h[o+terrNA])*(1-a)+float64(h[o+terrNA+1])*a)*b
}

// CoverAt: the ground cover class at tile-local metres (the nearest sample); -1 when unknown.
func (t *Terrain) CoverAt(x, z float64) int {
	if t.Cover == nil {
		return -1
	}
	i := int(math.Round(math.Min(math.Max(x/terrCell, 0), terrNS-1))) + 1
	j := int(math.Round(math.Min(math.Max(z/terrCell, 0), terrNS-1))) + 1
	return int(t.Cover[j*terrNA+i])
}

// ---------------------------------------------------------------------------------------------------- generator pool
// Gen keeps N `node tools/gamegen.mjs` processes and a disk cache (<cache>/<tx>_<tz>.json.gz per world seed).
type Gen struct {
	root, cache string
	seed        int64
	jobs        chan genJob
	mu          sync.Mutex
	busy        map[string][]chan error
}
type genJob struct{ tx, tz int }

func NewGen(root, cacheDir string, seed int64, procs int) *Gen {
	g := &Gen{root: root, cache: filepath.Join(cacheDir, cacheName(root, seed)), seed: seed, jobs: make(chan genJob, 4096), busy: map[string][]chan error{}}
	dropOldCaches(cacheDir, seed, filepath.Base(g.cache))
	for i := 0; i < procs; i++ {
		go g.worker()
	}
	return g
}

// cacheName: the cache folder of a world seed and the city it was generated from. tools/build_world.mjs writes
// world/source.sha256 (map data + patches + generator); a rebuilt city gets a new folder, so no tile of the old city is
// served from the cache.
func cacheName(root string, seed int64) string {
	name := fmt.Sprintf("s%d", seed)
	if b, err := os.ReadFile(filepath.Join(root, "world", "source.sha256")); err == nil {
		if src := strings.TrimSpace(string(b)); len(src) >= 12 {
			name += "-" + src[:12]
		}
	}
	if c := genCodeHash(root); c != "" {
		name += "-" + c
	}
	return name
}

// genCodeHash: 8 hex digits over the code that turns the city into gameplay data (the kit, the tile builder, gamedata.js,
// gamegen.mjs). A change there (a stair moved, a new window field) must not leave the server with tiles the clients no
// longer build the same way.
func genCodeHash(root string) string {
	h := sha256.New()
	n := 0
	for _, pat := range []string{"public/src/kit/*.js", "public/src/w/*.js", "public/src/gamedata.js", "public/src/specialcars.js", "public/src/cartypes.js", "public/src/util.js", "tools/gamegen.mjs"} {
		files, _ := filepath.Glob(filepath.Join(root, pat))
		for _, f := range files { // Glob returns them sorted
			if b, err := os.ReadFile(f); err == nil {
				h.Write([]byte(filepath.Base(f)))
				h.Write(b)
				n++
			}
		}
	}
	if n == 0 {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))[:8]
}

// dropOldCaches removes the cache folders of the same seed made for an earlier city or generator code (only folders named
// s<seed>, s<seed>-<12 hex> or s<seed>-<12 hex>-<8 hex>, only inside the cache folder).
func dropOldCaches(cacheDir string, seed int64, keep string) {
	ents, err := os.ReadDir(cacheDir)
	if err != nil {
		return
	}
	base := fmt.Sprintf("s%d", seed)
	for _, e := range ents {
		n := e.Name()
		if !e.IsDir() || n == keep || !(n == base || (strings.HasPrefix(n, base+"-") && (len(n) == len(base)+13 || len(n) == len(base)+22))) {
			continue
		}
		os.RemoveAll(filepath.Join(cacheDir, n))
	}
}

func (g *Gen) Path(tx, tz int) string {
	return filepath.Join(g.cache, fmt.Sprintf("%d_%d.json.gz", tx, tz))
}

// Exists: is the tile in the map at all?
func (g *Gen) Exists(tx, tz int) bool {
	_, err := os.Stat(filepath.Join(g.root, "public", "world", "tiles", fmt.Sprintf("%d_%d.bin.gz", tx, tz)))
	return err == nil
}

// Load returns the tile's data, generating it first if it is not cached (blocks until done).
func (g *Gen) Load(tx, tz int) (*TileFile, error) {
	p := g.Path(tx, tz)
	if _, err := os.Stat(p); err != nil {
		if err := g.make(tx, tz); err != nil {
			return nil, err
		}
	}
	b, err := readGz(p)
	if err != nil {
		return nil, err
	}
	var t TileFile
	if err := json.Unmarshal(b, &t); err != nil {
		return nil, err
	}
	return &t, nil
}

func (g *Gen) make(tx, tz int) error {
	k := fmt.Sprintf("%d_%d", tx, tz)
	done := make(chan error, 1)
	g.mu.Lock()
	first := len(g.busy[k]) == 0
	g.busy[k] = append(g.busy[k], done)
	g.mu.Unlock()
	if first {
		g.jobs <- genJob{tx, tz}
	}
	return <-done
}

func (g *Gen) worker() {
	for {
		err := g.runProc()
		if err != nil {
			fmt.Fprintln(os.Stderr, "gamegen:", err)
		}
	}
}

// runProc starts one node process and feeds it jobs until it dies.
func (g *Gen) runProc() error {
	cmd := exec.Command("node", filepath.Join(g.root, "tools", "gamegen.mjs"))
	cmd.Dir = g.root
	cmd.Stderr = os.Stderr
	in, _ := cmd.StdinPipe()
	outp, _ := cmd.StdoutPipe()
	if err := cmd.Start(); err != nil {
		return err
	}
	defer cmd.Process.Kill()
	rd := bufio.NewReader(outp)
	if _, err := rd.ReadBytes('\n'); err != nil { // {"ready":true}
		return err
	}
	for j := range g.jobs {
		k := fmt.Sprintf("%d_%d", j.tx, j.tz)
		req, _ := json.Marshal(map[string]any{"tx": j.tx, "tz": j.tz, "seed": g.seed, "out": g.Path(j.tx, j.tz)})
		var res struct {
			Ok    bool   `json:"ok"`
			Error string `json:"error"`
		}
		_, err := in.Write(append(req, '\n'))
		var line []byte
		if err == nil {
			line, err = rd.ReadBytes('\n')
		}
		if err == nil {
			err = json.Unmarshal(line, &res)
		}
		if err == nil && !res.Ok {
			err = fmt.Errorf("tile %s: %s", k, res.Error)
		}
		g.mu.Lock()
		for _, c := range g.busy[k] {
			c <- err
		}
		delete(g.busy, k)
		g.mu.Unlock()
		if err != nil && res.Error == "" {
			return err // the process broke: restart it
		}
	}
	return nil
}
