import { expect, test } from "vitest";
import { mockCtx } from "../_helpers.ts";
import listOrders from "../../actions/list-orders.ts";
import listOrderAttendees from "../../actions/list-order-attendees.ts";
import sendOrderConfirmation from "../../actions/send-order-confirmation.ts";

test("list-orders: GETs /orders with status + date filters and pagination", async () => {
  const { ctx, calls } = mockCtx([{ body: [] }]);
  await listOrders.execute(
    { status: "placed", startDate: "2026-01-01", endDate: "2026-02-01", page: 3, size: 50 },
    ctx,
  );
  const url = new URL(calls[0].url);
  expect(url.pathname).toBe("/v1/orders");
  expect(url.searchParams.get("status")).toBe("placed");
  expect(url.searchParams.get("createdFrom")).toBe("2026-01-01");
  expect(url.searchParams.get("createdTo")).toBe("2026-02-01");
  expect(url.searchParams.get("page")).toBe("3");
  expect(url.searchParams.get("size")).toBe("50");
});

test("list-orders: omits absent filters entirely", async () => {
  const { ctx, calls } = mockCtx([{ body: [] }]);
  await listOrders.execute({}, ctx);
  expect(new URL(calls[0].url).search).toBe("");
});

test("list-orders: sends a total as typed, in dollars or as a currency and cents", async () => {
  const { ctx, calls } = mockCtx([{ body: [] }]);
  await listOrders.execute({ totalMin: "USD,50000", totalMax: "1000.50" }, ctx);
  const url = new URL(calls[0].url);
  expect(url.searchParams.get("totalMin")).toBe("USD,50000");
  expect(url.searchParams.get("totalMax")).toBe("1000.50");
});

test("list-orders: takes a total mapped in as a number, zero included", async () => {
  const { ctx, calls } = mockCtx([{ body: [] }]);
  await listOrders.execute({ totalMin: 0, totalMax: 500 }, ctx);
  const url = new URL(calls[0].url);
  expect(url.searchParams.get("totalMin")).toBe("0");
  expect(url.searchParams.get("totalMax")).toBe("500");
});

test.each(["$500", "USD 500", "USD,5.00", "lots"])("list-orders: refuses the total %s", async (totalMin) => {
  const { ctx, calls } = mockCtx([{ body: [] }]);
  await expect(listOrders.execute({ totalMin }, ctx)).rejects.toThrow("Minimum Total");
  expect(calls).toHaveLength(0);
});

test("list-order-attendees: wraps the bare array and forwards uid", async () => {
  const { ctx, calls } = mockCtx([{ body: [{ id: "att_1" }] }]);
  const out = await listOrderAttendees.execute({ order: "ord_1", uid: "user_9" }, ctx);
  const url = new URL(calls[0].url);
  expect(url.pathname).toBe("/v1/orders/ord_1/attendees");
  expect(url.searchParams.get("uid")).toBe("user_9");
  expect(out).toEqual({ results: [{ id: "att_1" }] });
});

test("send-order-confirmation: POSTs /orders/{id}/send-confirmation", async () => {
  const { ctx, calls } = mockCtx([{ body: { response: "sent" } }]);
  const out = await sendOrderConfirmation.execute({ order: "ord_1" }, ctx);
  expect(calls[0].method).toBe("POST");
  expect(new URL(calls[0].url).pathname).toBe("/v1/orders/ord_1/send-confirmation");
  expect(out).toEqual({ response: "sent" });
});

test("send-order-confirmation: is marked non-idempotent (it emails the customer)", () => {
  expect(sendOrderConfirmation.idempotent).toBe(false);
});
