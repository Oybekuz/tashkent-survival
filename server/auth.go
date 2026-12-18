package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

type auth struct {
	st   *store
	mu   sync.Mutex
	hits map[string][]time.Time // per remote address: recent login / register attempts (simple rate limit)
}

var nameRe = regexp.MustCompile(`^[\p{L}\p{N}_\-]{3,20}$`)

type creds struct {
	Name     string `json:"name"`
	Password string `json:"password"`
}

func jsonReply(rw http.ResponseWriter, code int, v any) {
	rw.Header().Set("Content-Type", "application/json")
	rw.WriteHeader(code)
	_ = json.NewEncoder(rw).Encode(v)
}

// clientIP: the address a request comes from, without the port (every connection has its own). X-Forwarded-For counts only
// from this machine (a reverse proxy in front of the server): the last address in it is the one the proxy saw.
func clientIP(r *http.Request) string {
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	if h := r.Header.Get("X-Forwarded-For"); h != "" {
		if a := net.ParseIP(ip); a != nil && a.IsLoopback() {
			parts := strings.Split(h, ",")
			if p := strings.TrimSpace(parts[len(parts)-1]); p != "" {
				ip = p
			}
		}
	}
	return ip
}

func (a *auth) limited(r *http.Request) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	ip := clientIP(r)
	now := time.Now()
	keep := a.hits[ip][:0]
	for _, t := range a.hits[ip] {
		if now.Sub(t) < time.Minute {
			keep = append(keep, t)
		}
	}
	a.hits[ip] = append(keep, now)
	return len(a.hits[ip]) > 20
}

func (a *auth) read(rw http.ResponseWriter, r *http.Request) (creds, bool) {
	var c creds
	if r.Method != http.MethodPost {
		jsonReply(rw, 405, map[string]string{"error": "POST only"})
		return c, false
	}
	if a.limited(r) {
		jsonReply(rw, 429, map[string]string{"error": "too many attempts, wait a minute"})
		return c, false
	}
	if err := json.NewDecoder(http.MaxBytesReader(rw, r.Body, 4096)).Decode(&c); err != nil {
		jsonReply(rw, 400, map[string]string{"error": "bad request"})
		return c, false
	}
	if !nameRe.MatchString(c.Name) {
		jsonReply(rw, 400, map[string]string{"error": "name: 3-20 letters, digits, _ or -"})
		return c, false
	}
	if len(c.Password) < 6 || len(c.Password) > 72 {
		jsonReply(rw, 400, map[string]string{"error": "password: 6-72 characters"})
		return c, false
	}
	return c, true
}

func (a *auth) newSession(uid int64) (string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	tok := hex.EncodeToString(b)
	_, err := a.st.db.Exec(`INSERT INTO sessions(token, user_id, created) VALUES(?, ?, ?)`, tok, uid, time.Now().Unix())
	return tok, err
}

func (a *auth) register(rw http.ResponseWriter, r *http.Request) {
	c, ok := a.read(rw, r)
	if !ok {
		return
	}
	h, err := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
	if err != nil {
		jsonReply(rw, 500, map[string]string{"error": "server error"})
		return
	}
	res, err := a.st.db.Exec(`INSERT INTO users(name, hash, created) VALUES(?, ?, ?)`, c.Name, h, time.Now().Unix())
	if err != nil {
		jsonReply(rw, 409, map[string]string{"error": "that name is taken"})
		return
	}
	uid, _ := res.LastInsertId()
	tok, err := a.newSession(uid)
	if err != nil {
		jsonReply(rw, 500, map[string]string{"error": "server error"})
		return
	}
	jsonReply(rw, 200, map[string]any{"token": tok, "name": c.Name})
}

func (a *auth) login(rw http.ResponseWriter, r *http.Request) {
	c, ok := a.read(rw, r)
	if !ok {
		return
	}
	var uid int64
	var name string
	var h []byte
	if err := a.st.db.QueryRow(`SELECT id, name, hash FROM users WHERE name=?`, c.Name).Scan(&uid, &name, &h); err != nil || bcrypt.CompareHashAndPassword(h, []byte(c.Password)) != nil {
		jsonReply(rw, 401, map[string]string{"error": "wrong name or password"})
		return
	}
	if why := a.st.banned(uid); why != "" {
		jsonReply(rw, 403, map[string]string{"error": "this account is banned: " + why})
		return
	}
	tok, err := a.newSession(uid)
	if err != nil {
		jsonReply(rw, 500, map[string]string{"error": "server error"})
		return
	}
	jsonReply(rw, 200, map[string]any{"token": tok, "name": name})
}

// user for a session token (sessions last 30 days)
func (a *auth) user(tok string) (int64, string, bool) {
	var uid, created int64
	var name string
	if a.st.db.QueryRow(`SELECT u.id, u.name, s.created FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token=?`, tok).Scan(&uid, &name, &created) != nil {
		return 0, "", false
	}
	if time.Since(time.Unix(created, 0)) > 30*24*time.Hour {
		return 0, "", false
	}
	if a.st.banned(uid) != "" {
		return 0, "", false
	}
	return uid, name, true
}
