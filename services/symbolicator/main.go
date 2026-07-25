// Command symbolicator is the GLASSPANE sourcemap symbolication service:
// it stores uploaded JS sourcemaps and rewrites OTLP/HTTP JSON log records
// carrying minified exception.stacktrace attributes into symbolicated,
// queryable telemetry before re-emitting them upstream (SigNoz issue #5494).
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	defaultPort     = "4319"
	defaultStoreDir = "./store"
	defaultUpstream = "http://localhost:4318"

	attrStacktrace   = "exception.stacktrace"
	attrType         = "exception.type"
	attrSymbolicated = "exception.stacktrace.symbolicated"
	attrStackFlag    = "stack.symbolicated"
	attrGroupID      = "error.group_id"
)

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

// envFloat reads a numeric env var, warning and falling back to def when the
// value is set but unparsable -- a typo in a deployment env should be visible,
// not silently disable a limit.
func envFloat(logger *slog.Logger, key string, def float64) float64 {
	v := os.Getenv(key)
	if v == "" {
		return def
	}
	f, err := strconv.ParseFloat(v, 64)
	if err != nil {
		logger.Warn("ignoring unparsable env value", "key", key, "value", v, "using", def)
		return def
	}
	return f
}

type server struct {
	store       *Store
	upstream    string // OTLP base URL; "-" means print payloads to stdout
	uploadToken string // optional bearer token gating /api/sourcemaps/upload
	corsOrigins []string
	limiter     *rateLimiter // nil disables rate limiting
	client      *http.Client
	stdout      io.Writer
	logger      *slog.Logger
}

func newServer(store *Store, upstream string, logger *slog.Logger) *server {
	return &server{
		store:       store,
		upstream:    strings.TrimRight(upstream, "/"),
		corsOrigins: []string{"*"},
		client:      &http.Client{Timeout: 10 * time.Second},
		stdout:      os.Stdout,
		logger:      logger,
	}
}

func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.handleHealthz)
	mux.HandleFunc("POST /api/sourcemaps/upload", s.handleUpload)
	mux.HandleFunc("POST /api/symbolicate", s.handleSymbolicate)
	mux.HandleFunc("POST /v1/logs", s.handleLogs)
	return s.withCORS(mux)
}

// parseOrigins splits the GLASSPANE_CORS_ORIGINS value. Empty means "*", which
// is the historical (fully permissive) behavior.
func parseOrigins(v string) []string {
	var out []string
	for _, p := range strings.Split(v, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	if len(out) == 0 {
		return []string{"*"}
	}
	return out
}

// originAllowed reports whether origin is permitted, returning the value to
// echo in Access-Control-Allow-Origin.
//
// Entries are matched exactly, except that a trailing ":*" wildcards the port
// ("http://localhost:*" matches http://localhost:3000 and bare http://localhost).
// A literal "*" allows everything.
func originAllowed(allowed []string, origin string) (string, bool) {
	for _, a := range allowed {
		if a == "*" {
			return "*", true
		}
		if strings.EqualFold(a, origin) {
			return origin, true
		}
		host, ok := strings.CutSuffix(a, ":*")
		if !ok || host == "" {
			continue
		}
		if strings.EqualFold(host, origin) { // no port at all
			return origin, true
		}
		rest, ok := cutPrefixFold(origin, host+":")
		if !ok || rest == "" {
			continue
		}
		if isAllDigits(rest) { // host:<port>
			return origin, true
		}
	}
	return "", false
}

func cutPrefixFold(s, prefix string) (string, bool) {
	if len(s) < len(prefix) || !strings.EqualFold(s[:len(prefix)], prefix) {
		return "", false
	}
	return s[len(prefix):], true
}

func isAllDigits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// withCORS adds CORS headers for allowed origins and short-circuits preflight
// OPTIONS requests (browsers may post directly in demos). Origins outside the
// allowlist simply get no Access-Control-Allow-Origin header, which is what
// makes the browser refuse the response.
func (s *server) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		if val, ok := originAllowed(s.corsOrigins, r.Header.Get("Origin")); ok {
			h.Set("Access-Control-Allow-Origin", val)
			if val != "*" {
				h.Add("Vary", "Origin") // the response now differs per origin
			}
			h.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			h.Set("Access-Control-Allow-Headers", "*")
			h.Set("Access-Control-Max-Age", "86400")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *server) handleHealthz(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "maps": s.store.Count()})
}

// handleUpload accepts a multipart form with fields "service" and "release"
// and one or more file parts named "sourcemap".
func (s *server) handleUpload(w http.ResponseWriter, r *http.Request) {
	// Optional auth (GLASSPANE_UPLOAD_TOKEN): when set, uploads must carry
	// "Authorization: Bearer <token>". Unset keeps the open demo behavior —
	// see README "Trust model".
	if s.uploadToken != "" {
		if r.Header.Get("Authorization") != "Bearer "+s.uploadToken {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "missing or invalid upload token (Authorization: Bearer …)"})
			return
		}
	}
	if err := r.ParseMultipartForm(64 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid multipart form: " + err.Error()})
		return
	}
	service := r.FormValue("service")
	release := r.FormValue("release")
	if service == "" || release == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "fields 'service' and 'release' are required"})
		return
	}
	files := r.MultipartForm.File["sourcemap"]
	if len(files) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "at least one 'sourcemap' file part is required"})
		return
	}

	stored := 0
	for _, fh := range files {
		f, err := fh.Open()
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": fmt.Sprintf("open %q: %v", fh.Filename, err)})
			return
		}
		data, err := io.ReadAll(f)
		f.Close()
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": fmt.Sprintf("read %q: %v", fh.Filename, err)})
			return
		}
		if err := s.store.Put(service, release, fh.Filename, data); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		s.logger.Info("stored sourcemap", "service", service, "release", release, "file", fh.Filename)
		stored++
	}
	writeJSON(w, http.StatusOK, map[string]any{"stored": stored})
}

// maxSymbolicateBody caps /api/symbolicate request bodies. Stacks are small;
// anything larger is a mistake or an attack.
const maxSymbolicateBody = 256 << 10

type symbolicateRequest struct {
	Service string `json:"service"`
	Release string `json:"release"`
	Type    string `json:"type"` // exception.type, only used for the group id
	Stack   string `json:"stack"`
}

type symbolicateResponse struct {
	Stack    string `json:"stack"`
	Resolved bool   `json:"resolved"`
	TopFrame string `json:"topFrame"`
	Group    string `json:"group"`
}

// handleSymbolicate symbolicates one stack and RETURNS the result to the
// caller, rather than forwarding it upstream like /v1/logs does. That is the
// difference that lets a browser show a resolved frame in its own UI.
//
// It is read-only: it can only resolve against sourcemaps already in the store,
// and stores nothing. On a public deployment this is the one endpoint served
// without a credential, hence the rate limit.
//
// The response is JSON and carries source paths and identifiers copied out of
// the sourcemap. Callers must escape it on render -- the shipped drawer builds
// every node with textContent, never innerHTML.
func (s *server) handleSymbolicate(w http.ResponseWriter, r *http.Request) {
	if s.limiter != nil && !s.limiter.allow(s.limiter.clientIP(r)) {
		w.Header().Set("Retry-After", "60")
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error": "rate limit exceeded — this endpoint is capped per client; retry shortly",
		})
		return
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, maxSymbolicateBody+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "read body: " + err.Error()})
		return
	}
	if len(body) > maxSymbolicateBody {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "stack too large"})
		return
	}
	var req symbolicateRequest
	if err := json.Unmarshal(body, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON: " + err.Error()})
		return
	}
	if strings.TrimSpace(req.Stack) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "field 'stack' is required"})
		return
	}

	res := Symbolicate(s.store, req.Service, req.Release, req.Stack)
	writeJSON(w, http.StatusOK, symbolicateResponse{
		Stack:    res.Stack,
		Resolved: res.Resolved,
		TopFrame: res.TopFrame,
		Group:    Fingerprint(req.Type, res.TopFrame),
	})
}

// handleLogs accepts OTLP/HTTP JSON logs, symbolicates exception stacktraces
// where a matching sourcemap exists, and re-emits the payload upstream.
// It always answers 200 once the payload parses -- an upstream failure is
// logged (with the payload, so nothing is lost) but not surfaced.
func (s *server) handleLogs(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "read body: " + err.Error()})
		return
	}
	var req ExportLogsServiceRequest
	if err := json.Unmarshal(body, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid OTLP JSON: " + err.Error()})
		return
	}

	s.symbolicateRequest(&req)

	out, err := json.Marshal(&req)
	if err != nil { // should be unreachable; never lose the original
		s.logger.Error("re-marshal failed, forwarding original payload", "err", err)
		out = body
	}
	s.forward(out)
	writeJSON(w, http.StatusOK, map[string]any{"partialSuccess": map[string]any{}})
}

// symbolicateRequest rewrites every log record that carries an
// exception.stacktrace and has not been symbolicated yet.
func (s *server) symbolicateRequest(req *ExportLogsServiceRequest) {
	for _, rl := range req.ResourceLogs {
		if rl == nil {
			continue
		}
		var service, release string
		if rl.Resource != nil {
			service, _ = attrString(rl.Resource.Attributes, "service.name")
			release, _ = attrString(rl.Resource.Attributes, "service.version")
		}
		for _, sl := range rl.ScopeLogs {
			if sl == nil {
				continue
			}
			for _, rec := range sl.LogRecords {
				if rec == nil {
					continue
				}
				stack, ok := attrString(rec.Attributes, attrStacktrace)
				if !ok || hasAttr(rec.Attributes, attrStackFlag) {
					continue
				}
				res := Symbolicate(s.store, service, release, stack)
				excType, _ := attrString(rec.Attributes, attrType)
				rec.Attributes = setStringAttr(rec.Attributes, attrSymbolicated, res.Stack)
				rec.Attributes = setBoolAttr(rec.Attributes, attrStackFlag, res.Resolved)
				rec.Attributes = setStringAttr(rec.Attributes, attrGroupID, Fingerprint(excType, res.TopFrame))
			}
		}
	}
}

// forward re-emits the (possibly modified) OTLP JSON payload. With upstream
// "-" it prints to stdout instead (offline mode). Failures are logged along
// with the payload so the record is never lost.
func (s *server) forward(payload []byte) {
	if s.upstream == "-" {
		fmt.Fprintln(s.stdout, string(payload))
		return
	}
	url := s.upstream + "/v1/logs"
	resp, err := s.client.Post(url, "application/json", bytes.NewReader(payload))
	if err != nil {
		s.logger.Error("upstream export failed", "url", url, "err", err, "payload", string(payload))
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		s.logger.Error("upstream export rejected", "url", url, "status", resp.StatusCode,
			"response", string(respBody), "payload", string(payload))
	}
}

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))
	slog.SetDefault(logger)

	port := envOr("GLASSPANE_SYMBOLICATOR_PORT", defaultPort)
	storeDir := envOr("GLASSPANE_STORE_DIR", defaultStoreDir)
	upstream := envOr("GLASSPANE_UPSTREAM_OTLP", defaultUpstream)

	// The default ./store is CWD-relative: running from a different directory
	// silently "loses" every uploaded map. Resolve + log the absolute path so
	// that failure mode is at least visible, and warn loudly when it happens.
	if abs, err := filepath.Abs(storeDir); err == nil {
		storeDir = abs
	}

	store, err := NewStore(storeDir, logger)
	if err != nil {
		logger.Error("startup failed", "err", err)
		os.Exit(1)
	}

	srv := newServer(store, upstream, logger)
	srv.uploadToken = os.Getenv("GLASSPANE_UPLOAD_TOKEN")
	srv.corsOrigins = parseOrigins(os.Getenv("GLASSPANE_CORS_ORIGINS"))

	// Rate limiting applies to /api/symbolicate only. Off by default so a local
	// or trusted-network run behaves exactly as before; a public deployment sets
	// GLASSPANE_RATE_LIMIT_PER_MIN (off by default; set it when exposing this publicly).
	perMin := envFloat(logger, "GLASSPANE_RATE_LIMIT_PER_MIN", 0)
	burst := envFloat(logger, "GLASSPANE_RATE_LIMIT_BURST", 2*perMin)
	srv.limiter = newRateLimiter(perMin, burst, os.Getenv("GLASSPANE_TRUST_PROXY") == "1")

	addr := ":" + port
	logger.Info("glasspane symbolicator listening", "addr", addr,
		"store", storeDir, "upstream", upstream, "maps", store.Count(),
		"upload_auth", srv.uploadToken != "", "cors_origins", strings.Join(srv.corsOrigins, ","),
		"rate_limit_per_min", perMin)
	if store.Count() == 0 {
		logger.Warn("no sourcemaps loaded — errors will pass through UNSYMBOLICATED "+
			"(stack.symbolicated=false) until you upload maps",
			"store", storeDir,
			"hint", "the default ./store is relative to the working directory; set GLASSPANE_STORE_DIR to pin it")
	}
	if err := http.ListenAndServe(addr, srv.routes()); err != nil {
		logger.Error("server exited", "err", err)
		os.Exit(1)
	}
}
