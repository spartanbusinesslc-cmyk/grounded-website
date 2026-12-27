/* ============================================
   EARTHED — Cart
   ---------------------------------------------
   Cart state lives in localStorage so it persists
   between pages and visits. Checkout sends the cart
   contents to /api/create-checkout-session, which
   builds one combined Stripe Checkout session for
   the whole order server-side.
   ============================================ */

const CART_KEY = "earthed_cart";

// Affiliate ref tracking — save ?ref= param to cookie for 30 days
(function() {
  const params = new URLSearchParams(window.location.search);
  const ref = params.get("ref");
  if (ref) {
    document.cookie = `earthed_ref=${encodeURIComponent(ref)}; path=/; max-age=${60 * 60 * 24 * 30}`;
  }
})();

function getAffiliateRef() {
  const match = document.cookie.match(/(?:^|;\s*)earthed_ref=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function getCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY)) || {};
  } catch {
    return {};
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  renderCart();
}

const _addCooldowns = new Set();
function addToCart(id, qty = 1) {
  if (!PRODUCTS[id]) return;
  if (typeof SOLD_OUT_PRODUCTS !== "undefined" && SOLD_OUT_PRODUCTS.includes(id)) return;
  if (_addCooldowns.has(id)) return;
  _addCooldowns.add(id);
  setTimeout(() => _addCooldowns.delete(id), 1000);
  const cart = getCart();
  cart[id] = (cart[id] || 0) + qty;
  saveCart(cart);
  // GA4 add_to_cart
  if (typeof gtag === 'function') {
    const p = PRODUCTS[id];
    gtag('event', 'add_to_cart', {
      currency: 'GBP',
      value: p.price * qty,
      items: [{ item_id: id, item_name: p.name, price: p.price, quantity: qty }]
    });
  }
  openCart();
}

function setQty(id, qty) {
  const cart = getCart();
  if (qty <= 0) {
    delete cart[id];
    forgetBundleNotes(id);
  } else {
    cart[id] = qty;
  }
  saveCart(cart);
}

function removeFromCart(id) {
  const cart = getCart();
  delete cart[id];
  forgetBundleNotes(id);
  saveCart(cart);
}

function forgetBundleNotes(id) {
  try {
    const notes = JSON.parse(localStorage.getItem("earthed_bundle_notes") || "{}");
    if (notes[id]) {
      delete notes[id];
      localStorage.setItem("earthed_bundle_notes", JSON.stringify(notes));
    }
  } catch (e) {}
}

function cartCount(cart) {
  return Object.values(cart).reduce((sum, qty) => sum + qty, 0);
}

function cartSubtotal(cart) {
  return Object.entries(cart).reduce((sum, [id, qty]) => {
    const product = PRODUCTS[id];
    return product ? sum + product.price * qty : sum;
  }, 0);
}

function renderCart() {
  const cart = getCart();
  const count = cartCount(cart);

  document.querySelectorAll("[data-cart-count]").forEach((el) => {
    el.textContent = count;
  });

  const itemsEl = document.getElementById("cart-items");
  const emptyEl = document.getElementById("cart-empty");
  const subtotalEl = document.getElementById("cart-subtotal");
  if (!itemsEl) return; // drawer not on this page

  const entries = Object.entries(cart);

  if (entries.length === 0) {
    itemsEl.innerHTML = "";
    if (emptyEl) emptyEl.style.display = "block";
  } else {
    if (emptyEl) emptyEl.style.display = "none";
    itemsEl.innerHTML = entries
      .map(([id, qty]) => {
        const p = PRODUCTS[id];
        if (!p) return "";
        return `
          <div class="cart-line" data-line="${id}">
            <div class="cart-line-swatch ${p.swatch}" style="${p.image ? `background:none;padding:0;overflow:hidden;` : ''}">
              ${p.image ? `<img src="${p.image}" alt="${p.name}" style="width:100%;height:100%;object-fit:cover;">` : ''}
            </div>
            <div class="cart-line-info">
              <span class="cart-line-name">${p.name}</span>
              <span class="cart-line-price">£${p.price.toFixed(2)}</span>
              <div class="cart-line-qty">
                <button type="button" aria-label="Decrease quantity" data-cart-dec="${id}">−</button>
                <span>${qty}</span>
                <button type="button" aria-label="Increase quantity" data-cart-inc="${id}">+</button>
              </div>
            </div>
            <button type="button" class="cart-line-remove" aria-label="Remove ${p.name}" data-cart-remove="${id}">×</button>
          </div>
        `;
      })
      .join("");
    // Add-on: offer the soap dish when there is soap in the cart
    const hasSoap = entries.some(([id]) => /soap|olive|essentials/i.test(id) && id !== "woodDish");
    if (hasSoap && !cart.woodDish && PRODUCTS.woodDish) {
      const d = PRODUCTS.woodDish;
      itemsEl.insertAdjacentHTML("beforeend", `
        <div class="cart-addon">
          <button type="button" class="cart-addon-img ${d.swatch}" data-addon-view="woodDish" aria-label="View larger photos of the soap dish" style="${d.image ? `background:none;` : ''}">${d.image ? `<img src="${d.image}" alt="${d.name}">` : ''}</button>
          <div class="cart-addon-text">
            <strong>Add a handmade olive wood soap dish</strong>
            <span>Keeps your soap dry so it lasts longer. Each one is handmade, so grain varies.</span>
          </div>
          <button type="button" class="cart-addon-btn" data-addon-add="woodDish">Add £${d.price.toFixed(2)}</button>
        </div>`);
    }
  }

  const subtotal = cartSubtotal(cart);
  if (subtotalEl) subtotalEl.textContent = `£${subtotal.toFixed(2)}`;

  // Subscription cancel note
  const subNoteEl = document.getElementById("cart-sub-note");
  if (subNoteEl) {
    const hasSub = Object.keys(cart).some(id => id.startsWith("sub"));
    subNoteEl.style.display = hasSub ? "block" : "none";
  }

  // Free shipping nudge — threshold depends on selected region
  const nudgeEl = document.getElementById("cart-shipping-nudge");
  if (nudgeEl) {
    const region = (document.getElementById("cart-region")?.value) || "uk";
    const threshold = region === "europe" ? 75 : region === "row" ? 75 : 20;
    if (subtotal === 0) {
      nudgeEl.style.display = "none";
    } else if (subtotal >= threshold) {
      nudgeEl.textContent = "🎉 You qualify for free delivery!";
      nudgeEl.style.display = "block";
    } else {
      const remaining = (threshold - subtotal).toFixed(2);
      nudgeEl.textContent = `Add £${remaining} more for free delivery`;
      nudgeEl.style.display = "block";
    }
  }
}

// Pre-select "Ship to" from the visitor's country. A choice they make themselves wins.
const EUROPE_COUNTRIES = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE NO IS LI CH".split(" ");
async function autoSelectRegion() {
  const select = document.getElementById("cart-region");
  if (!select) return;
  const apply = (value) => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  select.addEventListener("change", (e) => {
    if (e.isTrusted) try { sessionStorage.setItem("earthed_region", select.value); } catch (err) {}
  });
  let chosen = null;
  try { chosen = sessionStorage.getItem("earthed_region"); } catch (err) {}
  if (chosen) return apply(chosen);
  try {
    const { country } = await (await fetch("/api/country")).json();
    if (!country || ["GB", "GG", "JE", "IM"].includes(country)) return;
    apply(EUROPE_COUNTRIES.includes(country) ? "europe" : "row");
  } catch (err) {}
}

function openCart() {
  document.getElementById("cart-drawer")?.classList.add("cart-open");
  document.getElementById("cart-overlay")?.classList.add("cart-open");
  document.body.style.overflow = "hidden";
}

function closeCart() {
  document.getElementById("cart-drawer")?.classList.remove("cart-open");
  document.getElementById("cart-overlay")?.classList.remove("cart-open");
  document.body.style.overflow = "";
}

async function checkout() {
  const cart = getCart();
  const items = Object.entries(cart).map(([id, quantity]) => ({ id, quantity }));

  if (items.length === 0) return;

  const btn = document.getElementById("cart-checkout-btn");
  const originalText = btn.textContent;
  btn.textContent = "Redirecting to checkout…";
  btn.disabled = true;

  try {
    // Build metadata — include bundle scent selections if present
    const bundleNotes = JSON.parse(localStorage.getItem("earthed_bundle_notes") || "{}");
    const metadata = {};
    if (bundleNotes.soapBundle) {
      bundleNotes.soapBundle.forEach((scent, i) => { metadata[`soap_bundle_bar_${i + 1}`] = scent; });
    }
    if (bundleNotes.subSoapBundle) {
      bundleNotes.subSoapBundle.forEach((scent, i) => { metadata[`soap_bundle_bar_${i + 1}`] = scent; });
    }
    if (bundleNotes.subSoapBundle3m) {
      bundleNotes.subSoapBundle3m.forEach((scent, i) => { metadata[`soap_bundle_bar_${i + 1}`] = scent; });
    }
    if (bundleNotes.essentialsBundle) {
      metadata["essentials_soap"] = bundleNotes.essentialsBundle[0];
    }
    if (bundleNotes.subEssentialsBundle) {
      metadata["essentials_soap"] = bundleNotes.subEssentialsBundle[0];
    }
    if (bundleNotes.subEssentialsBundle3m) {
      metadata["essentials_soap"] = bundleNotes.subEssentialsBundle3m[0];
    }

    const hasSubscription = items.some(item => item.id.startsWith("sub"));
    const shippingRegion = document.getElementById("cart-region")?.value || "uk";

    const res = await fetch("/api/create-checkout-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, subscription: hasSubscription, subtotalPence: Math.round(cartSubtotal(cart) * 100), affiliateRef: getAffiliateRef(), metadata, shippingRegion })
    });

    const data = await res.json();

    if (!res.ok || !data.url) {
      throw new Error(data.error || "Checkout could not be started.");
    }

    // Scent choices are kept until the order is paid (cleared on the success page), so going back from
    // Stripe and checking out again still sends them.
    // GA4 begin_checkout
    if (typeof gtag === 'function') {
      const subtotal = cartSubtotal(cart);
      gtag('event', 'begin_checkout', {
        currency: 'GBP',
        value: subtotal,
        items: items.map(({ id, quantity }) => {
          const p = PRODUCTS[id];
          return { item_id: id, item_name: p ? p.name : id, price: p ? p.price : 0, quantity };
        })
      });
    }
    window.location.href = data.url;
  } catch (err) {
    alert(
      "Something went wrong on our side. Please try again. If the issue persists, message us on Instagram @shopearthed or email support@shopearthed.co."
    );
    btn.textContent = originalText;
    btn.disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  renderCart();

  // Add to cart buttons
  document.querySelectorAll("[data-add-to-cart]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      let id = btn.getAttribute("data-add-to-cart");
      if (btn.dataset.subscribe === "true") {
        id = "sub" + id.charAt(0).toUpperCase() + id.slice(1);
      }
      addToCart(id, 1);
    });
  });

  // Variant-aware add to cart (soap block — uses the currently selected pill)
  document.querySelectorAll("[data-add-to-cart-variant]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const group = (btn.closest(".info-col") || btn.closest(".product-info"))?.querySelector(".variant-pills");
      const activePill = group?.querySelector('[aria-pressed="true"]');
      let id = activePill?.getAttribute("data-product-id") || btn.getAttribute("data-add-to-cart-variant");
      if (btn.dataset.subscribe === "true") {
        id = "sub" + id.charAt(0).toUpperCase() + id.slice(1);
      }
      addToCart(id, 1);
    });
  });

  // Cart drawer open/close
  document.getElementById("cart-toggle")?.addEventListener("click", openCart);
  document.getElementById("cart-close")?.addEventListener("click", closeCart);
  document.getElementById("cart-overlay")?.addEventListener("click", closeCart);

  // Delegated qty/remove controls inside drawer
  document.getElementById("cart-items")?.addEventListener("click", (e) => {
    const inc = e.target.closest("[data-cart-inc]");
    const dec = e.target.closest("[data-cart-dec]");
    const rem = e.target.closest("[data-cart-remove]");
    const addon = e.target.closest("[data-addon-add]");
    const view = e.target.closest("[data-addon-view]");
    const cart = getCart();

    if (view) { openDishModal(); return; }

    if (addon) { setQty(addon.dataset.addonAdd, 1); return; }

    if (inc) setQty(inc.dataset.cartInc, (cart[inc.dataset.cartInc] || 0) + 1);
    if (dec) setQty(dec.dataset.cartDec, (cart[dec.dataset.cartDec] || 0) - 1);
    if (rem) removeFromCart(rem.dataset.cartRemove);
  });

  document.getElementById("cart-checkout-btn")?.addEventListener("click", checkout);

  // Re-run nudge when region changes
  document.getElementById("cart-region")?.addEventListener("change", () => renderCart());
  autoSelectRegion();

  // Escape key closes cart
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeCart();
  });
});

// ---- Sold-out handling (list lives in products.js) ----
function applySoldOutUI() {
  const sold = (id) => typeof SOLD_OUT_PRODUCTS !== "undefined" && !!id && SOLD_OUT_PRODUCTS.includes(id);

  // Take sold-out items out of any cart saved earlier
  try {
    const cart = JSON.parse(localStorage.getItem(CART_KEY) || "{}");
    let changed = false;
    Object.keys(cart).forEach((k) => { if (sold(k)) { delete cart[k]; changed = true; } });
    if (changed) localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch (e) {}

  // Product page buy box
  let allSold = true, anyPanel = false;
  ["bb-panel-one-time", "bb-panel-subscribe"].forEach((pid) => {
    const panel = document.getElementById(pid);
    if (!panel) return;
    anyPanel = true;
    if (!panel.dataset.soldGuard) {
      panel.dataset.soldGuard = "1";
      panel.addEventListener("click", (e) => {
        if (e.target.closest(".bb-sold-out")) { e.preventDefault(); e.stopPropagation(); }
      }, true);
    }
    const labels = Array.from(panel.querySelectorAll(".bb-option"));
    labels.forEach((l) => {
      const inp = l.querySelector('input[type="radio"]');
      const ids = [inp && inp.value, l.dataset.modal, l.dataset.modal1m, l.dataset.modal3m, l.dataset.sub1m, l.dataset.sub3m];
      if (!ids.some(sold) || l.classList.contains("bb-sold-out")) return;
      l.classList.add("bb-sold-out");
      l.classList.remove("active");
      if (inp) { inp.checked = false; inp.disabled = true; }
      const info = l.querySelector(".bb-option-info");
      if (info) info.insertAdjacentHTML("beforeend", '<span class="sold-out-tag">Sold out</span>');
    });
    const free = labels.filter((l) => !l.classList.contains("bb-sold-out"));
    if (free.length) {
      if (pid === "bb-panel-one-time" || true) {
        allSold = false;
        if (!free.some((l) => l.querySelector("input").checked)) {
          const first = free[0];
          first.querySelector("input").checked = true;
          labels.forEach((l) => l.classList.toggle("active", l === first));
        }
      }
    }
  });
  const addBtn = document.getElementById("bb-add-btn");
  if (anyPanel && allSold && addBtn) {
    addBtn.disabled = true;
    addBtn.classList.add("is-sold-out");
    addBtn.setAttribute("aria-label", "Sold out");
  }

  // Shop page bundle cards
  document.querySelectorAll(".bundle-add-btn, .bundle-modal-btn").forEach((btn) => {
    if (sold(btn.dataset.oneTimeId)) {
      btn.disabled = true;
      btn.classList.add("is-sold-out");
      btn.setAttribute("aria-label", "Sold out");
    }
  });
}
applySoldOutUI();

// ---- Soap dish add-on: photo pop-up ----
function openDishModal() {
  const d = PRODUCTS.woodDish;
  if (!d || !d.gallery) return;
  document.getElementById("dish-modal")?.remove();
  const m = document.createElement("div");
  m.id = "dish-modal";
  m.innerHTML = `
    <div class="dish-backdrop" data-dish-close></div>
    <div class="dish-box" role="dialog" aria-modal="true" aria-label="${d.name}">
      <button type="button" class="dish-x" aria-label="Close" data-dish-close>×</button>
      <img class="dish-main" src="${d.gallery[0]}" alt="${d.name}">
      <div class="dish-thumbs">${d.gallery.map((g, i) => `<button type="button" class="${i === 0 ? "on" : ""}" data-dish-img="${g}"><img src="${g}" alt="Photo ${i + 1}"></button>`).join("")}</div>
      <h3>${d.name}</h3>
      <p>Each dish is handmade from olive wood, so the grain and color are one of a kind. This keeps your soap out of the water, allowing it to dry between use and last longer.</p>
      <button type="button" class="btn btn-solid dish-add" data-dish-add>Add to Cart · £${d.price.toFixed(2)}</button>
    </div>`;
  m.addEventListener("click", (e) => {
    const img = e.target.closest("[data-dish-img]");
    if (img) {
      m.querySelector(".dish-main").src = img.dataset.dishImg;
      m.querySelectorAll(".dish-thumbs button").forEach((b) => b.classList.toggle("on", b === img));
      return;
    }
    if (e.target.closest("[data-dish-add]")) { setQty("woodDish", 1); m.remove(); if (typeof openCart === "function") openCart(); return; }
    if (e.target.closest("[data-dish-close]")) m.remove();
  });
  document.body.appendChild(m);
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.getElementById("dish-modal")?.remove(); });
document.addEventListener("click", (e) => { if (e.target.closest("[data-open-dish]")) openDishModal(); });
