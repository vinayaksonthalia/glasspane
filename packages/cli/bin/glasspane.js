#!/usr/bin/env node
import { main } from "../src/cli.js";

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    const tty = process.stderr.isTTY && !process.env.NO_COLOR;
    const red = (x) => (tty ? `\x1b[38;2;229;72;77m${x}\x1b[0m` : x);
    const dim = (x) => (tty ? `\x1b[2m${x}\x1b[0m` : x);
    console.error(`${red("Error:")} ${err.message}`);
    if (/required/.test(err.message)) console.error(dim("Try:   glasspane sourcemap upload --service webshop --release 1.4.2 dist/*.map"));
    // Connection failures hide inside cause chains (fetch throws "fetch failed" with an
    // AggregateError cause whose string form names neither pattern) — test everything.
    const chain = [err.message, String(err.cause ?? ""), ...(err.cause?.errors ?? []).map(String)].join(" ");
    if (/ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|fetch failed/.test(chain))
      console.error(dim("Why:   the symbolicator isn't reachable — start it: go run ./services/symbolicator"));
    if (/not found:/.test(err.message))
      console.error(dim("Try:   check the path — sourcemaps are usually dist/*.map after a production build"));
    process.exit(1);
  },
);
