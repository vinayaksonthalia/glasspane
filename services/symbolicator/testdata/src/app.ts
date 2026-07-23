// app.ts -- fixture entrypoint. Deliberately calls renderItems with a
// non-array so the minified bundle throws a real TypeError whose stack
// the golden symbolication test replays.

import { renderItems } from "./cartlist";

const bogus = null as unknown as never;
const rows = renderItems(bogus);
console.log(rows);
