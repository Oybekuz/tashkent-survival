package main

// Running a server for others: the admin interface, database backups and bans.
//
// Admin interface (-admin, default "auto": 127.0.0.1 on the game port + 1000, e.g. 9080; "" turns it off): JSON over HTTP on this machine only, every request with
// the header "Authorization: Bearer <token>" from the file next to the database (admin-token, made on the first start, readable
// only by its owner). tools/admin.mjs is its command line.
//
//	GET  /players                          players online: [{name, x, z, since}]
//	GET  /accounts?q=                      accounts whose name contains q (at most 200): [{name, created, banned}]
//	POST /kick     {name, reason}          drops the player's connection with the reason
//	POST /ban      {name, reason}          the account can no longer log in (and is kicked); /unban {name}
//	POST /password {name, password}        a new password (the player's sessions end)
//	POST /say      {text}                  a server line in everyone's chat
//	POST /backup                           a backup now: {file}
//
// Backups (-backup-hours, default 6; 0 off): a consistent copy of the database (VACUUM INTO) in backups/ next to it, named by
// date and time; the newest -backup-keep (default 10) are kept. Restore: stop the server, copy a backup over the database file
// (and delete its -wal / -shm files), start it.
import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
)

var (
	adminAddr   = flag.String("admin", "auto", "admin interface on this machine (tools/admin.mjs): auto = 127.0.0.1:<game port + 1000>; empty = off")
	backupHours = flag.Float64("backup-hours", 6, "hours between database backups (backups/ next to the database); 0 = none")
	backupKeep  = flag.Int("backup-keep", 10, "database backups kept")
)

// migrateAdmin: the ban column of the accounts (added to older databases).
func (s *store) migrateAdmin() error {
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('users') WHERE name='banned'`).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		_, err := s.db.Exec(`ALTER TABLE users ADD COLUMN banned TEXT`)
		return err
	}
	return nil
}

// banned: the reason an account is banned ("" if it is not).
func (s *store) banned(uid int64) string {
	var r *string
	if s.db.QueryRow(`SELECT banned FROM users WHERE id=?`, uid).Scan(&r) != nil || r == nil {
		return ""
	}
	return *r
}

// backup: a consistent copy of the database into dir; the oldest beyond keep are deleted. Returns the new file.
func (s *store) backup(dir string, keep int) (string, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	f := filepath.Join(dir, "server-"+time.Now().Format("2006-01-02-1504-05")+".db")
	if _, err := s.db.Exec(`VACUUM INTO ?`, f); err != nil {
		return "", err
	}
	old, _ := filepath.Glob(filepath.Join(dir, "server-*.db"))
	sort.Strings(old)
	for len(old) > keep && keep > 0 {
		_ = os.Remove(old[0])
		old = old[1:]
	}
	return f, nil
}

func (w *World) backupLoop(dir string) {
	if *backupHours <= 0 {
		return
	}
	for range time.Tick(time.Duration(*backupHours * float64(time.Hour))) {
		if f, err := w.st.backup(dir, *backupKeep); err != nil {
			log.Printf("backup failed: %v", err)
		} else {
			log.Printf("backup: %s", f)
		}
	}
}

// adminToken: the token in the file, made (random, owner-only) if there is none.
func adminToken(file string) (string, error) {
	if b, err := os.ReadFile(file); err == nil && len(strings.TrimSpace(string(b))) >= 32 {
		return strings.TrimSpace(string(b)), nil
	}
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	t := hex.EncodeToString(b)
	return t, os.WriteFile(file, []byte(t+"\n"), 0o600)
}

// inWorld: runs f on the world's goroutine (which owns the players) and waits for it.
func (w *World) inWorld(f func()) {
	done := make(chan struct{})
	w.admin <- func() { f(); close(done) }
	<-done
}

// kickName: drops the named player if online; false if not.
func (w *World) kickName(name, reason string) bool {
	found := false
	w.inWorld(func() {
		for _, c := range w.clients {
			if strings.EqualFold(c.name, name) {
				w.send(c, msg{"t": "kick", "reason": reason})
				w.onLeave(c)
				found = true
			}
		}
	})
	return found
}

// adminAddress: the admin interface's address for the game's listen address (flag "auto": the game port + 1000).
func adminAddress(flagv, game string) string {
	if flagv != "auto" {
		return flagv
	}
	_, port, err := net.SplitHostPort(game)
	var p int
	if err != nil || func() bool { _, e := fmt.Sscanf(port, "%d", &p); return e != nil }() {
		return ""
	}
	return fmt.Sprintf("127.0.0.1:%d", p+1000)
}

func (w *World) serveAdmin(addr, tokenFile, backups string) {
	if addr == "" {
		return
	}
	tok, err := adminToken(tokenFile)
	if err != nil {
		log.Printf("admin interface off: %v", err)
		return
	}
	host, _, err := net.SplitHostPort(addr)
	if ip := net.ParseIP(host); err != nil || (host != "localhost" && (ip == nil || !ip.IsLoopback())) {
		log.Printf("admin interface off: %q is not an address on this machine (127.0.0.1:port)", addr)
		return
	}
	mux := http.NewServeMux()
	type req struct{ Name, Reason, Password, Text string }
	h := func(path string, post bool, f func(r req, q *http.Request) (any, error)) {
		mux.HandleFunc(path, func(rw http.ResponseWriter, q *http.Request) {
			if q.Header.Get("Authorization") != "Bearer "+tok {
				jsonReply(rw, 401, msg{"error": "wrong or missing admin token"})
				return
			}
			var r req
			if post {
				if q.Method != http.MethodPost {
					jsonReply(rw, 405, msg{"error": "POST only"})
					return
				}
				_ = json.NewDecoder(http.MaxBytesReader(rw, q.Body, 8192)).Decode(&r)
			}
			v, err := f(r, q)
			if err != nil {
				jsonReply(rw, 400, msg{"error": err.Error()})
				return
			}
			jsonReply(rw, 200, v)
		})
	}
	uidOf := func(name string) (int64, string, error) {
		var id int64
		var n string
		if w.st.db.QueryRow(`SELECT id, name FROM users WHERE name=?`, name).Scan(&id, &n) != nil {
			return 0, "", fmt.Errorf("no account %q", name)
		}
		return id, n, nil
	}
	h("/players", false, func(req, *http.Request) (any, error) {
		out := []msg{}
		w.inWorld(func() {
			for _, c := range w.clients {
				out = append(out, msg{"name": c.name, "x": int(c.x), "z": int(c.z)})
			}
		})
		return out, nil
	})
	h("/accounts", false, func(_ req, q *http.Request) (any, error) {
		rows, err := w.st.db.Query(`SELECT name, created, banned FROM users WHERE name LIKE ? ORDER BY created DESC LIMIT 200`, "%"+q.URL.Query().Get("q")+"%")
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []msg{}
		for rows.Next() {
			var n string
			var c int64
			var b *string
			if rows.Scan(&n, &c, &b) == nil {
				m := msg{"name": n, "created": time.Unix(c, 0).Format("2006-01-02")}
				if b != nil {
					m["banned"] = *b
				}
				out = append(out, m)
			}
		}
		return out, nil
	})
	h("/kick", true, func(r req, _ *http.Request) (any, error) {
		if r.Reason == "" {
			r.Reason = "kicked by the server admin"
		}
		return msg{"kicked": w.kickName(r.Name, r.Reason)}, nil
	})
	h("/ban", true, func(r req, _ *http.Request) (any, error) {
		id, n, err := uidOf(r.Name)
		if err != nil {
			return nil, err
		}
		if r.Reason == "" {
			r.Reason = "banned by the server admin"
		}
		if _, err := w.st.db.Exec(`UPDATE users SET banned=? WHERE id=?`, r.Reason, id); err != nil {
			return nil, err
		}
		_, _ = w.st.db.Exec(`DELETE FROM sessions WHERE user_id=?`, id)
		w.kickName(n, "banned: "+r.Reason)
		return msg{"banned": n}, nil
	})
	h("/unban", true, func(r req, _ *http.Request) (any, error) {
		id, n, err := uidOf(r.Name)
		if err != nil {
			return nil, err
		}
		_, err = w.st.db.Exec(`UPDATE users SET banned=NULL WHERE id=?`, id)
		return msg{"unbanned": n}, err
	})
	h("/password", true, func(r req, _ *http.Request) (any, error) {
		id, n, err := uidOf(r.Name)
		if err != nil {
			return nil, err
		}
		if len(r.Password) < 6 || len(r.Password) > 72 {
			return nil, errors.New("password: 6-72 characters")
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(r.Password), bcrypt.DefaultCost)
		if err != nil {
			return nil, err
		}
		if _, err := w.st.db.Exec(`UPDATE users SET hash=? WHERE id=?`, hash, id); err != nil {
			return nil, err
		}
		_, _ = w.st.db.Exec(`DELETE FROM sessions WHERE user_id=?`, id)
		w.kickName(n, "your password was changed by the server admin: log in again")
		return msg{"password": n}, nil
	})
	h("/say", true, func(r req, _ *http.Request) (any, error) {
		t := strings.TrimSpace(r.Text)
		if t == "" || len(t) > 300 {
			return nil, errors.New("text: 1-300 characters")
		}
		w.inWorld(func() { w.all(msg{"t": "chat", "name": "", "text": "[server] " + t, "sys": true}) })
		return msg{"said": t}, nil
	})
	h("/backup", true, func(req, *http.Request) (any, error) {
		f, err := w.st.backup(backups, *backupKeep)
		return msg{"file": f}, err
	})
	log.Printf("admin interface on http://%s/ (token in %s; tools/admin.mjs)", addr, tokenFile)
	log.Println(http.ListenAndServe(addr, mux))
}
