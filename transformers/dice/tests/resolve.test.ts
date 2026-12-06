import { describe, expect, test } from "vitest";
import { diceToCohost } from "../lib/resolve.ts";
import { URN, context, freeRsvp, paidPair } from "./fixtures.ts";

const orderUrn = (id: string) => `${URN}/orders/${encodeURIComponent(id)}`;

describe("diceToCohost resolves", () => {
  test("an array of orders, in order", () => {
    expect(diceToCohost([freeRsvp(), paidPair()], context)).toEqual([
      expect.objectContaining({ type: "order", urn: orderUrn("T3JkZXI6NjE1MjI4MDU=") }),
      expect.objectContaining({ type: "order", urn: orderUrn("T3JkZXI6NDI0NTEyNTA=") }),
    ]);
  });

  test("the DICE app's List orders output, keeping its pagination", () => {
    const page = { hasMore: true, nextCursor: "c2" };
    const pageInfo = { hasNextPage: true, endCursor: "c2" };

    expect(diceToCohost({ rows: [freeRsvp(), paidPair()], rowCount: 2, totalCount: 9, page, pageInfo }, context)).toEqual({
      orders: [
        expect.objectContaining({ type: "order", urn: orderUrn("T3JkZXI6NjE1MjI4MDU=") }),
        expect.objectContaining({ type: "order", urn: orderUrn("T3JkZXI6NDI0NTEyNTA=") }),
      ],
      totalCount: 9,
      page,
      pageInfo,
    });
  });

  test("a raw GraphQL orders connection", () => {
    const pageInfo = { hasNextPage: false, endCursor: null };

    expect(diceToCohost({ edges: [{ cursor: "a", node: freeRsvp() }], pageInfo }, context)).toEqual({
      orders: [expect.objectContaining({ urn: orderUrn("T3JkZXI6NjE1MjI4MDU=") })],
      pageInfo,
    });
  });

  test("an empty page", () => {
    expect(diceToCohost({ rows: [], page: { hasMore: false, nextCursor: null } }, context)).toEqual({
      orders: [],
      page: { hasMore: false, nextCursor: null },
    });
  });

  test("the enrich and prefix options for every order in a listing", () => {
    const out = diceToCohost({ rows: [freeRsvp()] }, context, "USD", { enrich: true, orderNumberPrefix: "D-" }) as {
      orders: Array<{ data: { order: { orderNumber: string }; attendees?: unknown[] } }>;
    };

    expect(out.orders[0].data.order.orderNumber).toBe("D-61522805");
    expect(out.orders[0].data.attendees).toHaveLength(1);
  });
});

describe("diceToCohost refuses", () => {
  test("a sold ticket on its own", () => {
    expect(() => diceToCohost(freeRsvp().tickets![0], context)).toThrow(
      "data: A DICE ticket converts as part of its order; pass the order.",
    );
  });

  test("an event or ticket type, which it does not convert yet", () => {
    expect(() => diceToCohost({ id: "RXZlbnQ6NjY5MTk0", name: "Show", startDatetime: "2026-12-05T03:00:00Z", state: "APPROVED" }, context))
      .toThrow("data: DICE events do not convert yet; this app converts orders.");
    expect(() => diceToCohost({ id: "1459653", name: "GA", faceValue: 1000, priceTiers: [] }, context))
      .toThrow("data: DICE ticket types do not convert yet; this app converts orders.");
  });

  test("a row in a listing that is not an order, naming where it is", () => {
    expect(() => diceToCohost({ rows: [freeRsvp(), { id: "x", startDatetime: "2026-01-01T00:00:00Z" }] }, context))
      .toThrow("data.rows[1]: DICE events do not convert yet; this app converts orders.");
  });

  test("something that is not a DICE object", () => {
    expect(() => diceToCohost({ hello: "world" }, context)).toThrow("data: Unrecognized DICE object; expected an order, an array of orders, or a list of orders.");
    expect(() => diceToCohost("order", context)).toThrow("data: Expected a DICE order, an array of orders, or a list of orders.");
  });

  test("an order without an id, which could not be matched on a re-sync", () => {
    expect(() => diceToCohost({ ...freeRsvp(), id: "" }, context)).toThrow("data.id: Expected a non-empty DICE id");
  });

  test("tickets that are not a list", () => {
    expect(() => diceToCohost({ ...freeRsvp(), tickets: {} }, context)).toThrow("data.tickets: Expected an array.");
  });

  test("a missing or malformed company or connection", () => {
    expect(() => diceToCohost(freeRsvp(), { companyId: "", connectionId: "conn_1" })).toThrow("context.companyId");
    expect(() => diceToCohost(freeRsvp(), { companyId: "co_1", connectionId: "conn 1" })).toThrow("context.connectionId");
  });
});
