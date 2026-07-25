// COPIED from services/symbolicator/stackparse.go by apps/demo-webshop/build.js.
// Do not edit here — edit the service and rebuild.
package symbolicate

import (
	"regexp"
	"strconv"
	"strings"
)

// Frame is a single parsed JavaScript stack frame.
type Frame struct {
	Func string // function name as it appears in the stack ("" if anonymous)
	URL  string // script URL (or path)
	Line int    // 1-based generated line
	Col  int    // 1-based generated column
}

// StackLine is one line of a stack trace. Frame is nil for lines that are
// not recognized as frames (e.g. the leading "TypeError: ..." message);
// Raw always holds the original line verbatim.
type StackLine struct {
	Raw   string
	Frame *Frame
}

var (
	// Chrome/V8: "    at func (http://host/bundle.min.js:1:2345)"
	chromeFuncRe = regexp.MustCompile(`^\s*at\s+(.+?)\s+\((.+?):(\d+):(\d+)\)\s*$`)
	// Chrome/V8 anonymous: "    at http://host/bundle.min.js:1:2345"
	chromeBareRe = regexp.MustCompile(`^\s*at\s+(.+?):(\d+):(\d+)\s*$`)
	// Firefox/Safari: "func@http://host/bundle.min.js:1:2345" (func may be empty)
	firefoxRe = regexp.MustCompile(`^\s*(.*?)@(.+?):(\d+):(\d+)\s*$`)
)

// ParseStack splits a raw JS stack string into lines, parsing every line
// that matches a known frame format. Unrecognized lines are preserved.
func ParseStack(stack string) []StackLine {
	var out []StackLine
	for _, line := range strings.Split(stack, "\n") {
		out = append(out, StackLine{Raw: line, Frame: parseFrameLine(line)})
	}
	return out
}

// parseFrameLine parses a single stack line, returning nil if it is not a
// recognizable frame.
func parseFrameLine(line string) *Frame {
	if m := chromeFuncRe.FindStringSubmatch(line); m != nil {
		return newFrame(m[1], m[2], m[3], m[4])
	}
	if m := chromeBareRe.FindStringSubmatch(line); m != nil {
		return newFrame("", m[1], m[2], m[3])
	}
	if m := firefoxRe.FindStringSubmatch(line); m != nil {
		return newFrame(m[1], m[2], m[3], m[4])
	}
	return nil
}

func newFrame(fn, url, lineStr, colStr string) *Frame {
	line, err1 := strconv.Atoi(lineStr)
	col, err2 := strconv.Atoi(colStr)
	if err1 != nil || err2 != nil || line < 1 || col < 1 {
		return nil
	}
	return &Frame{Func: fn, URL: url, Line: line, Col: col}
}

// urlBasename extracts the final path segment of a script URL, dropping any
// query string or fragment: "http://h/a/bundle.min.js?v=1" -> "bundle.min.js".
func urlBasename(rawURL string) string {
	s := rawURL
	if i := strings.IndexAny(s, "?#"); i >= 0 {
		s = s[:i]
	}
	if i := strings.LastIndex(s, "/"); i >= 0 {
		s = s[i+1:]
	}
	return s
}
