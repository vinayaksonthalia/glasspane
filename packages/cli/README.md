# @glasspane/cli

`glasspane` — CI companion for GLASSPANE. Zero dependencies (Node 18+).

## Commands

```bash
# upload production sourcemaps to the symbolicator, keyed (service.name, service.version)
glasspane sourcemap upload --service webshop --release $GIT_SHA dist/*.map
#   --url defaults to $GLASSPANE_SYMBOLICATOR_URL or http://localhost:4319

# print the one-line install snippet
glasspane init --endpoint http://localhost:4318 --app webshop --release 1.4.2
```

Run the upload right after your production build, before deploy. Sourcemaps go **only**
to the symbolicator — never ship them to browsers.

## Development

```bash
npm test    # vitest (node), including a real multipart round-trip against a mock server
```
