package worldgen

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"
)

// recordSet: the records of a tile value (an array of records) as canonical strings, rings rotated to their smallest point
// and turned one way, so that records differing only in where a ring starts compare equal.
func recordSet(v []byte) ([]string, error) {
	n, err := ParseJNode(v)
	if err != nil {
		return nil, err
	}
	var out []string
	canon := func(r *JNode, step int) string {
		k := len(r.Arr) / step
		best := ""
		for _, rev := range []bool{false, true} {
			for s := 0; s < k; s++ {
				var b strings.Builder
				for i := 0; i < k; i++ {
					j := (s + i) % k
					if rev {
						j = (s - i + k) % k
					}
					for c := 0; c < step; c++ {
						b.WriteString(r.Arr[j*step+c].Num)
						b.WriteByte(',')
					}
				}
				if best == "" || b.String() < best {
					best = b.String()
				}
			}
		}
		return best
	}
	for _, rec := range n.Arr {
		var b bytes.Buffer
		if rec.Kind != 'a' {
			rec.Write(&b)
			out = append(out, b.String())
			continue
		}
		step := 2
		if len(rec.Arr) > 0 && rec.Arr[0].Kind == 'n' {
			step = 3 // water records: kind, cls, rings of x, z, y
		}
		for _, c := range rec.Arr {
			if c.Kind == 'a' && len(c.Arr) > 0 && c.Arr[0].Kind == 'n' {
				b.WriteString("[" + canon(c, step) + "]")
			} else {
				c.Write(&b)
			}
			b.WriteByte(';')
		}
		out = append(out, b.String())
	}
	sort.Strings(out)
	return out, nil
}

// The pack against the Python build: every tile JSON and meta.json.
func TestPackAgainstPython(t *testing.T) {
	w, in := loadBakeRef(t)
	t0 := time.Now()
	pi := &PackIn{W: w, Water: in.Water, Flow: in.Flow, Table: in.Table, Log: func(a ...any) { t.Log(a...) }}
	for _, name := range []string{"s3_roads_tiles", "s5_street_tiles", "s6_objects_tiles", "s8_buildings_tiles"} {
		st, err := ReadStageTilesJSON(filepath.Join(refDir, "json", name+".json.gz"))
		must(err)
		pi.Stages = append(pi.Stages, st)
	}
	rc, err := ReadRoadCutsJSON(filepath.Join(refDir, "json", "roadcuts.json.gz"))
	must(err)
	pi.Foot = rc.Foot
	pi.District, err = ReadDistricts("../..")
	must(err)
	if b, err := os.ReadFile(filepath.Join(refDir, "build", "building_stats.json")); err == nil {
		pi.Stats, err = ParseJNode(b)
		must(err)
	}
	t.Logf("inputs read in %.1fs", time.Since(t0).Seconds())
	t1 := time.Now()
	tiles, meta, err := Pack(pi)
	must(err)
	t2 := time.Now()
	dir := t.TempDir()
	total, err := WritePack(dir, w.Tiles, tiles, meta)
	must(err)
	t.Logf("packed %d tiles in %.1fs, %.1f MB of JSON written in %.1fs", len(tiles), t2.Sub(t1).Seconds(), float64(total)/1e6,
		time.Since(t2).Seconds())
	same, keys, keyBad, recSame, recOrder := 0, 0, map[string]int{}, map[string]int{}, map[string]int{}
	var recGo, recPy, recMiss int
	ex := map[string]string{}
	for _, tl := range w.Tiles {
		name := fmt.Sprintf("%d_%d.json", tl[0], tl[1])
		got, err := os.ReadFile(filepath.Join(dir, "tiles", name))
		must(err)
		want, err := os.ReadFile(filepath.Join(refDir, "public_world", "tiles", name))
		must(err)
		if bytes.Equal(got, want) {
			same++
			keys += len(tiles[tl].Keys)
			continue
		}
		rn, err := ParseJNode(want)
		must(err)
		if ap := rn.Get("ap"); ap != nil { // the aprons stage (s11_aprons.py) adds 'ap' after the pack
			k := 0
			for k < len(rn.Keys) && rn.Keys[k] != "ap" {
				k++
			}
			rn.Keys = append(rn.Keys[:k:k], rn.Keys[k+1:]...)
			rn.Vals = append(rn.Vals[:k:k], rn.Vals[k+1:]...)
			var b bytes.Buffer
			rn.Write(&b)
			if bytes.Equal(got, b.Bytes()) {
				same++
				keys += len(tiles[tl].Keys)
				continue
			}
		}
		gd := tiles[tl]
		if strings.Join(gd.Keys, ",") != strings.Join(rn.Keys, ",") {
			keyBad["(key order)"]++
			ex["(key order)"] = fmt.Sprintf("%v: go %v python %v", tl, gd.Keys, rn.Keys)
		}
		for i, k := range rn.Keys {
			keys++
			var rb bytes.Buffer
			rn.Vals[i].Write(&rb)
			gv := gd.Vals[k]
			if bytes.Equal(gv, rb.Bytes()) {
				continue
			}
			gs, err1 := recordSet(gv)
			rs, err2 := recordSet(rb.Bytes())
			if err1 == nil && err2 == nil && strings.Join(gs, "|") == strings.Join(rs, "|") {
				recOrder[k]++ // the same records, other order or ring start
				continue
			}
			keyBad[k]++
			if os.Getenv("PACK_DIFF") != "" { // the records only one side has
				cnt := map[string]int{}
				for _, s := range gs {
					cnt[s]++
				}
				for _, s := range rs {
					cnt[s]--
				}
				for s, c := range cnt {
					if c != 0 {
						t.Logf("%v %s %+d: %s", tl, k, c, s)
					}
				}
			}
			if ex[k] == "" {
				ex[k] = fmt.Sprintf("%v: go %.300s\n      python %.300s", tl, gv, rb.Bytes())
			}
			m := map[string]int{}
			for _, s := range rs {
				m[s]++
			}
			recPy += len(rs)
			recGo += len(gs)
			for _, s := range gs {
				if m[s] > 0 {
					m[s]--
					recSame[k]++
				}
			}
			for _, c := range m {
				recMiss += c
			}
		}
	}
	t.Logf("tiles byte-identical %d of %d; values (keys) %d; same records in another order or ring start: %v; differing values: %v",
		same, len(w.Tiles), keys, recOrder, keyBad)
	t.Logf("in the differing values: python %d records, go %d, in common %v, python's not matched %d", recPy, recGo, recSame, recMiss)
	for k, e := range ex {
		t.Logf("  %s: %s", k, e)
	}
	wantMeta, err := os.ReadFile(filepath.Join(refDir, "public_world", "meta.json"))
	must(err)
	if !bytes.Equal(meta, wantMeta) {
		i := 0
		for i < len(meta) && i < len(wantMeta) && meta[i] == wantMeta[i] {
			i++
		}
		t.Errorf("meta.json differs at byte %d: go %q python %q", i, meta[max(0, i-40):min(len(meta), i+80)], wantMeta[max(0, i-40):min(len(wantMeta), i+80)])
	} else {
		t.Logf("meta.json byte-identical (%d bytes)", len(meta))
	}
	bad := 0
	for _, n := range keyBad {
		bad += n
	}
	if bad > keys/500 {
		t.Errorf("too many differing values: %d of %d", bad, keys)
	}
}
