import { endpoint, out, text } from "../lib/endpoint.ts";

/**
 * GET /coupons — coupons for the authenticated company (a bare array, wrapped as `{ results }`).
 * Reads are list-only: there is no `GET /coupons/{id}`.
 */
export default endpoint({
  key: "list-coupons",
  resource: "coupon",
  title: "List Coupons",
  description: "List Cohost coupons for the authenticated company.",
  endpoint: "GET /coupons",
  params: [
    text("eventId", "Event", { collection: "events", hint: "Only coupons for this event." }),
  ],
  list: "",
  output: [out.results("Coupons")],
});
