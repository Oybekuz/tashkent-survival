package main

import (
	"encoding/json"
	"time"

	"tashkent/server/game"
)

// Game state in the database: per tile what players changed (doors, windows, walls, containers, kills) and the zombies
// that were there when the last player left. Implements game.Store.

func (s *store) migrateGame() error {
	_, err := s.db.Exec(`
CREATE TABLE IF NOT EXISTS game_tiles (tile TEXT PRIMARY KEY, state TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS game_pop (tile TEXT PRIMARY KEY, zombies TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS game_players (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, updated INTEGER NOT NULL);`)
	return err
}

func (s *store) LoadTileState(k string) *game.TileState {
	var raw string
	if s.db.QueryRow(`SELECT state FROM game_tiles WHERE tile=?`, k).Scan(&raw) != nil {
		return nil
	}
	st := &game.TileState{}
	if json.Unmarshal([]byte(raw), st) != nil {
		return nil
	}
	return st
}

func (s *store) SaveTileState(k string, st *game.TileState) {
	_, _ = s.db.Exec(`INSERT INTO game_tiles(tile, state, updated) VALUES(?, ?, ?) ON CONFLICT(tile) DO UPDATE SET state=excluded.state, updated=excluded.updated`, k, string(st.JSON()), time.Now().Unix())
}

// LoadPop: nil when the tile was never visited (fresh zombies spawn), an empty list when everyone there is dead.
func (s *store) LoadPop(k string) []game.ZombieRec {
	var raw string
	if s.db.QueryRow(`SELECT zombies FROM game_pop WHERE tile=?`, k).Scan(&raw) != nil {
		return nil
	}
	out := []game.ZombieRec{}
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

// PopCounts: every tile with saved zombies and how many are alive there (migrant keys "m:<tile>" included).
func (s *store) PopCounts() map[string]int {
	out := map[string]int{}
	rows, err := s.db.Query(`SELECT tile, zombies FROM game_pop`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var k, raw string
		if rows.Scan(&k, &raw) != nil {
			continue
		}
		var l []game.ZombieRec
		_ = json.Unmarshal([]byte(raw), &l)
		n := 0
		for _, r := range l {
			if !r.Dead {
				n++
			}
		}
		out[k] = n
	}
	return out
}

func (s *store) SavePop(k string, z []game.ZombieRec) {
	if z == nil {
		z = []game.ZombieRec{}
	}
	if s.popHook != nil {
		s.popHook(k) // the migrator learns about tiles that got saved zombies
	}
	b, _ := json.Marshal(z)
	_, _ = s.db.Exec(`INSERT INTO game_pop(tile, zombies, updated) VALUES(?, ?, ?) ON CONFLICT(tile) DO UPDATE SET zombies=excluded.zombies, updated=excluded.updated`, k, string(b), time.Now().Unix())
}
