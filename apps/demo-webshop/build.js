// Bundles the shop like a production app: minified + external sourcemap.
// The .map is NOT served to browsers — it is uploaded to the symbolicator
// (npm run upload-sourcemaps), exactly like a real CI pipeline.
import { build } from "esbuild";

await build({
  entryPoints: ["src/shop.js"],
  bundle: true,
  minify: true,
  sourcemap: "linked",
  outfile: "public/dist/shop.min.js",
  logLevel: "info",
});
