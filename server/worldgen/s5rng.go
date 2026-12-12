package worldgen

import (
	"crypto/md5"
	"encoding/binary"
	"fmt"
	"math"
	"math/bits"
	"strings"
)

// numpy's default random generator (numpy.random.default_rng(seed): SeedSequence -> PCG64), as stage 5 uses it for the
// trees of each map object, with the draws it makes: random(), uniform(lo, hi), choice(list) (Lemire's bounded integers on
// 32-bit halves of the 64-bit outputs, the unused half kept for the next bounded draw, as numpy keeps it).

type s5Rng struct {
	hi, lo     uint64 // 128-bit state
	ihi, ilo   uint64 // 128-bit increment
	has32      bool
	uinteger32 uint32
}

const (
	s5MulHi = 2549297995355413924
	s5MulLo = 4865540595714422341
)

func (r *s5Rng) step() {
	// state = state * mult + inc (mod 2^128)
	h, l := bits.Mul64(r.lo, s5MulLo)
	h += r.hi*s5MulLo + r.lo*s5MulHi
	l, c := bits.Add64(l, r.ilo, 0)
	h += r.ihi + c
	r.hi, r.lo = h, l
}

// next64: PCG64 XSL-RR output of the advanced state.
func (r *s5Rng) next64() uint64 {
	r.step()
	return bits.RotateLeft64(r.hi^r.lo, -int(r.hi>>58))
}
func (r *s5Rng) next32() uint32 {
	if r.has32 {
		r.has32 = false
		return r.uinteger32
	}
	n := r.next64()
	r.has32 = true
	r.uinteger32 = uint32(n >> 32)
	return uint32(n)
}

// Random: a double in [0, 1).
func (r *s5Rng) Random() float64 { return float64(r.next64()>>11) * (1.0 / 9007199254740992.0) }

// Uniform: numpy Generator.uniform(lo, hi).
func (r *s5Rng) Uniform(lo, hi float64) float64 { return lo + (hi-lo)*r.Random() }

// Below: an integer in [0, n) (numpy Generator.integers(0, n) for n <= 2^32).
func (r *s5Rng) Below(n int) int {
	rng := uint32(n - 1)
	if rng == 0 {
		return 0
	}
	excl := uint64(rng) + 1
	m := uint64(r.next32()) * excl
	left := uint32(m)
	if uint64(left) < excl {
		thr := uint32((uint64(math.MaxUint32) - uint64(rng)) % excl)
		for left < thr {
			m = uint64(r.next32()) * excl
			left = uint32(m)
		}
	}
	return int(m >> 32)
}

// Choice: one element of l.
func (r *s5Rng) Choice(l []int) int { return l[r.Below(len(l))] }

// newS5Rng: numpy.random.default_rng(seed) for a seed below 2^64.
func newS5Rng(seed uint64) *s5Rng {
	const (
		initA, multA = 0x43b0d7e5, 0x931e8875
		initB, multB = 0x8b51f9dd, 0x58f38ded
		mixL, mixR   = 0xca01f9dd, 0x4973f715
	)
	var ent []uint32
	if seed == 0 {
		ent = []uint32{0}
	}
	for s := seed; s > 0; s >>= 32 {
		ent = append(ent, uint32(s))
	}
	hc := uint32(initA)
	hashmix := func(v uint32) uint32 {
		v ^= hc
		hc *= multA
		v *= hc
		v ^= v >> 16
		return v
	}
	mix := func(x, y uint32) uint32 {
		r := mixL*x - mixR*y
		return r ^ r>>16
	}
	var pool [4]uint32
	for i := range pool {
		if i < len(ent) {
			pool[i] = hashmix(ent[i])
		} else {
			pool[i] = hashmix(0)
		}
	}
	for s := range pool {
		for d := range pool {
			if s != d {
				pool[d] = mix(pool[d], hashmix(pool[s]))
			}
		}
	}
	for s := len(pool); s < len(ent); s++ {
		for d := range pool {
			pool[d] = mix(pool[d], hashmix(ent[s]))
		}
	}
	// generate_state(4, uint64): 8 words, read as little-endian 64-bit values
	var w [8]uint32
	hb := uint32(initB)
	for i := range w {
		v := pool[i%4]
		v ^= hb
		hb *= multB
		v *= hb
		v ^= v >> 16
		w[i] = v
	}
	v := [4]uint64{}
	for i := range v {
		v[i] = uint64(w[2*i]) | uint64(w[2*i+1])<<32
	}
	r := &s5Rng{}
	// pcg64_set_seed: state seed = v0:v1, sequence = v2:v3; srandom: inc = seq << 1 | 1, step, state += seed, step
	r.ihi = v[2]<<1 | v[3]>>63
	r.ilo = v[3]<<1 | 1
	r.step()
	l, c := bits.Add64(r.lo, v[1], 0)
	r.hi += v[0] + c
	r.lo = l
	r.step()
	return r
}

// s5RngFor: rng_for(*key): a generator of its own for one map object, seeded by the md5 of its key.
func s5RngFor(key ...any) *s5Rng {
	s := make([]string, len(key))
	for i, k := range key {
		s[i] = fmt.Sprint(k)
	}
	h := md5.Sum([]byte(strings.Join(s, "|")))
	return newS5Rng(binary.BigEndian.Uint64(h[:8]))
}

// s5Hypot: numpy.hypot (glibc's hypot, Borges' corrected square root without fused multiply-add) for the moderate values
// of the map.
func s5Hypot(x, y float64) float64 {
	x, y = math.Abs(x), math.Abs(y)
	ax, ay := x, y
	if x < y {
		ax, ay = y, x
	}
	if math.IsInf(ax, 0) || math.IsNaN(ax) || math.IsNaN(ay) {
		return math.Hypot(x, y)
	}
	if ay <= ax*0x1p-54 || ax > 0x1p+511 || ay < 0x1p-511 {
		return math.Hypot(x, y)
	}
	h := math.Sqrt(float64(ax*ax) + float64(ay*ay))
	var t1, t2 float64
	if h <= 2.0*ay {
		delta := h - ay
		t1 = ax * (2.0*delta - ax)
		t2 = float64(float64(delta-2.0*(ax-ay)) * delta)
	} else {
		delta := h - ax
		t1 = float64(2.0*delta) * (ax - 2.0*ay)
		t2 = float64(float64(4.0*delta-ay)*ay) + float64(delta*delta)
	}
	return h - (t1+t2)/(2.0*h)
}

// s5PyHypot: Python's math.hypot of two values (CPython vector_norm: lossless scaled squares, one differential
// correction of the square root).
func s5PyHypot(a, b float64) float64 {
	a, b = math.Abs(a), math.Abs(b)
	mx := math.Max(a, b)
	if math.IsInf(mx, 0) || math.IsNaN(a) || math.IsNaN(b) || mx == 0 {
		return math.Hypot(a, b)
	}
	_, e := math.Frexp(mx)
	if e < -1023 {
		return math.Hypot(a, b)
	}
	scale := math.Ldexp(1, -e)
	csum, frac1, frac2 := 1.0, 0.0, 0.0
	for _, x := range [2]float64{a, b} {
		x *= scale
		hi := x * x
		lo := math.FMA(x, x, -hi)
		s := csum + hi
		frac2 += float64(csum-s) + hi
		csum = s
		frac1 += lo
	}
	h := math.Sqrt(float64(csum-1.0) + float64(frac1+frac2))
	hi := -h * h
	lo := math.FMA(-h, h, -hi)
	s := csum + hi
	frac2 += float64(csum-s) + hi
	csum = s
	frac1 += lo
	x := float64(csum-1.0) + float64(frac1+frac2)
	h += x / (2.0 * h)
	return h / scale
}
