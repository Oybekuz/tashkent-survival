package worldgen

import (
	"math"
	"sort"
)

// Raster helpers (the scipy.ndimage / PIL calls of the Python stages). Masks are row-major []bool of nx * ny.

// BoxSum: the sum over a k x k window centred on each cell, zero outside (ndimage.convolve with ones, mode 'constant').
func BoxSum(g []float64, nx, ny, k int) []float64 {
	r := k / 2
	tmp := make([]float64, nx*ny)
	for y := 0; y < ny; y++ {
		for x := 0; x < nx; x++ {
			s := 0.0
			for d := -r; d <= r; d++ {
				if xx := x + d; xx >= 0 && xx < nx {
					s += g[y*nx+xx]
				}
			}
			tmp[y*nx+x] = s
		}
	}
	out := make([]float64, nx*ny)
	for y := 0; y < ny; y++ {
		for x := 0; x < nx; x++ {
			s := 0.0
			for d := -r; d <= r; d++ {
				if yy := y + d; yy >= 0 && yy < ny {
					s += tmp[yy*nx+x]
				}
			}
			out[y*nx+x] = s
		}
	}
	return out
}

// Dilate8: binary dilation by a 3 x 3 square (separable: rows, then columns).
func Dilate8(m []bool, nx, ny int) []bool {
	tmp := make([]bool, len(m))
	for y := 0; y < ny; y++ {
		row, out := m[y*nx:(y+1)*nx], tmp[y*nx:(y+1)*nx]
		for x := 0; x < nx; x++ {
			out[x] = row[x] || (x > 0 && row[x-1]) || (x+1 < nx && row[x+1])
		}
	}
	out := make([]bool, len(m))
	for y := 0; y < ny; y++ {
		o := out[y*nx : (y+1)*nx]
		c := tmp[y*nx : (y+1)*nx]
		copy(o, c)
		if y > 0 {
			u := tmp[(y-1)*nx : y*nx]
			for x := range o {
				o[x] = o[x] || u[x]
			}
		}
		if y+1 < ny {
			d := tmp[(y+1)*nx : (y+2)*nx]
			for x := range o {
				o[x] = o[x] || d[x]
			}
		}
	}
	return out
}

// Erode8: binary erosion by a 3 x 3 square, outside counting as empty (ndimage border_value 0).
func Erode8(m []bool, nx, ny int) []bool {
	out := make([]bool, len(m))
	for y := 1; y < ny-1; y++ {
		for x := 1; x < nx-1; x++ {
			ok := true
			for dy := -1; dy <= 1 && ok; dy++ {
				for dx := -1; dx <= 1; dx++ {
					if !m[(y+dy)*nx+x+dx] {
						ok = false
						break
					}
				}
			}
			out[y*nx+x] = ok
		}
	}
	return out
}

// Label4: connected regions of true cells (4-neighbour, ndimage.label's default); 0 = background, regions 1..n.
func Label4(m []bool, nx, ny int) ([]int32, int) {
	lab := make([]int32, len(m))
	n := int32(0)
	stack := make([]int32, 0, 1024)
	for i, v := range m {
		if !v || lab[i] != 0 {
			continue
		}
		n++
		lab[i] = n
		stack = append(stack[:0], int32(i))
		for len(stack) > 0 {
			c := int(stack[len(stack)-1])
			stack = stack[:len(stack)-1]
			x := c % nx
			if x+1 < nx && m[c+1] && lab[c+1] == 0 {
				lab[c+1] = n
				stack = append(stack, int32(c+1))
			}
			if x > 0 && m[c-1] && lab[c-1] == 0 {
				lab[c-1] = n
				stack = append(stack, int32(c-1))
			}
			if c+nx < len(m) && m[c+nx] && lab[c+nx] == 0 {
				lab[c+nx] = n
				stack = append(stack, int32(c+nx))
			}
			if c >= nx && m[c-nx] && lab[c-nx] == 0 {
				lab[c-nx] = n
				stack = append(stack, int32(c-nx))
			}
		}
	}
	return lab, int(n)
}

// FillRing: fill a polygon given in pixel units as PIL ImageDraw.polygon(fill) does: corners cut to whole pixels, every pixel
// whose centre (whole coordinates) lies inside or on the outline.
func FillRing(m []bool, nx, ny int, r []Pt) {
	n := len(r)
	if n < 2 {
		return
	}
	type edge struct{ ax, ay, bx, by, y0, y1 float64 }
	es := make([]edge, 0, n)
	y0, y1 := math.Inf(1), math.Inf(-1)
	for i := 0; i < n; i++ {
		a, b := r[i], r[(i+1)%n]
		ax, ay, bx, by := math.Trunc(a.X), math.Trunc(a.Y), math.Trunc(b.X), math.Trunc(b.Y)
		e := edge{ax, ay, bx, by, math.Min(ay, by), math.Max(ay, by)}
		if e.y1 < 0 || e.y0 > float64(ny-1) {
			continue
		}
		es = append(es, e)
		y0, y1 = math.Min(y0, e.y0), math.Max(y1, e.y1)
	}
	if len(es) == 0 {
		return
	}
	sort.Slice(es, func(i, j int) bool { return es[i].y0 < es[j].y0 })
	set := func(x, y int) {
		if x >= 0 && x < nx {
			m[y*nx+x] = true
		}
	}
	span := func(xl, xr float64, y int) {
		a, b := int(math.Max(math.Floor(xl+0.5), 0)), int(math.Min(math.Ceil(xr-0.5), float64(nx-1)))
		row := m[y*nx : (y+1)*nx]
		for x := a; x <= b; x++ {
			row[x] = true
		}
	}
	lo, hi := int(math.Max(math.Ceil(y0), 0)), int(math.Min(y1, float64(ny-1)))
	var xs []float64
	var act []int
	next := 0
	for y := lo; y <= hi; y++ {
		fy := float64(y)
		for next < len(es) && es[next].y0 <= fy {
			act = append(act, next)
			next++
		}
		xs = xs[:0]
		k := 0
		for _, i := range act {
			e := &es[i]
			if e.y1 < fy {
				continue
			}
			act[k] = i
			k++
			if e.ay == e.by {
				span(math.Min(e.ax, e.bx), math.Max(e.ax, e.bx), y)
				continue
			}
			x := e.ax + (fy-e.ay)*(e.bx-e.ax)/(e.by-e.ay)
			set(int(math.Floor(x+0.5)), y) // the outline
			if fy < e.y1 {                 // half-open for the inside spans
				xs = append(xs, x)
			}
		}
		act = act[:k]
		sortFloats(xs)
		for i := 0; i+1 < len(xs); i += 2 {
			span(xs[i], xs[i+1], y)
		}
	}
}

func sortFloats(a []float64) {
	for i := 1; i < len(a); i++ {
		for j := i; j > 0 && a[j] < a[j-1]; j-- {
			a[j], a[j-1] = a[j-1], a[j]
		}
	}
}

// Median: as numpy (the mean of the two middle values for an even count).
func Median(v []float64) float64 {
	if len(v) == 0 {
		return math.NaN()
	}
	s := append([]float64(nil), v...)
	sortFloatsQ(s)
	n := len(s)
	if n%2 == 1 {
		return s[n/2]
	}
	return (s[n/2-1] + s[n/2]) / 2
}

func sortFloatsQ(a []float64) { sort.Float64s(a) }
