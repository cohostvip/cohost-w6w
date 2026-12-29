import { endpoint, out } from "../lib/endpoint.ts";
import { PRICE_FORMULA_OUTPUT } from "../lib/price-formulas.ts";

/**
 * GET /company/price-formulas — your company's price formulas (Pricing → Formulas), by name, each
 * with how widely it is used. A formula is a markup percent, then a flat amount added, assigned to
 * tickets on channel listings; changing it reprices every ticket it is assigned to.
 */
export default endpoint({
  key: "list-price-formulas",
  resource: "price-formula",
  title: "List Price Formulas",
  description: "List your company's price formulas, with how many events, listings and tickets use each.",
  endpoint: "GET /company/price-formulas",
  list: "",
  output: [out.results("Price formulas", PRICE_FORMULA_OUTPUT)],
});
