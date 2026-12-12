/* QuarterFuel — license / checkout configuration.
 *
 * Fill these three values in after you create the Gumroad product, then redeploy.
 * Nothing here is secret: Gumroad product IDs are public (they appear in the
 * checkout URL), and the license check is done from the buyer's browser.
 */
window.QF_CONFIG = {
  brand: "QuarterFuel",

  gumroad: {
    // Product ID from Gumroad → Product → Share (or the URL of the product's API).
    // Example: "qfpro" for https://gumroad.com/l/qfpro  (the ID is the part after /l/)
    productId: "",

    // Public checkout links, one per plan.
    annualUrl: "",     // e.g. "https://yourname.gumroad.com/l/qf-pro"
    lifetimeUrl: "",   // e.g. "https://yourname.gumroad.com/l/qf-pro-lifetime"

    // Gumroad's license verification endpoint. Leave as-is.
    verifyUrl: "https://api.gumroad.com/v2/licenses/verify"
  },

  prices: {
    annual: { label: "$39", note: "per year" },
    lifetime: { label: "$49", note: "one payment" }
  },

  // Optional: support / refund contact shown in the purchase modal.
  supportUrl: "",

  // How long a verified license is trusted before re-checking with Gumroad (days).
  reverifyDays: 30,
  // Extra offline grace after a failed re-check (days).
  offlineGraceDays: 45,

  version: "1.0.0"
};
