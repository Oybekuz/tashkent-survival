package worldgen

import (
	"bytes"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"unicode/utf8"
)

// JSON written the way Python's json.dump writes it (key order kept, floats as repr, ints without a point), so that files
// of the Go build can be compared byte for byte with the Python ones.

// OD: an ordered JSON object.
type OD []ODKV
type ODKV struct {
	K string
	V any
}

// PyRoundN: Python round(v, n) for a float (correctly rounded decimal, halves to even).
func PyRoundN(v float64, n int) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return v
	}
	f, _ := strconv.ParseFloat(strconv.FormatFloat(v, 'f', n, 64), 64)
	return f
}

// PyFloat: repr() of a Python float.
func PyFloat(v float64) string {
	switch {
	case math.IsNaN(v):
		return "NaN"
	case math.IsInf(v, 1):
		return "Infinity"
	case math.IsInf(v, -1):
		return "-Infinity"
	}
	if v != 0 {
		// the decimal exponent of the shortest form decides between fixed and scientific notation
		s := strconv.FormatFloat(v, 'e', -1, 64)
		i := bytes.IndexByte([]byte(s), 'e')
		x, _ := strconv.Atoi(s[i+1:])
		if x < -4 || x >= 16 {
			return s
		}
	}
	s := strconv.FormatFloat(v, 'f', -1, 64)
	for i := 0; i < len(s); i++ {
		if s[i] == '.' {
			return s
		}
	}
	return s + ".0"
}

type pyEnc struct {
	b      bytes.Buffer
	ascii  bool
	indent int // < 0: compact (separators ',' ':'), 0: Python default (', ' ': '), > 0: indented
}

func (e *pyEnc) str(s string) {
	b := &e.b
	b.WriteByte('"')
	for i := 0; i < len(s); {
		c := s[i]
		if c < utf8.RuneSelf {
			switch c {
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
				if c < 0x20 || (e.ascii && c == 0x7f) {
					fmt.Fprintf(b, `\u%04x`, c)
				} else {
					b.WriteByte(c)
				}
			}
			i++
			continue
		}
		r, n := utf8.DecodeRuneInString(s[i:])
		if e.ascii {
			if r >= 0x10000 {
				r -= 0x10000
				fmt.Fprintf(b, `\u%04x\u%04x`, 0xd800|(r>>10)&0x3ff, 0xdc00|r&0x3ff)
			} else {
				fmt.Fprintf(b, `\u%04x`, r)
			}
		} else {
			b.WriteString(s[i : i+n])
		}
		i += n
	}
	b.WriteByte('"')
}

func (e *pyEnc) nl(level int) {
	if e.indent > 0 {
		e.b.WriteByte('\n')
		for i := 0; i < level*e.indent; i++ {
			e.b.WriteByte(' ')
		}
	}
}
func (e *pyEnc) itemSep() {
	if e.indent == 0 {
		e.b.WriteString(", ")
	} else {
		e.b.WriteByte(',')
	}
}
func (e *pyEnc) keySep() {
	if e.indent < 0 {
		e.b.WriteByte(':')
	} else {
		e.b.WriteString(": ")
	}
}

func (e *pyEnc) val(v any, level int) {
	b := &e.b
	switch x := v.(type) {
	case nil:
		b.WriteString("null")
	case bool:
		if x {
			b.WriteString("true")
		} else {
			b.WriteString("false")
		}
	case float64:
		b.WriteString(PyFloat(x))
	case int:
		b.WriteString(strconv.Itoa(x))
	case int64:
		b.WriteString(strconv.FormatInt(x, 10))
	case uint32:
		b.WriteString(strconv.FormatUint(uint64(x), 10))
	case string:
		e.str(x)
	case OID:
		if x.X != "" {
			e.str(x.X)
		} else {
			b.WriteString(strconv.FormatInt(x.N, 10))
		}
	case OD:
		if len(x) == 0 {
			b.WriteString("{}")
			return
		}
		b.WriteByte('{')
		for i, kv := range x {
			if i > 0 {
				e.itemSep()
			}
			e.nl(level + 1)
			e.str(kv.K)
			e.keySep()
			e.val(kv.V, level+1)
		}
		e.nl(level)
		b.WriteByte('}')
	default:
		rv := reflect.ValueOf(v)
		if rv.Kind() == reflect.Pointer {
			if rv.IsNil() {
				b.WriteString("null")
				return
			}
			e.val(rv.Elem().Interface(), level)
			return
		}
		if rv.Kind() != reflect.Slice && rv.Kind() != reflect.Array {
			panic(fmt.Sprintf("pyjson: %T", v))
		}
		if rv.Kind() == reflect.Slice && rv.IsNil() {
			b.WriteString("null")
			return
		}
		if rv.Len() == 0 {
			b.WriteString("[]")
			return
		}
		b.WriteByte('[')
		for i := 0; i < rv.Len(); i++ {
			if i > 0 {
				e.itemSep()
			}
			e.nl(level + 1)
			e.val(rv.Index(i).Interface(), level+1)
		}
		e.nl(level)
		b.WriteByte(']')
	}
}

// PyJSON: v as json.dumps(v, ensure_ascii=ascii, indent=indent) would write it; indent < 0 means separators=(',', ':').
// A nil slice is written as null, an empty one as [].
func PyJSON(v any, ascii bool, indent int) []byte {
	e := &pyEnc{ascii: ascii, indent: indent}
	e.val(v, 0)
	return e.b.Bytes()
}

// WritePyJSON: PyJSON to a file (written to a temporary name, then renamed).
func WritePyJSON(path string, v any, ascii bool, indent int) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, PyJSON(v, ascii, indent), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}
