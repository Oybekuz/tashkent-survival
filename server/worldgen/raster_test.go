package worldgen

import "testing"

// FillRing against PIL ImageDraw.polygon(fill=1) on an 8 x 8 image (values from Pillow 13).
func TestFillRingLikePIL(t *testing.T) {
	for _, c := range []struct {
		r    []Pt
		want [8]string
	}{
		{[]Pt{{0.6, 0.6}, {3.4, 0.6}, {3.4, 3.4}, {0.6, 3.4}}, [8]string{"11110000", "11110000", "11110000", "11110000", "00000000", "00000000", "00000000", "00000000"}},
		{[]Pt{{1.5, 1.5}, {5.5, 1.5}, {5.5, 4.5}, {1.5, 4.5}}, [8]string{"00000000", "01111100", "01111100", "01111100", "01111100", "00000000", "00000000", "00000000"}},
		{[]Pt{{0.4, 0.4}, {6.6, 1.4}, {3.0, 6.6}}, [8]string{"10000000", "01111110", "01111100", "00111100", "00111000", "00011000", "00010000", "00000000"}},
	} {
		m := make([]bool, 64)
		FillRing(m, 8, 8, c.r)
		for y := 0; y < 8; y++ {
			got := ""
			for x := 0; x < 8; x++ {
				if m[y*8+x] {
					got += "1"
				} else {
					got += "0"
				}
			}
			if got != c.want[y] {
				t.Errorf("%v row %d: %s want %s", c.r, y, got, c.want[y])
			}
		}
	}
}
