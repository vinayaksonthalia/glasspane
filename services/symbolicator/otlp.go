package main

import "encoding/json"

// Hand-rolled OTLP/HTTP JSON (ExportLogsServiceRequest) model. We deliberately
// avoid the OTel proto modules: fields this service never touches are carried
// as json.RawMessage so they round-trip unchanged, and attribute AnyValues are
// map[string]any ({"stringValue": ...}, {"intValue": ...}, {"boolValue": ...},
// {"arrayValue": ...}, ...) accessed through the helpers below.

// ExportLogsServiceRequest mirrors the OTLP/HTTP JSON logs payload.
type ExportLogsServiceRequest struct {
	ResourceLogs []*ResourceLogs `json:"resourceLogs,omitempty"`
}

// ResourceLogs groups log records under one resource.
type ResourceLogs struct {
	Resource  *Resource    `json:"resource,omitempty"`
	ScopeLogs []*ScopeLogs `json:"scopeLogs,omitempty"`
	SchemaURL string       `json:"schemaUrl,omitempty"`
}

// Resource carries resource attributes (service.name, service.version, ...).
type Resource struct {
	Attributes             []*KeyValue     `json:"attributes,omitempty"`
	DroppedAttributesCount json.RawMessage `json:"droppedAttributesCount,omitempty"`
}

// ScopeLogs groups log records under one instrumentation scope.
type ScopeLogs struct {
	Scope      json.RawMessage `json:"scope,omitempty"`
	LogRecords []*LogRecord    `json:"logRecords,omitempty"`
	SchemaURL  string          `json:"schemaUrl,omitempty"`
}

// LogRecord is one OTLP log record. Timestamps and severity are RawMessage
// because OTLP JSON allows them as either JSON strings or numbers; body is
// an AnyValue we never modify.
type LogRecord struct {
	TimeUnixNano           json.RawMessage `json:"timeUnixNano,omitempty"`
	ObservedTimeUnixNano   json.RawMessage `json:"observedTimeUnixNano,omitempty"`
	SeverityNumber         json.RawMessage `json:"severityNumber,omitempty"`
	SeverityText           string          `json:"severityText,omitempty"`
	Body                   json.RawMessage `json:"body,omitempty"`
	Attributes             []*KeyValue     `json:"attributes,omitempty"`
	DroppedAttributesCount json.RawMessage `json:"droppedAttributesCount,omitempty"`
	Flags                  json.RawMessage `json:"flags,omitempty"`
	TraceID                string          `json:"traceId,omitempty"`
	SpanID                 string          `json:"spanId,omitempty"`
	EventName              string          `json:"eventName,omitempty"`
}

// KeyValue is one OTLP attribute; Value is the AnyValue JSON object.
type KeyValue struct {
	Key   string         `json:"key"`
	Value map[string]any `json:"value,omitempty"`
}

// attrString returns the stringValue of the named attribute.
func attrString(attrs []*KeyValue, key string) (string, bool) {
	for _, kv := range attrs {
		if kv != nil && kv.Key == key {
			s, ok := kv.Value["stringValue"].(string)
			return s, ok
		}
	}
	return "", false
}

// hasAttr reports whether the named attribute is present at all.
func hasAttr(attrs []*KeyValue, key string) bool {
	for _, kv := range attrs {
		if kv != nil && kv.Key == key {
			return true
		}
	}
	return false
}

// setAttr sets (replacing if present) the named attribute to the given
// AnyValue object.
func setAttr(attrs []*KeyValue, key string, value map[string]any) []*KeyValue {
	for _, kv := range attrs {
		if kv != nil && kv.Key == key {
			kv.Value = value
			return attrs
		}
	}
	return append(attrs, &KeyValue{Key: key, Value: value})
}

func setStringAttr(attrs []*KeyValue, key, v string) []*KeyValue {
	return setAttr(attrs, key, map[string]any{"stringValue": v})
}

func setBoolAttr(attrs []*KeyValue, key string, v bool) []*KeyValue {
	return setAttr(attrs, key, map[string]any{"boolValue": v})
}
