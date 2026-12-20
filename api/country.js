// Visitor's country (from Vercel) and, for some overseas visitors, an
// approximate exchange rate from pounds for showing "about $X" prices.
const EURO = "AT BE BG CY EE FI FR DE GR HR IE IT LV LT LU MT NL PT SK SI ES".split(" ");
const BY_COUNTRY = { US: "USD", CA: "CAD", AU: "AUD" };
const MARKUP = 1.04; // allowance for the currency conversion fee at checkout

let cache = { time: 0, rates: null };
async function getRates() {
  if (cache.rates && Date.now() - cache.time < 12 * 60 * 60 * 1000) return cache.rates;
  const r = await fetch("https://api.frankfurter.dev/v1/latest?base=GBP&symbols=USD,EUR,CAD,AUD", { signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error("rates " + r.status);
  cache = { time: Date.now(), rates: (await r.json()).rates };
  return cache.rates;
}

module.exports = async (req, res) => {
  const country = req.headers["x-vercel-ip-country"] || "";
  // ?currency=USD lets you preview overseas prices from anywhere
  const asked = String((req.query && req.query.currency) || "").toUpperCase();
  const currency = ["USD", "EUR", "CAD", "AUD"].includes(asked)
    ? asked
    : BY_COUNTRY[country] || (EURO.includes(country) ? "EUR" : "");

  let rate = 0;
  if (currency) {
    try { rate = (await getRates())[currency] * MARKUP || 0; } catch (e) {}
  }
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ country, currency, rate });
};
