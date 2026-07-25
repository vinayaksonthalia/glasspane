package main

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// rateLimiter is a per-client token bucket, stdlib only. It exists for one
// reason: /api/symbolicate is the single endpoint a PUBLIC deployment answers
// without any credential, so it needs a ceiling that is not "however fast you
// can POST".
//
// Deliberately in-process and best-effort:
//   - buckets live in memory, so a restart forgives everyone;
//   - a multi-replica deployment gets one bucket set per replica.
//
// That is the honest scope. It blunts a hot loop, not a distributed flood.
type rateLimiter struct {
	ratePerSec float64
	burst      float64
	trustProxy bool

	mu      sync.Mutex
	buckets map[string]*bucket
	lastGC  time.Time
}

type bucket struct {
	tokens float64
	last   time.Time
}

// bucketIdleTTL is how long a full, untouched bucket is kept before the
// sweeper drops it. Bounded memory without punishing a returning client.
const bucketIdleTTL = 10 * time.Minute

// newRateLimiter builds a limiter allowing perMinute sustained requests with
// the given burst. A non-positive perMinute disables limiting (nil limiter).
func newRateLimiter(perMinute, burst float64, trustProxy bool) *rateLimiter {
	if perMinute <= 0 {
		return nil
	}
	if burst < 1 {
		burst = 1
	}
	return &rateLimiter{
		ratePerSec: perMinute / 60,
		burst:      burst,
		trustProxy: trustProxy,
		buckets:    make(map[string]*bucket),
		lastGC:     time.Now(),
	}
}

// clientIP identifies the caller. RemoteAddr is the only value a client cannot
// forge, so it is the default. Behind a reverse proxy (Hugging Face Spaces,
// Cloud Run, any CDN) every request instead arrives from the proxy, which would
// collapse all callers into ONE bucket -- so a deployment may opt into
// X-Forwarded-For with GLASSPANE_TRUST_PROXY=1.
//
// XFF is client-settable and therefore spoofable: trusting it turns the limit
// into a courtesy that a determined caller can sidestep by rotating the header.
// That is the deliberate trade -- per-visitor fairness on a shared demo host
// over a strict but useless global bucket. Do not rely on this as a security
// control.
func (rl *rateLimiter) clientIP(r *http.Request) string {
	if rl.trustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			if first := strings.TrimSpace(strings.Split(xff, ",")[0]); first != "" {
				return first
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// allow consumes one token for key, reporting whether the request may proceed.
func (rl *rateLimiter) allow(key string) bool {
	now := time.Now()

	rl.mu.Lock()
	defer rl.mu.Unlock()

	rl.gcLocked(now)

	b := rl.buckets[key]
	if b == nil {
		b = &bucket{tokens: rl.burst, last: now}
		rl.buckets[key] = b
	}

	// Refill for elapsed time, capped at burst.
	if elapsed := now.Sub(b.last).Seconds(); elapsed > 0 {
		b.tokens += elapsed * rl.ratePerSec
		if b.tokens > rl.burst {
			b.tokens = rl.burst
		}
		b.last = now
	}

	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// gcLocked drops buckets that have refilled completely and gone idle. Called
// under rl.mu, at most once a minute.
func (rl *rateLimiter) gcLocked(now time.Time) {
	if now.Sub(rl.lastGC) < time.Minute {
		return
	}
	rl.lastGC = now
	for k, b := range rl.buckets {
		if now.Sub(b.last) > bucketIdleTTL {
			delete(rl.buckets, k)
		}
	}
}
