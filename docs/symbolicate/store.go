// Package symbolicate resolves the demo shop's minified stack traces.
//
// stackparse.go and symbolicate.go in this package are COPIED verbatim from
// services/symbolicator by apps/demo-webshop/build.js — the frames a visitor
// sees come from the same code the real service runs. This file supplies the
// one thing the copies need and the deployment should not have: storage.
//
// The service backs its store with a directory it can write to. Here the store
// is a single sourcemap compiled into the binary, and there is no Put — the
// deployed function contains no code path that can add or replace a map. Not a
// disabled upload endpoint: an absent one.
//
// It lives outside api/ because Vercel treats every .go file directly under
// api/ as a separate function entrypoint and requires each to export a handler.
package symbolicate

import (
	_ "embed"
	"sync"

	"github.com/go-sourcemap/sourcemap"
)

// The demo shop's sourcemap, copied here by build.js from the same build that
// produced the shop.min.js the page serves, so the two cannot drift.
//
//go:embed shop.min.js.map
var shopSourceMap []byte

const (
	// DemoService and DemoRelease must match the SDK's init in
	// public/index.html (app / release).
	DemoService = "meridian-web"
	DemoRelease = "1.4.2"
	demoFile    = "shop.min.js" // lookup key: the ".map" suffix is stripped
)

// Store is the read-only counterpart of the service's disk-backed store. It
// satisfies exactly what Symbolicate asks of it — Lookup — and nothing more.
type Store struct {
	maps map[string]*sourcemap.Consumer
}

// Lookup returns the parsed sourcemap for (service, release, generated-file
// basename), or nil if this deployment does not carry it.
func (s *Store) Lookup(service, release, file string) *sourcemap.Consumer {
	return s.maps[service+"\x00"+release+"\x00"+file]
}

var (
	once     sync.Once
	store    *Store
	storeErr error
)

// load parses the embedded map once per instance — a few milliseconds, paid on
// cold start, then reused for every request that instance serves.
func load() (*Store, error) {
	once.Do(func() {
		c, err := sourcemap.Parse(demoFile+".map", shopSourceMap)
		if err != nil {
			storeErr = err
			return
		}
		store = &Store{maps: map[string]*sourcemap.Consumer{
			DemoService + "\x00" + DemoRelease + "\x00" + demoFile: c,
		}}
	})
	return store, storeErr
}

// Resolve symbolicates one raw stack for (service, release).
//
// An unknown service/release is NOT an error: the stack comes back unchanged
// with Resolved false, and the page keeps its honest "still minified" note.
// The error return is reserved for the embedded map failing to parse, which
// would mean a broken build.
func Resolve(service, release, rawStack string) (Result, error) {
	st, err := load()
	if err != nil {
		return Result{}, err
	}
	return Symbolicate(st, service, release, rawStack), nil
}
