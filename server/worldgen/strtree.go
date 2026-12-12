package worldgen

import (
	"container/heap"
	"math"
	"sort"
)

// STRTree: a static packed R-tree over boxes (Sort-Tile-Recursive), as shapely's STRtree. Queries return item indices in
// increasing order (common.py qsorted), nearest searches break ties by the lower index (qnearest): results never depend on
// what else is in the tree.
type STRTree struct {
	boxes []Box
	nodes []strNode
	root  int
}

type strNode struct {
	box  Box
	kids []int // node indices (inner) or item indices (leaf)
	leaf bool
}

const strCap = 10

func NewSTRTree(boxes []Box) *STRTree {
	t := &STRTree{boxes: boxes, root: -1}
	var level []int
	idx := make([]int, 0, len(boxes))
	for i, b := range boxes {
		if !b.Empty() {
			idx = append(idx, i)
		}
	}
	if len(idx) == 0 {
		return t
	}
	// leaves
	center := func(b Box) (float64, float64) { return (b.X0 + b.X1) / 2, (b.Y0 + b.Y1) / 2 }
	pack := func(items []int, box func(int) Box, leaf bool) []int {
		n := len(items)
		nl := (n + strCap - 1) / strCap
		ns := int(math.Ceil(math.Sqrt(float64(nl))))
		sort.SliceStable(items, func(i, j int) bool { a, _ := center(box(items[i])); b, _ := center(box(items[j])); return a < b })
		var out []int
		per := ns * strCap
		for s := 0; s < n; s += per {
			e := min(n, s+per)
			sl := items[s:e]
			sort.SliceStable(sl, func(i, j int) bool { _, a := center(box(sl[i])); _, b := center(box(sl[j])); return a < b })
			for k := 0; k < len(sl); k += strCap {
				kids := append([]int(nil), sl[k:min(len(sl), k+strCap)]...)
				bb := EmptyBox()
				for _, c := range kids {
					bb = bb.Union(box(c))
				}
				t.nodes = append(t.nodes, strNode{box: bb, kids: kids, leaf: leaf})
				out = append(out, len(t.nodes)-1)
			}
		}
		return out
	}
	level = pack(idx, func(i int) Box { return boxes[i] }, true)
	for len(level) > 1 {
		level = pack(level, func(i int) Box { return t.nodes[i].box }, false)
	}
	t.root = level[0]
	return t
}

func (t *STRTree) Len() int { return len(t.boxes) }

// Query: indices of the items whose boxes intersect b, sorted.
func (t *STRTree) Query(b Box) []int {
	var out []int
	if t.root < 0 {
		return nil
	}
	var walk func(n int)
	walk = func(n int) {
		nd := &t.nodes[n]
		if !nd.box.Intersects(b) {
			return
		}
		for _, k := range nd.kids {
			if nd.leaf {
				if t.boxes[k].Intersects(b) {
					out = append(out, k)
				}
			} else {
				walk(k)
			}
		}
	}
	walk(t.root)
	sort.Ints(out)
	return out
}

// QueryFn: Query with an exact test on each candidate (e.g. intersects), sorted.
func (t *STRTree) QueryFn(b Box, keep func(i int) bool) []int {
	c := t.Query(b)
	out := c[:0]
	for _, i := range c {
		if keep(i) {
			out = append(out, i)
		}
	}
	return out
}

// Nearest: the item with the smallest dist (exact distance to the query) within maxDist (<0: no limit), ties to the lower
// index; boxDist must be a lower bound of dist (the distance to the item's box). Returns -1 when none.
func (t *STRTree) Nearest(boxDist func(b Box) float64, dist func(i int) float64, maxDist float64, skip func(i int) bool) (int, float64) {
	if t.root < 0 {
		return -1, math.Inf(1)
	}
	best, bd := -1, math.Inf(1)
	if maxDist >= 0 {
		bd = maxDist
	}
	// best-first over nodes
	h := &nodeHeap{{boxDist(t.nodes[t.root].box), t.root}}
	for h.Len() > 0 {
		e := heap.Pop(h).(qe)
		if e.d > bd {
			break
		}
		nd := &t.nodes[e.n]
		for _, k := range nd.kids {
			if nd.leaf {
				if skip != nil && skip(k) {
					continue
				}
				if boxDist(t.boxes[k]) > bd {
					continue
				}
				d := dist(k)
				if d < bd || (d == bd && (best < 0 || k < best)) {
					if maxDist < 0 || d <= maxDist {
						best, bd = k, d
					}
				}
			} else if d := boxDist(t.nodes[k].box); d <= bd {
				heap.Push(h, qe{d, k})
			}
		}
	}
	return best, bd
}

// NearestPt: Nearest for a point query.
func (t *STRTree) NearestPt(p Pt, dist func(i int) float64, maxDist float64) (int, float64) {
	return t.Nearest(func(b Box) float64 { return b.Dist(p) }, dist, maxDist, nil)
}

type qe struct {
	d float64
	n int
}
type nodeHeap []qe

func (h nodeHeap) Len() int { return len(h) }
func (h nodeHeap) Less(i, j int) bool {
	return h[i].d < h[j].d || (h[i].d == h[j].d && h[i].n < h[j].n)
}
func (h nodeHeap) Swap(i, j int) { h[i], h[j] = h[j], h[i] }
func (h *nodeHeap) Push(x any)   { *h = append(*h, x.(qe)) }
func (h *nodeHeap) Pop() any     { o := *h; x := o[len(o)-1]; *h = o[:len(o)-1]; return x }
