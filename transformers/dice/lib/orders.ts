/**
 * DICE Order → Cohost Order.
 *
 * DICE reports money in cents of the event's currency, per order and per ticket:
 *   - `fullPrice`: face value, before commissions.
 *   - `commission` (the promoter's) + `diceCommission` (DICE's): every fee on top of face value.
 *     `fees[]` breaks both down by category; a `SALES_TAX` line is tax, not a fee.
 *   - `total`: what the fan paid, `fullPrice + commission + diceCommission` on real orders.
 *
 * Cohost's `gross = cost + fee - discount` (tax excluded) and `total = gross + tax`. DICE's own
 * `total` is the truth: when it is lower than face value plus commissions (a promo), the gap is
 * the discount; when higher, the excess is fee. So Cohost's total always equals DICE's.
 *
 * Line items: one Cohost item per DICE ticket (keyed by the ticket id, quantity 1), offered as
 * its ticket type, with the ticket's QR code as its barcode. The resolver turns the ticket type id
 * into its source URN.
 */
import { cents, cohostAmount } from "./currency.ts";
import { relayInnerId } from "./relay.ts";
import type {
  CohostCustomer,
  CohostOrder,
  CohostOrderAttendee,
  CohostOrderCosts,
  CohostOrderItem,
  CohostOrderSource,
  DiceFan,
  DiceFee,
  DiceOrder,
  DiceTicket,
} from "./types.ts";

const SOURCE = "dice";

/** The amounts behind one order or ticket, in cents. */
interface Breakdown {
  cost: number;
  fee: number;
  tax: number;
  discount: number;
}

type Priced = Pick<DiceTicket, "fullPrice" | "commission" | "diceCommission" | "total" | "fees">;

const isSalesTax = (fee: DiceFee) => (fee.category ?? "").toUpperCase() === "SALES_TAX";

function breakdown(priced: Priced, fees: DiceFee[]): Breakdown {
  const cost = cents(priced.fullPrice);
  const commissions = cents(priced.commission) + cents(priced.diceCommission);
  const tax = Math.min(
    commissions,
    fees.filter(isSalesTax).reduce((sum, fee) => sum + cents(fee.promoter) + cents(fee.dice), 0),
  );
  const charged = typeof priced.total === "number" && Number.isFinite(priced.total) ? Math.round(priced.total) : cost + commissions;
  const gap = charged - (cost + commissions);
  return { cost, fee: commissions - tax + Math.max(0, gap), tax, discount: Math.max(0, -gap) };
}

/** Cohost's line costs for one unit of a breakdown: per-unit components plus the line totals. */
function lineCosts(b: Breakdown, currency: string): CohostOrderItem["costs"] {
  const amount = (minor: number) => cohostAmount(currency, minor);
  return {
    cost: amount(b.cost),
    fee: amount(b.fee),
    tax: amount(b.tax),
    delivery: amount(0),
    discount: amount(b.discount),
    subtotal: amount(b.cost),
    gross: amount(b.cost + b.fee - b.discount),
    preDiscount: amount(b.cost + b.fee),
    total: amount(b.cost + b.fee - b.discount + b.tax),
  };
}

function orderCosts(b: Breakdown, currency: string): CohostOrderCosts {
  const amount = (minor: number) => cohostAmount(currency, minor);
  return {
    subtotal: amount(b.cost),
    fee: amount(b.fee),
    tax: amount(b.tax),
    discount: amount(b.discount),
    delivery: amount(0),
    gross: amount(b.cost + b.fee - b.discount),
    preDiscount: amount(b.cost + b.fee),
    total: amount(b.cost + b.fee - b.discount + b.tax),
  };
}

const trimmed = (value: string | null | undefined) => value?.trim() || undefined;

function customer(fan: DiceFan | null | undefined): CohostCustomer {
  const first = trimmed(fan?.firstName);
  const last = trimmed(fan?.lastName);
  const email = trimmed(fan?.email) ?? null;
  return {
    name: [first, last].filter(Boolean).join(" ") || email || "Guest",
    ...(first ? { first, firstName: first } : {}),
    ...(last ? { last, lastName: last } : {}),
    email,
    phone: trimmed(fan?.phoneNumber) ?? null,
    uid: null,
  };
}

/** The ids of the order's tickets that were handed back. */
export function returnedTicketIds(dice: DiceOrder): Set<string> {
  const ids = (dice.returns ?? []).map((r) => r?.ticketId ?? r?.ticket?.id);
  return new Set(ids.filter((id): id is string => typeof id === "string" && id !== ""));
}

/**
 * The Cohost order, before the resolver stamps its URNs: items still carry the bare DICE ticket
 * type id as `offeringId` (`"unknown"` when a ticket has none).
 */
export function diceOrderToCohost(dice: DiceOrder, fallbackCurrency = "USD"): CohostOrder {
  const currency = (trimmed(dice.event?.currency) ?? fallbackCurrency).toUpperCase();
  const tickets = dice.tickets ?? [];
  const orderFees = dice.fees ?? tickets.flatMap((ticket) => ticket.fees ?? []);
  const returned = returnedTicketIds(dice);
  const id = String(dice.id);

  const items: CohostOrderItem[] = tickets.map((ticket) => {
    const typeId = ticket.ticketType?.id;
    const name = trimmed(ticket.ticketType?.name);
    const code = trimmed(ticket.code);
    return {
      ...(ticket.id ? { id: ticket.id } : {}),
      offeringId: typeId != null && String(typeId) !== "" ? String(typeId) : "unknown",
      offeringType: "admission",
      ...(name ? { name } : {}),
      quantity: 1,
      costs: lineCosts(breakdown(ticket, ticket.fees ?? []), currency),
      // DICE's QR code is the ticket's barcode, with or without Enrich (see CohostOrderItem.meta).
      ...(code ? { meta: { barcode: code, attendees: [{ barcodes: [code] }] as [{ barcodes: string[] }] } } : {}),
    };
  });

  const allReturned = tickets.length > 0 && tickets.every((ticket) => ticket.id && returned.has(ticket.id));
  const promoCode = trimmed(dice.promoCode);
  const optIn = dice.fan?.optInPartners;

  return {
    orderNumber: relayInnerId(id, "Order") ?? id,
    status: allReturned ? "refunded" : "placed",
    currency,
    customer: customer(dice.fan),
    items,
    costs: orderCosts(breakdown(dice, orderFees), currency),
    ...(promoCode ? { coupons: [{ code: promoCode }] } : {}),
    ...(typeof optIn === "boolean" ? { agreements: { emailOptIn: optIn } } : {}),
    ...(trimmed(dice.purchasedAt) ? { created: trimmed(dice.purchasedAt) } : {}),
    source: SOURCE,
    sourceId: id,
  };
}

/**
 * The `source` block for `POST /v1/orders`: DICE is the system of record, keyed by its raw
 * order id. DICE orders have no status or last-modified time of their own. The raw order rides
 * along as `payload` for support.
 */
export function diceOrderSource(dice: DiceOrder, urn?: string): CohostOrderSource {
  return {
    system: "dice",
    externalId: String(dice.id),
    eventId: trimmed(dice.event?.id) ?? null,
    ...(urn ? { urn } : {}),
    changedAt: null,
    status: null,
    payload: structuredClone(dice),
  };
}

function holderProfile(holder: DiceFan | null | undefined): CohostOrderAttendee["profile"] {
  const first = trimmed(holder?.firstName);
  const last = trimmed(holder?.lastName);
  const email = trimmed(holder?.email);
  if (!first && !last && !email) return null;
  const name = [first, last].filter(Boolean).join(" ") || email || "";
  return {
    name,
    displayName: name,
    ...(first ? { first } : {}),
    ...(last ? { last } : {}),
    email: email ?? null,
    phone: trimmed(holder?.phoneNumber) ?? null,
  };
}

/**
 * The ticket holders behind the order's items (enrichment for an insert): one per DICE ticket,
 * bound to its item by the ticket id, with the holder, the ticket's QR code as its barcode, and
 * `refunded` once the ticket was handed back. DICE does no check-in, so none is checked in.
 * Tickets without an id have no item to bind to and are skipped.
 */
export function diceOrderAttendees(dice: DiceOrder, urnFor?: (ticketId: string) => string): CohostOrderAttendee[] {
  const returned = returnedTicketIds(dice);
  return (dice.tickets ?? [])
    .filter((ticket): ticket is DiceTicket & { id: string } => typeof ticket.id === "string" && ticket.id !== "")
    .map((ticket) => {
      const code = trimmed(ticket.code);
      return {
        orderItemId: ticket.id,
        index: 0,
        ...(urnFor ? { urn: urnFor(ticket.id) } : {}),
        profile: holderProfile(ticket.holder),
        barcodes: code ? [code] : [],
        checkedIn: false,
        status: returned.has(ticket.id) ? "refunded" : "attending",
      };
    });
}
