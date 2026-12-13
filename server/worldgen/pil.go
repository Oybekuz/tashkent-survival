package worldgen

import (
	"math"
	"sort"
)

// PIL ImageDraw pieces used by the terrain bake: 1-pixel lines and polygon fills into float32 ('F') and byte ('L') images.

// LinePixels: the pixels PIL ImageDraw.line draws for one segment of width 1: the end points cut to whole pixels (toward
// zero), then Bresenham from the first point to just before the last, then the last point itself.
func LinePixels(ax, ay, bx, by float64, nx, ny int, put func(x, y int)) {
	x0, y0, x1, y1 := int(ax), int(ay), int(bx), int(by)
	dx, xs := x1-x0, 1
	if dx < 0 {
		dx, xs = -dx, -1
	}
	dy, ys := y1-y0, 1
	if dy < 0 {
		dy, ys = -dy, -1
	}
	pt := func(x, y int) {
		if x >= 0 && x < nx && y >= 0 && y < ny {
			put(x, y)
		}
	}
	defer pt(x1, y1) // the end point (Pillow draws the last point of the line)
	switch {
	case dx == 0:
		for i := 0; i < dy; i++ {
			pt(x0, y0)
			y0 += ys
		}
	case dy == 0:
		for i := 0; i < dx; i++ {
			pt(x0, y0)
			x0 += xs
		}
	case dx > dy:
		n := dx
		dy += dy
		e := dy - dx
		dx += dx
		for i := 0; i < n; i++ {
			pt(x0, y0)
			if e >= 0 {
				y0 += ys
				e -= dx
			}
			e += dy
			x0 += xs
		}
	default:
		n := dy
		dx += dx
		e := dx - dy
		dy += dy
		for i := 0; i < n; i++ {
			pt(x0, y0)
			if e >= 0 {
				x0 += xs
				e -= dy
			}
			e += dx
			y0 += ys
		}
	}
}

// PixRing: a ring in world coordinates as pixel coordinates of a raster whose pixel (i, j) is the node x0 + i c, z0 + j c,
// with the closing point repeated (as shapely's coords, which the Python passes to PIL).
func PixRing(r Ring, x0, z0, c float64) []Pt {
	out := make([]Pt, 0, len(r)+1)
	for _, p := range r {
		out = append(out, Pt{(p.X - x0) / c, (p.Y - z0) / c})
	}
	if len(r) > 0 {
		out = append(out, out[0])
	}
	return out
}

// PaintPolys: fill polygons into an nx x ny image as bake_terrain.paint does: a polygon without holes with
// ImageDraw.polygon, one with holes through a mask (outer ring filled, holes cleared, then pasted). The pixel (i, j) is the
// point x0 + i c, z0 + j c; only pixels inside the window wx0..wx1, wy0..wy1 are reported to set(x, y).
func PaintPolys(nx, ny, wx0, wy0, wx1, wy1 int, m MPoly, x0, z0, c float64, set func(x, y int)) {
	for _, p := range m {
		if len(p) == 0 {
			continue
		}
		ext := PixRing(p[0], x0, z0, c)
		if len(ext) < 3 {
			continue
		}
		if len(p) == 1 {
			PolySpansWin(nx, ny, wx0, wy0, wx1, wy1, ext, func(y, a, b int) {
				for x := a; x <= b; x++ {
					set(x, y)
				}
			})
			continue
		}
		bb := p[0].Box()
		bx0, bx1 := max(wx0, 0, int((bb.X0-x0)/c)-2), min(wx1, nx-1, int((bb.X1-x0)/c)+2)
		by0, by1 := max(wy0, 0, int((bb.Y0-z0)/c)-2), min(wy1, ny-1, int((bb.Y1-z0)/c)+2)
		if bx0 > bx1 || by0 > by1 {
			continue
		}
		w := bx1 - bx0 + 1
		mask := make([]bool, w*(by1-by0+1))
		fill := func(v bool) func(y, a, b int) {
			return func(y, a, b int) {
				row := mask[(y-by0)*w:]
				for x := a; x <= b; x++ {
					row[x-bx0] = v
				}
			}
		}
		PolySpansWin(nx, ny, bx0, by0, bx1, by1, ext, fill(true))
		for _, h := range p[1:] {
			PolySpansWin(nx, ny, bx0, by0, bx1, by1, PixRing(h, x0, z0, c), fill(false))
		}
		for y := by0; y <= by1; y++ {
			row := mask[(y-by0)*w:]
			for x := bx0; x <= bx1; x++ {
				if row[x-bx0] {
					set(x, y)
				}
			}
		}
	}
}

// PolySpans: the pixels Pillow 13's ImageDraw.polygon(fill) sets (ImagingDrawPolygon + polygon_generic of Draw.c): vertices
// cut to whole pixels, edges with consecutive horizontal runs merged, rows scanned with single-precision crossings, corners
// connected, spans from the rounded-up left to the rounded-down right crossing, horizontal edges drawn as they are.
// fill(y, a, b) gets each run (clipped to the image; a pixel may come more than once).
func PolySpans(nx, ny int, pts []Pt, fill func(y, a, b int)) {
	PolySpansWin(nx, ny, 0, 0, nx-1, ny-1, pts, fill)
}

// PolySpansWin: PolySpans on an nx x ny image restricted to the window wx0..wx1, wy0..wy1 (the same pixels, only those inside
// the window reported).
func PolySpansWin(nx, ny, wx0, wy0, wx1, wy1 int, pts []Pt, fill func(y, a, b int)) {
	wx0, wy0, wx1, wy1 = max(wx0, 0), max(wy0, 0), min(wx1, nx-1), min(wy1, ny-1)
	type edge struct {
		x0, y0, xmin, ymin, xmax, ymax int
		dx                             float32
	}
	n := len(pts)
	if n < 1 {
		return
	}
	ix := make([]int, n)
	iy := make([]int, n)
	for i, p := range pts {
		ix[i], iy[i] = int(p.X), int(p.Y)
	}
	es := make([]edge, 0, n)
	add := func(x0, y0, x1, y1 int) {
		e := edge{x0: x0, y0: y0, xmin: min(x0, x1), xmax: max(x0, x1), ymin: min(y0, y1), ymax: max(y0, y1)}
		if y0 != y1 {
			e.dx = float32(x1-x0) / float32(y1-y0)
		}
		es = append(es, e)
	}
	i := 0
	for ; i < n-1; i++ {
		x0, y0, x1, y1 := ix[i], iy[i], ix[i+1], iy[i+1]
		if y0 == y1 && i != 0 && y0 == iy[i-1] { // a horizontal edge right after another one
			last := &es[len(es)-1]
			if x1 > x0 && x0 > ix[i-1] {
				last.xmax = x1
				continue
			} else if x1 < x0 && x0 < ix[i-1] {
				last.xmin = x1
				continue
			}
		}
		add(x0, y0, x1, y1)
	}
	if ix[i] != ix[0] || iy[i] != iy[0] {
		add(ix[i], iy[i], ix[0], iy[0])
	}
	hline := func(x0, y, x1 int) {
		if y < wy0 || y > wy1 {
			return
		}
		x0, x1 = max(x0, wx0), min(x1, wx1)
		if x0 <= x1 {
			fill(y, x0, x1)
		}
	}
	ymin, ymax := ny-1, 0
	tab := make([]*edge, 0, len(es))
	for k := range es {
		e := &es[k]
		ymin, ymax = min(ymin, e.ymin), max(ymax, e.ymax)
		if e.ymin == e.ymax {
			hline(e.xmin, e.ymin, e.xmax)
			continue
		}
		tab = append(tab, e)
	}
	ymin = max(ymin, 0)
	ymax = min(ymax, ny)
	at := func(e *edge, y int) float32 { return float32(float32(y-e.y0)*e.dx) + float32(e.x0) }
	roundf := func(f float32) float32 { return float32(math.Round(float64(f))) }
	xx := make([]float32, 0, 2*len(tab))
	for y := max(ymin, wy0); y <= min(ymax, wy1); y++ {
		xx = xx[:0]
		for k, cur := range tab {
			if y < cur.ymin || y > cur.ymax {
				continue
			}
			xx = append(xx, at(cur, y))
			j := len(xx)
			if y == cur.ymax && y < ymax {
				xx = append(xx, xx[j-1]) // keeps the crossings paired
			} else if (y == cur.ymin || y == cur.ymax) && cur.dx != 0 {
				// connect corners that would otherwise leave a gap
				for k2 := 0; k2 < k; k2++ {
					o := tab[k2]
					if (y != o.ymin && y != o.ymax) || o.dx == 0 {
						continue
					}
					if roundf(xx[j-1]) != roundf(at(o, y)) {
						continue
					}
					off := 1
					if y == cur.ymax {
						off = -1
					}
					a := at(cur, y+off)
					if y+off >= o.ymin && y+off <= o.ymax {
						b := at(o, y+off)
						if xx[j-1] > a+1 && xx[j-1] > b+1 {
							xx[j-1] = roundf(max(a, b)) + 1
						} else if xx[j-1] < a-1 && xx[j-1] < b-1 {
							xx[j-1] = roundf(min(a, b)) - 1
						}
						break
					}
				}
			}
		}
		sort.Slice(xx, func(a, b int) bool { return xx[a] < xx[b] })
		for k := 1; k < len(xx); k += 2 {
			hline(roundUp(xx[k-1]), y, roundDown(xx[k]))
		}
	}
}

func roundUp(f float32) int {
	if f >= 0 {
		return int(math.Floor(float64(f) + 0.5))
	}
	return -int(math.Floor(math.Abs(float64(f)) + 0.5))
}
func roundDown(f float32) int {
	if f >= 0 {
		return int(math.Ceil(float64(f) - 0.5))
	}
	return -int(math.Ceil(math.Abs(float64(f)) - 0.5))
}
