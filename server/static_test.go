package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// The browser gets only the project's public/ folder: never the database, logs, tile cache, tools, server code or design
// notes beside it, not even through ../ or encoded paths.
func TestStaticServesOnlyPublic(t *testing.T) {
	root := t.TempDir()
	for _, f := range []string{"public/index.html", "public/src/a.js", "public/world/meta.json", "public/overview.json", "public/.hidden",
		"data/server.db", "data/gamedata/x/0_0.json", "server/main.go", "tools/a.mjs", "design/research/a.jpg", "world/build/roads.pkl", "HANDOFF.md"} {
		p := filepath.Join(root, filepath.FromSlash(f))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("{}"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	h := staticHandler(filepath.Join(root, "public"))
	for path, want := range map[string]int{
		"/": 200, "/src/a.js": 200, "/world/meta.json": 200, "/overview.json": 200,
		"/.hidden": 404, "/data/server.db": 404, "/../data/server.db": 404, "/%2e%2e/data/server.db": 404, "/src/../../data/server.db": 404,
		"/server/main.go": 404, "/tools/a.mjs": 404, "/design/research/a.jpg": 404, "/world/build/roads.pkl": 404, "/HANDOFF.md": 404,
	} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.URL.Path, req.URL.RawPath = path, ""
		if u, err := req.URL.Parse(path); err == nil {
			req.URL = u
		}
		h.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Errorf("%s: status %d, want %d", path, rec.Code, want)
		}
	}
}
