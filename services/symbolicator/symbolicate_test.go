package main

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// Golden expectations, derived from the committed fixtures (see README):
// testdata/dist/bundle.min.js{,.map} were generated once with esbuild from
// testdata/src/{app,cartlist}.ts, and testdata/minified_stack.txt is the real
// node stack of running the minified bundle (renderItems(null) throws inside
// items.map), with the file path rewritten to http://localhost:3333/bundle.min.js.
const (
	fixtureService = "meridian-web"
	fixtureRelease = "1.4.2"

	// Top frame: the items.map call site inside renderItems in cartlist.ts.
	goldenTopFrame = "at renderItems (src/cartlist.ts:42:22)"

	goldenStack = "TypeError: Cannot read properties of null (reading 'map')\n" +
		"    at renderItems (src/cartlist.ts:42:22)\n" +
		"    at src/app.ts:8:14\n" +
		"    at Object.<anonymous> (src/app.ts:9:17)\n"
)

func testLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

// upstreamCapture is an httptest upstream OTLP endpoint recording every payload.
type upstreamCapture struct {
	mu       sync.Mutex
	payloads [][]byte
	srv      *httptest.Server
}

func newUpstreamCapture(t *testing.T) *upstreamCapture {
	t.Helper()
	u := &upstreamCapture{}
	u.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/logs" {
			t.Errorf("upstream got path %q, want /v1/logs", r.URL.Path)
		}
		body, _ := io.ReadAll(r.Body)
		u.mu.Lock()
		u.payloads = append(u.payloads, body)
		u.mu.Unlock()
		w.Write([]byte(`{"partialSuccess":{}}`))
	}))
	t.Cleanup(u.srv.Close)
	return u
}

func (u *upstreamCapture) last(t *testing.T) *ExportLogsServiceRequest {
	t.Helper()
	u.mu.Lock()
	defer u.mu.Unlock()
	if len(u.payloads) == 0 {
		t.Fatal("upstream received no payloads")
	}
	var req ExportLogsServiceRequest
	if err := json.Unmarshal(u.payloads[len(u.payloads)-1], &req); err != nil {
		t.Fatalf("re-emitted payload is not valid OTLP JSON: %v", err)
	}
	return &req
}

// newTestServer wires a server with a temp store dir and a capturing upstream.
func newTestServer(t *testing.T) (*httptest.Server, *upstreamCapture, *Store) {
	t.Helper()
	store, err := NewStore(filepath.Join(t.TempDir(), "store"), testLogger())
	if err != nil {
		t.Fatal(err)
	}
	up := newUpstreamCapture(t)
	s := newServer(store, up.srv.URL, testLogger())
	ts := httptest.NewServer(s.routes())
	t.Cleanup(ts.Close)
	return ts, up, store
}

// uploadFixtureMap uploads testdata/dist/bundle.min.js.map through the real
// multipart upload endpoint.
func uploadFixtureMap(t *testing.T, baseURL, service, release string) {
	t.Helper()
	mapData, err := os.ReadFile("testdata/dist/bundle.min.js.map")
	if err != nil {
		t.Fatalf("fixture sourcemap missing (see README for regeneration): %v", err)
	}

	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	if err := mw.WriteField("service", service); err != nil {
		t.Fatal(err)
	}
	if err := mw.WriteField("release", release); err != nil {
		t.Fatal(err)
	}
	fw, err := mw.CreateFormFile("sourcemap", "bundle.min.js.map")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fw.Write(mapData); err != nil {
		t.Fatal(err)
	}
	mw.Close()

	resp, err := http.Post(baseURL+"/api/sourcemaps/upload", mw.FormDataContentType(), &buf)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("upload: status %d body %s", resp.StatusCode, body)
	}
	var out struct {
		Stored int `json:"stored"`
	}
	if err := json.Unmarshal(body, &out); err != nil || out.Stored != 1 {
		t.Fatalf("upload response = %s (err %v), want {\"stored\":1}", body, err)
	}
}

func fixtureStack(t *testing.T) string {
	t.Helper()
	b, err := os.ReadFile("testdata/minified_stack.txt")
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// otlpPayload builds an ExportLogsServiceRequest JSON body with one log
// record carrying the given exception attributes.
func otlpPayload(t *testing.T, service, release, excType, excMsg, stack string) []byte {
	t.Helper()
	req := map[string]any{
		"resourceLogs": []any{map[string]any{
			"resource": map[string]any{
				"attributes": []any{
					map[string]any{"key": "service.name", "value": map[string]any{"stringValue": service}},
					map[string]any{"key": "service.version", "value": map[string]any{"stringValue": release}},
				},
			},
			"scopeLogs": []any{map[string]any{
				"scope": map[string]any{"name": "glasspane-browser-sdk", "version": "0.1.0"},
				"logRecords": []any{map[string]any{
					"timeUnixNano":   "1721088000000000000",
					"severityNumber": 17,
					"severityText":   "ERROR",
					"body":           map[string]any{"stringValue": excMsg},
					"attributes": []any{
						map[string]any{"key": "exception.type", "value": map[string]any{"stringValue": excType}},
						map[string]any{"key": "exception.message", "value": map[string]any{"stringValue": excMsg}},
						map[string]any{"key": "exception.stacktrace", "value": map[string]any{"stringValue": stack}},
					},
				}},
			}},
		}},
	}
	b, err := json.Marshal(req)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func postLogs(t *testing.T, baseURL string, payload []byte) {
	t.Helper()
	resp, err := http.Post(baseURL+"/v1/logs", "application/json", bytes.NewReader(payload))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("/v1/logs: status %d body %s", resp.StatusCode, body)
	}
	if !strings.Contains(string(body), "partialSuccess") {
		t.Fatalf("/v1/logs response = %s, want partialSuccess", body)
	}
}

// firstRecord digs the single log record out of a re-emitted request.
func firstRecord(t *testing.T, req *ExportLogsServiceRequest) *LogRecord {
	t.Helper()
	if len(req.ResourceLogs) != 1 || len(req.ResourceLogs[0].ScopeLogs) != 1 ||
		len(req.ResourceLogs[0].ScopeLogs[0].LogRecords) != 1 {
		t.Fatalf("unexpected re-emitted shape: %+v", req)
	}
	return req.ResourceLogs[0].ScopeLogs[0].LogRecords[0]
}

func boolAttr(t *testing.T, attrs []*KeyValue, key string) bool {
	t.Helper()
	for _, kv := range attrs {
		if kv.Key == key {
			b, ok := kv.Value["boolValue"].(bool)
			if !ok {
				t.Fatalf("attribute %q is not a boolValue: %v", key, kv.Value)
			}
			return b
		}
	}
	t.Fatalf("attribute %q missing", key)
	return false
}

func stringAttr(t *testing.T, attrs []*KeyValue, key string) string {
	t.Helper()
	s, ok := attrString(attrs, key)
	if !ok {
		t.Fatalf("attribute %q missing", key)
	}
	return s
}

func TestGoldenSymbolication(t *testing.T) {
	ts, up, _ := newTestServer(t)
	uploadFixtureMap(t, ts.URL, fixtureService, fixtureRelease)

	stack := fixtureStack(t)
	postLogs(t, ts.URL, otlpPayload(t, fixtureService, fixtureRelease,
		"TypeError", "Cannot read properties of null (reading 'map')", stack))

	rec := firstRecord(t, up.last(t))

	if got := boolAttr(t, rec.Attributes, "stack.symbolicated"); !got {
		t.Error("stack.symbolicated = false, want true")
	}
	sym := stringAttr(t, rec.Attributes, "exception.stacktrace.symbolicated")
	if sym != goldenStack {
		t.Errorf("symbolicated stack mismatch:\n--- got ---\n%s\n--- want ---\n%s", sym, goldenStack)
	}
	top := strings.TrimSpace(strings.Split(sym, "\n")[1])
	if top != goldenTopFrame {
		t.Errorf("top frame = %q, want %q", top, goldenTopFrame)
	}
	if !strings.Contains(sym, "renderItems") || !strings.Contains(sym, "src/cartlist.ts:42") {
		t.Errorf("symbolicated stack missing renderItems / src/cartlist.ts:42:\n%s", sym)
	}

	// Original stacktrace must be preserved untouched.
	if got := stringAttr(t, rec.Attributes, "exception.stacktrace"); got != stack {
		t.Errorf("original exception.stacktrace modified:\n%s", got)
	}
	if gid := stringAttr(t, rec.Attributes, "error.group_id"); len(gid) != 16 {
		t.Errorf("error.group_id = %q, want 16 hex chars", gid)
	}
	// Untouched record fields round-trip.
	if rec.SeverityText != "ERROR" || string(rec.TimeUnixNano) != `"1721088000000000000"` {
		t.Errorf("record fields not preserved: severityText=%q time=%s", rec.SeverityText, rec.TimeUnixNano)
	}
}

func TestPassthroughUnknownRelease(t *testing.T) {
	ts, up, _ := newTestServer(t)
	uploadFixtureMap(t, ts.URL, fixtureService, fixtureRelease)

	stack := fixtureStack(t)
	postLogs(t, ts.URL, otlpPayload(t, fixtureService, "9.9.9", // no map for this release
		"TypeError", "Cannot read properties of null (reading 'map')", stack))

	rec := firstRecord(t, up.last(t))
	if got := boolAttr(t, rec.Attributes, "stack.symbolicated"); got {
		t.Error("stack.symbolicated = true for unknown release, want false")
	}
	if got := stringAttr(t, rec.Attributes, "exception.stacktrace"); got != stack {
		t.Error("original stack not preserved on passthrough")
	}
	// Symbolicated attr is set (FR-6 passthrough) and equals the original
	// frame lines since nothing resolved.
	sym := stringAttr(t, rec.Attributes, "exception.stacktrace.symbolicated")
	if sym != stack {
		t.Errorf("passthrough symbolicated stack should equal original:\n%s", sym)
	}
	if gid := stringAttr(t, rec.Attributes, "error.group_id"); len(gid) != 16 {
		t.Errorf("error.group_id = %q, want 16 hex chars", gid)
	}
}

func TestFingerprintStability(t *testing.T) {
	ts, up, _ := newTestServer(t)
	uploadFixtureMap(t, ts.URL, fixtureService, fixtureRelease)
	stack := fixtureStack(t)

	payload := otlpPayload(t, fixtureService, fixtureRelease, "TypeError", "boom", stack)
	postLogs(t, ts.URL, payload)
	first := stringAttr(t, firstRecord(t, up.last(t)).Attributes, "error.group_id")

	postLogs(t, ts.URL, payload)
	second := stringAttr(t, firstRecord(t, up.last(t)).Attributes, "error.group_id")
	if first != second {
		t.Errorf("same error produced different group ids: %q vs %q", first, second)
	}

	postLogs(t, ts.URL, otlpPayload(t, fixtureService, fixtureRelease, "RangeError", "boom", stack))
	third := stringAttr(t, firstRecord(t, up.last(t)).Attributes, "error.group_id")
	if third == first {
		t.Errorf("different exception.type produced same group id %q", third)
	}
}

func TestAlreadySymbolicatedSkipped(t *testing.T) {
	ts, up, _ := newTestServer(t)
	uploadFixtureMap(t, ts.URL, fixtureService, fixtureRelease)

	// Payload already carries stack.symbolicated -> record must pass through
	// without gaining new attributes.
	var req map[string]any
	if err := json.Unmarshal(otlpPayload(t, fixtureService, fixtureRelease,
		"TypeError", "boom", fixtureStack(t)), &req); err != nil {
		t.Fatal(err)
	}
	rec := req["resourceLogs"].([]any)[0].(map[string]any)["scopeLogs"].([]any)[0].(map[string]any)["logRecords"].([]any)[0].(map[string]any)
	rec["attributes"] = append(rec["attributes"].([]any),
		map[string]any{"key": "stack.symbolicated", "value": map[string]any{"boolValue": true}})
	payload, _ := json.Marshal(req)

	postLogs(t, ts.URL, payload)
	out := firstRecord(t, up.last(t))
	if hasAttr(out.Attributes, "exception.stacktrace.symbolicated") {
		t.Error("already-symbolicated record was re-symbolicated")
	}
}

func TestOfflineModePrintsToStdout(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), "store"), testLogger())
	if err != nil {
		t.Fatal(err)
	}
	s := newServer(store, "-", testLogger())
	var buf bytes.Buffer
	s.stdout = &buf
	ts := httptest.NewServer(s.routes())
	defer ts.Close()

	postLogs(t, ts.URL, otlpPayload(t, "svc", "1.0.0", "Error", "boom",
		"Error: boom\n    at fn (http://x/a.js:1:1)"))
	if !strings.Contains(buf.String(), "resourceLogs") {
		t.Errorf("offline mode did not print payload to stdout: %q", buf.String())
	}
}
