// cartlist.ts -- shopping cart rendering helpers for the meridian-web demo app.
//
// This module is a golden-test fixture for the GLASSPANE symbolicator.
// It is bundled + minified with esbuild (see the service README) and the
// resulting sourcemap is what the symbolication tests resolve against.
// Keep the line numbers stable: the tests hard-code where renderItems lives.

export interface CartItem {
  id: string;
  title: string;
  quantity: number;
  unitPriceCents: number;
}

// formatPrice renders integer cents as a dollar string, e.g. 1999 -> "$19.99".
export function formatPrice(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const rem = Math.abs(cents % 100);
  const padded = rem < 10 ? "0" + rem : String(rem);
  return "$" + dollars + "." + padded;
}

// lineTotal computes the total for a single cart line.
export function lineTotal(item: CartItem): number {
  return item.quantity * item.unitPriceCents;
}

// cartSubtotal sums all line totals.
export function cartSubtotal(items: CartItem[]): number {
  let total = 0;
  for (const item of items) {
    total += lineTotal(item);
  }
  return total;
}

// renderItems turns cart items into display rows. Passing a non-array
// (as the fixture entrypoint deliberately does) throws a TypeError from
// the items.map call below, producing the minified stack the golden
// symbolication test replays.
export function renderItems(items: CartItem[]): string[] {
  const rows = items.map((item) => {
    const total = formatPrice(lineTotal(item));
    return item.quantity + "x " + item.title + " = " + total;
  });
  return rows;
}
