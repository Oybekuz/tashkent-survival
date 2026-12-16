package game

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"runtime/pprof"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// TestTileMemory: heap kept per loaded tile. Loads the cached tile files of a game data folder as the server does and
// prints the live heap per tile (a measuring aid, skipped unless TILEMEM names the folder):
//
//	TILEMEM=../data/gamedata/s1-xxxx [TILEMEM_N=60] go test ./game/ -run TestTileMemory -v
func TestTileMemory(t *testing.T) {
	dir := os.Getenv("TILEMEM")
	if dir == "" {
		t.Skip("TILEMEM not set")
	}
	n := 60
	if v, err := strconv.Atoi(os.Getenv("TILEMEM_N")); err == nil {
		n = v
	}
	names, _ := filepath.Glob(filepath.Join(dir, "*.json.gz"))
	sort.Strings(names)
	if len(names) > n {
		names = names[:n]
	}
	heap := func() uint64 {
		runtime.GC()
		runtime.GC()
		var s runtime.MemStats
		runtime.ReadMemStats(&s)
		return s.HeapAlloc
	}
	m := NewMap()
	h0 := heap()
	segs := 0
	for _, p := range names {
		k := strings.TrimSuffix(filepath.Base(p), ".json.gz")
		var tx, tz int
		if i := strings.LastIndex(k, "_"); i > 0 {
			tx, _ = strconv.Atoi(k[:i])
			tz, _ = strconv.Atoi(k[i+1:])
		}
		b, err := readGz(p)
		if err != nil {
			t.Fatal(err)
		}
		var f TileFile
		if err := json.Unmarshal(b, &f); err != nil {
			t.Fatal(err)
		}
		terr, _ := LoadTerrain("../..", tx, tz)
		tl := m.Load(&f, terr, nil)
		segs += len(tl.segs)
	}
	h1 := heap()
	per := float64(h1-h0) / float64(len(names)) / 1e6
	fl := 0 // segments whose numbers are not whole millimetres (doors, windows: worked out from the file's numbers)
	for _, tl := range m.Tiles {
		for _, s := range tl.segs {
			if s.fl {
				fl++
			}
		}
	}
	t.Logf("%d tiles: %.2f MB per tile, %d segments per tile (%d kept as float64)", len(names), per, segs/len(names), fl/len(names))
	if p := os.Getenv("TILEMEM_PROF"); p != "" { // a heap profile with the tiles loaded: go tool pprof -list 'Map..Load' <file>
		f, _ := os.Create(p)
		pprof.WriteHeapProfile(f)
		f.Close()
	}
	runtime.KeepAlive(m)
}
