package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The demo shop's REAL minified frames, read off docs/shop.min.js:
//
//	renderItems minifies to `function L(e){let t=e.map(` -- the `map` identifier
//	sits at column 29, and V8 reports that column for "e.map is not a function".
//	breakCart minifies to `function P(){return L(42)}` with the call at column 222.
//
// The caller frame is load-bearing: the top frame's ORIGINAL function name comes
// from the mapping name at the *call site* below it. Drop or fake frame 2 and
// the top frame renders as the minified "L" instead of "renderItems".
const demoStack = "TypeError: e.map is not a function\n" +
	"    at L (https://glasspane-rum.vercel.app/shop.min.js:1:29)\n" +
	"    at P (https://glasspane-rum.vercel.app/shop.min.js:1:222)"

// newDemoServer serves the demo shop's own sourcemap out of a pre-seeded store,
// exactly as the deployed Space does (baked in at image build, no upload).
func newDemoServer(t *testing.T) *httptest.Server {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "store")
	relDir := filepath.Join(dir, fixtureService, fixtureRelease)
	if err := os.MkdirAll(relDir, 0o755); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile("testdata/demo/shop.min.js.map")
	if err != nil {
		t.Fatalf("demo fixture sourcemap missing: %v", err)
	}
	if err := os.WriteFile(filepath.Join(relDir, "shop.min.js.map"), data, 0o644); err != nil {
		t.Fatal(err)
	}
	store, err := NewStore(dir, testLogger())
	if err != nil {
		t.Fatal(err)
	}
	if store.Count() != 1 {
		t.Fatalf("pre-seeded store indexed %d maps, want 1", store.Count())
	}
	srv := httptest.NewServer(newServer(store, "-", testLogger()).routes())
	t.Cleanup(srv.Close)
	return srv
}

func postSymbolicate(t *testing.T, baseURL string, body any) (*http.Response, symbolicateResponse) {
	t.Helper()
	enc, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := http.Post(baseURL+"/api/symbolicate", "application/json", strings.NewReader(string(enc)))
	if err != nil {
		t.Fatal(err)
	}
	var out symbolicateResponse
	raw, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	_ = json.Unmarshal(raw, &out)
	return resp, out
}

// TestSymbolicateDemoStack is the golden test for the public demo: the exact
// stack shop.min.js produces must resolve to the frame the page promises.
func TestSymbolicateDemoStack(t *testing.T) {
	ts := newDemoServer(t)

	resp, got := postSymbolicate(t, ts.URL, symbolicateRequest{
		Service: fixtureService,
		Release: fixtureRelease,
		Type:    "TypeError",
		Stack:   demoStack,
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	if !got.Resolved {
		t.Fatalf("resolved = false, want true (stack: %q)", got.Stack)
	}
	const wantTop = "at renderItems (src/cartlist.js:7:22)"
	if got.TopFrame != wantTop {
		t.Errorf("topFrame = %q, want %q", got.TopFrame, wantTop)
	}
	if !strings.Contains(got.Stack, wantTop) {
		t.Errorf("stack missing %q:\n%s", wantTop, got.Stack)
	}
	// The leading message line is preserved verbatim.
	if !strings.HasPrefix(got.Stack, "TypeError: e.map is not a function\n") {
		t.Errorf("stack lost its message line:\n%s", got.Stack)
	}
	if got.Group == "" {
		t.Error("group id is empty")
	}
}

// The top frame's name comes from the CALLER frame's mapping name. Without a
// resolvable caller the name falls back to the minified identifier -- proving
// the second frame is required, not decorative.
func TestSymbolicateCallerFrameNamesTheCallee(t *testing.T) {
	ts := newDemoServer(t)

	_, withCaller := postSymbolicate(t, ts.URL, symbolicateRequest{
		Service: fixtureService, Release: fixtureRelease, Stack: demoStack,
	})
	if !strings.Contains(withCaller.TopFrame, "renderItems") {
		t.Fatalf("with caller frame: topFrame = %q, want renderItems", withCaller.TopFrame)
	}

	lonely := "TypeError: e.map is not a function\n" +
		"    at L (https://glasspane-rum.vercel.app/shop.min.js:1:29)"
	_, withoutCaller := postSymbolicate(t, ts.URL, symbolicateRequest{
		Service: fixtureService, Release: fixtureRelease, Stack: lonely,
	})
	if !withoutCaller.Resolved {
		t.Fatal("single-frame stack should still resolve its position")
	}
	if strings.Contains(withoutCaller.TopFrame, "renderItems") {
		t.Errorf("topFrame = %q; without a caller frame the name cannot be recovered", withoutCaller.TopFrame)
	}
	// The position still resolves even when the name does not.
	if !strings.Contains(withoutCaller.TopFrame, "src/cartlist.js:7:22") {
		t.Errorf("topFrame = %q, want the resolved position src/cartlist.js:7:22", withoutCaller.TopFrame)
	}
}

// An unknown service/release resolves nothing and leaks nothing -- it echoes the
// raw stack back with resolved:false.
func TestSymbolicateUnknownServicePassesThrough(t *testing.T) {
	ts := newDemoServer(t)
	_, got := postSymbolicate(t, ts.URL, symbolicateRequest{
		Service: "someone-elses-app", Release: "9.9.9", Stack: demoStack,
	})
	if got.Resolved {
		t.Error("resolved = true for a service with no stored sourcemap")
	}
	if strings.Contains(got.Stack, "cartlist") {
		t.Errorf("unknown service saw mapped sources:\n%s", got.Stack)
	}
}

func TestSymbolicateValidation(t *testing.T) {
	ts := newDemoServer(t)

	resp, _ := postSymbolicate(t, ts.URL, map[string]any{"service": fixtureService})
	if resp.StatusCode != http.StatusBadRequest {
		t.Errorf("missing stack = %d, want 400", resp.StatusCode)
	}

	resp, err := http.Post(ts.URL+"/api/symbolicate", "application/json", strings.NewReader("{not json"))
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Errorf("malformed JSON = %d, want 400", resp.StatusCode)
	}

	// Oversized bodies are refused rather than buffered.
	resp, err = http.Post(ts.URL+"/api/symbolicate", "application/json",
		strings.NewReader(`{"stack":"`+strings.Repeat("x", maxSymbolicateBody+10)+`"}`))
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusRequestEntityTooLarge {
		t.Errorf("oversized body = %d, want 413", resp.StatusCode)
	}
}

func TestRateLimiterBucket(t *testing.T) {
	// 60/min = 1/s, burst 3: three immediate requests, then empty.
	rl := newRateLimiter(60, 3, false)
	for i := 0; i < 3; i++ {
		if !rl.allow("1.2.3.4") {
			t.Fatalf("request %d denied inside the burst", i+1)
		}
	}
	if rl.allow("1.2.3.4") {
		t.Error("burst was not enforced: 4th immediate request allowed")
	}
	// Buckets are per client.
	if !rl.allow("5.6.7.8") {
		t.Error("a different client was rate limited by its neighbour")
	}
	// Zero disables limiting entirely.
	if newRateLimiter(0, 10, false) != nil {
		t.Error("newRateLimiter(0, …) should return nil (limiting disabled)")
	}
}

func TestSymbolicateRateLimited(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "store")
	store, err := NewStore(dir, testLogger())
	if err != nil {
		t.Fatal(err)
	}
	s := newServer(store, "-", testLogger())
	s.limiter = newRateLimiter(60, 2, false) // burst 2
	ts := httptest.NewServer(s.routes())
	t.Cleanup(ts.Close)

	for i := 0; i < 2; i++ {
		resp, _ := postSymbolicate(t, ts.URL, symbolicateRequest{Stack: demoStack})
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("request %d = %d, want 200", i+1, resp.StatusCode)
		}
	}
	resp, _ := postSymbolicate(t, ts.URL, symbolicateRequest{Stack: demoStack})
	if resp.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("over-limit request = %d, want 429", resp.StatusCode)
	}
	if resp.Header.Get("Retry-After") == "" {
		t.Error("429 without a Retry-After header")
	}

	// /v1/logs and /healthz are NOT limited -- the telemetry path must not drop.
	for _, u := range []string{"/healthz"} {
		r, err := http.Get(ts.URL + u)
		if err != nil {
			t.Fatal(err)
		}
		io.Copy(io.Discard, r.Body)
		r.Body.Close()
		if r.StatusCode != http.StatusOK {
			t.Errorf("GET %s = %d while symbolicate was limited, want 200", u, r.StatusCode)
		}
	}
	r, err := http.Post(ts.URL+"/v1/logs", "application/json", strings.NewReader(`{"resourceLogs":[]}`))
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, r.Body)
	r.Body.Close()
	if r.StatusCode != http.StatusOK {
		t.Errorf("POST /v1/logs = %d while symbolicate was limited, want 200", r.StatusCode)
	}
}

func TestOriginAllowed(t *testing.T) {
	restricted := []string{"https://glasspane-rum.vercel.app", "http://localhost:*"}
	cases := []struct {
		allowed []string
		origin  string
		want    string
		ok      bool
	}{
		{[]string{"*"}, "https://evil.example", "*", true},
		{[]string{"*"}, "", "*", true}, // no Origin (curl) still gets the wildcard
		{restricted, "https://glasspane-rum.vercel.app", "https://glasspane-rum.vercel.app", true},
		{restricted, "http://localhost:3000", "http://localhost:3000", true},
		{restricted, "http://localhost:8080", "http://localhost:8080", true},
		{restricted, "http://localhost", "http://localhost", true},
		{restricted, "https://evil.example", "", false},
		{restricted, "", "", false},
		// Near-misses that must NOT match.
		{restricted, "https://glasspane-rum.vercel.app.evil.com", "", false},
		{restricted, "http://localhost.evil.com", "", false},
		{restricted, "http://localhost:3000.evil.com", "", false},
		{restricted, "https://localhost:3000", "", false}, // scheme differs
		{restricted, "http://notlocalhost:3000", "", false},
	}
	for _, c := range cases {
		got, ok := originAllowed(c.allowed, c.origin)
		if got != c.want || ok != c.ok {
			t.Errorf("originAllowed(%v, %q) = (%q, %v), want (%q, %v)",
				c.allowed, c.origin, got, ok, c.want, c.ok)
		}
	}
}

func TestParseOrigins(t *testing.T) {
	if got := parseOrigins(""); len(got) != 1 || got[0] != "*" {
		t.Errorf(`parseOrigins("") = %v, want ["*"] (unchanged default)`, got)
	}
	got := parseOrigins(" https://a.example , http://localhost:* ")
	want := []string{"https://a.example", "http://localhost:*"}
	if len(got) != len(want) || got[0] != want[0] || got[1] != want[1] {
		t.Errorf("parseOrigins = %v, want %v", got, want)
	}
}

// A restricted allowlist must actually withhold the header from other origins.
func TestCORSRestrictedOrigins(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), "store"), testLogger())
	if err != nil {
		t.Fatal(err)
	}
	s := newServer(store, "-", testLogger())
	s.corsOrigins = []string{"https://glasspane-rum.vercel.app", "http://localhost:*"}
	ts := httptest.NewServer(s.routes())
	t.Cleanup(ts.Close)

	for _, c := range []struct {
		origin string
		want   string
	}{
		{"https://glasspane-rum.vercel.app", "https://glasspane-rum.vercel.app"},
		{"http://localhost:5173", "http://localhost:5173"},
		{"https://evil.example", ""},
	} {
		req, _ := http.NewRequest(http.MethodOptions, ts.URL+"/api/symbolicate", nil)
		req.Header.Set("Origin", c.origin)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		if got := resp.Header.Get("Access-Control-Allow-Origin"); got != c.want {
			t.Errorf("origin %q got allow-origin %q, want %q", c.origin, got, c.want)
		}
		if resp.StatusCode != http.StatusNoContent {
			t.Errorf("OPTIONS from %q = %d, want 204", c.origin, resp.StatusCode)
		}
	}
}
