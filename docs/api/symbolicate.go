// Package handler is the demo's symbolicator, as a same-origin serverless
// function: POST /api/symbolicate.
//
// The GLASSPANE symbolicator (services/symbolicator) is a long-lived service
// that stores uploaded sourcemaps and re-emits OTLP logs upstream. The public
// demo needs one narrow slice of that — resolve ONE known sourcemap, answer the
// caller, store nothing — which is what the symbolicate package next door does,
// using resolution code copied verbatim from the service itself.
//
// Same-origin (the page and this function share a host) means there is no CORS
// here at all: no allowlist to maintain, no preflight to answer, and no second
// host that can be asleep when a visitor arrives.
package handler

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"glasspane-demo-api/symbolicate"
)

const maxBody = 256 << 10

type request struct {
	Service string `json:"service"`
	Release string `json:"release"`
	Type    string `json:"type"` // exception.type, only used for the group id
	Stack   string `json:"stack"`
}

type response struct {
	Stack    string `json:"stack"`
	Resolved bool   `json:"resolved"`
	TopFrame string `json:"topFrame"`
	Group    string `json:"group"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// Handler answers POST /api/symbolicate.
func Handler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "POST a JSON body with a 'stack'"})
		return
	}
	if !allow(clientKey(r)) {
		w.Header().Set("Retry-After", "60")
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error": "rate limit exceeded — this endpoint is capped per client; retry shortly",
		})
		return
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, maxBody+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "read body: " + err.Error()})
		return
	}
	if len(body) > maxBody {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "stack too large"})
		return
	}
	var req request
	if err := json.Unmarshal(body, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON: " + err.Error()})
		return
	}
	if strings.TrimSpace(req.Stack) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "field 'stack' is required"})
		return
	}

	res, err := symbolicate.Resolve(req.Service, req.Release, req.Stack)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "sourcemap unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, response{
		Stack:    res.Stack,
		Resolved: res.Resolved,
		TopFrame: res.TopFrame,
		Group:    symbolicate.Fingerprint(req.Type, res.TopFrame),
	})
}

/* ---------------------------------------------------------------------------
 * Rate limiting, and what it is worth here.
 *
 * This is a per-INSTANCE token bucket. Serverless instances are created and
 * discarded by the platform, and several may serve traffic at once, so a client
 * spread across instances gets a multiple of this budget and a cold start
 * resets it. It is therefore a courtesy that blunts one runaway page, NOT a
 * defence against a determined caller — the platform's own limits are what
 * actually stand between this function and abuse.
 *
 * Kept anyway because the cost is a map and a mutex, and the common failure it
 * prevents (a loop in a visitor's tab hammering the endpoint) is real.
 * ------------------------------------------------------------------------- */

const (
	ratePerMin = 10
	burst      = 20
	bucketTTL  = 10 * time.Minute
)

type bucket struct {
	tokens float64
	last   time.Time
}

var (
	limitMu sync.Mutex
	buckets = map[string]*bucket{}
	lastGC  time.Time
)

// clientKey identifies the caller. Vercel sets X-Forwarded-For; it is
// client-settable in principle, but see the note above on what this is worth.
func clientKey(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		if first := strings.TrimSpace(strings.Split(xff, ",")[0]); first != "" {
			return first
		}
	}
	return r.RemoteAddr
}

func allow(key string) bool {
	now := time.Now()
	limitMu.Lock()
	defer limitMu.Unlock()

	if now.Sub(lastGC) > time.Minute {
		lastGC = now
		for k, b := range buckets {
			if now.Sub(b.last) > bucketTTL {
				delete(buckets, k)
			}
		}
	}

	b := buckets[key]
	if b == nil {
		b = &bucket{tokens: burst, last: now}
		buckets[key] = b
	}
	if elapsed := now.Sub(b.last).Seconds(); elapsed > 0 {
		b.tokens += elapsed * (ratePerMin / 60.0)
		if b.tokens > burst {
			b.tokens = burst
		}
		b.last = now
	}
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}
