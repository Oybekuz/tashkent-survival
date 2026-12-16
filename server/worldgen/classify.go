package worldgen

import (
	"crypto/md5"
	"encoding/binary"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// Building classification shared by the world-build stages (tools/world/classify.py): every building footprint inside the
// playable area with its kind, structure, floors, name and the places in or next to it.

const (
	KHouse = iota
	KApt
	KGrocery
	KFood
	KMed
	KPolice
	KHardware
	KIndustrial
	KSchool
	KOffice
	KRetail
	KFuel
	KReligious
	KHotel
	KFire
	KCulture
	KShed
	KTransport
	KCanopy
	KConstruction
	KMall
	KGunshop
	KNone = -1
)
const (
	SHouse = iota
	SBlock
	SPublic
	SIndustrial
	SSmall
	SCanopy
	SConstruction
)

var (
	amenityKind = map[string]int{}
	shopKind    = map[string]int{}
	buildKind   = map[string][2]int{}
	pri         = map[int]int{}
)

func init() {
	set := func(m map[string]int, k int, keys ...string) {
		for _, s := range keys {
			m[s] = k
		}
	}
	set(amenityKind, KPolice, "police")
	set(amenityKind, KFire, "fire_station")
	set(amenityKind, KMed, "hospital", "clinic", "doctors", "dentist", "pharmacy", "veterinary")
	set(amenityKind, KSchool, "school", "kindergarten", "university", "college", "library", "language_school", "music_school", "driving_school")
	set(amenityKind, KFood, "restaurant", "cafe", "fast_food", "bar", "pub", "food_court", "ice_cream", "nightclub", "canteen")
	set(amenityKind, KGrocery, "marketplace")
	set(amenityKind, KFuel, "fuel")
	set(amenityKind, KOffice, "bank", "townhall", "courthouse", "embassy", "post_office", "public_building", "community_centre", "bureau_de_change")
	set(amenityKind, KReligious, "place_of_worship")
	set(amenityKind, KCulture, "theatre", "cinema", "arts_centre")
	set(amenityKind, KHardware, "car_wash", "car_rental")
	set(amenityKind, KTransport, "bus_station")
	set(shopKind, KGrocery, "supermarket", "convenience", "bakery", "butcher", "greengrocer", "kiosk", "alcohol", "beverages", "confectionery", "pastry", "deli", "dairy", "seafood", "tea", "coffee", "general", "farm", "spices", "nuts", "water")
	set(shopKind, KHardware, "doityourself", "hardware", "car_repair", "car_parts", "tyres", "trade", "electrical", "paint", "motorcycle", "agrarian", "garden_centre", "bicycle", "building_materials", "car", "tools")
	set(shopKind, KMed, "chemist", "optician", "medical_supply")
	set(shopKind, KMall, "mall", "department_store")
	set(shopKind, KGunshop, "hunting", "weapons", "outdoor", "fishing", "military_surplus")
	bset := func(k, s int, keys ...string) {
		for _, b := range keys {
			buildKind[b] = [2]int{k, s}
		}
	}
	bset(KHouse, SHouse, "house", "detached", "semidetached_house", "bungalow", "terrace", "hut", "cabin", "farm")
	bset(KApt, SBlock, "apartments", "dormitory")
	bset(KRetail, SPublic, "retail", "kiosk")
	bset(KGrocery, SPublic, "supermarket")
	bset(KOffice, SPublic, "commercial", "office", "government", "public", "civic")
	bset(KIndustrial, SIndustrial, "industrial", "warehouse", "manufacture", "hangar", "factory")
	bset(KSchool, SPublic, "school", "university", "college", "kindergarten")
	bset(KMed, SPublic, "hospital")
	bset(KReligious, SPublic, "mosque", "church", "cathedral", "chapel", "religious", "synagogue", "temple")
	bset(KHotel, SBlock, "hotel")
	bset(KShed, SSmall, "garage", "garages", "shed", "carport", "greenhouse", "service", "toilets", "guardhouse")
	bset(KCanopy, SCanopy, "roof")
	bset(KConstruction, SConstruction, "construction")
	bset(KTransport, SPublic, "train_station", "transportation")
	bset(KCulture, SPublic, "stadium", "sports_hall", "museum", "theatre", "sports_centre")
	bset(KFire, SPublic, "fire_station")
	for i, k := range []int{KGunshop, KPolice, KFire, KMall, KMed, KGrocery, KHardware, KFuel, KFood, KHotel, KSchool, KRetail,
		KCulture, KTransport, KOffice, KReligious} {
		pri[k] = i
	}
}

func priOf(k int) int {
	if v, ok := pri[k]; ok {
		return v
	}
	return 99
}

func in(s string, l ...string) bool {
	for _, x := range l {
		if s == x {
			return true
		}
	}
	return false
}
func inK(k int, l ...int) bool {
	for _, x := range l {
		if k == x {
			return true
		}
	}
	return false
}

// UseKind: the ground-floor use implied by POI-style tags (KNone if nothing specific).
func UseKind(t map[string]string) int {
	if k, ok := amenityKind[t["amenity"]]; ok {
		return k
	}
	if s := t["shop"]; s != "" {
		if k, ok := shopKind[s]; ok {
			return k
		}
		return KRetail
	}
	tr := t["tourism"]
	if in(tr, "hotel", "hostel", "guest_house", "motel", "apartment") {
		return KHotel
	}
	if in(tr, "museum", "gallery") {
		return KCulture
	}
	if _, ok := t["healthcare"]; ok {
		return KMed
	}
	if _, ok := t["military"]; ok {
		return KPolice
	}
	if _, ok := t["office"]; ok {
		return KOffice
	}
	if in(t["leisure"], "sports_centre", "stadium", "fitness_centre", "sauna", "sports_hall") {
		return KCulture
	}
	return KNone
}

// rx: a case-insensitive pattern with Python's Unicode \b (Go's \b only knows ASCII letters).
func rx(p string) *regexp.Regexp {
	p = strings.ReplaceAll(p, `\b`, `(?:^|$|[^\p{L}\p{N}_])`)
	return regexp.MustCompile(`(?i)` + p)
}

// boundary-aware match: the \b replacement eats a character, so a pattern like "\bkfc\b" still finds "kfc" in "a kfc b".
var chains = []struct {
	Key string
	Rx  *regexp.Regexp
}{
	{"safia", rx(`safia|сафия`)}, {"korzinka", rx(`korzinka|корзинка`)}, {"uzum", rx(`uzum`)}, {"kfc", rx(`\bkfc\b|кфс`)},
	{"havas", rx(`havas|хавас`)}, {"look", regexp.MustCompile(`(?i)^looo*k(?:$|[^\p{L}\p{N}_])`)},
	{"bellissimo", rx(`bellissimo|беллиссимо`)}, {"evos", rx(`\bevos\b|эвос`)}, {"oqtepa", rx(`oqtepa|oq tepa|октепа|ок тепа`)},
	{"feedup", rx(`feed ?up|фид ?ап`)}, {"maxway", rx(`max ?way|макс ?вей`)},
}

func ChainOf(t map[string]string) string {
	var parts []string
	for _, k := range []string{"brand", "brand:en", "name", "name:en", "name:ru", "name:uz"} {
		parts = append(parts, t[k])
	}
	s := strings.Join(parts, " ")
	for _, c := range chains {
		if c.Rx.MatchString(s) {
			return c.Key
		}
	}
	return ""
}

var nameKinds = []struct {
	Rx *regexp.Regexp
	K  int
}{
	{rx(`universit|институт|institut|akademi|академи|kollej|колледж|litsey|лицей|maktab|школ|school|bog.?cha|детский сад`), KSchool},
	{rx(`biznes|бизнес|business|ofis|офис|office|soliq|налог|hokimiyat|хокимият|bank\b|банк`), KOffice},
	{rx(`hotel|отель|гостиниц|mehmonxona`), KHotel},
	{rx(`muzey|музей|museum|teatr|театр|theatre|kino|кино`), KCulture},
	{rx(`shifoxona|больниц|hospital|poliklinika|поликлиник|klinika|клиник`), KMed},
}
var dormRx = rx(`dormitor|yotoqxona|общежит`)

func nameKind(name string) int {
	if name == "" || dormRx.MatchString(name) {
		return KNone
	}
	for _, n := range nameKinds {
		if n.Rx.MatchString(name) {
			return n.K
		}
	}
	return KNone
}

// isTenant: a use that takes one ground-floor unit of an apartment block rather than the whole building.
func isTenant(k int, t map[string]string) bool {
	if inK(k, KGrocery, KRetail, KFood, KHardware) {
		return true
	}
	if k == KMed {
		return t["amenity"] == "pharmacy" || in(t["shop"], "chemist", "optician", "medical_supply")
	}
	if k == KOffice {
		return in(t["amenity"], "bank", "bureau_de_change")
	}
	return false
}

// H32: the first 32 bits of the md5 of the parts joined by "|" (as Python h32).
func H32(a ...any) uint32 {
	s := make([]string, len(a))
	for i, x := range a {
		s[i] = fmt.Sprint(x)
	}
	h := md5.Sum([]byte(strings.Join(s, "|")))
	return binary.BigEndian.Uint32(h[:4])
}

var fnumRx = regexp.MustCompile(`^\s*([0-9.]+)`)

// fnum: the number at the start of a tag value (NaN if none).
func fnum(s string) float64 {
	m := fnumRx.FindStringSubmatch(s)
	if m == nil {
		return math.NaN()
	}
	v, err := strconv.ParseFloat(m[1], 64)
	if err != nil {
		return math.NaN()
	}
	return v
}

// PyRound: Python's round() of a float to an integer (halves to even).
func PyRound(v float64) float64 { return math.RoundToEven(v) }

// Cut: the first n characters (runes) of s, as Python s[:n].
func Cut(s string, n int) string {
	i := 0
	for k := range s {
		if i == n {
			return s[:k]
		}
		i++
	}
	return s
}

func Nm(t map[string]string) string {
	for _, k := range []string{"name", "name:uz", "name:en", "name:ru"} {
		if t[k] != "" {
			return t[k]
		}
	}
	return ""
}
func NmEn(t map[string]string) string {
	for _, k := range []string{"name:en", "name", "name:uz", "name:ru"} {
		if t[k] != "" {
			return t[k]
		}
	}
	return ""
}

func tagOf(t map[string]string) string {
	if _, ok := amenityKind[t["amenity"]]; ok {
		return t["amenity"]
	}
	return t["shop"]
}

var cngRx = rx(`metan|метан|cng|propan|пропан`)

func subOf(t map[string]string) string {
	a, s, bt := t["amenity"], t["shop"], t["building"]
	if a == "fuel" {
		var parts []string
		for _, k := range []string{"name", "name:en", "name:ru", "name:uz", "brand", "operator"} {
			parts = append(parts, t[k])
		}
		if t["fuel:cng"] == "yes" || t["fuel:lpg"] == "yes" || cngRx.MatchString(strings.Join(parts, " ")) {
			return "cng"
		}
		return "fuel"
	}
	switch {
	case a == "marketplace":
		return "market"
	case in(s, "supermarket", "wholesale") || bt == "supermarket":
		return "supermarket"
	case in(s, "mall", "department_store"):
		return "mall"
	case in(s, "building_materials", "doityourself", "trade"):
		return "buildmat"
	case in(s, "car_parts", "tyres"):
		return "carparts"
	}
	return ""
}

func defaultLevels(kind, st int, area float64, hid uint32) float64 {
	r := float64(hid%1000) / 1000.0
	switch st {
	case SHouse:
		if r < 0.18 && area > 70 {
			return 2
		}
		return 1
	case SBlock:
		if r < 0.22 {
			return 9
		} else if r < 0.6 {
			return 5
		}
		return 4
	case SIndustrial:
		if area > 400 {
			return 2
		}
		return 1
	case SSmall, SCanopy:
		return 1
	case SConstruction:
		return float64(2 + int(r*6))
	}
	if area > 1200 {
		return float64(2 + int(r*3))
	}
	return float64(1 + int(r*2.4))
}

// ---------------------------------------------------------------------------------------------------- landmarks
type Landmark struct {
	Key, Name, Local string
	OSM              int64 // 0: none
	Lat, Lon, R      float64
}

var Landmarks = []Landmark{
	{"amir_timur", "Amir Timur Square", "Amir Temur xiyoboni", 0, 41.31115, 69.27970, 150},
	{"hotel_uz", "Hotel Uzbekistan", "O'zbekiston mehmonxonasi", 44491343, 41.3113, 69.2828, 90},
	{"forums", "Palace of International Forums", "Xalqaro anjumanlar saroyi", 44351799, 41.3096, 69.2817, 90},
	{"chimes", "Tashkent Chimes", "Toshkent kurantlari", 83581462, 41.3095, 69.2797, 40},
	{"timurid_museum", "Amir Timur Museum", "Temuriylar tarixi davlat muzeyi", 31972619, 41.3137, 69.2786, 60},
	{"chorsu", "Chorsu Bazaar", "Chorsu bozori", 174498975, 41.3268, 69.2352, 190},
	{"kukeldash", "Kukeldash Madrasah", "Ko'kaldosh madrasasi", 2324986, 41.3237, 69.2359, 70},
	{"hazrati_imam", "Hazrati Imam Complex", "Hazrati Imom majmuasi", 19934455, 41.3377, 69.2408, 150},
	{"minor", "Minor Mosque", "Minor masjidi", 4827007, 41.3352, 69.2747, 90},
	{"tv_tower", "Tashkent TV Tower", "Toshkent teleminorasi", 325125766, 41.34568, 69.28482, 110},
	{"independence", "Independence Square", "Mustaqillik maydoni", 378941212, 41.3152, 69.2687, 230},
	{"navoi", "Navoi Theater", "Alisher Navoiy teatri", 31962395, 41.3092, 69.2709, 100},
	{"nest_one", "Nest One Tower", "Nest One", 878651866, 41.3119, 69.2508, 80},
	{"hilton", "Tashkent City - Hilton", "Hilton Tashkent City", 663102409, 41.3139, 69.2488, 80},
	{"city_mall", "Tashkent City Mall", "Tashkent City Mall", 1056268200, 41.3151, 69.2514, 120},
	{"magic_city", "Magic City", "Magic City", 1054961278, 41.3047, 69.2432, 190},
	{"station", "Tashkent North Railway Station", "Toshkent Shimoliy vokzali", 1345214, 41.2902, 69.2851, 150},
	{"airport", "Tashkent International Airport", "Toshkent xalqaro aeroporti", 1144383668, 41.2636, 69.2653, 320},
	{"bunyodkor", "Milliy Stadium", "Milliy stadioni (Bunyodkor)", 2413405, 41.2798, 69.2115, 190},
	{"pakhtakor", "Pakhtakor Stadium", "Paxtakor markaziy stadioni", 199296733, 41.3154, 69.2591, 170},
	{"humo", "Humo Arena", "Humo Arena", 636288920, 41.3076, 69.2510, 120},
	{"oloy", "Alay Bazaar", "Oloy bozori", 31961842, 41.3184, 69.2824, 120},
	{"circus", "Tashkent Circus", "Toshkent sirki", 2312684, 41.3250, 69.2425, 70},
	{"courage", "Monument of Courage", "Jasorat monumenti", 977086249, 41.3238, 69.2722, 60},
	{"tsum", "TsUM Department Store", "Toshkent univermagi", 31953937, 41.3079, 69.2687, 70},
	{"romanov", "Romanov Palace", "Knyaz Romanov saroyi", 141175715, 41.3143, 69.2703, 50},
	{"senate", "Senate of Uzbekistan", "Oliy Majlis Senati", 13478564, 41.3079, 69.2714, 90},
	{"dustlik", "Palace of Peoples' Friendship", "Xalqlar do'stligi saroyi", 528058882, 41.3080, 69.2405, 110},
	{"mega_planet", "Mega Planet Mall", "Mega Planet", 103769526, 41.3671, 69.2905, 90},
	{"next_mall", "Next Mall", "Next", 294966972, 41.2973, 69.2486, 90},
	{"compass", "Compass Mall", "Compass", 637541617, 41.2392, 69.3276, 110},
	{"zoo", "Tashkent Zoo", "Toshkent hayvonot bog'i", 5519342, 41.3434, 69.3077, 220},
	{"botanical", "Botanical Garden", "Botanika bog'i", 2529374, 41.3424, 69.3101, 330},
	{"japanese_garden", "Japanese Garden", "Yapon bog'i", 31963687, 41.3399, 69.2814, 130},
	{"national_park", "Alisher Navoi National Park", "O'zbekiston milliy bog'i", 32003705, 41.2984, 69.2386, 420},
	{"broadway", "Broadway (Sayilgoh)", "Sayilgoh ko'chasi", 0, 41.3122, 69.2755, 110},
	{"south_station", "South Railway Station", "Janubiy vokzal", 140822002, 41.2591, 69.2256, 110},
	{"city_park", "Tashkent City Park", "Tashkent City Park", 749136173, 41.3149, 69.2455, 220},
	{"anhor_park", "Anhor Lokomotiv Park", "Anhor Lokomotiv bog'i", 14642103, 41.3277, 69.2643, 200},
}

// ---------------------------------------------------------------------------------------------------- buildings
type PlacePt struct {
	Tag, Name, Chain string
	X, Z             float64
}

type Bldg struct {
	P                        Poly // one ring (courtyards are roofed over)
	T                        map[string]string
	N                        int64 // map object id (0 for an added object: X)
	X                        string
	A                        float64
	SID                      string // stable id in the game
	K, S, L                  int
	Name                     string
	Tag, Brand, Cuisine, Sub string
	PP                       []PlacePt
	TN, CH                   bool
	LM                       string
}

func (b *Bldg) ID() any { return idValue(b.N, b.X) }

type poi struct {
	k    int
	name string
	t    map[string]string
	x, z float64
}

type Classified struct {
	Map   *Map
	B     []*Bldg
	Bound Poly
	LmGeo map[string]MPoly
}

func ringOfLL(ll []LL) Ring { return Ring(ProjAll(ll)).dedupeClose() }

// dedupeClose: the ring without its closing repeat.
func (r Ring) dedupeClose() Ring {
	if len(r) > 1 && r[0] == r[len(r)-1] {
		return r[:len(r)-1]
	}
	return r
}

// validPoly: the ring as a valid polygon (GEOS buffer(0) when it is not): the largest part, nil if nothing is left.
func validRing(r Ring) MPoly {
	if r.IsSimple() {
		return MPoly{Poly{r}}
	}
	return MakeValid(MPoly{Poly{r}})
}

func largest(m MPoly) Poly {
	var best Poly
	ba := -1.0
	for _, p := range m {
		if a := p.Area(); a > ba {
			best, ba = p, a
		}
	}
	return best
}

// Classify: the buildings of the map (classify.py).
func Classify(m *Map, log func(...any)) *Classified {
	C := &Classified{Map: m, LmGeo: map[string]MPoly{}}
	lmByID := map[int64]*Landmark{}
	for i := range Landmarks {
		if Landmarks[i].OSM != 0 {
			lmByID[Landmarks[i].OSM] = &Landmarks[i]
		}
	}
	// boundary: the big ring road's convex hull + 1.5 km
	var ringPts []Pt
	for _, l := range m.Lines {
		if in(l.Tags["highway"], "trunk", "motorway", "primary") && l.Tags["ref"] == "D001" {
			ringPts = append(ringPts, ProjAll(l.Pts)...)
		}
	}
	hull := ConvexHull(ringPts)
	C.Bound = largest(MPoly{Poly{hull}}.Buffer(1500, BufferOpt{QuadSegs: 6}).Simplify(40))
	bb := C.Bound.Box()
	inside := func(x, z float64) bool { return bb.Contains(Pt{x, z}) && C.Bound.Contains(Pt{x, z}) }
	log(fmt.Sprintf("ring hull km2 %.1f playable km2 %.1f", hull.Area()/1e6, C.Bound.Area()/1e6))

	for _, a := range m.Areas {
		if lm := lmByID[a.N]; a.X == "" && lm != nil && Nm(a.Tags) != "" /* classify.py checks the id against the keys: always true, the last one wins */ {
			if r := ringOfLL(a.Rings[0].Outer); len(r) >= 3 {
				C.LmGeo[lm.Key] = validRing(r)
			}
		}
		bt := a.Tags["building"]
		if bt == "" || bt == "no" {
			continue
		}
		for ri, ar := range a.Rings {
			pts := ProjAll(ar.Outer)
			var cx, cz float64
			for _, p := range pts {
				cx += p.X
				cz += p.Y
			}
			cx, cz = cx/float64(len(pts)), cz/float64(len(pts))
			if !inside(cx, cz) {
				continue
			}
			r := Ring(pts).dedupeClose()
			if len(r) < 3 {
				continue
			}
			var poly Poly
			if r.IsSimple() {
				poly = Poly{r}
			} else {
				poly = largest(MakeValid(MPoly{Poly{r}}))
				if poly == nil {
					continue
				}
			}
			if s := poly[0].SimplifyDP(0.35); s != nil {
				var sp MPoly
				if s.IsSimple() {
					sp = MPoly{Poly{s}}
				} else {
					sp = MakeValid(MPoly{Poly{s}})
				}
				if len(sp) == 1 && sp.Area() > poly.Area()*0.9 {
					poly = sp[0]
				}
			}
			if poly.Area() < 9 {
				continue
			}
			poly = Poly{poly[0]}
			sid := a.Key()
			if ri > 0 {
				sid += "." + strconv.Itoa(ri)
			}
			C.B = append(C.B, &Bldg{P: poly, T: a.Tags, N: a.N, X: a.X, A: poly.Area(), SID: sid})
		}
	}
	log("buildings in boundary ", len(C.B))
	B := C.B
	boxes := make([]Box, len(B))
	for i, b := range B {
		boxes[i] = b.P.Box()
	}
	tree := NewSTRTree(boxes)

	// zones (land use / institution grounds) for untagged buildings
	zoneLanduse := map[string]int{"industrial": KIndustrial, "commercial": KOffice, "retail": KRetail, "military": KPolice,
		"education": KSchool, "garages": KShed, "railway": KIndustrial, "construction": KConstruction}
	type zone struct {
		p    MPoly
		k    int
		name string
		t    map[string]string
		area float64
	}
	var zones []zone
	for _, a := range m.Areas {
		if _, ok := a.Tags["building"]; ok {
			continue
		}
		k, ok := zoneLanduse[a.Tags["landuse"]]
		if !ok {
			k = UseKind(a.Tags)
			if k == KNone && a.Tags["aeroway"] == "aerodrome" {
				k = KTransport
			}
		}
		if k == KNone {
			continue
		}
		for _, ar := range a.Rings {
			r := ringOfLL(ar.Outer)
			if len(r) < 3 {
				continue
			}
			p := validRing(r)
			if len(p) == 0 {
				continue
			}
			zones = append(zones, zone{p, k, Nm(a.Tags), a.Tags, p.Area()})
		}
	}
	log("zones ", len(zones))
	zb := make([]Box, len(zones))
	for i, z := range zones {
		zb[i] = z.p.Box()
	}
	ztree := NewSTRTree(zb)
	type bz struct {
		k    int
		name string
		area float64
		t    map[string]string
	}
	bZone := map[int]*bz{}
	for bi, b := range B {
		c := MPoly{b.P}.InteriorPoint()
		for _, zj := range ztree.Query(Box{c.X, c.Y, c.X, c.Y}) {
			z := &zones[zj]
			if !z.p.Contains(c) {
				continue
			}
			cur := bZone[bi]
			if cur == nil || priOf(z.k) < priOf(cur.k) || z.area < cur.area {
				bZone[bi] = &bz{z.k, z.name, z.area, z.t}
			}
		}
	}

	// POIs -> buildings
	var pois []poi
	for _, n := range m.Nodes {
		k := UseKind(n.Tags)
		if k == KNone {
			continue
		}
		p := Proj(n.Lon, n.Lat)
		pois = append(pois, poi{k, Nm(n.Tags), n.Tags, p.X, p.Y})
	}
	bPoi := map[int][]*poi{}
	bNear := map[int][]*poi{}
	att := 0
	for pj := range pois {
		p := &pois[pj]
		q := Pt{p.x, p.z}
		for _, bi := range tree.Query(Box{q.X, q.Y, q.X, q.Y}) {
			if B[bi].P.Contains(q) {
				bPoi[bi] = append(bPoi[bi], p)
				att++
			}
		}
		bd, bb := math.Inf(1), -1
		for _, bi := range tree.Query(Box{q.X - 6, q.Y - 6, q.X + 6, q.Y + 6}) {
			if d := B[bi].P.DistPt(q); d <= 6 && d < bd {
				bd, bb = d, bi
			}
		}
		if bb >= 0 {
			bNear[bb] = append(bNear[bb], p)
		}
	}
	log(fmt.Sprintf("pois attached %d of %d", att, len(pois)))

	kindCount := map[int]int{}
	for bi, b := range B {
		t, poly, area := b.T, b.P, b.A
		bt := t["building"]
		ce := poly.Centroid()
		hid := H32(b.ID(), int64(PyRound(ce.X)), int64(PyRound(ce.Y)))
		kind, st := KNone, KNone
		if ks, ok := buildKind[bt]; ok {
			kind, st = ks[0], ks[1]
		}
		lv := fnum(t["building:levels"])
		hgt := fnum(t["height"])
		has := func(v float64) bool { return !math.IsNaN(v) }
		or := func(v, d float64) float64 { // Python (lv or d)
			if !has(v) || v == 0 {
				return d
			}
			return v
		}
		if !has(lv) && has(hgt) && hgt > 4 {
			lv = math.Max(1, PyRound(hgt/3.3))
		}
		if bt == "residential" {
			if area < 320 && or(lv, 1) <= 2 {
				kind, st = KHouse, SHouse
			} else {
				kind, st = KApt, SBlock
			}
		}
		name := Nm(t)
		uk := UseKind(t)
		var src map[string]string
		if tagOf(t) != "" {
			src = t
		}
		ps := append([]*poi(nil), bPoi[bi]...)
		if len(ps) > 0 {
			sort.SliceStable(ps, func(i, j int) bool { return priOf(ps[i].k) < priOf(ps[j].k) })
			onlyTenants := true
			for _, p := range ps {
				if !(isTenant(p.k, p.t) && p.t["amenity"] != "restaurant" && subOf(p.t) == "") {
					onlyTenants = false
					break
				}
			}
			anyK := func(ks ...int) bool {
				for _, p := range ps {
					if inK(p.k, ks...) {
						return true
					}
				}
				return false
			}
			if onlyTenants && uk != KNone && !inK(uk, KGrocery, KRetail, KFood, KHardware, KMall) {
				ps = nil
			} else if onlyTenants && uk == KNone && nameKind(name) != KNone {
				uk = nameKind(name)
				ps = nil
			} else if onlyTenants && uk == KNone && name == "" && area > 1200 && or(lv, 2) <= 3 && anyK(KGrocery, KRetail, KFood) && !anyK(KHardware) &&
				!in(bt, "apartments", "residential", "dormitory", "house", "detached") {
				uk = KMall
				ps = nil
			}
		}
		if len(ps) > 0 {
			if uk == KNone || priOf(ps[0].k) < priOf(uk) {
				uk = ps[0].k
				for _, p := range ps {
					if tagOf(p.t) != "" {
						src = p.t
						break
					}
				}
				if ps[0].name != "" {
					name = ps[0].name
				}
			} else if name == "" && ps[0].name != "" {
				name = ps[0].name
			}
		}
		if st == KNone {
			z := bZone[bi]
			if area < 28 {
				kind, st = KShed, SSmall
			} else {
				mrr := MinRotatedRect(poly[0])
				e1 := math.Hypot(mrr[1].X-mrr[0].X, mrr[1].Y-mrr[0].Y)
				e2 := math.Hypot(mrr[2].X-mrr[1].X, mrr[2].Y-mrr[1].Y)
				wid, lng := math.Min(e1, e2), math.Max(e1, e2)
				switch {
				case has(lv) && lv >= 3:
					kind, st = KApt, SBlock
				case z != nil && z.k == KIndustrial && area > 120:
					kind, st = KIndustrial, SIndustrial
				case area < 330:
					kind, st = KHouse, SHouse
				case 9 <= wid && wid <= 19 && lng >= 32 && area < 2600 && !(z != nil && inK(z.k, KIndustrial, KSchool, KMed, KPolice)):
					kind, st = KApt, SBlock
				case area > 1500:
					if hid%3 != 0 {
						kind, st = KIndustrial, SIndustrial
					} else {
						kind, st = KOffice, SPublic
					}
				case area < 520:
					kind, st = KHouse, SHouse
				default:
					kind, st = KOffice, SPublic
				}
			}
			if z != nil && uk == KNone && inK(z.k, KSchool, KMed, KPolice, KFire, KGrocery, KRetail, KOffice, KTransport, KHotel, KFuel) && kind != KShed {
				if !(inK(z.k, KRetail, KOffice) && inK(st, SHouse, SBlock)) {
					uk = z.k
					if st == SHouse && inK(z.k, KSchool, KMed, KPolice, KFire, KTransport) {
						st = SPublic
					}
					if name == "" && z.name != "" && inK(z.k, KSchool, KMed, KPolice, KFire) {
						name = z.name
					}
				}
			}
		}
		// a shop, café, pharmacy or bank in an apartment block is a tenant of its ground floor
		if uk != KNone && kind == KApt && st == SBlock && isTenant(uk, src) && (in(bt, "apartments", "residential", "dormitory") || or(lv, 0) >= 5) {
			uk = KNone
			src = nil
			if tagOf(t) != "" {
				src = t
			}
			if name != "" && len(ps) > 0 && name == ps[0].name {
				name = Nm(t)
			}
		}
		// a parcel pickup point just outside a private house is the house's street room
		if uk == KNone && st == SHouse {
			for _, p := range bNear[bi] {
				if p.t["shop"] == "outpost" {
					uk, src = KRetail, p.t
					break
				}
			}
		}
		if uk != KNone && kind != KCanopy && kind != KConstruction {
			kind = uk
		}
		if kind == KFuel && st == SCanopy {
			kind = KCanopy
		}
		if !has(lv) {
			lv = defaultLevels(kind, st, area, hid)
		}
		L := int(math.Max(1, math.Min(70, PyRound(lv))))
		if st == SHouse && L > 3 {
			st = SBlock
		}
		b.K, b.S, b.L, b.Name = kind, st, L, Cut(name, 60)
		if src == nil {
			for _, p := range ps {
				if tagOf(p.t) != "" {
					src = p.t
					break
				}
			}
		}
		if src != nil {
			b.Tag = Cut(tagOf(src), 40)
			br := src["brand"]
			if br == "" {
				br = src["brand:en"]
			}
			b.Brand = Cut(br, 40)
			b.Cuisine = Cut(src["cuisine"], 40)
		}
		sub := subOf(t)
		if sub == "" && bt == "retail" && area > 3000 && L >= 2 {
			sub = "mall"
		}
		if sub == "" {
			for _, p := range ps {
				if s := subOf(p.t); s != "" {
					sub = s
					break
				}
			}
		}
		if z := bZone[bi]; sub == "" && st == SCanopy && z != nil && z.k == KFuel {
			sub = subOf(z.t)
		}
		if kind == KMall {
			for _, p := range ps {
				if p.t["amenity"] == "cinema" {
					sub = "cinema"
					break
				}
			}
		}
		b.Sub = sub
		if near := bNear[bi]; (st == SBlock || kind == KMall) && len(near) > 0 {
			ns := append([]*poi(nil), near...)
			ch := func(p *poi) int {
				if ChainOf(p.t) != "" {
					return 0
				}
				return 1
			}
			sort.SliceStable(ns, func(i, j int) bool {
				if a, c := ch(ns[i]), ch(ns[j]); a != c {
					return a < c
				}
				return priOf(ns[i].k) < priOf(ns[j].k)
			})
			for _, p := range ns {
				if tg := tagOf(p.t); tg != "" && len(b.PP) < 12 {
					b.PP = append(b.PP, PlacePt{Cut(tg, 40), Cut(p.name, 60), ChainOf(p.t), p.x, p.z})
				}
			}
			if !inK(kind, KSchool, KMed, KPolice, KFire, KReligious) {
				for _, p := range near {
					if isTenant(p.k, p.t) {
						b.TN = true
						break
					}
				}
			}
			for _, p := range b.PP {
				if p.Chain != "" {
					b.CH = true
				}
			}
		}
		kindCount[kind]++
		if lm := lmByID[b.N]; b.X == "" && lm != nil {
			b.LM = lm.Key
			if g := C.LmGeo[lm.Key]; g == nil || g.Area() < poly.Area() {
				C.LmGeo[lm.Key] = MPoly{poly}
			}
		}
	}
	// a landmark whose map object is not a building itself (a stadium's grounds, a theme park), or is a small part of the
	// place (the airport's entrance canopy), gives its key to the named building (LandmarkBuilding) when that is in the map
	for key, sid := range LandmarkBuilding {
		var to *Bldg
		for _, b := range C.B {
			if b.SID == sid {
				to = b
			}
		}
		if to == nil {
			continue
		}
		for _, b := range C.B {
			if b.LM == key {
				b.LM = ""
			}
		}
		to.LM = key
		if g := C.LmGeo[key]; g == nil || g.Area() < to.P.Area() {
			C.LmGeo[key] = MPoly{to.P}
		}
	}
	log("kinds ", kindCount)
	return C
}

// LandmarkBuilding: the building that carries the key of a landmark whose own map object is an area without a building
// (the stadium bowl on Pakhtakor's grounds, the castle of Magic City) or whose own object is only a small part of it (the
// airport's entrance canopy: the departure terminal).
var LandmarkBuilding = map[string]string{
	"pakhtakor":  "r9094093",
	"magic_city": "w1156064841",
	"airport":    "r12489357",
}
