/* Approximate local prices for overseas visitors, e.g. "£9.99  approx. $13.30".
   Prices are only added with CSS (data-fx), so the page text is never changed.
   Preview from the UK by adding ?currency=USD to any page address. */
(async function () {
  let preview = new URLSearchParams(location.search).get("currency");
  try {
    if (preview) sessionStorage.setItem("earthed_fx_preview", preview);
    else preview = sessionStorage.getItem("earthed_fx_preview");
  } catch (e) {}

  let info;
  try {
    info = await (await fetch("/api/country" + (preview ? "?currency=" + encodeURIComponent(preview) : ""))).json();
  } catch (e) { return; }
  if (!info.currency || !info.rate) return;

  const format = new Intl.NumberFormat("en-US", { style: "currency", currency: info.currency });
  const SELECTOR = ".bb-option-price, .po-price, .cart-line-price, #cart-subtotal";

  function update() {
    document.querySelectorAll(SELECTOR).forEach((el) => {
      const match = el.textContent.match(/£\s*([\d,]+(\.\d+)?)/);
      if (!match) return;
      const text = "approx. " + format.format(parseFloat(match[1].replace(/,/g, "")) * info.rate);
      if (el.dataset.fx !== text) el.dataset.fx = text;
    });
  }
  update();
  new MutationObserver(update).observe(document.body, { childList: true, subtree: true, characterData: true });

  const note = document.querySelector(".cart-note");
  if (note) note.insertAdjacentHTML("afterend", '<p class="cart-note">Prices in ' + info.currency + " are approximate. You are charged the amount shown at checkout.</p>");
})();
