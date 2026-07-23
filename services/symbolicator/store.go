package main

import (
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/go-sourcemap/sourcemap"
)

// Store holds uploaded sourcemaps on disk and keeps a parsed in-memory
// index keyed by (service, release, generated-file basename).
//
// On-disk layout: <dir>/<service>/<release>/<basename>.map
// Lookup key strips the trailing ".map": an upload named "bundle.min.js.map"
// serves frames whose script URL basename is "bundle.min.js".
type Store struct {
	dir string

	mu   sync.RWMutex
	maps map[string]*sourcemap.Consumer
}

func storeKey(service, release, file string) string {
	return service + "\x00" + release + "\x00" + file
}

// NewStore creates the store directory if needed and loads every previously
// uploaded sourcemap from disk so restarts keep maps.
func NewStore(dir string, logger *slog.Logger) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("create store dir: %w", err)
	}
	s := &Store{dir: dir, maps: make(map[string]*sourcemap.Consumer)}

	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(d.Name(), ".map") {
			return err
		}
		rel, relErr := filepath.Rel(dir, path)
		if relErr != nil {
			return relErr
		}
		parts := strings.Split(filepath.ToSlash(rel), "/")
		if len(parts) != 3 { // service/release/file.map
			logger.Warn("skipping unexpected file in store", "path", path)
			return nil
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		consumer, parseErr := sourcemap.Parse(d.Name(), data)
		if parseErr != nil {
			logger.Warn("skipping unparsable sourcemap", "path", path, "err", parseErr)
			return nil
		}
		key := storeKey(parts[0], parts[1], strings.TrimSuffix(parts[2], ".map"))
		s.maps[key] = consumer
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("load store: %w", err)
	}
	if len(s.maps) > 0 {
		logger.Info("loaded sourcemaps from disk", "count", len(s.maps), "dir", dir)
	}
	return s, nil
}

// validPathComponent rejects names that could escape the store directory.
func validPathComponent(name string) bool {
	return name != "" && name != "." && name != ".." &&
		!strings.ContainsAny(name, "/\\\x00")
}

// Put validates, persists and indexes one uploaded sourcemap. filename is
// the original map filename (e.g. "bundle.min.js.map").
func (s *Store) Put(service, release, filename string, data []byte) error {
	filename = filepath.Base(filepath.FromSlash(filename))
	if !validPathComponent(service) || !validPathComponent(release) || !validPathComponent(filename) {
		return fmt.Errorf("invalid service/release/filename")
	}
	if !strings.HasSuffix(filename, ".map") {
		filename += ".map"
	}
	consumer, err := sourcemap.Parse(filename, data)
	if err != nil {
		return fmt.Errorf("parse sourcemap %q: %w", filename, err)
	}

	dir := filepath.Join(s.dir, service, release)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create release dir: %w", err)
	}
	if err := os.WriteFile(filepath.Join(dir, filename), data, 0o644); err != nil {
		return fmt.Errorf("write sourcemap: %w", err)
	}

	s.mu.Lock()
	s.maps[storeKey(service, release, strings.TrimSuffix(filename, ".map"))] = consumer
	s.mu.Unlock()
	return nil
}

// Lookup returns the parsed sourcemap for (service, release, generated-file
// basename), or nil if none is stored.
func (s *Store) Lookup(service, release, file string) *sourcemap.Consumer {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.maps[storeKey(service, release, file)]
}

// Count returns the number of indexed sourcemaps.
func (s *Store) Count() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.maps)
}
