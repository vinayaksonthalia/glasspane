// CartList — renders the cart. Contains THE documented fault:
// breakCart() calls renderItems(42) — a number has no .map, so the minified
// bundle throws "t.map is not a function". The symbolicator turns that back
// into renderItems (src/cartlist.js:<line>) via the uploaded sourcemap.

export function renderItems(items) {
  const rows = items.map((it) => `<li><span>${it.name}</span><span class="amt">$${it.price.toFixed(2)}</span></li>`);
  const el = document.getElementById("cart-items");
  if (el) el.innerHTML = rows.join("");
  return rows.length;
}

export function breakCart() {
  // FAULT: not an array on purpose (demo: minified TypeError → symbolicated frame)
  return renderItems(42);
}
