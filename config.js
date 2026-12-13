/* QuarterFuel — license / checkout configuration.
 *
 * Fill these three values in after you create the Gumroad product, then redeploy.
 * Nothing here is secret: Gumroad product IDs are public (they appear in the
 * checkout URL), and the license check is done from the buyer's browser.
 */
window.QF_CONFIG = {
  brand: "QuarterFuel",

  gumroad: {
    // Product ID from Gumroad → Product → Content → "License key" block.
    // Products created after 2023-01-09 must use this ID (not the permalink).
    productId: "_CG6hOcheP5UP0eOmwcLjQ==",

    // Public product links, one per version (option = Gumroad version id).
    // Cheapest version first — Gumroad preselects the first one on the product page.
    quarterUrl: "https://labcraftdigital.gumroad.com/l/quarterfuel-pro?option=pqlLSikbgFB7G7nmjChz-Q%3D%3D",
    annualUrl: "https://labcraftdigital.gumroad.com/l/quarterfuel-pro?option=s0DYFgxY2j4AwPjKDa7scA%3D%3D",
    lifetimeUrl: "https://labcraftdigital.gumroad.com/l/quarterfuel-pro?option=E9mJ7csz_udT8AtVtg9jng%3D%3D",

    // Gumroad's license verification endpoint. Leave as-is.
    verifyUrl: "https://api.gumroad.com/v2/licenses/verify"
  },

  prices: {
    quarter: { label: "$9", note: "one quarter" },
    annual: { label: "$19", note: "per year" },
    lifetime: { label: "$29", note: "one payment" }
  },

  // Optional: support / refund contact shown in the purchase modal.
  supportUrl: "",

  // How long a verified license is trusted before re-checking with Gumroad (days).
  reverifyDays: 30,
  // Extra offline grace after a failed re-check (days).
  offlineGraceDays: 45,
  // A "quarter" pass covers the quarter it was bought in plus a grace month (days).
  quarterDays: 120,

  version: "1.0.3"
};
