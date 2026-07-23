package main

import "testing"

func TestParseStackChrome(t *testing.T) {
	stack := "TypeError: items.map is not a function\n" +
		"    at renderItems (http://localhost:3333/assets/bundle.min.js:1:176)\n" +
		"    at http://localhost:3333/assets/bundle.min.js:1:252\n" +
		"    at Object.<anonymous> (http://localhost:3333/assets/bundle.min.js:1:274)"

	lines := ParseStack(stack)
	if len(lines) != 4 {
		t.Fatalf("got %d lines, want 4", len(lines))
	}
	if lines[0].Frame != nil {
		t.Errorf("message line parsed as frame: %+v", lines[0].Frame)
	}

	f := lines[1].Frame
	if f == nil {
		t.Fatal("named frame not parsed")
	}
	if f.Func != "renderItems" || f.URL != "http://localhost:3333/assets/bundle.min.js" ||
		f.Line != 1 || f.Col != 176 {
		t.Errorf("named frame = %+v", f)
	}

	f = lines[2].Frame
	if f == nil {
		t.Fatal("bare frame not parsed")
	}
	if f.Func != "" || f.Line != 1 || f.Col != 252 {
		t.Errorf("bare frame = %+v", f)
	}

	f = lines[3].Frame
	if f == nil || f.Func != "Object.<anonymous>" || f.Col != 274 {
		t.Errorf("Object.<anonymous> frame = %+v", f)
	}
}

func TestParseStackFirefox(t *testing.T) {
	stack := "renderItems@http://localhost:3333/bundle.min.js:1:176\n" +
		"@http://localhost:3333/bundle.min.js:1:252"

	lines := ParseStack(stack)
	if len(lines) != 2 {
		t.Fatalf("got %d lines, want 2", len(lines))
	}
	f := lines[0].Frame
	if f == nil || f.Func != "renderItems" || f.URL != "http://localhost:3333/bundle.min.js" ||
		f.Line != 1 || f.Col != 176 {
		t.Errorf("firefox named frame = %+v", f)
	}
	f = lines[1].Frame
	if f == nil || f.Func != "" || f.Col != 252 {
		t.Errorf("firefox anonymous frame = %+v", f)
	}
}

func TestParseStackNonFrameLinesPreserved(t *testing.T) {
	stack := "Error: boom\n    at node:internal/whatever\nsome random line"
	lines := ParseStack(stack)
	for i, l := range lines {
		if l.Frame != nil {
			t.Errorf("line %d unexpectedly parsed as frame: %+v", i, l.Frame)
		}
		if l.Raw == "" && i != len(lines)-1 {
			t.Errorf("line %d raw text lost", i)
		}
	}
}

func TestURLBasename(t *testing.T) {
	cases := map[string]string{
		"http://localhost:3333/assets/bundle.min.js":     "bundle.min.js",
		"https://cdn.example.com/bundle.min.js?v=abc123": "bundle.min.js",
		"https://cdn.example.com/bundle.min.js#frag":     "bundle.min.js",
		"bundle.min.js":              "bundle.min.js",
		"/var/www/app/bundle.min.js": "bundle.min.js",
	}
	for in, want := range cases {
		if got := urlBasename(in); got != want {
			t.Errorf("urlBasename(%q) = %q, want %q", in, got, want)
		}
	}
}
