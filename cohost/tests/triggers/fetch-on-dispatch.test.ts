import { expect, test } from "vitest";
import { mockCtx } from "../_helpers.ts";
import app from "../../index.ts";
import orderPlaced from "../../triggers/order-placed.ts";
import orderChanged from "../../triggers/order-changed.ts";
import orderConfirmationRequested from "../../triggers/order-confirmation-requested.ts";
import eventChanged from "../../triggers/event-changed.ts";
import ticketChanged from "../../triggers/ticket-changed.ts";
import attendeeChanged from "../../triggers/attendee-changed.ts";
import formResponseChanged from "../../triggers/form-response-changed.ts";
import objectChanged from "../../triggers/object-changed.ts";

// w6w runs `handleIngest` inside the sender's request: Cohost waits on it before its delivery is
// acknowledged. The object fetch belongs in `parseOutput`, which runs after the acknowledgement.

const PING = {
  id: "trg_1",
  action: "order.placed",
  timestamp: "2026-08-24T00:00:00.000Z",
  urn: "urn:1:co_1:cohost-falcon:/orders/ord_abc",
  context: { companyId: "co_1", service: "cohost-falcon", resourcePath: "/orders/ord_abc" },
};
const INPUT = { raw: { body: PING }, params: {}, state: { webhookId: "wh_1" }, subscriptionId: "sub_1" };

const FETCHING = [
  orderPlaced,
  orderChanged,
  orderConfirmationRequested,
  eventChanged,
  ticketChanged,
  attendeeChanged,
  formResponseChanged,
  objectChanged,
];

test("fetch on dispatch: handleIngest makes no request and stores the ping without data", async () => {
  for (const trigger of FETCHING) {
    const { ctx, calls } = mockCtx([]);
    const stored = await trigger.handleIngest(INPUT as never, ctx);
    expect(calls).toEqual([]);
    expect(stored).toEqual([{
      urn: PING.urn,
      action: "order.placed",
      type: "order",
      id: "ord_abc",
      timestamp: PING.timestamp,
      data: null,
      meta: {
        changedFields: [],
        companyId: "co_1",
        eventId: null,
        resourcePath: "/orders/ord_abc",
        deliveryId: "trg_1",
      },
    }]);
    expect(typeof trigger.parseOutput).toBe("function");
  }
});

test("fetch on dispatch: parseOutput fetches the order, its payments and its event", async () => {
  const order = { id: "ord_abc", contextId: "evt_ev_1" };
  const transactions = [{ status: "approved" }];
  const { ctx, calls } = mockCtx([{ body: { order, transactions } }]);
  const [stored] = await orderPlaced.handleIngest(INPUT as never, ctx);
  const out = await orderPlaced.parseOutput!({ call: INPUT.raw, normalized: stored, subscriptionId: "sub_1" }, ctx);
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/v1/orders/ord_abc"]);
  expect(out).toMatchObject({ data: order, meta: { eventId: "ev_1", transactions } });
});

test("fetch on dispatch: an event already fetched when it was received is not fetched again", async () => {
  const { ctx, calls } = mockCtx([]);
  const fetched = {
    urn: PING.urn,
    action: "order.placed",
    type: "order",
    id: "ord_abc",
    timestamp: PING.timestamp,
    data: { id: "ord_abc" },
    meta: { changedFields: [], companyId: "co_1", eventId: "ev_1", resourcePath: "/orders/ord_abc", deliveryId: "trg_1", transactions: [] },
  };
  const out = await orderPlaced.parseOutput!({ call: INPUT.raw, normalized: fetched, subscriptionId: "sub_1" }, ctx);
  expect(calls).toEqual([]);
  expect(out).toEqual(fetched);
});

test("fetch on dispatch: a failed fetch throws from parseOutput, where w6w retries it", async () => {
  const { ctx } = mockCtx([{ status: 503, body: { message: "unavailable" } }]);
  const [stored] = await orderPlaced.handleIngest(INPUT as never, ctx);
  await expect(orderPlaced.parseOutput!({ call: INPUT.raw, normalized: stored, subscriptionId: "sub_1" }, ctx))
    .rejects.toThrow();
});

test("fetch on dispatch: every trigger in the app that declares parseOutput is one of these", () => {
  const declaring = (app.triggers ?? []).filter((t) => typeof t.parseOutput === "function").map((t) => t.key).sort();
  expect(declaring).toEqual(FETCHING.map((t) => t.key).sort());
});
