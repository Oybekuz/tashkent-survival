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
	"runtime"
	"sort"
	"sync"
	"testing"
	"time"
)

// The raster pieces of the bake against PIL / scipy (testdata/bake_cases.json, written by testdata/bake_cases.py with
// tools/.venv/bin/python -I).
func TestBakeRasterLikePython(t *testing.T) {
	b, err := os.ReadFile("testdata/bake_cases.json")
	if err != nil {
		t.Skip("no fixture")
	}
	var c struct {
		Polys []struct {
			Pts []float64
			Img []int
		}
		Lines struct {
			Segs [][4]float64
			Img  []int
		}
		EDT []struct {
			NX, NY    int
			M, IZ, IX []int
			D         []float64
		}
		Gauss struct {
			NX, NY  int
			In, Out []float64
		}
		Spline struct {
			NX, NY          int
			G, R, C, O3, O1 []float64
		}
	}
	must(json.Unmarshal(b, &c))
	const N = 32
	bad := 0
	for k, p := range c.Polys {
		var r []Pt
		for i := 0; i+1 < len(p.Pts); i += 2 {
			r = append(r, Pt{p.Pts[i], p.Pts[i+1]})
		}
		m := make([]bool, N*N)
		PolySpans(N, N, r, func(y, a, b int) {
			for x := a; x <= b; x++ {
				m[y*N+x] = true
			}
		})
		for i, v := range p.Img {
			if m[i] != (v == 1) {
				bad++
				if bad < 5 {
					t.Errorf("polygon %d pixel %d,%d: got %v", k, i%N, i/N, m[i])
				}
			}
		}
	}
	img := make([]int, N*N)
	for k, s := range c.Lines.Segs {
		LinePixels(s[0], s[1], s[2], s[3], N, N, func(x, y int) { img[y*N+x] = k + 1 })
	}
	nbadPoly := bad
	for i, v := range c.Lines.Img {
		if img[i] != v {
			bad++
			if bad < 10 {
				t.Errorf("lines pixel %d,%d: got %d want %d", i%N, i/N, img[i], v)
			}
		}
	}
	nbadLine := bad - nbadPoly
	for k, e := range c.EDT {
		feat := make([]bool, len(e.M))
		for i, v := range e.M {
			feat[i] = v == 0
		}
		d, fz, fx := EDT(feat, e.NX, e.NY)
		for i := range e.M {
			if int(fz[i]) != e.IZ[i] || int(fx[i]) != e.IX[i] || math.Abs(d[i]-e.D[i]) > 1e-12 {
				bad++
				if bad < 15 {
					t.Errorf("edt %d cell %d,%d: got %d,%d want %d,%d", k, i%e.NX, i/e.NX, fx[i], fz[i], e.IX[i], e.IZ[i])
				}
			}
		}
		// every 4th row and column as the water bake uses it
		sz, sx, ox, _ := EDTFeatures(feat, e.NX, e.NY, 4)
		for j := 0; j < e.NY; j += 4 {
			for i := 0; i < e.NX; i += 4 {
				o := (j/4)*ox + i/4
				if sz[o] != fz[j*e.NX+i] || sx[o] != fx[j*e.NX+i] {
					bad++
					t.Errorf("edt %d step 4 at %d,%d differs", k, i, j)
				}
			}
		}
	}
	in := make([]float32, len(c.Gauss.In))
	for i, v := range c.Gauss.In {
		in[i] = float32(v)
	}
	gout := ndGaussian(in, c.Gauss.NX, c.Gauss.NY, 1.5)
	worst := 0.0
	for i, v := range c.Gauss.Out {
		worst = math.Max(worst, math.Abs(float64(gout[i])-v))
	}
	if worst > 2e-6 {
		t.Errorf("gaussian differs by %g", worst)
	}
	g := &Grid{c.Spline.NX, c.Spline.NY, c.Spline.G}
	sp := NewSpline3(g)
	w3, w1 := 0.0, 0.0
	for i := range c.Spline.R {
		w3 = math.Max(w3, math.Abs(sp.At(c.Spline.R[i], c.Spline.C[i])-c.Spline.O3[i]))
		w1 = math.Max(w1, math.Abs(Linear(g, c.Spline.R[i], c.Spline.C[i])-c.Spline.O1[i]))
	}
	if w3 > 1e-9 || w1 > 1e-12 {
		t.Errorf("map_coordinates differs: order 3 by %g, order 1 by %g", w3, w1)
	}
	t.Logf("raster pieces: %d polygons, %d lines, %d distance transforms; gaussian within %.1g, splines within %.1g / %.1g; differing pixels: polygons %d, lines %d, other %d",
		len(c.Polys), len(c.Lines.Segs), len(c.EDT), worst, w3, w1, nbadPoly, nbadLine, bad-nbadPoly-nbadLine)
}

const refDir = "../../data/worldref"

// refTiles: about 30 tiles spread over the map, plus one on a big canal, one at a road tunnel cut and one at the map's edge.
func refTiles(t *testing.T, w *World, in *BakeIn) (pick [][2]int, why map[[2]int]string) {
	tiles := append([][2]int(nil), w.Tiles...)
	sort.Slice(tiles, func(i, j int) bool {
		if tiles[i][1] != tiles[j][1] {
			return tiles[i][1] < tiles[j][1]
		}
		return tiles[i][0] < tiles[j][0]
	})
	set := map[[2]int]bool{}
	for _, tl := range tiles {
		set[tl] = true
	}
	why = map[[2]int]string{}
	for k := 0; k < 30; k++ {
		tl := tiles[(2*k+1)*len(tiles)/60]
		pick, why[tl] = append(pick, tl), "spread"
	}
	tileOf := func(p Pt) [2]int { return [2]int{int(math.Floor(p.X / T)), int(math.Floor(p.Y / T))} }
	for _, wb := range in.Water {
		if wb.Kind == "flow" && clsNum(wb.Cls, 0) == 3 {
			if tl := tileOf(wb.Poly()[0][0][0]); set[tl] {
				pick, why[tl] = append(pick, tl), "canal"
				break
			}
		}
	}
	if len(in.Cuts) > 0 {
		c := in.Cuts[len(in.Cuts)/2]
		tl := tileOf(c.D[len(c.D)/2])
		pick, why[tl] = append(pick, tl), "road cut"
	}
	for _, tl := range tiles {
		if !set[[2]int{tl[0] - 1, tl[1]}] {
			pick, why[tl] = append(pick, tl), "edge"
			break
		}
	}
	return
}

var bakeRef struct {
	once sync.Once
	w    *World
	in   *BakeIn
	err  error
}

func loadBakeRef(t *testing.T) (*World, *BakeIn) {
	if _, err := os.Stat(refDir + "/json/water.json.gz"); err != nil {
		t.Skip("no reference data:", err)
	}
	bakeRef.once.Do(func() {
		w, err := NewWorld("../..")
		if err != nil {
			bakeRef.err = err
			return
		}
		w.Build = refDir + "/build"
		bakeRef.w = w
		bakeRef.in, bakeRef.err = LoadBakeInJSON(w, refDir+"/json", refDir+"/build", nil)
	})
	if bakeRef.err != nil {
		t.Fatal(bakeRef.err)
	}
	return bakeRef.w, bakeRef.in
}

func readTileBin(path string) (q []int32, cover []byte, err error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, nil, err
	}
	defer f.Close()
	z, err := gzip.NewReader(f)
	if err != nil {
		return nil, nil, err
	}
	b, err := io.ReadAll(z)
	if err != nil {
		return nil, nil, err
	}
	n := BakeN * BakeN
	if len(b) != 3*n {
		return nil, nil, fmt.Errorf("%s: %d bytes", path, len(b))
	}
	q = make([]int32, n)
	for y := 0; y < BakeN; y++ {
		for x := 0; x < BakeN; x++ {
			i := y*BakeN + x
			d := int32(int16(binary.LittleEndian.Uint16(b[2*i:])))
			if x > 0 {
				d += q[i-1]
			} else if y > 0 {
				d += q[i-BakeN]
			}
			q[i] = d
		}
	}
	return q, b[2*n:], nil
}

// The bake against the Python build: every tile of the chunks holding the sample tiles.
func TestBakeAgainstPython(t *testing.T) {
	t0 := time.Now()
	w, in := loadBakeRef(t)
	t.Logf("inputs loaded in %.1fs", time.Since(t0).Seconds())
	pick, why := refTiles(t, w, in)
	chunks := map[[2]int]bool{}
	for _, tl := range pick {
		chunks[[2]int{floorDiv(tl[0], bakeChunk) * bakeChunk, floorDiv(tl[1], bakeChunk) * bakeChunk}] = true
	}
	var cl [][2]int
	for c := range chunks {
		cl = append(cl, c)
	}
	sort.Slice(cl, func(i, j int) bool { return cl[i][1] < cl[j][1] || cl[i][1] == cl[j][1] && cl[i][0] < cl[j][0] })
	t1 := time.Now()
	b := NewBaker(in)
	t.Logf("baker prepared in %.1fs", time.Since(t1).Seconds())
	dir := t.TempDir()
	t2 := time.Now()
	workers := runtime.GOMAXPROCS(0)
	var mu sync.Mutex
	var baked [][2]int
	var wg sync.WaitGroup
	next := make(chan [2]int)
	for k := 0; k < workers; k++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for c := range next {
				for tl, tr := range b.BakeChunk(c[0], c[1]) {
					must(tr.Write(dir, tl[0], tl[1]))
					mu.Lock()
					baked = append(baked, tl)
					mu.Unlock()
				}
			}
		}()
	}
	for _, c := range cl {
		next <- c
	}
	close(next)
	wg.Wait()
	el := time.Since(t2).Seconds()
	all := map[[2]int]bool{}
	for _, tl := range w.Tiles {
		all[[2]int{floorDiv(tl[0], bakeChunk) * bakeChunk, floorDiv(tl[1], bakeChunk) * bakeChunk}] = true
	}
	cpu := el * float64(workers)
	t.Logf("%d chunks (%d tiles) in %.1fs on %d workers: %.2f s of CPU per chunk, %.1f ms per tile; the whole map (%d chunks, %d tiles) about %.0f s of CPU",
		len(cl), len(baked), el, workers, cpu/float64(len(cl)), 1000*cpu/float64(len(baked)), len(all), len(w.Tiles),
		cpu/float64(len(cl))*float64(len(all)))
	var n, d1, d2, dbig, cdiff int
	worst := int32(0)
	worstAt := ""
	coverPairs := map[[2]byte]int{}
	for _, tl := range baked {
		name := fmt.Sprintf("%d_%d.bin.gz", tl[0], tl[1])
		gq, gc, err := readTileBin(filepath.Join(dir, name))
		must(err)
		rq, rc, err := readTileBin(filepath.Join(refDir, "public_world", "tiles", name))
		must(err)
		tb, tcov := 0, 0
		var cnt [16]int
		for _, v := range rc {
			cnt[v&15]++
		}
		for i := range gq {
			n++
			d := gq[i] - rq[i]
			if d < 0 {
				d = -d
			}
			switch {
			case d == 0:
			case d <= 1:
				d1++
			case d <= 2:
				d2++
			default:
				dbig++
				tb++
			}
			if d > worst {
				worst, worstAt = d, fmt.Sprintf("tile %v sample %d,%d: go %d python %d cm", tl, i%BakeN, i/BakeN, gq[i], rq[i])
			}
			if gc[i] != rc[i] {
				cdiff++
				tcov++
				coverPairs[[2]byte{gc[i], rc[i]}]++
			}
		}
		if r := why[tl]; r != "" && r != "spread" || tb+tcov > 50 {
			t.Logf("  tile %v %s (python: %d waterbed, %d bank, %d street, %d pad, %d paved samples): heights off by > 2 cm %d, other cover %d",
				tl, why[tl], cnt[CoverWaterbed], cnt[CoverBank], cnt[CoverStreet], cnt[CoverPad], cnt[CoverPaved], tb, tcov)
		}
	}
	pct := func(k int) float64 { return 100 * float64(k) / float64(n) }
	t.Logf("samples %d: heights equal %.3f%%, off by 1 cm %.3f%%, 2 cm %.3f%%, more %.4f%% (worst %s); cover differs %.4f%% %v",
		n, pct(n-d1-d2-dbig), pct(d1), pct(d2), pct(dbig), worstAt, pct(cdiff), coverPairs)
	if pct(dbig) > 0.5 || pct(cdiff) > 0.5 {
		t.Errorf("too many differences")
	}
	// the same tiles from Bake with one worker: byte-identical files
	if len(cl) > 0 {
		c := cl[0]
		dir1 := t.TempDir()
		_, err := b.Bake(dir1, &[4]int{c[0], c[1], c[0] + bakeChunk - 1, c[1] + bakeChunk - 1}, 1, nil)
		must(err)
		fs, _ := os.ReadDir(dir1)
		for _, f := range fs {
			a, _ := os.ReadFile(filepath.Join(dir1, f.Name()))
			bb, _ := os.ReadFile(filepath.Join(dir, f.Name()))
			if !bytes.Equal(a, bb) {
				t.Errorf("%s differs between one worker and %d", f.Name(), workers)
			}
		}
	}
}
