package main

import (
	"net/http/httptest"
	"testing"
)

func TestClientIP(t *testing.T) {
	for _, c := range []struct{ remote, xff, want string }{
		{"203.0.113.5:51000", "", "203.0.113.5"},                     // the port is not part of the address
		{"203.0.113.5:51001", "", "203.0.113.5"},                     // a new connection is the same client
		{"203.0.113.5:51000", "10.9.9.9", "203.0.113.5"},             // a header from outside is ignored
		{"127.0.0.1:40000", "198.51.100.7", "198.51.100.7"},          // a proxy on this machine
		{"127.0.0.1:40000", "1.2.3.4, 198.51.100.7", "198.51.100.7"}, // the address the proxy saw, not one the client wrote
		{"[::1]:40000", "198.51.100.8", "198.51.100.8"},
	} {
		r := httptest.NewRequest("POST", "/api/login", nil)
		r.RemoteAddr = c.remote
		if c.xff != "" {
			r.Header.Set("X-Forwarded-For", c.xff)
		}
		if got := clientIP(r); got != c.want {
			t.Errorf("clientIP(%s, %q) = %s, want %s", c.remote, c.xff, got, c.want)
		}
	}
}
