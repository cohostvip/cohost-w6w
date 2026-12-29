import { endpoint, eventId, multi, out } from "../lib/endpoint.ts";

/** GET /events/{event}/tickets — the event's ticket types (a bare array, wrapped as `{ results }`). */
export default endpoint({
  key: "list-event-tickets",
  resource: "ticket",
  title: "List Event Tickets",
  description: "List the ticket types on a Cohost event.",
  endpoint: "GET /events/{event}/tickets",
  params: [
    eventId,
    multi("status", "Status", [
      "live",
      "hidden",
      ["sold-out", "Sold out"],
      "unavailable",
      "draft",
      "archived",
      "deleted",
      ["all", "Every status"],
    ], { hint: "Leave empty for live tickets only." }),
  ],
  list: "",
  output: [out.results("Tickets")],
});
