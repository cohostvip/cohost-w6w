import { describe, expect, test } from "vitest";
import { diceToCohost } from "../lib/resolve.ts";
import type { Converted } from "../lib/resolve.ts";
import { relayInnerId } from "../lib/relay.ts";
import { URN, context, freeRsvp, paidPair, taxedPromo } from "./fixtures.ts";
import type { DiceOrder } from "../lib/types.ts";

const convert = (order: unknown, options = {}) => diceToCohost(order, context, "USD", options) as Converted;

describe("a DICE order", () => {
  test("converts to the body of Cohost's Upsert Order, keyed by its DICE id", () => {
    const { type, urn, data } = convert(freeRsvp());

    expect(type).toBe("order");
    expect(urn).toBe(`${URN}/orders/T3JkZXI6NjE1MjI4MDU%3D`);
    expect(data.order).toMatchObject({
      urn,
      event_urn: `${URN}/events/RXZlbnQ6NjY5MTk0`,
      contextId: `${URN}/events/RXZlbnQ6NjY5MTk0`,
      orderNumber: "61522805",
      status: "placed",
      currency: "USD",
      created: "2026-12-05T23:58:37Z",
      source: "dice",
      sourceId: "T3JkZXI6NjE1MjI4MDU=",
      customer: {
        name: "Alex Rivera",
        first: "Alex",
        last: "Rivera",
        firstName: "Alex",
        lastName: "Rivera",
        email: "fan@example.test",
        phone: "+15550100001",
        uid: null,
      },
      agreements: { emailOptIn: false },
    });
    expect(data.order).not.toHaveProperty("coupons");
    expect(data.source).toEqual({
      system: "dice",
      externalId: "T3JkZXI6NjE1MjI4MDU=",
      eventId: "RXZlbnQ6NjY5MTk0",
      urn,
      changedAt: null,
      status: null,
      payload: freeRsvp(),
    });
    expect(data).not.toHaveProperty("attendees");
  });

  test("has one item per ticket, offered as its ticket type under the event (the URN event mapping uses)", () => {
    const { data } = convert(paidPair());

    expect(data.order.items).toEqual([
      {
        id: "VGlja2V0OjMwOTM2OTUwNg==",
        offeringId: `${URN}/events/RXZlbnQ6NTA2Njky/ticket_types/1056461`,
        offeringType: "admission",
        name: "General Admission",
        quantity: 1,
        costs: {
          cost: "USD,1000",
          fee: "USD,133",
          tax: "USD,0",
          delivery: "USD,0",
          discount: "USD,0",
          subtotal: "USD,1000",
          gross: "USD,1133",
          preDiscount: "USD,1133",
          total: "USD,1133",
        },
        meta: { barcode: "R0000000000000b1", attendees: [{ barcodes: ["R0000000000000b1"] }] },
      },
      expect.objectContaining({
        id: "VGlja2V0OjMwOTM2OTUwNw==",
        offeringId: `${URN}/events/RXZlbnQ6NTA2Njky/ticket_types/1097162`,
        name: "Early Entry",
        quantity: 1,
      }),
    ]);
  });

  test("costs: face value, both commissions as the fee, and DICE's total", () => {
    const { data } = convert(paidPair());

    expect(data.order.costs).toEqual({
      subtotal: "USD,2000",
      fee: "USD,266",
      tax: "USD,0",
      discount: "USD,0",
      delivery: "USD,0",
      gross: "USD,2266",
      preDiscount: "USD,2266",
      total: "USD,2266",
    });
    expect(data.order.agreements).toEqual({ emailOptIn: true });
  });

  test("a free order costs nothing", () => {
    const { data } = convert(freeRsvp());

    expect(new Set(Object.values(data.order.costs))).toEqual(new Set(["USD,0"]));
    expect(new Set(Object.values(data.order.items[0].costs))).toEqual(new Set(["USD,0"]));
  });

  test("sales tax fee lines are the tax, the shortfall against DICE's total is the discount, and the promo code is a coupon", () => {
    const { data } = convert(taxedPromo());

    // 2500 face + 400 promoter + 150 DICE = 3050, of which 150 is sales tax; DICE charged 2550.
    expect(data.order.costs).toEqual({
      subtotal: "USD,2500",
      fee: "USD,400",
      tax: "USD,150",
      discount: "USD,500",
      delivery: "USD,0",
      gross: "USD,2400",
      preDiscount: "USD,2900",
      total: "USD,2550",
    });
    expect(data.order.items[0].costs).toEqual({
      cost: "USD,2500",
      fee: "USD,400",
      tax: "USD,150",
      delivery: "USD,0",
      discount: "USD,500",
      subtotal: "USD,2500",
      gross: "USD,2400",
      preDiscount: "USD,2900",
      total: "USD,2550",
    });
    expect(data.order.coupons).toEqual([{ code: "SAVE5" }]);
    expect(data.order.currency).toBe("USD");
  });

  test("a total above face value and commissions keeps DICE's total: the rest is fee", () => {
    const order = { ...paidPair(), total: 2300 };

    expect(convert(order).data.order.costs).toMatchObject({ fee: "USD,300", gross: "USD,2300", total: "USD,2300", discount: "USD,0" });
  });

  test("without DICE's total (restricted access), the total is face value plus commissions", () => {
    const order: DiceOrder = { ...taxedPromo(), total: undefined };

    expect(convert(order).data.order.costs).toMatchObject({ discount: "USD,0", gross: "USD,2900", total: "USD,3050" });
  });

  test("the order number takes the prefix; the URN and source id keep DICE's id", () => {
    const { urn, data } = convert(freeRsvp(), { orderNumberPrefix: "DICE-" });

    expect(data.order.orderNumber).toBe("DICE-61522805");
    expect(urn).toBe(`${URN}/orders/T3JkZXI6NjE1MjI4MDU%3D`);
    expect(data.source.externalId).toBe("T3JkZXI6NjE1MjI4MDU=");
  });

  test("an id that is not a Relay order id is the order number as is", () => {
    expect(convert({ ...freeRsvp(), id: "order-1" }).data.order.orderNumber).toBe("order-1");
  });

  test("the event currency wins over the fallback; without one, the fallback", () => {
    expect(diceToCohost({ ...paidPair(), event: { id: "RXZlbnQ6NTA2Njky" } }, context, "EUR")).toMatchObject({
      data: { order: { currency: "EUR", costs: { total: "EUR,2266" } } },
    });
  });

  test("a buyer without a name is named by email, else Guest", () => {
    expect(convert({ ...freeRsvp(), fan: { email: "x@example.test" } }).data.order.customer.name).toBe("x@example.test");
    expect(convert({ ...freeRsvp(), fan: null }).data.order.customer).toMatchObject({ name: "Guest", email: null, phone: null });
  });

  test("each item carries its ticket's QR code, so Cohost uses DICE's barcode without Enrich", () => {
    const order = paidPair();
    order.tickets![1].code = "  R0000000000000b2  ";

    const items = convert(order).data.order.items;

    // `barcode` is the item's barcode; the one-slot `attendees` keeps each ticket's own code when
    // Cohost folds free items of one ticket type into a single item (it keeps only the first `barcode`).
    expect(items.map((item) => item.meta)).toEqual([
      { barcode: "R0000000000000b1", attendees: [{ barcodes: ["R0000000000000b1"] }] },
      { barcode: "R0000000000000b2", attendees: [{ barcodes: ["R0000000000000b2"] }] },
    ]);
  });

  test("a ticket without a QR code leaves its barcode to Cohost", () => {
    const order = paidPair();
    order.tickets![0].code = null;
    order.tickets![1].code = " ";

    for (const item of convert(order).data.order.items) expect(item).not.toHaveProperty("meta");
  });

  test("a ticket without a type has no offering to resolve", () => {
    const order = freeRsvp();
    order.tickets![0].ticketType = null;

    expect(convert(order).data.order.items[0]).toMatchObject({ offeringId: "unknown" });
    expect(convert(order).data.order.items[0]).not.toHaveProperty("name");
  });

  test("every ticket returned refunds the order", () => {
    const order = { ...paidPair(), returns: [{ ticketId: "VGlja2V0OjMwOTM2OTUwNg==" }, { ticket: { id: "VGlja2V0OjMwOTM2OTUwNw==" } }] };

    expect(convert(order).data.order.status).toBe("refunded");
    expect(convert({ ...order, returns: order.returns.slice(0, 1) }).data.order.status).toBe("placed");
  });
});

describe("an enriched DICE order", () => {
  test("carries each ticket's holder, barcode and status, bound to its item", () => {
    const { data } = convert(paidPair(), { enrich: true });

    expect(data.attendees).toEqual([
      {
        orderItemId: "VGlja2V0OjMwOTM2OTUwNg==",
        index: 0,
        urn: `${URN}/tickets/VGlja2V0OjMwOTM2OTUwNg%3D%3D`,
        profile: {
          name: "Alex Rivera",
          displayName: "Alex Rivera",
          first: "Alex",
          last: "Rivera",
          email: "fan@example.test",
          phone: "+15550100001",
        },
        barcodes: ["R0000000000000b1"],
        checkedIn: false,
        status: "attending",
      },
      {
        orderItemId: "VGlja2V0OjMwOTM2OTUwNw==",
        index: 0,
        urn: `${URN}/tickets/VGlja2V0OjMwOTM2OTUwNw%3D%3D`,
        profile: { name: "Sam Lee", displayName: "Sam Lee", first: "Sam", last: "Lee", email: "friend@example.test", phone: null },
        barcodes: ["R0000000000000b2"],
        checkedIn: false,
        status: "attending",
      },
    ]);
  });

  test("a ticket without a holder or code leaves the buyer and barcode to Cohost; a returned one is refunded", () => {
    const order = { ...taxedPromo(), returns: [{ ticketId: "VGlja2V0OjQwMDAwMDAwMQ==" }] };
    order.tickets![0].code = null;

    expect(convert(order, { enrich: true }).data.attendees).toEqual([
      expect.objectContaining({ profile: null, barcodes: [], status: "refunded" }),
    ]);
  });
});

describe("relayInnerId", () => {
  test("reads the id inside a Relay global id of the given type", () => {
    expect(relayInnerId("T3JkZXI6NjE1MjI4MDU=", "Order")).toBe("61522805");
    expect(relayInnerId("VGlja2V0OjM0NDYyODcyNw==", "Ticket")).toBe("344628727");
    expect(relayInnerId("RXZlbnQ6NjY5MTk0", "Event")).toBe("669194");
  });

  test("is undefined for another type or a plain id", () => {
    expect(relayInnerId("RXZlbnQ6NjY5MTk0", "Order")).toBeUndefined();
    expect(relayInnerId("1459653", "Order")).toBeUndefined();
    expect(relayInnerId("order-1", "Order")).toBeUndefined();
  });
});
