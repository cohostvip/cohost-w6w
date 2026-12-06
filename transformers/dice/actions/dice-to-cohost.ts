import type { ActionDefinition } from "@w6w/types";
import { collapsibleSection, companyIdParam } from "../lib/params.ts";
import { diceToCohost } from "../lib/resolve.ts";
import type { DiceToCohostResult } from "../lib/resolve.ts";

interface Input {
  data: unknown;
  companyId: string;
  connectionId: string;
  currency?: string;
  enrich?: boolean;
  /** Advanced settings: put in front of each converted order's number. */
  orderNumberPrefix?: string;
}

const diceToCohostAction: ActionDefinition<Input, DiceToCohostResult> = {
  key: "dice-to-cohost",
  type: "perform",
  resource: "transform",
  title: "DICE → Cohost",
  description:
    "Convert DICE orders — one, an array, or the DICE app's List orders output — into the body of Cohost's Upsert Order: { order, source, attendees? }. Each ticket becomes an order item of its ticket type.",
  idempotent: true,
  requiresAuth: false,
  params: [
    { key: "data", label: "DICE Data (JSON)", type: "json", required: true, hint: "A DICE order, an array of orders, or the DICE app's List orders output ({ rows, page })." },
    companyIdParam("The Cohost company the converted orders belong to. Part of each source URN. Defaults to this account."),
    { key: "connectionId", label: "Connection ID", type: "string", required: true, hint: "The DICE connection, e.g. conn_… Part of each source URN, so it must be the connection the events were mapped through." },
    { key: "currency", label: "Fallback Currency", type: "string", hint: "Used when an order's event has no currency. Defaults to USD." },
    { key: "enrich", label: "Enrich for insert", type: "boolean", default: false, hint: "Also return the ticket holders as data.attendees (name, email, phone, refunded when returned), so each attendee is the ticket's holder rather than the buyer. DICE's QR code is each ticket's barcode either way." },
    collapsibleSection("advanced", "Advanced settings", [
      {
        key: "orderNumberPrefix",
        label: "Order Number Prefix",
        type: "string",
        placeholder: "DICE-",
        hint: "Put in front of each converted order's number: DICE- turns 61522805 into DICE-61522805. Only the order number changes; the order's URN and source id keep DICE's id, so Cohost still matches the same order. Leave empty to keep DICE's number as is.",
      },
    ]),
  ],
  output: [
    { key: "type", type: "string", label: "Type (order)" },
    { key: "urn", type: "string", label: "Order URN" },
    { key: "data", type: "object", label: "Upsert Order data ({ order, source, attendees? })" },
    { key: "orders", type: "array", label: "Converted orders (from a list)" },
    { key: "page", type: "object", label: "Page (from a list: hasMore, nextCursor)" },
    { key: "pageInfo", type: "object", label: "DICE pagination (from a list)" },
  ],

  execute(input) {
    return diceToCohost(input.data, { companyId: input.companyId, connectionId: input.connectionId }, input.currency || "USD", {
      enrich: input.enrich === true,
      orderNumberPrefix: input.orderNumberPrefix,
    });
  },
};

export default diceToCohostAction;
