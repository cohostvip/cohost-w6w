import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { instantOf } from "../lib/forms.ts";
import {
  paginatedOutput,
  paginationParams,
  paginationQuery,
  type PaginationInput,
} from "../lib/params.ts";
import { resourceId } from "../lib/resource-id.ts";

interface Input extends PaginationInput {
  status?: string;
  event?: string;
  totalMin?: number;
  totalMax?: number;
  startDate?: string;
  endDate?: string;
  orderBy?: string;
  order?: string;
}

/** `evt_a,evt_b` from a comma-separated list of event ids, json_ids or URNs; `undefined` when blank. */
const contextIdOf = (events: string | undefined): string | undefined =>
  events
    ?.split(",")
    .map((event) => event.trim())
    .filter(Boolean)
    .map((event) => (event.startsWith("evt_") ? event : `evt_${resourceId(event, "events")}`))
    .join(",") || undefined;

/** An amount param; a value that is not a number is refused here, not sent and ignored. */
const amountOf = (label: string, value: unknown): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const amount = Number(value);
  if (!Number.isFinite(amount)) throw new Error(`${label}: not a number: ${JSON.stringify(value)}`);
  return amount;
};

/** GET /orders — paginated order list, filtered by status, event, total and when the order was created. */
const listOrders: ActionDefinition<Input> = {
  key: "list-orders",
  type: "read",
  resource: "order",
  title: "List Orders",
  description: "List Cohost orders, paginated. Filter by event, order total, status and date.",
  params: [
    {
      key: "status",
      label: "Status",
      type: "select",
      options: [
        { value: "placed", label: "Placed" },
        { value: "voided", label: "Voided" },
        { value: "refunded", label: "Refunded" },
      ],
    },
    {
      key: "event",
      label: "Event (ID or URN)",
      type: "string",
      hint: "Only orders of this event. Separate several with commas.",
    },
    {
      key: "totalMin",
      label: "Total from",
      type: "number",
      hint: "Only orders of at least this amount, e.g. 500 for $500.00.",
    },
    { key: "totalMax", label: "Total up to", type: "number", hint: "Only orders of at most this amount." },
    { key: "startDate", label: "Start Date", type: "datetime", hint: "Only orders created at or after this time." },
    { key: "endDate", label: "End Date", type: "datetime", hint: "Only orders created before this time." },
    {
      key: "orderBy",
      label: "Sort by",
      type: "select",
      hint: "Newest first when blank.",
      options: [
        { value: "created", label: "Date created" },
        { value: "total", label: "Order total" },
        { value: "orderNumber", label: "Order number" },
      ],
    },
    {
      key: "order",
      label: "Sort direction",
      type: "select",
      options: [
        { value: "desc", label: "Highest or newest first" },
        { value: "asc", label: "Lowest or oldest first" },
      ],
    },
    ...paginationParams,
  ],
  output: paginatedOutput("Orders"),

  async execute(input, ctx) {
    ctx.log("info", "listing orders", { status: input.status, event: input.event });
    const client = new CohostClient(ctx);
    return client.request("/orders", {
      query: {
        status: input.status,
        contextId: contextIdOf(input.event),
        totalMin: amountOf("Total from", input.totalMin),
        totalMax: amountOf("Total up to", input.totalMax),
        createdFrom: instantOf("Start Date", input.startDate),
        createdTo: instantOf("End Date", input.endDate),
        orderBy: input.orderBy,
        order: input.order,
        ...paginationQuery(input),
      },
    });
  },
};

export default listOrders;
