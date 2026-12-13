package worldgen

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"unicode/utf8"
)

// JSON as Python's json.dumps(v, separators=(',', ':'), ensure_ascii=False) writes it: objects keep their key order, floats
// in repr form (1.0, 1e-05, 1e+16, -0.0), strings with only the control characters, quote and backslash escaped.

// JNode: a parsed JSON value that keeps object key order and the text of numbers.
type JNode struct {
	Kind byte // 'n' number, 's' string, 't' true, 'f' false, 'z' null, 'a' array, 'o' object
	Num  string
	Str  string
	Arr  []*JNode
	Keys []string
	Vals []*JNode
}

// ParseJNode: JSON text to a JNode.
func ParseJNode(b []byte) (*JNode, error) {
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	n, err := jnode(d)
	if err != nil {
		return nil, err
	}
	return n, nil
}

func jnode(d *json.Decoder) (*JNode, error) {
	tok, err := d.Token()
	if err != nil {
		return nil, err
	}
	switch v := tok.(type) {
	case json.Delim:
		switch v {
		case '[':
			n := &JNode{Kind: 'a'}
			for d.More() {
				c, err := jnode(d)
				if err != nil {
					return nil, err
				}
				n.Arr = append(n.Arr, c)
			}
			_, err := d.Token()
			return n, err
		case '{':
			n := &JNode{Kind: 'o'}
			for d.More() {
				k, err := d.Token()
				if err != nil {
					return nil, err
				}
				c, err := jnode(d)
				if err != nil {
					return nil, err
				}
				n.Keys = append(n.Keys, k.(string))
				n.Vals = append(n.Vals, c)
			}
			_, err := d.Token()
			return n, err
		}
	case json.Number:
		return &JNode{Kind: 'n', Num: string(v)}, nil
	case string:
		return &JNode{Kind: 's', Str: v}, nil
	case bool:
		if v {
			return &JNode{Kind: 't'}, nil
		}
		return &JNode{Kind: 'f'}, nil
	case nil:
		return &JNode{Kind: 'z'}, nil
	}
	return nil, fmt.Errorf("json: unexpected %v", tok)
}

// Get: an object's value for key (nil when missing).
func (n *JNode) Get(k string) *JNode {
	for i, kk := range n.Keys {
		if kk == k {
			return n.Vals[i]
		}
	}
	return nil
}

// Set: replaces an object's value in place, or appends the key.
func (n *JNode) Set(k string, v *JNode) {
	for i, kk := range n.Keys {
		if kk == k {
			n.Vals[i] = v
			return
		}
	}
	n.Keys = append(n.Keys, k)
	n.Vals = append(n.Vals, v)
}

// Float: a number's value.
func (n *JNode) Float() float64 { f, _ := strconv.ParseFloat(n.Num, 64); return f }

// IsInt: a number written without a fraction or exponent (a Python int).
func (n *JNode) IsInt() bool { return !strings.ContainsAny(n.Num, ".eE") }

func JFloat(f float64) *JNode { return &JNode{Kind: 'n', Num: PyFloat(f)} }
func JInt(i int64) *JNode     { return &JNode{Kind: 'n', Num: strconv.FormatInt(i, 10)} }
func JStr(s string) *JNode    { return &JNode{Kind: 's', Str: s} }

// Write: the node as Python writes it.
func (n *JNode) Write(b *bytes.Buffer) {
	switch n.Kind {
	case 'n':
		if n.IsInt() {
			b.WriteString(n.Num)
		} else {
			b.WriteString(PyFloat(n.Float()))
		}
	case 's':
		PyStr(b, n.Str)
	case 't':
		b.WriteString("true")
	case 'f':
		b.WriteString("false")
	case 'z':
		b.WriteString("null")
	case 'a':
		b.WriteByte('[')
		for i, c := range n.Arr {
			if i > 0 {
				b.WriteByte(',')
			}
			c.Write(b)
		}
		b.WriteByte(']')
	case 'o':
		b.WriteByte('{')
		for i, k := range n.Keys {
			if i > 0 {
				b.WriteByte(',')
			}
			PyStr(b, k)
			b.WriteByte(':')
			n.Vals[i].Write(b)
		}
		b.WriteByte('}')
	}
}

// PyFloat: repr(f) as json.dumps writes it.
func PyFloat(f float64) string {
	switch {
	case math.IsNaN(f):
		return "NaN"
	case math.IsInf(f, 1):
		return "Infinity"
	case math.IsInf(f, -1):
		return "-Infinity"
	}
	s := strconv.FormatFloat(f, 'e', -1, 64) // d.ddde±XX, shortest round trip
	neg := s[0] == '-'
	if neg {
		s = s[1:]
	}
	ei := strings.IndexByte(s, 'e')
	digits := strings.Replace(s[:ei], ".", "", 1)
	e, _ := strconv.Atoi(s[ei+1:])
	var out string
	if e >= -4 && e < 16 {
		if e >= len(digits)-1 {
			out = digits + strings.Repeat("0", e-len(digits)+1) + ".0"
		} else if e >= 0 {
			out = digits[:e+1] + "." + digits[e+1:]
		} else {
			out = "0." + strings.Repeat("0", -e-1) + digits
		}
	} else {
		out = digits[:1]
		if len(digits) > 1 {
			out += "." + digits[1:]
		}
		es := "+"
		if e < 0 {
			es, e = "-", -e
		}
		out += fmt.Sprintf("e%s%02d", es, e)
	}
	if neg {
		return "-" + out
	}
	return out
}

// PyRoundN: Python round(f, nd) (the exact value rounded half to even).
func PyRoundN(f float64, nd int) float64 {
	v, _ := strconv.ParseFloat(strconv.FormatFloat(f, 'f', nd, 64), 64)
	return v
}

// PyStr: a string as json.dumps(ensure_ascii=False) writes it.
func PyStr(b *bytes.Buffer, s string) {
	b.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"':
			b.WriteString(`\"`)
		case '\\':
			b.WriteString(`\\`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		case '\b':
			b.WriteString(`\b`)
		case '\f':
			b.WriteString(`\f`)
		default:
			if r < 0x20 {
				fmt.Fprintf(b, `\u%04x`, r)
			} else {
				b.WriteRune(r)
			}
		}
	}
	b.WriteByte('"')
}

// Unascii: JSON text written with ensure_ascii=True (as the neutral dumps are) turned into the ensure_ascii=False form:
// \uXXXX escapes of characters from U+0020 up written out as UTF-8; everything else unchanged.
func Unascii(src []byte) []byte {
	if !bytes.Contains(src, []byte(`\u`)) {
		return src
	}
	out := make([]byte, 0, len(src))
	for i := 0; i < len(src); i++ {
		c := src[i]
		if c != '\\' || i+1 >= len(src) {
			out = append(out, c)
			continue
		}
		if src[i+1] != 'u' || i+6 > len(src) {
			out = append(out, c, src[i+1])
			i++
			continue
		}
		r, err := strconv.ParseUint(string(src[i+2:i+6]), 16, 32)
		if err != nil || r < 0x20 {
			out = append(out, src[i:i+6]...)
			i += 5
			continue
		}
		n := 6
		if r >= 0xd800 && r < 0xdc00 && i+12 <= len(src) && src[i+6] == '\\' && src[i+7] == 'u' {
			if lo, err := strconv.ParseUint(string(src[i+8:i+12]), 16, 32); err == nil && lo >= 0xdc00 && lo < 0xe000 {
				r = 0x10000 + (r-0xd800)<<10 + (lo - 0xdc00)
				n = 12
			}
		}
		out = utf8.AppendRune(out, rune(r))
		i += n - 1
	}
	return out
}
