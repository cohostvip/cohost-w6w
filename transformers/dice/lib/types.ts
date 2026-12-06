/**
 * Partial shapes for both sides of the DICE → Cohost mapping.
 *
 * DICE: the partner Ticket Holders API (GraphQL), as the DICE app (`io.w6w.dice`) reads it —
 * its `orders-list` rows, or a raw `orders { edges { node } }` connection. Every money field is
 * an integer in minor units (cents) of the event's currency. Ids are opaque Relay global ids
 * (`T3JkZXI6NjE1MjI4MDU=` is base64 for `Order:61522805`), except ticket types (`1459653`).
 *
 * Cohost: the body of `POST /v1/orders` (`{ order, source, attendees? }`), the same contract
 * the Eventbrite transformer produces, so the Cohost app's Upsert Order takes either.
 */

/** A DICE fan: the order's buyer, or a ticket's holder. */
export interface DiceFan {
  id?: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  /** The fan agreed to hear from the event's partners (the organizer's marketing). */
  optInPartners?: boolean | null;
}

/**
 * One fee line: what the promoter and DICE each charged for a category. A category's
 * `promoter` parts add up to the order's `commission`, its `dice` parts to `diceCommission`.
 */
export interface DiceFee {
  category?: string | null;
  promoter?: number | null;
  dice?: number | null;
}

export interface DiceTicketType {
  id?: string | null;
  name?: string | null;
}

/** One sold ticket: an admission inside an order. */
export interface DiceTicket {
  id?: string;
  /** The ticket's QR code (its barcode). */
  code?: string | null;
  /** Face value, before commissions. */
  fullPrice?: number | null;
  /** The promoter's commission (fees that go to the organizer). */
  commission?: number | null;
  /** DICE's own commission. */
  diceCommission?: number | null;
  /** What the fan paid for the ticket: face value plus commissions. */
  total?: number | null;
  fees?: DiceFee[] | null;
  ticketType?: DiceTicketType | null;
  holder?: DiceFan | null;
  claimedAt?: string | null;
}

export interface DiceEventRef {
  id?: string | null;
  name?: string | null;
  currency?: string | null;
}

/** A ticket handed back: its order is refunded for that ticket. */
export interface DiceReturn {
  id?: string;
  ticketId?: string | null;
  ticket?: { id?: string | null } | null;
  returnedAt?: string | null;
  reason?: string | null;
}

export interface DiceOrder {
  id?: string;
  purchasedAt?: string | null;
  quantity?: number | null;
  /** How the order was sold: `INTERNET`, `FREE`, `BOX_OFFICE`, … */
  salesChannel?: string | null;
  fullPrice?: number | null;
  commission?: number | null;
  diceCommission?: number | null;
  total?: number | null;
  fees?: DiceFee[] | null;
  event?: DiceEventRef | null;
  fan?: DiceFan | null;
  tickets?: DiceTicket[] | null;
  returns?: DiceReturn[] | null;
  promoCode?: string | null;
  promoName?: string | null;
  promoDiscount?: number | null;
  promoType?: string | null;
  [k: string]: unknown;
}

// ---------------------------------------------------------------------------
// Cohost side: the body of POST /v1/orders
// ---------------------------------------------------------------------------

export interface CohostCustomer {
  name: string;
  /** Cohost's own name fields (`first` / `last`); `firstName` / `lastName` are kept for older readers. */
  first?: string;
  last?: string;
  firstName?: string;
  lastName?: string;
  email?: string | null;
  phone?: string | null;
  uid?: string | null;
}

export interface CohostOrderItem {
  /** The DICE ticket id: stable, so a re-sync updates the same item. */
  id?: string;
  /** The ticket type's source URN, which Cohost resolves to the mapped Cohost ticket. */
  offeringId: string;
  offeringType?: "admission";
  /** The ticket type's name. */
  name?: string;
  quantity: number;
  /** Per-unit `cost`/`fee`/`tax`/`delivery`/`discount`; line totals `subtotal`/`gross`/`preDiscount`/`total`. */
  costs: {
    cost: string;
    fee: string;
    tax: string;
    gross: string;
    delivery?: string;
    discount?: string;
    subtotal?: string;
    preDiscount?: string;
    total?: string;
  };
  /**
   * The ticket's DICE QR code, when it has one. `barcode` is where Cohost reads an item's barcode.
   * The one-slot `attendees` carries the same code, so each ticket keeps its own when Cohost
   * merges free items of one ticket type into a single item (the merge keeps only the first item's
   * `barcode`, but concatenates the `attendees` slots).
   */
  meta?: { barcode: string; attendees: [{ barcodes: string[] }] };
}

export interface CohostOrderCosts {
  subtotal: string;
  fee: string;
  tax: string;
  discount: string;
  delivery: string;
  gross: string;
  preDiscount: string;
  total: string;
}

export type CohostOrderStatus = "placed" | "voided" | "refunded";

/** A coupon as Cohost stores it on an order: verbatim, nothing derived from it. */
export interface CohostOrderCoupon {
  code: string;
}

export interface CohostOrder {
  urn?: string;
  /** The URN of the event it belongs to (from DICE's `event.id`). */
  event_urn?: string;
  /** The order's event for `POST /v1/orders`: the same event URN, resolved through its mapping. */
  contextId?: string;
  orderNumber?: string;
  status: CohostOrderStatus;
  currency: string;
  customer: CohostCustomer;
  items: CohostOrderItem[];
  costs: CohostOrderCosts;
  coupons?: CohostOrderCoupon[];
  agreements?: { emailOptIn?: boolean };
  /** When DICE took the order (ISO-8601); Cohost keeps it as the order's creation time. */
  created?: string;
  source?: string;
  sourceId?: string;
  [k: string]: unknown;
}

/**
 * The `source` block of `POST /v1/orders` (Cohost's `orderSourceInputSchema`): DICE is the
 * system of record. `account` is left out (a DICE order does not name its partner account),
 * so Cohost keys the order by the connection the URN names.
 */
export interface CohostOrderSource {
  system: "dice";
  /** DICE's order id, raw (its Relay id), no prefix. */
  externalId: string;
  eventId?: string | null;
  /** The order's source URN (the same as `order.urn`). */
  urn?: string | null;
  /** DICE orders carry no last-modified time. */
  changedAt?: string | null;
  /** DICE orders carry no status of their own. */
  status?: string | null;
  /** The raw DICE order, stored for support. */
  payload?: unknown;
}

/** One ticket holder, as `POST /v1/orders` takes it in its top-level `attendees`. */
export interface CohostOrderAttendee {
  /** The order item the attendee belongs to (the DICE ticket id). */
  orderItemId: string;
  /** Position within the item's quantity. */
  index: number;
  /** The ticket's source URN. */
  urn?: string;
  /** The ticket holder; `null` when DICE has no holder details (Cohost then uses the buyer). */
  profile: {
    name: string;
    displayName?: string;
    first?: string;
    last?: string;
    email?: string | null;
    phone?: string | null;
  } | null;
  barcodes: string[];
  checkedIn: boolean;
  status: "attending" | "checkedIn" | "cancelled" | "refunded" | "unknown";
}

/**
 * A converted order: the body of `POST /v1/orders` (`{ order, source, attendees? }`), so a
 * step can submit `data` as is. `attendees` is present only when the conversion is enriched.
 */
export interface CohostOrderPayload {
  order: CohostOrder;
  source: CohostOrderSource;
  attendees?: CohostOrderAttendee[];
}
