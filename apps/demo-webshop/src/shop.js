// Meridian shop client logic (bundled + minified by build.js → public/dist/shop.min.js).
import { breakCart, renderItems } from "./cartlist.js";

/* Self-contained SVG line art per product — consistent 1.8-stroke studio style,
 * no external images (CSP-safe, keeps vitals honest). Keyed by product id. */
const STROKE = 'fill="none" stroke="#2F5D50" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
const ART = {
  1: ["a1", `<svg viewBox="0 0 96 96"><g ${STROKE}><path d="M28 34h34a4 4 0 0 1 4 4v26a10 10 0 0 1-10 10H34a10 10 0 0 1-10-10V38a4 4 0 0 1 4-4Z"/><path d="M66 42h6a8 8 0 0 1 0 16h-6"/><path d="M38 26c0-4 5-4 5-8" opacity=".6"/><path d="M50 26c0-4 5-4 5-8" opacity=".6"/></g></svg>`],
  2: ["a2", `<svg viewBox="0 0 96 96"><g ${STROKE}><path d="M36 24l-14 10 7 10 7-5v33h24V39l7 5 7-10-14-10a10 10 0 0 1-24 0Z"/></g></svg>`],
  3: ["a3", `<svg viewBox="0 0 96 96"><g ${STROKE}><path d="M36 22h20v26l10 12a10 10 0 0 1-14 14L38 62a12 12 0 0 1-2-7V22Z"/><path d="M36 32h20" opacity=".6"/><path d="M48 58l8 9" opacity=".6"/></g></svg>`],
  4: ["a4", `<svg viewBox="0 0 96 96"><g ${STROKE}><path d="M24 54a24 24 0 0 1 48 0Z"/><path d="M48 30v-6" opacity=".6"/><path d="M22 54h60c2 0 4 2 3 4l-1 2H24Z"/></g></svg>`],
  5: ["a5", `<svg viewBox="0 0 96 96"><g ${STROKE}><rect x="32" y="40" width="32" height="34" rx="4"/><path d="M48 40v-8" /><path d="M48 32c-4-3-4-8 0-11 4 3 4 8 0 11Z"/><path d="M38 52h20" opacity=".5"/></g></svg>`],
  6: ["a6", `<svg viewBox="0 0 96 96"><g ${STROKE}><path d="M40 24h16l6 18v26a6 6 0 0 1-6 6H40a6 6 0 0 1-6-6V42Z"/><rect x="42" y="16" width="12" height="8" rx="2"/><path d="M34 48h28" opacity=".5"/></g></svg>`],
  7: ["a7", `<svg viewBox="0 0 96 96"><g ${STROKE}><rect x="28" y="22" width="40" height="52" rx="4"/><path d="M36 22v52" opacity=".6"/><path d="M46 36h14M46 46h14M46 56h9" opacity=".6"/></g></svg>`],
  8: ["a8", `<svg viewBox="0 0 96 96"><g ${STROKE}><path d="M28 40h40l-4 34H32Z"/><path d="M38 40v-6a10 10 0 0 1 20 0v6"/><path d="M34 50h28" opacity=".5"/></g></svg>`],
};

/* A five-slot star track filled to the exact rating (4.6 → 92%), so the glyphs and
 * the number beside them agree. The gold overlay is clipped by CSS width. */
const starFill = (rating) => `${Math.max(0, Math.min(5, rating)) * 20}%`;
const money = (n) => `$${n.toFixed(2)}`;
const FREE_SHIP_AT = 40;
const SHIPPING = 5;
const PROMOS = { AUTUMN10: 0.1 }; // one working code; everything else is politely rejected
const priceOf = (p) => p.salePrice ?? p.price;
/** custom product telemetry — safe no-op when the SDK isn't loaded */
const track = (name, attrs) => window.Glasspane?.track?.(name, attrs);

let ALL_PRODUCTS = [];
/* grid state: nav category + search combine */
const FILTERS = {
  all: () => true,
  new: (p) => p.isNew === true,
  sale: (p) => p.salePrice != null,
  apparel: (p) => p.tag === "Apparel",
  home: (p) => p.tag === "Home" || p.tag === "Kitchen" || p.tag === "Studio",
};
const FILTER_LABEL = { all: "objects", new: "new arrivals", sale: "on sale", apparel: "apparel", home: "home goods" };
let currentFilter = "all";
let searchTerm = "";

function productCard(p) {
  const [cls, svg] = ART[p.id] || ["a1", ART[1][1]];
  const flag = p.salePrice != null ? `<span class="flag sale">Sale</span>` : p.isNew ? `<span class="flag new">New</span>` : "";
  const price =
    p.salePrice != null
      ? `<span class="price">${money(p.salePrice)}<span class="was">${money(p.price)}</span></span>`
      : `<span class="price">${money(p.price)}</span>`;
  return (
    `<div class="card"><div class="art ${cls}"><span class="tag">${p.tag || "Goods"}</span>${flag}${svg}</div>` +
    `<div class="body"><h3>${p.name}</h3>` +
    `<span class="stars" role="img" aria-label="Rated ${(p.rating || 4.5).toFixed(1)} out of 5 from ${p.reviews || 0} reviews">` +
    `<b style="--fill:${starFill(p.rating || 4.5)}">★★★★★</b>${(p.rating || 4.5).toFixed(1)} (${p.reviews || 0})</span>` +
    `<p class="blurb">${p.blurb || ""}</p>` +
    `<div class="price-row">${price}` +
    `<button class="buy" data-add="${p.id}">Add to cart</button></div></div></div>`
  );
}

function visibleProducts() {
  return ALL_PRODUCTS.filter(FILTERS[currentFilter] || FILTERS.all).filter((p) =>
    searchTerm ? [p.name, p.tag, p.blurb].join(" ").toLowerCase().includes(searchTerm) : true,
  );
}

function renderGrid() {
  const products = visibleProducts();
  const el = document.getElementById("products");
  const count = document.getElementById("product-count");
  if (count) count.textContent = `${products.length} ${FILTER_LABEL[currentFilter] || "objects"}`;
  if (!products.length) {
    el.innerHTML =
      `<div class="empty-grid"><b>Nothing matches that search.</b>` +
      `Try “mug”, “socks”, or clear the search to see the whole collection.</div>`;
    return;
  }
  el.innerHTML = products.map(productCard).join("");
}

/* Shape-matched skeleton: eight card-sized placeholders, so the grid does not jump
 * when the real catalogue lands (and CLS stays honest — this demo is measured). */
const SKELETON = new Array(8)
  .fill('<div class="card skel"><div class="art"></div><div class="body">' +
        '<span class="ln w60"></span><span class="ln w35"></span><span class="ln"></span>' +
        '<span class="ln w80"></span><div class="price-row"><span class="ln w25"></span>' +
        '<span class="ln pill"></span></div></div></div>')
  .join("");

function renderGridError(el, retry) {
  el.innerHTML =
    `<div class="empty-grid" role="alert"><b>The collection didn't load.</b>` +
    `The catalogue request failed — check that the demo server is running, then try again.` +
    `<button id="retry-products" class="retry">Try again</button></div>`;
  el.querySelector("#retry-products")?.addEventListener("click", retry, { once: true });
}

async function loadProducts() {
  const el = document.getElementById("products");
  const count = document.getElementById("product-count");
  if (el) { el.innerHTML = SKELETON; el.setAttribute("aria-busy", "true"); }
  if (count) count.textContent = "";
  try {
    const res = await fetch("/api/products");
    if (!res.ok) throw new Error(`/api/products responded ${res.status}`);
    ALL_PRODUCTS = await res.json();
    renderGrid();
    return ALL_PRODUCTS;
  } catch (err) {
    console.error("[meridian] product catalogue failed to load:", err);
    if (el) renderGridError(el, () => loadProducts());
    return [];
  } finally {
    el?.removeAttribute("aria-busy");
  }
}

/* ---- cart state: aggregate quantities, promo, compute totals ---- */
let appliedPromo = null; // { code, rate }
let lastTotal = 0;
let currentLines = []; // last-rendered cart lines — snapshotted into the order at checkout
let lastOrder = null; // { id, at, count, total } — feeds the "Track my order" panel
let cartSize = 0; // mirrors cart.length so checkout can stay disabled on an empty cart

function updateCartUi(cart) {
  // aggregate line items by product (sale prices apply)
  const lines = [];
  for (const p of cart) {
    const line = lines.find((l) => l.id === p.id);
    if (line) line.qty += 1;
    else lines.push({ id: p.id, name: p.name, price: priceOf(p), qty: 1 });
  }
  currentLines = lines;
  renderItems(lines.map((l) => ({ name: `${l.name}${l.qty > 1 ? ` <span class="qty">× ${l.qty}</span>` : ""}`, price: l.price * l.qty })));

  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const badge = document.getElementById("cart-count");
  if (badge) {
    badge.textContent = String(cart.length);
    badge.classList.toggle("empty", cart.length === 0);
    // the visible count must reach screen readers too — a static aria-label would hide it
    document.getElementById("cart-btn")
      ?.setAttribute("aria-label", `Cart — ${cart.length} item${cart.length === 1 ? "" : "s"}`);
  }
  cartSize = cart.length;
  const checkoutBtn = document.getElementById("checkout");
  if (checkoutBtn) checkoutBtn.disabled = cartSize === 0;
  const totals = document.getElementById("totals");
  const freeShip = document.getElementById("free-ship");
  if (!totals) return;
  if (!cart.length) {
    totals.hidden = true;
    if (freeShip) freeShip.hidden = true;
    return;
  }
  const discount = appliedPromo ? subtotal * appliedPromo.rate : 0;
  const discounted = subtotal - discount;
  const shipping = discounted >= FREE_SHIP_AT ? 0 : SHIPPING;
  totals.hidden = false;
  // promo row lives between subtotal and shipping (created once, kept in sync)
  let promoRow = document.getElementById("promo-row");
  if (appliedPromo && !promoRow) {
    promoRow = document.createElement("div");
    promoRow.id = "promo-row";
    promoRow.className = "promo-row";
    promoRow.innerHTML = `<span>Promo <b id="promo-row-code"></b></span><span class="amt" id="promo-row-amt"></span>`;
    totals.insertBefore(promoRow, document.getElementById("shipping").parentElement);
  }
  if (promoRow) {
    // .totals div has display:flex, which would override the hidden attribute
    promoRow.style.display = appliedPromo ? "" : "none";
    if (appliedPromo) {
      document.getElementById("promo-row-code").textContent = appliedPromo.code;
      document.getElementById("promo-row-amt").textContent = `−${money(discount)}`;
    }
  }
  document.getElementById("subtotal").textContent = money(subtotal);
  document.getElementById("shipping").textContent = shipping === 0 ? "Free" : money(shipping);
  lastTotal = discounted + shipping;
  document.getElementById("grand-total").textContent = money(lastTotal);
  if (freeShip) {
    freeShip.hidden = false;
    freeShip.textContent =
      shipping === 0
        ? "You've unlocked free shipping."
        : `${money(FREE_SHIP_AT - discounted)} away from free shipping`;
  }
}

/* set by main() so a completed order can empty the cart it was placed from */
let clearCart = () => {};
function say(msg, kind) {
  const el = document.getElementById("checkout-status");
  if (!el) return;
  el.textContent = msg || "";
  el.className = "checkout-status" + (kind ? " " + kind : "");
  el.hidden = !msg;
}

async function slowCheckout() {
  const btn = document.getElementById("checkout");
  btn.disabled = true;
  btn.textContent = "Checking out…";
  say("Placing your order — this takes a couple of seconds.");
  try {
    // DOCUMENTED FAULT #3 (feature-flag interaction bug): the express-pay fast path inside
    // the new checkout reads a total that is never initialized — the error occurs ONLY when
    // BOTH "new-checkout" AND "express-pay" flags are on (hasAll() debugging demo).
    const flags = window.__MERIDIAN_FLAGS || [];
    if (flags.includes("new-checkout") && flags.includes("express-pay")) {
      window.__expressTotal.compute();
    }
    const res = await fetch("/api/checkout", { method: "POST" });
    const body = await res.json();
    // The stitching proof is telemetry, not shopper copy: it lives on data-* attributes
    // (asserted by scripts/crossbrowser/smoke.py) while the button says something a
    // customer would actually want to read.
    btn.dataset.tookMs = String(body.tookMs);
    btn.dataset.stitched = String(Boolean(body.traceparentSeen));
    btn.textContent = "Order placed";
    // snapshot the order for the "Track my order" panel (survives a reload via sessionStorage)
    if (currentLines.length) {
      lastOrder = {
        id: `MR-${String(Date.now()).slice(-6)}`,
        at: Date.now(),
        count: currentLines.reduce((s, l) => s + l.qty, 0),
        total: lastTotal,
      };
      try { sessionStorage.setItem("meridian.lastOrder", JSON.stringify(lastOrder)); } catch { /* private mode */ }
      track("checkout.complete", { "order.id": lastOrder.id, "order.items": lastOrder.count, "order.total": Number(lastOrder.total.toFixed(2)) });
      say(`Order ${lastOrder.id} placed — ${lastOrder.count} item${lastOrder.count === 1 ? "" : "s"}, ${money(lastOrder.total)}. Track it any time.`, "ok");
      clearCart();
    } else {
      say("Order placed.", "ok");
    }
    btn.textContent = "Checkout";
  } catch (err) {
    // P9: don't leave the button stuck on "Checking out…" when the flag bug throws —
    // the E3 demo beat should end on a labeled failure, not a broken-looking button
    btn.textContent = "Checkout";
    say("Checkout failed — the browser console and your SigNoz error logs have the detail.", "err");
    throw err;
  } finally {
    // a successful order empties the cart, so re-derive rather than blindly re-enabling
    btn.disabled = cartSize === 0;
  }
}

function main() {
  const cart = [];
  clearCart = () => { cart.length = 0; appliedPromo = null; updateCartUi(cart); };
  loadProducts().then(() => {
    document.getElementById("products").addEventListener("click", (ev) => {
      const target = ev.target?.closest?.("[data-add]");
      const id = target?.getAttribute?.("data-add");
      if (!id) return;
      const product = ALL_PRODUCTS.find((p) => String(p.id) === id);
      cart.push(product);
      updateCartUi(cart);
      // Add-to-cart is the one step of the funnel the shop wasn't reporting: a quiet
      // click that fires no request emits no span (interaction tracing only roots a
      // trace when a request attaches), so the funnel had a hole between browsing and
      // checkout. Same mechanism as every other product event here.
      track("cart.add", {
        "cart.item": product?.name || "unknown",
        "cart.price": Number(product?.price ?? 0),
        "cart.size": cart.length,
      });
    });
  });
  /* ---- search (combines with the active nav filter via renderGrid state) ---- */
  const search = document.getElementById("search");
  if (search) {
    let searchTrack = null;
    search.addEventListener("input", () => {
      searchTerm = search.value.trim().toLowerCase();
      renderGrid();
      clearTimeout(searchTrack); // debounce the span so telemetry isn't per-keystroke
      if (searchTerm) {
        searchTrack = setTimeout(
          () => track("shop.search", { "search.term": searchTerm, "search.results": visibleProducts().length }),
          450,
        );
      }
    });
  }

  /* ---- nav category filtering (New in / Home / Apparel / Sale) ---- */
  const navLinks = [...document.querySelectorAll("nav.main a[data-filter]")];
  for (const link of navLinks) {
    link.addEventListener("click", () => {
      const f = link.dataset.filter;
      currentFilter = currentFilter === f ? "all" : f; // click the active tab again to clear
      for (const l of navLinks) {
        const on = l.dataset.filter === currentFilter;
        l.classList.toggle("active", on);
        if (on) l.setAttribute("aria-current", "true");
        else l.removeAttribute("aria-current");
      }
      renderGrid();
      track("shop.filter", { "filter.category": currentFilter, "filter.results": visibleProducts().length });
    });
  }

  const cartBtn = document.getElementById("cart-btn");
  if (cartBtn) {
    cartBtn.addEventListener("click", () =>
      document.querySelector("aside.cart")?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
  }
  document.getElementById("checkout").addEventListener("click", slowCheckout);
  document.getElementById("break").addEventListener("click", () => breakCart());

  /* ---- newsletter + promo (one form, two jobs) ---- */
  const email = document.getElementById("email");
  const promo = document.getElementById("promo");
  const emailMsg = document.getElementById("newsletter-msg");
  const promoMsg = document.getElementById("promo-msg");
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function applyPromo() {
    const code = promo.value.trim().toUpperCase();
    if (!code) return;
    const rate = PROMOS[code];
    if (rate) {
      appliedPromo = { code, rate };
      promoMsg.className = "form-msg ok";
      promoMsg.textContent = `${code} applied — ${Math.round(rate * 100)}% off your order.`;
      promo.value = "";
    } else {
      promoMsg.className = "form-msg err";
      promoMsg.textContent = "That code isn't one of ours — try AUTUMN10.";
    }
    track("promo.apply", { "promo.valid": Boolean(rate), ...(rate ? { "promo.code": code } : {}) });
    updateCartUi(cart);
  }
  promo.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); applyPromo(); }
  });
  promo.addEventListener("change", applyPromo);

  document.getElementById("newsletter").addEventListener("submit", () => {
    if (promo.value.trim()) applyPromo();
    const value = email.value.trim();
    if (!value) {
      if (!promo.value.trim() && !appliedPromo) {
        emailMsg.className = "form-msg err";
        emailMsg.textContent = "Add your email above and we'll take it from there.";
      }
      return;
    }
    const ok = EMAIL_RE.test(value);
    email.classList.toggle("invalid", !ok);
    email.setAttribute("aria-invalid", String(!ok)); // the red border alone is invisible to AT
    if (ok) {
      emailMsg.className = "form-msg ok";
      emailMsg.textContent = "One thoughtful email a month — you're in.";
      email.value = "";
    } else {
      emailMsg.className = "form-msg err";
      emailMsg.textContent = "That email doesn't look quite right — mind checking it?";
    }
    track("newsletter.subscribe", { "newsletter.valid": ok });
  });

  /* ---- "Track my order" panel ----
   * #dead-button stays the RAGE-click demo target (≥3 clicks inside 700 ms fires the rage
   * span — see the 800 ms "arming" window below, which keeps the panel from eating the
   * burst); dead clicks come from the decorative footer links. */
  const overlay = document.getElementById("order-modal");
  const orderBody = document.getElementById("order-body");
  const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  let lastFocus = null;
  function openOrderModal() {
    // The overlay covers the whole viewport, so once it is up it swallows every
    // follow-up click — which used to make the documented "rage-click Track my order"
    // beat impossible to perform (clicks 2..n hit the overlay, not the button, and the
    // SDK's 3-clicks-in-700 ms rage window never closed). Keep the panel non-interactive
    // for 800 ms so a rapid burst passes straight through to #dead-button beneath it.
    if (!overlay.hidden) return;
    if (!lastOrder) {
      try { lastOrder = JSON.parse(sessionStorage.getItem("meridian.lastOrder") || "null"); } catch { /* ignore */ }
    }
    if (lastOrder) {
      orderBody.innerHTML =
        `<p class="order-meta">Order <b>#${lastOrder.id}</b> · ${lastOrder.count} item${lastOrder.count === 1 ? "" : "s"} · ${money(lastOrder.total)}</p>` +
        `<ul class="steps">` +
        `<li class="done"><span class="dot"></span>Order placed<span class="when">Today, ${fmtTime(lastOrder.at)}</span></li>` +
        `<li class="done"><span class="dot"></span>Packed at the studio<span class="when">Today, ${fmtTime(lastOrder.at + 4 * 60000)}</span></li>` +
        `<li class="current"><span class="dot"></span>In transit<span class="when">Arriving in 2–3 days</span></li>` +
        `</ul>`;
    } else {
      orderBody.innerHTML =
        `<div class="empty-order"><svg viewBox="0 0 24 24"><path d="M3 8h13v9H3zM16 11h4l1 3v3h-5"/><circle cx="7" cy="17" r="1.6"/><circle cx="18" cy="17" r="1.6"/></svg>` +
        `No orders yet — your first one is a click away.</div>`;
    }
    lastFocus = document.activeElement;
    overlay.hidden = false;
    overlay.classList.add("arming");
    setTimeout(() => {
      overlay.classList.remove("arming");
      if (!overlay.hidden) document.getElementById("order-close")?.focus();
    }, 800);
    track("order.track_open", { "order.exists": Boolean(lastOrder) });
  }
  const closeOrderModal = () => {
    overlay.hidden = true;
    overlay.classList.remove("arming");
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  };
  // keep focus inside the dialog while it is open (the demo's only modal surface)
  overlay.addEventListener("keydown", (ev) => {
    if (ev.key !== "Tab") return;
    const f = [...overlay.querySelectorAll("button, [href], input, [tabindex]:not([tabindex='-1'])")];
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });
  document.getElementById("dead-button").addEventListener("click", openOrderModal);
  document.getElementById("order-close").addEventListener("click", closeOrderModal);
  overlay.addEventListener("click", (ev) => { if (ev.target === overlay) closeOrderModal(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !overlay.hidden) closeOrderModal(); });
}

main();
