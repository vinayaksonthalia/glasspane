# Contributing to GLASSPANE

Thanks for your interest. GLASSPANE is a browser SDK with a hard size budget, a Go symbolicator, and a demo shop that doubles as its test bed. Contributions that respect the constraints below are very welcome.

## Development setup

```bash
git clone https://github.com/vinayaksonthalia/glasspane && cd glasspane
npm install
bash scripts/verify.sh    # SDK + CLI + viewer + Go suites — must print ALL GREEN
npm run size              # bundle gate: ≤ 15 KB gzipped. This gate is sacred.
```

## Ground rules

- **The size gate is non-negotiable.** The SDK currently ships at 9.89 KB gz against a 15 KB limit enforced by `size-limit` inside `verify.sh`. A feature that cannot pay its bytes doesn't land in the core SDK.
- **Privacy discipline holds**: everything leaves through the `admit()` gate (consent, DNT, sampling, rate caps), URLs are route-templated, and unbounded IDs never become metric labels (the cardinality hard-guard covers all instruments). Tests enforce these — keep them passing.
- **Telemetry-derived strings are hostile.** Anything rendered in the viewer or demo is escaped; the XSS suites must stay green.
- **Standards-clean wire format**: OTLP/HTTP JSON with OTel semantic conventions. The wire format is the contract; don't fork it.
- Add tests with behavior changes; keep the browser matrix honest (Chromium-only capabilities stay labelled as such).

## Filing issues

Include browser + version, what the console exporter printed (or the drawer showed), and a minimal reproduction. For symbolication issues, include the minified frame and which sourcemap was uploaded.

Licensed under MIT; by contributing you agree your work is too.
