package game

import (
	"math"
	"testing"
)

// Real-length months over ten years: the simulated monthly means stay near Tashkent's normals, snow is rare and only in
// winter, summer is dry, and the extremes stay inside the records.
func TestClimateNormals(t *testing.T) {
	c := NewClimate(12345, 30)
	var lo, hi, n [12]float64
	var wet, snowDays, snowH [12]float64
	minT, maxT := 99.0, -99.0
	years := 10
	for d := 0; d < 360*years; d++ {
		m, _, _ := c.Date(d)
		dl, dh := 99.0, -99.0
		rained, snowed := false, false
		for h := 0.0; h < 24; h += 0.5 {
			tt := c.Temp(d, h)
			dl, dh = math.Min(dl, tt), math.Max(dh, tt)
			switch c.Weather(d, h) {
			case "rain":
				rained = true
			case "snow":
				snowed = true
				snowH[m] += 0.5
			}
		}
		lo[m] += dl
		hi[m] += dh
		n[m]++
		minT, maxT = math.Min(minT, dl), math.Max(maxT, dh)
		if rained || snowed {
			wet[m]++
		}
		if snowed {
			snowDays[m]++
		}
	}
	totalSnow := 0.0
	for m := 0; m < 12; m++ {
		ml, mh := lo[m]/n[m], hi[m]/n[m]
		t.Logf("%-9s min %5.1f (%5.1f)  max %5.1f (%5.1f)  wet days %4.1f (%2.0f)  snow days %4.1f  snow hours %5.1f", MonthNames[m], ml, climMin[m], mh, climMax[m], wet[m]/float64(years), climWet[m], snowDays[m]/float64(years), snowH[m]/float64(years))
		if math.Abs(ml-climMin[m]) > 2.5 || math.Abs(mh-climMax[m]) > 2.5 {
			t.Errorf("%s: mean min/max %.1f/%.1f, normals %.1f/%.1f", MonthNames[m], ml, mh, climMin[m], climMax[m])
		}
		if m >= 3 && m <= 9 && snowDays[m] > 0 {
			t.Errorf("%s: %v snow days", MonthNames[m], snowDays[m])
		}
		totalSnow += snowDays[m]
	}
	t.Logf("extremes %.1f .. %.1f °C, snow days a year %.1f", minT, maxT, totalSnow/float64(years))
	if minT < -24 || maxT > 45.5 {
		t.Errorf("extremes %.1f .. %.1f outside the records", minT, maxT)
	}
	if totalSnow/float64(years) > 20 || totalSnow == 0 {
		t.Errorf("snow days a year %.1f: should be rare but happen", totalSnow/float64(years))
	}
}

func TestClimateDate(t *testing.T) {
	c := NewClimate(1, 10)
	for _, k := range []struct{ d, m, dom, y int }{{0, 8, 1, 0}, {9, 8, 28, 0}, {10, 9, 1, 0}, {40, 0, 1, 1}, {119, 7, 28, 1}, {120, 8, 1, 1}} {
		m, dom, y := c.Date(k.d)
		if m != k.m || dom != k.dom || y != k.y {
			t.Errorf("day %d: %d %d %d, want %d %d %d", k.d, m, dom, y, k.m, k.dom, k.y)
		}
	}
}

func TestFrostStep(t *testing.T) {
	f := 0.0
	for i := 0; i < 15*60; i++ { // a quarter of an hour of snow
		f = FrostStep(f, "snow", -2, 1)
	}
	if math.Abs(f-15) > 0.01 {
		t.Fatalf("15 minutes of snow: frost %.2f, want 15", f)
	}
	if g := FrostStep(f, "clear", -8, 600); g != f {
		t.Fatalf("hard frost should hold the windows' frost: %.2f -> %.2f", f, g)
	}
	if g := FrostStep(f, "clear", 4, 600); math.Abs(g-(f-20)) > 0.01 && g != 0 {
		t.Fatalf("thaw: %.2f -> %.2f", f, g)
	}
}
