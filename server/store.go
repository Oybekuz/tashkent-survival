package main

import (
	"database/sql"
	"encoding/json"
	"time"

	_ "modernc.org/sqlite"
)

// store: accounts, sessions, the shared world (per-tile state, global state) and where each player was last.
type store struct {
	db      *sql.DB
	popHook func(tile string) // called when a tile's zombies are saved (gamemigrate.go)
}

func openStore(path string) (*store, error) {
	db, err := sql.Open("sqlite", path+"?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // one writer; SQLite is fast enough for this and it keeps writes ordered
	_, err = db.Exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL COLLATE NOCASE, hash BLOB NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS players (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, x REAL, y REAL, z REAL, yaw REAL, updated INTEGER);
CREATE TABLE IF NOT EXISTS tiles (tile TEXT PRIMARY KEY, state TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS world (key TEXT PRIMARY KEY, value TEXT NOT NULL);`)
	if err != nil {
		return nil, err
	}
	return &store{db: db}, nil
}

func (s *store) getWorld(key string, v any) bool {
	var raw string
	if s.db.QueryRow(`SELECT value FROM world WHERE key=?`, key).Scan(&raw) != nil {
		return false
	}
	return json.Unmarshal([]byte(raw), v) == nil
}

func (s *store) setWorld(key string, v any) error {
	b, _ := json.Marshal(v)
	_, err := s.db.Exec(`INSERT INTO world(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, string(b))
	return err
}

func (s *store) loadTiles() (map[string]map[string]any, error) {
	rows, err := s.db.Query(`SELECT tile, state FROM tiles`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]map[string]any{}
	for rows.Next() {
		var k, raw string
		if rows.Scan(&k, &raw) == nil {
			m := map[string]any{}
			if json.Unmarshal([]byte(raw), &m) == nil {
				out[k] = m
			}
		}
	}
	return out, rows.Err()
}

func (s *store) saveTile(k string, state map[string]any) error {
	b, _ := json.Marshal(state)
	_, err := s.db.Exec(`INSERT INTO tiles(tile, state, updated) VALUES(?, ?, ?) ON CONFLICT(tile) DO UPDATE SET state=excluded.state, updated=excluded.updated`, k, string(b), time.Now().Unix())
	return err
}

func (s *store) savePlayer(uid int64, x, y, z, yaw float64) {
	_, _ = s.db.Exec(`INSERT INTO players(user_id, x, y, z, yaw, updated) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET x=excluded.x, y=excluded.y, z=excluded.z, yaw=excluded.yaw, updated=excluded.updated`, uid, x, y, z, yaw, time.Now().Unix())
}

func (s *store) loadPlayer(uid int64) (x, y, z, yaw float64, ok bool) {
	ok = s.db.QueryRow(`SELECT x, y, z, yaw FROM players WHERE user_id=?`, uid).Scan(&x, &y, &z, &yaw) == nil
	return
}
