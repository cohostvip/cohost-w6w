import { endpoint, eventId, pages, text } from "../lib/endpoint.ts";
import { paginatedOutput } from "../lib/params.ts";

/**
 * GET /events/{event}/attendees — the event's attendees; all of them unless a page is asked for.
 *
 * Not a public endpoint: requires an authenticated token with access to the event. To filter by
 * status or text, or across events, use `search-attendees`.
 */
export default endpoint({
  key: "list-event-attendees",
  resource: "attendee",
  title: "List Event Attendees",
  description: "List attendees on a Cohost event, paginated. Requires authentication.",
  endpoint: "GET /events/{event}/attendees",
  params: [
    eventId,
    text("orderId", "Order", { collection: "orders", hint: "Order ID or URN. Only this order's attendees." }),
    ...pages,
  ],
  list: "results",
  output: paginatedOutput("Attendees"),
});
