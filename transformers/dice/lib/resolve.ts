import { diceOrderAttendees, diceOrderSource, diceOrderToCohost } from "./orders.ts";
import { generateUrn, validateConversionContext } from "../../../shared/urn.ts";
import type { ConversionContext } from "../../../shared/context.ts";
import type { CohostOrderPayload, DiceOrder } from "./types.ts";

type JsonObject = Record<string, unknown>;

/**
 * One converted order: its source URN and the body of Cohost's `POST /v1/orders`
 * (`{ order, source, attendees? }`), so a step can hand `data` to Upsert Order as is.
 */
export type Converted = { type: "order"; urn: string; data: CohostOrderPayload };

/** A page of orders: the DICE list's own pagination is passed through untouched. */
export type ConvertedPage = { orders: Converted[]; totalCount?: number; page?: JsonObject; pageInfo?: JsonObject };

export type DiceToCohostResult = Converted | ConvertedPage | DiceToCohostResult[];

export interface ConversionOptions {
  /**
   * Enrich orders for an insert: add the ticket holders (`attendees`: profile, barcode, status)
   * next to the order. Off by default.
   */
  enrich?: boolean;
  /**
   * Put this in front of each order's number (`DICE-` turns `61522805` into `DICE-61522805`).
   * Only `orderNumber` changes: the order's URN, `sourceId` and `source.externalId` keep DICE's
   * id, so Cohost still matches the order. Empty or absent leaves the number as is.
   */
  orderNumberPrefix?: string;
}

type Settings = { context: ConversionContext; currency: string; enrich: boolean; orderNumberPrefix: string };

const NOT_YET = "do not convert yet; this app converts orders.";

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fail(path: string, message: string): never {
  throw new TypeError(`${path}: ${message}`);
}

/**
 * What a DICE object is, by its fields, never by its id. Only an order converts; the others are
 * named so the error says what was passed.
 */
function identify(value: JsonObject): "order" | "ticket" | "event" | "ticketType" | undefined {
  if ("purchasedAt" in value || "fan" in value || "salesChannel" in value || (Array.isArray(value.tickets) && "event" in value)) {
    return "order";
  }
  if ("holder" in value || "ticketType" in value || ("code" in value && "fullPrice" in value)) return "ticket";
  if ("startDatetime" in value || "endDatetime" in value || "ticketTypes" in value || "state" in value) return "event";
  if ("priceTiers" in value || "faceValue" in value || "totalTicketAllocationQty" in value || "priceTierType" in value) {
    return "ticketType";
  }
  return undefined;
}

/** A DICE id as one URN path segment, encoded the way the Cohost app's Create URN encodes it. */
function segment(value: unknown, path: string): string {
  const id = typeof value === "number" && Number.isInteger(value) ? String(value) : value;
  if (typeof id !== "string" || !id.trim() || id !== id.trim() || id === "." || id === "..") {
    fail(path, "Expected a non-empty DICE id to generate a stable URN.");
  }
  return encodeURIComponent(id);
}

function convertOrder(value: JsonObject, settings: Settings, path: string): Converted {
  const { context } = settings;
  const orderPath = `/orders/${segment(value.id, `${path}.id`)}`;
  if (value.tickets != null) {
    if (!Array.isArray(value.tickets)) fail(`${path}.tickets`, "Expected an array.");
    value.tickets.forEach((ticket, index) => {
      if (!isObject(ticket)) fail(`${path}.tickets[${index}]`, "Expected a DICE ticket.");
    });
  }
  if (value.returns != null && !Array.isArray(value.returns)) fail(`${path}.returns`, "Expected an array.");

  const dice = value as DiceOrder;
  const order = diceOrderToCohost(dice, settings.currency);
  if (settings.orderNumberPrefix) order.orderNumber = `${settings.orderNumberPrefix}${order.orderNumber}`;
  order.urn = generateUrn(orderPath, context);

  const eventId = isObject(value.event) ? value.event.id : undefined;
  if (eventId != null) {
    // The event's URN and each ticket type's URN under it are the URNs DICE events are mapped by,
    // so Cohost resolves them to the mapped event and its tickets. `contextId` carries the same
    // event URN for `POST /v1/orders`.
    const eventPath = `/events/${segment(eventId, `${path}.event.id`)}`;
    order.event_urn = generateUrn(eventPath, context);
    order.contextId = order.event_urn;
    order.items = order.items.map((item, index) => item.offeringId === "unknown" ? item : {
      ...item,
      offeringId: generateUrn(`${eventPath}/ticket_types/${segment(item.offeringId, `${path}.tickets[${index}].ticketType.id`)}`, context),
    });
  }

  const data: CohostOrderPayload = { order, source: diceOrderSource(dice, order.urn) };
  if (settings.enrich) {
    // A sold ticket is its own DICE resource (`viewer.tickets`), apart from the event's ticket types.
    data.attendees = diceOrderAttendees(dice, (ticketId) => generateUrn(`/tickets/${segment(ticketId, `${path}.tickets.id`)}`, context));
  }
  return { type: "order", urn: order.urn, data };
}

function resolveOrder(value: unknown, settings: Settings, path: string): Converted {
  if (!isObject(value)) fail(path, "Expected a DICE order.");
  const kind = identify(value);
  switch (kind) {
    case "order":
      return convertOrder(value, settings, path);
    case "ticket":
      return fail(path, "A DICE ticket converts as part of its order; pass the order.");
    case "event":
      return fail(path, `DICE events ${NOT_YET}`);
    case "ticketType":
      return fail(path, `DICE ticket types ${NOT_YET}`);
    default:
      return fail(path, "Unrecognized DICE object; expected an order, an array of orders, or a list of orders.");
  }
}

/** The pagination a DICE list carries, copied as is. */
function pagination(value: JsonObject, path: string): Omit<ConvertedPage, "orders"> {
  const out: Omit<ConvertedPage, "orders"> = {};
  if (typeof value.totalCount === "number") out.totalCount = value.totalCount;
  for (const key of ["page", "pageInfo"] as const) {
    if (value[key] == null) continue;
    if (!isObject(value[key])) fail(`${path}.${key}`, "Expected an object.");
    out[key] = structuredClone(value[key]);
  }
  return out;
}

function resolve(value: unknown, settings: Settings, path: string): DiceToCohostResult {
  if (Array.isArray(value)) return value.map((item, index) => resolve(item, settings, `${path}[${index}]`));
  if (!isObject(value)) fail(path, "Expected a DICE order, an array of orders, or a list of orders.");
  if (identify(value)) return resolveOrder(value, settings, path);

  // The DICE app's List orders output: `{ rows, page, pageInfo }`.
  if (Array.isArray(value.rows)) {
    const rows = value.rows;
    return { orders: rows.map((row, index) => resolveOrder(row, settings, `${path}.rows[${index}]`)), ...pagination(value, path) };
  }
  // A raw GraphQL connection: `{ edges: [{ node }], pageInfo }`.
  if (Array.isArray(value.edges)) {
    const edges = value.edges;
    return {
      orders: edges.map((edge, index) => resolveOrder(isObject(edge) ? edge.node : edge, settings, `${path}.edges[${index}].node`)),
      ...pagination(value, path),
    };
  }
  return fail(path, "Unrecognized DICE object; expected an order, an array of orders, or a list of orders.");
}

/**
 * Convert a DICE order, an array of them, the DICE app's List orders output, or a raw GraphQL
 * orders connection. Every order comes back as `{ type: "order", urn, data }`, where `data` is
 * the body of Cohost's `POST /v1/orders`: `{ order, source, attendees? }`.
 */
export function diceToCohost(
  object: unknown,
  context: ConversionContext,
  fallbackCurrency = "USD",
  options: ConversionOptions = {},
): DiceToCohostResult {
  validateConversionContext(context);
  const orderNumberPrefix = typeof options.orderNumberPrefix === "string" ? options.orderNumberPrefix : "";
  return resolve(object, { context, currency: fallbackCurrency, enrich: options.enrich === true, orderNumberPrefix }, "data");
}
