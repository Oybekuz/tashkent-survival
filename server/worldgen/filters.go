package worldgen

import "math"

// scipy.ndimage filters on grids (row = y): separable passes in the same order and summation as scipy, with an optional
// float32 rounding after each pass (scipy keeps the input's dtype between passes).

type Mode int

const (
	Reflect Mode = iota // d c b a | a b c d | d c b a   (scipy 'reflect', the default)
	Nearest             // a a a a | a b c d | d d d d
	Mirror              // d c b | a b c d | c b a
)

func extIdx(i, n int, m Mode) int {
	if n == 1 {
		return 0
	}
	for i < 0 || i >= n {
		switch m {
		case Nearest:
			if i < 0 {
				return 0
			}
			return n - 1
		case Reflect:
			if i < 0 {
				i = -i - 1
			} else {
				i = 2*n - i - 1
			}
		case Mirror:
			if i < 0 {
				i = -i
			} else {
				i = 2*n - i - 2
			}
		}
	}
	return i
}

func f32(v float64) float64 { return float64(float32(v)) }

// line1d applies f to every row (axis 1) or column (axis 0) of g.
func line1d(g *Grid, axis int, f func(in, out []float64)) {
	if axis == 1 {
		out := make([]float64, g.NX)
		for y := 0; y < g.NY; y++ {
			row := g.V[y*g.NX : (y+1)*g.NX]
			f(row, out)
			copy(row, out)
		}
		return
	}
	in, out := make([]float64, g.NY), make([]float64, g.NY)
	for x := 0; x < g.NX; x++ {
		for y := 0; y < g.NY; y++ {
			in[y] = g.V[y*g.NX+x]
		}
		f(in, out)
		for y := 0; y < g.NY; y++ {
			g.V[y*g.NX+x] = out[y]
		}
	}
}

// GaussianKernel: scipy's normalised kernel of radius int(4 sigma + 0.5).
func GaussianKernel(sigma float64) []float64 {
	r := int(4*sigma + 0.5)
	w := make([]float64, 2*r+1)
	s := 0.0
	for i := -r; i <= r; i++ {
		w[i+r] = math.Exp(-0.5 / (sigma * sigma) * float64(i*i))
		s += w[i+r]
	}
	for i := range w {
		w[i] /= s
	}
	return w
}

// Gaussian1D: gaussian_filter1d along an axis (0 = along y, 1 = along x).
func Gaussian1D(g *Grid, axis int, sigma float64, m Mode, round32 bool) {
	w := GaussianKernel(sigma)
	r := len(w) / 2
	line1d(g, axis, func(in, out []float64) {
		n := len(in)
		for i := 0; i < n; i++ {
			s := in[i] * w[r]
			for j := 1; j <= r; j++ { // symmetric kernel: scipy adds the pair, then multiplies
				s += (in[extIdx(i-j, n, m)] + in[extIdx(i+j, n, m)]) * w[r+j]
			}
			if round32 {
				s = f32(s)
			}
			out[i] = s
		}
	})
}

// Gaussian: gaussian_filter with sigma per axis (y, x), axes in scipy's order (0 then 1).
func Gaussian(g *Grid, sy, sx float64, m Mode, round32 bool) {
	Gaussian1D(g, 0, sy, m, round32)
	Gaussian1D(g, 1, sx, m, round32)
}

// MinMax1D: minimum (or maximum) filter of the given size along an axis (centred: origin 0).
func MinMax1D(g *Grid, axis, size int, m Mode, max_ bool) {
	lo := size / 2
	line1d(g, axis, func(in, out []float64) {
		n := len(in)
		for i := 0; i < n; i++ {
			v := in[extIdx(i-lo, n, m)]
			for j := i - lo + 1; j < i-lo+size; j++ {
				x := in[extIdx(j, n, m)]
				if max_ {
					v = math.Max(v, x)
				} else {
					v = math.Min(v, x)
				}
			}
			out[i] = v
		}
	})
}

// MinFilter / MaxFilter: minimum_filter / maximum_filter with a (sy, sx) box.
func MinFilter(g *Grid, sy, sx int, m Mode) {
	MinMax1D(g, 0, sy, m, false)
	MinMax1D(g, 1, sx, m, false)
}
func MaxFilter(g *Grid, sy, sx int, m Mode) {
	MinMax1D(g, 0, sy, m, true)
	MinMax1D(g, 1, sx, m, true)
}

// ---------------------------------------------------------------------------------------------------- cubic splines
// SplineCoeffs: map_coordinates(order=3, mode='nearest') prefiltering: the grid padded by 12 edge copies, then the cubic
// B-spline filter along each axis. Returns the padded coefficient grid.
func SplineCoeffs(g *Grid) *Grid {
	const pad = 12
	p := NewGrid(g.NX+2*pad, g.NY+2*pad)
	for y := 0; y < p.NY; y++ {
		for x := 0; x < p.NX; x++ {
			p.V[y*p.NX+x] = g.At(min(max(x-pad, 0), g.NX-1), min(max(y-pad, 0), g.NY-1))
		}
	}
	z := math.Sqrt(3) - 2
	filt := func(in, out []float64) {
		n := len(in)
		c := out
		for i := range in {
			c[i] = in[i] * 6 // gain (1 - z)(1 - 1/z)
		}
		// causal start: the mirrored signal (reflect), truncated where z^k is negligible
		zk, s := 1.0, 0.0
		for k := 0; k < n && math.Abs(zk) > 1e-17; k++ {
			s += zk * c[k]
			zk *= z
		}
		zk = z
		for k := 0; k < n && math.Abs(zk) > 1e-17; k++ { // the reflected half: c[-1-k] = c[k]
			s += zk * c[k]
			zk *= z
		}
		c0 := s
		c[0] = c0
		for i := 1; i < n; i++ {
			c[i] += z * c[i-1]
		}
		// anticausal start (reflect)
		c[n-1] = z / (z - 1) * c[n-1]
		for i := n - 2; i >= 0; i-- {
			c[i] = z * (c[i+1] - c[i])
		}
	}
	line1d(p, 0, filt)
	line1d(p, 1, filt)
	return p
}

// SplineAt: the cubic spline value at (row r, column c) of the original grid (coordinates clamped to it, mode nearest).
func SplineAt(coef *Grid, ny, nx int, r, c float64) float64 {
	const pad = 12
	r = math.Min(math.Max(r, 0), float64(ny-1)) + pad
	c = math.Min(math.Max(c, 0), float64(nx-1)) + pad
	ri, ci := int(math.Floor(r)), int(math.Floor(c))
	var wr, wc [4]float64
	bw := func(t float64, w *[4]float64) {
		w[0] = (1 - t) * (1 - t) * (1 - t) / 6
		w[1] = (3*t*t*t - 6*t*t + 4) / 6
		w[2] = (-3*t*t*t + 3*t*t + 3*t + 1) / 6
		w[3] = t * t * t / 6
	}
	bw(r-float64(ri), &wr)
	bw(c-float64(ci), &wc)
	s := 0.0
	for a := 0; a < 4; a++ {
		y := min(max(ri-1+a, 0), coef.NY-1)
		row := 0.0
		for b := 0; b < 4; b++ {
			x := min(max(ci-1+b, 0), coef.NX-1)
			row += wc[b] * coef.V[y*coef.NX+x]
		}
		s += wr[a] * row
	}
	return s
}
