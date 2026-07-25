// COPIED from services/symbolicator/symbolicate.go by apps/demo-webshop/build.js.
// Do not edit here — edit the service and rebuild.
package symbolicate

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
)

// resolvedFrame is the sourcemap resolution of one generated-code frame.
type resolvedFrame struct {
	ok     bool
	source string // original source path (normalized)
	name   string // mapping name at this position (often the callee identifier)
	line   int    // 1-based original line
	col    int    // 1-based original column
}

// Result is the outcome of symbolicating one stack trace.
type Result struct {
	Stack    string // full symbolicated stack (unresolved lines preserved verbatim)
	Resolved bool   // true if at least one frame resolved via a sourcemap
	TopFrame string // trimmed top frame: symbolicated if resolved, raw otherwise
}

// Symbolicate maps a raw JS stack for (service, release) back to original
// sources using the sourcemaps in st. Lines that are not frames, and frames
// whose script has no stored sourcemap, pass through unchanged.
func Symbolicate(st *Store, service, release, rawStack string) Result {
	lines := ParseStack(rawStack)

	// First pass: resolve every frame position through its sourcemap.
	resolved := make([]resolvedFrame, len(lines))
	for i, l := range lines {
		if l.Frame == nil {
			continue
		}
		consumer := st.Lookup(service, release, urlBasename(l.Frame.URL))
		if consumer == nil {
			continue
		}
		// JS stack columns are 1-based; go-sourcemap mappings use 0-based
		// generated columns, so pass col-1. Returned original columns are
		// 0-based as well; convert back to 1-based for display.
		src, name, line, col, ok := consumer.Source(l.Frame.Line, l.Frame.Col-1)
		if !ok || src == "" {
			continue
		}
		resolved[i] = resolvedFrame{
			ok:     true,
			source: cleanSourcePath(src),
			name:   name,
			line:   line,
			col:    col + 1,
		}
	}

	// Second pass: render. A frame's original function name is best given by
	// the mapping name at its *caller's* position (the callee identifier at
	// the call site) -- the same trick Sentry uses. Fall back to the frame's
	// name as written in the raw stack.
	var (
		out      []string
		anyOK    bool
		topFrame string
	)
	for i, l := range lines {
		r := resolved[i]
		if !r.ok {
			out = append(out, l.Raw)
			if l.Frame != nil && topFrame == "" {
				topFrame = strings.TrimSpace(l.Raw)
			}
			continue
		}
		anyOK = true
		fn := ""
		if i+1 < len(lines) && resolved[i+1].ok && resolved[i+1].name != "" {
			fn = resolved[i+1].name
		}
		if fn == "" {
			fn = l.Frame.Func
		}
		var rendered string
		if fn != "" {
			rendered = fmt.Sprintf("    at %s (%s:%d:%d)", fn, r.source, r.line, r.col)
		} else {
			rendered = fmt.Sprintf("    at %s:%d:%d", r.source, r.line, r.col)
		}
		out = append(out, rendered)
		if topFrame == "" {
			topFrame = strings.TrimSpace(rendered)
		}
	}

	return Result{
		Stack:    strings.Join(out, "\n"),
		Resolved: anyOK,
		TopFrame: topFrame,
	}
}

// cleanSourcePath normalizes sourcemap source paths for display:
// "../src/cartlist.ts" -> "src/cartlist.ts", "webpack:///./src/a.ts" -> "src/a.ts".
func cleanSourcePath(src string) string {
	if i := strings.Index(src, "://"); i >= 0 {
		src = src[i+3:]
	}
	src = strings.TrimPrefix(src, "/")
	for {
		switch {
		case strings.HasPrefix(src, "../"):
			src = src[3:]
		case strings.HasPrefix(src, "./"):
			src = src[2:]
		default:
			return src
		}
	}
}

// Fingerprint returns the error.group_id for an exception: the first 16 hex
// chars of sha256(exceptionType + "|" + topFrame).
func Fingerprint(exceptionType, topFrame string) string {
	sum := sha256.Sum256([]byte(exceptionType + "|" + strings.TrimSpace(topFrame)))
	return hex.EncodeToString(sum[:])[:16]
}
