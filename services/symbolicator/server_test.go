package main

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestHealthzAndUploadRoundTrip(t *testing.T) {
	ts, _, store := newTestServer(t)

	// healthz before any upload.
	resp, err := http.Get(ts.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	var health struct {
		Status string `json:"status"`
		Maps   int    `json:"maps"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&health); err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || health.Status != "ok" || health.Maps != 0 {
		t.Fatalf("healthz = %d %+v, want 200 {ok 0}", resp.StatusCode, health)
	}

	uploadFixtureMap(t, ts.URL, fixtureService, fixtureRelease)

	// healthz reflects the stored map, index lookup works by stripped key.
	resp, err = http.Get(ts.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.NewDecoder(resp.Body).Decode(&health); err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if health.Maps != 1 {
		t.Fatalf("healthz maps = %d after upload, want 1", health.Maps)
	}
	if store.Lookup(fixtureService, fixtureRelease, "bundle.min.js") == nil {
		t.Error("Lookup(service, release, bundle.min.js) = nil after uploading bundle.min.js.map")
	}
	if store.Lookup(fixtureService, "other", "bundle.min.js") != nil {
		t.Error("Lookup matched wrong release")
	}
}

func TestStorePersistsAcrossRestart(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "store")
	store, err := NewStore(dir, testLogger())
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile("testdata/dist/bundle.min.js.map")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Put(fixtureService, fixtureRelease, "bundle.min.js.map", data); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, fixtureService, fixtureRelease, "bundle.min.js.map")); err != nil {
		t.Fatalf("sourcemap not on disk at expected path: %v", err)
	}

	// Simulate a restart: a fresh store over the same dir re-indexes it.
	reloaded, err := NewStore(dir, testLogger())
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.Count() != 1 {
		t.Fatalf("reloaded store count = %d, want 1", reloaded.Count())
	}
	if reloaded.Lookup(fixtureService, fixtureRelease, "bundle.min.js") == nil {
		t.Error("reloaded store lost the sourcemap index")
	}
}

func TestStoreRejectsPathTraversal(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), "store"), testLogger())
	if err != nil {
		t.Fatal(err)
	}
	data, _ := os.ReadFile("testdata/dist/bundle.min.js.map")
	for _, svc := range []string{"..", "a/b", ""} {
		if err := store.Put(svc, "1.0.0", "bundle.min.js.map", data); err == nil {
			t.Errorf("Put accepted malicious service %q", svc)
		}
	}
	if err := store.Put("svc", "1.0.0", "bundle.min.js.map", []byte("not a sourcemap")); err == nil {
		t.Error("Put accepted an unparsable sourcemap")
	}
}

func TestCORSPreflight(t *testing.T) {
	ts, _, _ := newTestServer(t)
	for _, path := range []string{"/healthz", "/api/sourcemaps/upload", "/v1/logs"} {
		req, _ := http.NewRequest(http.MethodOptions, ts.URL+path, nil)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusNoContent {
			t.Errorf("OPTIONS %s = %d, want 204", path, resp.StatusCode)
		}
		if resp.Header.Get("Access-Control-Allow-Origin") != "*" {
			t.Errorf("OPTIONS %s missing CORS allow-origin header", path)
		}
	}
}

func TestUploadValidation(t *testing.T) {
	ts, _, _ := newTestServer(t)
	// Missing fields entirely.
	resp, err := http.Post(ts.URL+"/api/sourcemaps/upload", "multipart/form-data; boundary=x", nil)
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Errorf("empty upload = %d, want 400", resp.StatusCode)
	}
}

func TestUploadTokenGate(t *testing.T) {
	// GLASSPANE_UPLOAD_TOKEN set → uploads need Authorization: Bearer <token>.
	store, err := NewStore(filepath.Join(t.TempDir(), "store"), testLogger())
	if err != nil {
		t.Fatal(err)
	}
	s := newServer(store, "-", testLogger())
	s.uploadToken = "sekrit"
	srv := httptest.NewServer(s.routes())
	t.Cleanup(srv.Close)
	ts := srv.URL

	body, contentType := fixtureUploadBody(t)
	req, _ := http.NewRequest(http.MethodPost, ts+"/api/sourcemaps/upload", body)
	req.Header.Set("Content-Type", contentType)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("tokenless upload = %d, want 401", resp.StatusCode)
	}
	if store.Count() != 0 {
		t.Fatal("unauthorized upload was stored")
	}

	body, contentType = fixtureUploadBody(t)
	req, _ = http.NewRequest(http.MethodPost, ts+"/api/sourcemaps/upload", body)
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Authorization", "Bearer sekrit")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("authorized upload = %d, want 200", resp.StatusCode)
	}
	if store.Count() != 1 {
		t.Fatal("authorized upload not stored")
	}

	// /v1/logs stays open (telemetry path is not gated by the upload token).
	resp, err = http.Post(ts+"/v1/logs", "application/json", strings.NewReader(`{"resourceLogs":[]}`))
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("logs post with token gate on = %d, want 200", resp.StatusCode)
	}
}

// fixtureUploadBody builds a multipart upload body for the committed fixture map.
func fixtureUploadBody(t *testing.T) (*bytes.Buffer, string) {
	t.Helper()
	mapData, err := os.ReadFile("testdata/dist/bundle.min.js.map")
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("service", fixtureService)
	_ = mw.WriteField("release", fixtureRelease)
	fw, err := mw.CreateFormFile("sourcemap", "bundle.min.js.map")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fw.Write(mapData); err != nil {
		t.Fatal(err)
	}
	mw.Close()
	return &buf, mw.FormDataContentType()
}
