import { dateRange, direction, endpoint, multi, pages, select, text } from "../lib/endpoint.ts";
import { paginatedOutput } from "../lib/params.ts";

const [startDate, endDate] = dateRange("startDate", "endDate");

/** GET /orders — paginated order list. The dates bound when the order was created. */
export default endpoint({
  key: "list-orders",
  resource: "order",
  title: "List Orders",
  description: "List Cohost orders, newest first, filtered by status, date, event, ticket or total.",
  endpoint: "GET /orders",
  params: [
    multi("status", "Status", ["placed", "voided", "refunded"], { hint: "Leave empty for every status." }),
    text("search", "Search", { hint: "Order number, or the buyer's name, email or phone." }),
    { ...startDate, as: "createdFrom", label: "Ordered After", hint: "When the order was placed, not the event's date. UTC unless it names a zone." },
    { ...endDate, as: "createdTo", label: "Ordered Before", hint: "Orders placed before this time." },
    text("event", "Event", {
      as: "contextId",
      format: "eventContext",
      row: "event",
      hint: "Several: type them with commas.",
    }),
    text("ticket", "Ticket", {
      as: "offeringId",
      format: "csv",
      collection: "tickets",
      row: "event",
      hint: "Orders holding this ticket.",
    }),
    ...pages,
    text("totalMin", "Minimum Total", { advanced: true, row: "total", format: "amount", hint: "500 is $500.00. USD,50000 is the same in cents, and only USD orders." }),
    text("totalMax", "Maximum Total", { advanced: true, row: "total", format: "amount", hint: "Inclusive. Written the same way." }),
    select("orderBy", "Order By", [["created", "Created"], ["total", "Total"], ["orderNumber", "Order number"]], {
      advanced: true,
      row: "sort",
    }),
    direction("sort"),
    select("linked", "Linked Orders", [["include", "Include"], ["exclude", "Exclude"], ["only", "Only linked orders"]], {
      advanced: true,
      hint: "Orders created from another order, such as a ticket transfer.",
    }),
  ],
  list: "results",
  output: paginatedOutput("Orders"),
});
