package worldgen

import "math"

// The scipy.ndimage pieces of the terrain bake, written to give the same numbers: the exact Euclidean feature transform
// (distance_transform_edt with return_indices, same tie-breaking), gaussian_filter (mode 'reflect', truncate 4) and
// map_coordinates of order 3 (cubic B-spline with the prefilter) and order 1, both with mode 'nearest'.

// EDTFeatures: for every cell the nearest cell where feat is true (the zeros of the input of distance_transform_edt), as
// scipy's Voronoi feature transform finds it (columns first, then rows; ties go to the lower index). Only every step-th row
// and column is returned (step 1: all): fz, fx are oy x ox with ox = ceil(nx / step), oy = ceil(ny / step); -1 where the
// image has no feature at all.
func EDTFeatures(feat []bool, nx, ny, step int) (fz, fx []int32, ox, oy int) {
	ox, oy = (nx+step-1)/step, (ny+step-1)/step
	// pass 1, along each column: the nearest feature row (ties: the upper one), kept for the rows that are returned
	up := make([]int32, nx)
	for i := range up {
		up[i] = -1
	}
	col := make([]int32, oy*nx) // nearest above (forward sweep), then the answer
	for y := 0; y < ny; y++ {
		row := feat[y*nx : (y+1)*nx]
		for x, f := range row {
			if f {
				up[x] = int32(y)
			}
		}
		if y%step == 0 {
			copy(col[(y/step)*nx:], up)
		}
	}
	down := up
	for i := range down {
		down[i] = -1
	}
	for y := ny - 1; y >= 0; y-- {
		row := feat[y*nx : (y+1)*nx]
		for x, f := range row {
			if f {
				down[x] = int32(y)
			}
		}
		if y%step == 0 {
			c := col[(y/step)*nx : (y/step+1)*nx]
			for x := range c {
				u, d := c[x], down[x]
				if d >= 0 && (u < 0 || int32(y)-u > d-int32(y)) {
					c[x] = d
				}
			}
		}
	}
	// pass 2, along each returned row: the lower envelope of the column answers (scipy's _VoronoiFT)
	fz, fx = make([]int32, ox*oy), make([]int32, ox*oy)
	g := make([]int32, nx)
	for k := 0; k < oy; k++ {
		y := int64(k * step)
		fr := col[k*nx : (k+1)*nx]
		sq := func(i int32) int64 { d := int64(fr[i]) - y; return d * d }
		l := -1
		for ii := 0; ii < nx; ii++ {
			if fr[ii] < 0 {
				continue
			}
			wR := sq(int32(ii))
			for l >= 1 {
				i1, i2 := g[l], g[l-1]
				a, b := int64(i1-i2), int64(ii)-int64(i1)
				uR, vR := sq(i2), sq(i1)
				c := a + b
				if c*vR-b*uR-a*wR-a*b*c <= 0 {
					break
				}
				l--
			}
			l++
			g[l] = int32(ii)
		}
		maxl := l
		oz, oxr := fz[k*ox:(k+1)*ox], fx[k*ox:(k+1)*ox]
		if maxl < 0 {
			for i := range oz {
				oz[i], oxr[i] = -1, -1
			}
			continue
		}
		l = 0
		for ii := 0; ii < nx; ii++ {
			dx := int64(g[l]) - int64(ii)
			d1 := sq(g[l]) + dx*dx
			for l < maxl {
				dx = int64(g[l+1]) - int64(ii)
				d2 := sq(g[l+1]) + dx*dx
				if d1 <= d2 {
					break
				}
				d1 = d2
				l++
			}
			if ii%step == 0 {
				oz[ii/step], oxr[ii/step] = fr[g[l]], g[l]
			}
		}
	}
	return
}

// EDT: distance_transform_edt(~feat, return_indices=True) on the full grid: distances in cells and the nearest feature cell.
func EDT(feat []bool, nx, ny int) (d []float64, fz, fx []int32) {
	fz, fx, _, _ = EDTFeatures(feat, nx, ny, 1)
	d = make([]float64, nx*ny)
	for y := 0; y < ny; y++ {
		for x := 0; x < nx; x++ {
			i := y*nx + x
			a, b := float64(int(fz[i])-y), float64(int(fx[i])-x)
			d[i] = math.Sqrt(a*a + b*b)
		}
	}
	return
}

// GaussianKernel: scipy's _gaussian_kernel1d(sigma, 0, int(4 * sigma + 0.5)), summed as numpy does.
func ndGaussianKernel(sigma float64) []float64 {
	r := int(4*sigma + 0.5)
	w := make([]float64, 2*r+1)
	c2 := -0.5 / (sigma * sigma)
	for i := range w {
		x := float64(i - r)
		w[i] = math.Exp(x * (0 + x*c2))
	}
	s := ndPairwiseSum(w)
	for i := range w {
		w[i] /= s
	}
	return w
}

// pairwiseSum: numpy's float sum (eight partial sums for 8..128 values, then the rest in order).
func ndPairwiseSum(a []float64) float64 {
	n := len(a)
	if n < 8 {
		s := 0.0
		for _, v := range a {
			s += v
		}
		return s
	}
	if n <= 128 {
		var r [8]float64
		copy(r[:], a[:8])
		i := 8
		for ; i < n-n%8; i += 8 {
			for j := 0; j < 8; j++ {
				r[j] += a[i+j]
			}
		}
		s := ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]))
		for ; i < n; i++ {
			s += a[i]
		}
		return s
	}
	m := n / 2
	m -= m % 8
	return ndPairwiseSum(a[:m]) + ndPairwiseSum(a[m:])
}

// reflectIdx: mode 'reflect' (d c b a | a b c d | d c b a).
func reflectIdx(i, n int) int {
	for i < 0 || i >= n {
		if i < 0 {
			i = -i - 1
		} else {
			i = 2*n - i - 1
		}
	}
	return i
}

// Gaussian: ndimage.gaussian_filter of a float32 image (axis 0, then axis 1; the result of each pass rounded to float32).
func ndGaussian(in []float32, nx, ny int, sigma float64) []float32 {
	w := ndGaussianKernel(sigma)
	r := len(w) / 2
	fw := w[r:] // symmetric: fw[j] for offsets +-j
	tmp := make([]float32, nx*ny)
	line := make([]float64, max(nx, ny)+2*r)
	// axis 0 (down the columns)
	for x := 0; x < nx; x++ {
		for i := -r; i < ny+r; i++ {
			line[i+r] = float64(in[reflectIdx(i, ny)*nx+x])
		}
		for y := 0; y < ny; y++ {
			p := y + r
			s := line[p] * fw[0]
			for j := r; j >= 1; j-- {
				s += (line[p-j] + line[p+j]) * fw[j]
			}
			tmp[y*nx+x] = float32(s)
		}
	}
	out := make([]float32, nx*ny)
	for y := 0; y < ny; y++ {
		row := tmp[y*nx : (y+1)*nx]
		for i := -r; i < nx+r; i++ {
			line[i+r] = float64(row[reflectIdx(i, nx)])
		}
		o := out[y*nx : (y+1)*nx]
		for x := 0; x < nx; x++ {
			p := x + r
			s := line[p] * fw[0]
			for j := r; j >= 1; j-- {
				s += (line[p-j] + line[p+j]) * fw[j]
			}
			o[x] = float32(s)
		}
	}
	return out
}

// Spline3: the coefficients of ndimage.map_coordinates(g, ..., order=3, mode='nearest'): the grid padded by 12 copies of
// its edge, then spline_filter (mode 'nearest') along rows and columns. Build once, sample many times.
type Spline3 struct {
	NX, NY int // padded size
	C      []float64
}

const splinePad = 12

func NewSpline3(g *Grid) *Spline3 {
	nx, ny := g.NX+2*splinePad, g.NY+2*splinePad
	s := &Spline3{nx, ny, make([]float64, nx*ny)}
	for y := 0; y < ny; y++ {
		sy := min(max(y-splinePad, 0), g.NY-1)
		for x := 0; x < nx; x++ {
			sx := min(max(x-splinePad, 0), g.NX-1)
			s.C[y*nx+x] = g.V[sy*g.NX+sx]
		}
	}
	z := math.Sqrt(3) - 2
	line := make([]float64, max(nx, ny))
	for x := 0; x < nx; x++ { // axis 0
		l := line[:ny]
		for y := range l {
			l[y] = s.C[y*nx+x]
		}
		splineLine(l, z)
		for y := range l {
			s.C[y*nx+x] = l[y]
		}
	}
	for y := 0; y < ny; y++ { // axis 1
		splineLine(s.C[y*nx:(y+1)*nx], z)
	}
	return s
}

// splineLine: ni_splines.c apply_filter for one pole with the 'reflect' end conditions ('nearest' uses them).
func splineLine(c []float64, z float64) {
	n := len(c)
	if n == 1 {
		return
	}
	gain := (1 - z) * (1 - 1/z)
	for i := range c {
		c[i] *= gain
	}
	// causal init (reflect)
	zn := math.Pow(z, float64(n))
	c0 := c[0]
	c[0] = c[0] + zn*c[n-1]
	zi := z
	for i := 1; i < n; i++ {
		c[0] += zi * (c[i] + zn*c[n-1-i])
		zi *= z
	}
	c[0] *= z / (1 - zn*zn)
	c[0] += c0
	for i := 1; i < n; i++ {
		c[i] += z * c[i-1]
	}
	c[n-1] *= z / (z - 1)
	for i := n - 2; i >= 0; i-- {
		c[i] = z * (c[i+1] - c[i])
	}
}

// splineW: the start index and the four weights of a cubic B-spline at coordinate v of an axis of n coefficients (the
// coordinate clamped to the axis as mode 'nearest' does).
func splineW(v float64, n int) (int, [4]float64) {
	v = math.Min(math.Max(v, 0), float64(n-1))
	f := math.Floor(v)
	x := v - f
	y, z := x, 1-x
	var w [4]float64
	w[1] = (y*y*(y-2)*3 + 4) / 6
	w[2] = (z*z*(z-2)*3 + 4) / 6
	w[0] = z * z * z / 6
	w[3] = 1 - w[0] - w[1] - w[2]
	return int(f) - 1, w
}

func mirrorIdx(i, n int) int {
	if n == 1 {
		return 0
	}
	for i < 0 || i >= n {
		if i < 0 {
			i = -i
		} else {
			i = 2*(n-1) - i
		}
	}
	return i
}

// SampleGrid: the spline at the rows rr and columns cc of the original grid (a separable set of positions): out[j][i].
func (s *Spline3) SampleGrid(rr, cc []float64) []float64 {
	type ax struct {
		idx [4]int
		w   [4]float64
	}
	prep := func(v []float64, n int) []ax {
		a := make([]ax, len(v))
		for k, c := range v {
			st, w := splineW(c+splinePad, n)
			a[k].w = w
			for j := 0; j < 4; j++ {
				a[k].idx[j] = mirrorIdx(st+j, n)
			}
		}
		return a
	}
	ar, ac := prep(rr, s.NY), prep(cc, s.NX)
	out := make([]float64, len(rr)*len(cc))
	for j, r := range ar {
		var rows [4][]float64
		for a := 0; a < 4; a++ {
			rows[a] = s.C[r.idx[a]*s.NX : (r.idx[a]+1)*s.NX]
		}
		o := out[j*len(cc) : (j+1)*len(cc)]
		for i, c := range ac {
			t := 0.0
			for a := 0; a < 4; a++ {
				wa := r.w[a]
				row := rows[a]
				for b := 0; b < 4; b++ {
					t += row[c.idx[b]] * wa * c.w[b]
				}
			}
			o[i] = t
		}
	}
	return out
}

// At: the spline at one position (row r, column c of the original grid).
func (s *Spline3) At(r, c float64) float64 { return s.SampleGrid([]float64{r}, []float64{c})[0] }

// Linear: ndimage.map_coordinates(g, [[r], [c]], order=1, mode='nearest').
func Linear(g *Grid, r, c float64) float64 {
	r = math.Min(math.Max(r, 0), float64(g.NY-1))
	c = math.Min(math.Max(c, 0), float64(g.NX-1))
	fr, fc := math.Floor(r), math.Floor(c)
	tr, tc := r-fr, c-fc
	r0, c0 := int(fr), int(fc)
	r1, c1 := min(r0+1, g.NY-1), min(c0+1, g.NX-1)
	wr, wc := [2]float64{1 - tr, tr}, [2]float64{1 - tc, tc}
	rs, cs := [2]int{r0, r1}, [2]int{c0, c1}
	t := 0.0
	for a := 0; a < 2; a++ {
		for b := 0; b < 2; b++ {
			t += g.V[rs[a]*g.NX+cs[b]] * wr[a] * wc[b]
		}
	}
	return t
}
