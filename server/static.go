package main

import (
	"compress/gzip"
	"io"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
)

func init() {
	for ext, t := range map[string]string{".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
		".gltf": "model/gltf+json", ".glb": "model/gltf-binary", ".hdr": "application/octet-stream", ".bin": "application/octet-stream", ".gz": "application/octet-stream", ".md": "text/plain; charset=utf-8"} {
		_ = mime.AddExtensionType(ext, t)
	}
}

// gzip writers are pooled; text files are compressed on the fly (tiles .bin.gz are already compressed and served as they are)
var gzPool = sync.Pool{New: func() any { w, _ := gzip.NewWriterLevel(io.Discard, 4); return w }}

type gzWriter struct {
	http.ResponseWriter
	gz *gzip.Writer
}

func (g gzWriter) Write(b []byte) (int, error) { return g.gz.Write(b) }

// staticHandler serves the public/ folder of the project: the pages, src/, vendor/, assets/ and the built world. Everything
// else (the database, logs, tile cache, tools, server code, design notes and research) lives outside it and is never served.
// Hidden files are refused too.
func staticHandler(root string) http.Handler {
	fs := http.FileServer(http.Dir(root))
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		p := path.Clean("/" + r.URL.Path)
		for _, part := range strings.Split(p, "/") {
			if strings.HasPrefix(part, ".") && part != "" {
				http.NotFound(rw, r)
				return
			}
		}
		top := strings.SplitN(strings.TrimPrefix(p, "/"), "/", 2)[0]
		switch top {
		case "assets", "vendor", "world":
			rw.Header().Set("Cache-Control", "public, max-age=86400")
		default:
			rw.Header().Set("Cache-Control", "no-cache")
		}
		ext := filepath.Ext(p)
		compress := ext == ".js" || ext == ".json" || ext == ".html" || ext == ".css" || ext == ".gltf" || ext == ".mjs"
		if compress && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			if fi, err := os.Stat(filepath.Join(root, filepath.FromSlash(p))); err == nil && !fi.IsDir() && fi.Size() > 1024 {
				gz := gzPool.Get().(*gzip.Writer)
				defer gzPool.Put(gz)
				gz.Reset(rw)
				defer gz.Close()
				rw.Header().Set("Content-Encoding", "gzip")
				rw.Header().Set("Vary", "Accept-Encoding")
				rw.Header().Del("Content-Length")
				if t := mime.TypeByExtension(ext); t != "" {
					rw.Header().Set("Content-Type", t)
				}
				fs.ServeHTTP(gzWriter{rw, gz}, r)
				return
			}
		}
		fs.ServeHTTP(rw, r)
	})
}
