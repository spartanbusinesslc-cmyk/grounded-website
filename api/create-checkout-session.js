/* ============================================
   EARTHED — Create Checkout Session
   ---------------------------------------------
   Runs as a Vercel serverless function at
   /api/create-checkout-session.

   Receives the cart from the browser as:
     { items: [{ id: "soapUnscented", quantity: 2 }, ...] }
   Or for subscriptions:
     { items: [{ id: "soapBundle", quantity: 1 }], subscription: true }

   IMPORTANT — security note:
   We never trust a price sent from the browser.
   This function looks up the real Stripe Price ID
   for each item from the PRICE_MAP below (sourced
   from environment variables), so nobody can tamper
   with prices by editing the page.
   ============================================ */

const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);

const { PRICE_MAP } = require("./_prices");

// Delivery countries. UK includes the Channel Islands and Isle of Man.
// "Rest of World" is everywhere else Stripe supports, apart from Russia and Belarus.
const UK_COUNTRIES = ["GB","GG","JE","IM"];
const ROW_COUNTRIES = "AC AD AE AF AG AI AL AM AO AQ AR AU AW AX AZ BA BB BD BF BH BI BJ BL BM BN BO BQ BR BS BT BV BW BZ CA CD CF CG CI CK CL CM CN CO CR CV CW DJ DM DO DZ EC EG EH ER ET FJ FK FO GA GD GE GF GH GI GL GM GN GP GQ GS GT GU GW GY HK HN HT ID IL IN IO IQ JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LK LR LS LY MA MC MD ME MF MG MK ML MM MN MO MQ MR MS MU MV MW MX MY MZ NA NC NE NG NI NP NR NU NZ OM PA PE PF PG PH PK PM PN PR PS PY QA RE RS RW SA SB SC SG SH SJ SL SM SN SO SR SS ST SV SX SZ TA TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VN VU WF WS XK YE YT ZA ZM ZW".split(" ");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  if (!process.env.STRIPE_SECRET_KEY) {
    return res.status(500).json({
      error: "STRIPE_SECRET_KEY is not set in your Vercel environment variables yet."
    });
  }

  try {
    const { items, subscription, metadata, subtotalPence, affiliateRef, shippingRegion, express } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Your cart is empty." });
    }

    const line_items = items.map((item) => {
      const priceId = PRICE_MAP[item.id];
      if (!priceId) {
        throw new Error(
          `No Stripe Price ID is configured for "${item.id}". Add it as an environment variable in Vercel.`
        );
      }
      const quantity = Math.min(20, Math.max(1, parseInt(item.quantity, 10) || 1));
      return { price: priceId, quantity };
    });

    // Determine mode from actual item IDs, not the browser-sent flag.
    // Sub IDs all start with "sub"; one-time items can coexist in subscription
    // mode — Stripe adds them to the first invoice automatically.
    const hasRecurring = items.some(item => item.id.startsWith("sub"));
    const origin = getOrigin(req);
    const mode = hasRecurring ? "subscription" : "payment";

    const combinedMetadata = { ...(metadata || {}), ...(affiliateRef ? { affiliate_ref: affiliateRef } : {}) };

    // Express (Apple Pay button on the product page) uses embedded Elements: no hosted redirect URLs
    const sessionParams = {
      mode,
      line_items,
      ...(express
        ? { ui_mode: "elements", allow_promotion_codes: true, return_url: `${origin}/success?session_id={CHECKOUT_SESSION_ID}` }
        : {
            success_url: `${origin}/success?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${origin}/shop`,
            allow_promotion_codes: true,
          }),
      metadata: combinedMetadata,
      ...(hasRecurring ? {
        subscription_data: { metadata: combinedMetadata }
      } : {
        payment_intent_data: { metadata: combinedMetadata }
      })
    };

    // Subscription shipping — add as a recurring line item based on region
    if (subscription) {
      const is3m = items.some(item => item.id.endsWith("3m"));
      let shippingPriceId = null;
      let allowedCountries;

      if (shippingRegion === "europe") {
        allowedCountries = [
          "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU",
          "IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE",
          "NO","IS","LI","CH"
        ];
        if (subtotalPence < 7500) {
          shippingPriceId = is3m ? process.env.SHIPPING_RATE_SUB_EUROPE_3M : process.env.SHIPPING_RATE_SUB_EUROPE;
        }
      } else if (shippingRegion === "row") {
        allowedCountries = ROW_COUNTRIES;
        if (subtotalPence < 7500) {
          shippingPriceId = is3m ? process.env.SHIPPING_RATE_SUB_ROW_3M : process.env.SHIPPING_RATE_SUB_ROW;
        }
      } else {
        allowedCountries = UK_COUNTRIES;
        if (subtotalPence < 2000) {
          shippingPriceId = is3m ? process.env.SHIPPING_RATE_SUB_UK_3M : process.env.SHIPPING_RATE_SUB_UK;
        }
      }

      if (shippingPriceId) {
        sessionParams.line_items.push({ price: shippingPriceId, quantity: 1 });
      }
      sessionParams.shipping_address_collection = { allowed_countries: allowedCountries };
    }

    // Shipping only applies to one-time payments; subscriptions use billing address
    if (!subscription) {
      let shippingOptions;
      let allowedCountries;

      if (shippingRegion === "europe") {
        shippingOptions = subtotalPence >= 7500
          ? [{ shipping_rate: process.env.SHIPPING_RATE_EUROPE_FREE }]
          : [{ shipping_rate: process.env.SHIPPING_RATE_EUROPE }];
        allowedCountries = [
          "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU",
          "IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE",
          "NO","IS","LI","CH"
        ];
      } else if (shippingRegion === "row") {
        shippingOptions = subtotalPence >= 7500
          ? [{ shipping_rate: process.env.SHIPPING_RATE_ROW_FREE }]
          : [{ shipping_rate: process.env.SHIPPING_RATE_ROW }];
        allowedCountries = ROW_COUNTRIES;
      } else {
        // UK default
        if (subtotalPence >= 2000) {
          shippingOptions = [
            { shipping_rate: process.env.SHIPPING_RATE_FREE },
            { shipping_rate: process.env.SHIPPING_RATE_EXPRESS },
          ];
        } else {
          shippingOptions = [
            { shipping_rate: process.env.SHIPPING_RATE_STANDARD },
            { shipping_rate: process.env.SHIPPING_RATE_EXPRESS },
          ];
        }
        allowedCountries = UK_COUNTRIES;
      }

      sessionParams.shipping_options = shippingOptions;
      sessionParams.shipping_address_collection = { allowed_countries: allowedCountries };
    }

    // ui_mode "elements" needs a newer API version; only the express (Apple Pay) sessions use it
    const session = await stripe.checkout.sessions.create(
      sessionParams,
      express ? { apiVersion: "2026-03-25.dahlia" } : undefined
    );

    return res.status(200).json(express ? { client_secret: session.client_secret } : { url: session.url });
  } catch (err) {
    console.error("Checkout session error:", err.message);
    return res.status(500).json({ error: err.message || "Something went wrong creating checkout." });
  }
};

function getOrigin(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `${proto}://${host}`;
}
