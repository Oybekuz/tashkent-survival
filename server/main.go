// Game server: serves the whole game (code, assets, map tiles) and runs one shared world for every player.
//
//	go run . -addr :8080 -root .. -db ../data/server.db
//
// HTTP:  GET /...            static files from -root (gzip for js/json/html/css, long cache for assets and tiles)
//
//	POST /api/register  {name, password} -> {token, name}
//	POST /api/login     {name, password} -> {token, name}
//	GET  /api/status    -> {players, day, hours}
//	GET  /ws?token=     WebSocket into the shared world (see world.go for messages)
package main

import (
	"flag"
	"log"
	"net/http"
	_ "net/http/pprof" // profiles on http.DefaultServeMux: served only with -pprof
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"tashkent/server/game"
)

func main() {
	addr := flag.String("addr", ":8080", "listen address")
	root := flag.String("root", "..", "the project folder: the browser gets only its public/ folder (pages, src/, vendor/, assets/, world/)")
	dbPath := flag.String("db", "../data/server.db", "SQLite database file (accounts, world state)")
	dayMin := flag.Float64("day", 60, "real minutes per game day")
	genProcs := flag.Int("gen", 6, "tile generator processes (node tools/gamegen.mjs) for the game simulation; 0 = no game simulation")
	cacheDir := flag.String("cache", "../data/gamedata", "where generated tile data is kept")
	confPath := flag.String("config", "../data/game.json", "game config: power grid, water, weather (written with the defaults if missing, re-read on change)")
	pprofAddr := flag.String("pprof", "", "serve Go profiles (/debug/pprof/) on this address, e.g. localhost:6060; off when empty")
	flag.Parse()
	if *pprofAddr != "" {
		go func() { log.Println(http.ListenAndServe(*pprofAddr, nil)) }()
	}

	abs, err := filepath.Abs(*root)
	if err != nil {
		log.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(abs, "public", "index.html")); err != nil {
		log.Fatalf("root %s does not look like the project folder (no public/index.html)", abs)
	}
	if err := os.MkdirAll(filepath.Dir(*dbPath), 0o755); err != nil {
		log.Fatal(err)
	}
	st, err := openStore(*dbPath)
	if err != nil {
		log.Fatal(err)
	}
	if err := st.migrateGame(); err != nil {
		log.Fatal(err)
	}
	w := newWorld(st, *dayMin)
	w.loadEnv(*confPath, abs)
	if *genProcs > 0 {
		cache, _ := filepath.Abs(*cacheDir) // the generator (node, run from the game folder) and the server must agree on it
		w.sim = game.NewSim(abs, game.NewGen(abs, cache, WORLDSEED, *genProcs), WORLDSEED, st)
		w.applyLimits() // the config's zombie settings reach the simulation
		w.initMigration(abs)
	}
	go w.run()

	mux := http.NewServeMux()
	mux.HandleFunc("/api/register", w.auth.register)
	mux.HandleFunc("/api/login", w.auth.login)
	mux.HandleFunc("/api/status", w.status)
	mux.HandleFunc("/ws", w.serveWS)
	mux.Handle("/", staticHandler(filepath.Join(abs, "public")))

	srv := &http.Server{Addr: *addr, Handler: logRequests(mux), ReadHeaderTimeout: 10 * time.Second}
	log.Printf("Tashkent server: http://localhost%s/  (root %s, db %s, %.0f min per game day)", *addr, abs, *dbPath, *dayMin)
	// Ctrl+C / kill: save the world first (otherwise up to 30 s of changes would be lost)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-sig
		log.Printf("shutting down: saving the world")
		done := make(chan struct{})
		w.quit <- done
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			log.Printf("save timed out")
		}
		os.Exit(0)
	}()
	log.Fatal(srv.ListenAndServe())
}

func logRequests(h http.Handler) http.Handler {
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/ws" || len(r.URL.Path) > 4 && r.URL.Path[:5] == "/api/" {
			log.Printf("%s %s", r.Method, r.URL.Path)
		}
		h.ServeHTTP(rw, r)
	})
}
