import { expect, test } from "vitest";
import app from "../../index.ts";
import action from "../../actions/sync-object.ts";
import { mockCtx } from "../_helpers.ts";

const urn = "urn:1:co_1:cohost-falcon:/events/e1";
const mappedUrn = "urn:1:co_1:conn_eb:/events/123";
const mappedUrnLabels = { source: "eventbrite" };
const saved = { type: "event", urn, mappedUrn, mappedUrnLabels, id: "e1", data: { id: "e1", name: "Fest" }, meta: { action: "create", changed: ["name"] } };

test("sync-object: posts the envelope to /rms/sync and returns the saved object", async () => {
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: saved } }]);
  expect(await action.execute({ type: "event", data: { name: "Fest" }, mappedUrn, mappedUrnLabels }, ctx)).toEqual(saved);
  expect(calls[0].method).toBe("POST");
  expect(new URL(calls[0].url).pathname).toBe("/v1/rms/sync");
  expect(JSON.parse(calls[0].body!)).toEqual({ type: "event", data: { name: "Fest" }, mappedUrn, mappedUrnLabels });
  expect(app.actions.find(a => a.key === action.key)).toBeDefined();
  expect(action.idempotent).toBe(true);
});

test("asks only for type, data, mapped URN, its labels, an optional Cohost URN, Skip if not synced and Continue on error", () => {
  expect(action.params?.map(p => p.key)).toEqual(["type", "data", "mappedUrn", "mappedUrnLabels", "urn", "skipUnsynced", "continueOnError"]);
});

test("takes a transformer's whole output as data: unwraps it, its type wins, its urn is the mapped URN", async () => {
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: {} } }]);
  const event = { urn: mappedUrn, name: "Fest" };
  await action.execute({ type: "order", data: { type: "event", urn: mappedUrn, data: event } }, ctx);
  expect(JSON.parse(calls[0].body!)).toEqual({ type: "event", data: event, mappedUrn });
});

test("an explicit URN wins over the transformer output's", async () => {
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: {} } }, { body: { status: "ok", data: {} } }]);
  const other = "urn:1:co_1:conn_eb:/events/999";
  await action.execute({ type: "event", data: { type: "event", urn: mappedUrn, data: {} }, mappedUrn: other }, ctx);
  expect(JSON.parse(calls[0].body!)).toEqual({ type: "event", data: {}, mappedUrn: other });
  await action.execute({ type: "event", data: { type: "event", urn: mappedUrn, data: {} }, urn }, ctx);
  expect(JSON.parse(calls[1].body!)).toEqual({ type: "event", data: {}, urn });
});

test("without a URN, uses the object's own: remote → mapped URN, ours → Cohost URN, an order body's order.urn", async () => {
  const { ctx, calls } = mockCtx([1, 2, 3].map(() => ({ body: { status: "ok", data: {} } })));
  await action.execute({ type: "event", data: { urn: mappedUrn } }, ctx);
  expect(JSON.parse(calls[0].body!)).toMatchObject({ mappedUrn });
  await action.execute({ type: "event", data: { urn } }, ctx);
  expect(JSON.parse(calls[1].body!)).toEqual({ type: "event", data: { urn }, urn });
  const orderUrn = "urn:1:co_1:conn_eb:/orders/9";
  await action.execute({ type: "order", data: { order: { urn: orderUrn }, source: {} } }, ctx);
  expect(JSON.parse(calls[2].body!)).toMatchObject({ type: "order", mappedUrn: orderUrn });
});

test("a remote URN in the Cohost URN field is the mapped URN (a transformer's output $merged into the step)", async () => {
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: {} } }, { body: { status: "ok", data: {} } }]);
  const orderUrn = "urn:1:co_1:conn_dice:/orders/T3JkZXI6MQ%3D%3D";
  const body = { order: { urn: orderUrn }, source: {} };
  await action.execute({ type: "order", urn: orderUrn, data: body }, ctx);
  expect(JSON.parse(calls[0].body!)).toEqual({ type: "order", data: body, mappedUrn: orderUrn });
  // With a Mapped URN set too, both are sent as given, for Cohost to refuse the conflict.
  await action.execute({ type: "order", urn: orderUrn, mappedUrn, data: body }, ctx);
  expect(JSON.parse(calls[1].body!)).toEqual({ type: "order", data: body, mappedUrn, urn: orderUrn });
});

// Cohost's refusals when an order's event or tickets aren't synced (nothing is written).
const eventRefusal = "data.event_urn urn:1:co_1:conn_dice:/events/E9 is not a synced event; sync the event first";
const ticketRefusal = "ticket urn:1:co_1:conn_dice:/events/E1/tickets/77 is not synced; sync the event's tickets first";
const refusals = {
  EVENT_NOT_SYNCED: { status: 400, body: { status: "error", code: "EVENT_NOT_SYNCED", error: { message: eventRefusal, details: { urn: "urn:1:co_1:conn_dice:/events/E9", message: eventRefusal } } } },
  TICKET_NOT_SYNCED: { status: 400, body: { status: "error", code: "TICKET_NOT_SYNCED", error: { message: ticketRefusal, details: { urn: "urn:1:co_1:conn_dice:/events/E1/tickets/77" } } } },
};

test.each([
  ["EVENT_NOT_SYNCED", eventRefusal],
  ["TICKET_NOT_SYNCED", ticketRefusal],
] as const)("with Skip if not synced, Cohost answering %s skips the object instead of failing", async (code, reason) => {
  const { ctx, calls } = mockCtx([refusals[code]]);
  const orderUrn = "urn:1:co_1:conn_dice:/orders/O1";
  const result = await action.execute({ type: "order", data: { type: "order", urn: orderUrn, data: { order: { urn: orderUrn } } }, skipUnsynced: true }, ctx);
  const details = refusals[code].body.error.details;
  expect(result).toEqual({ type: "order", mappedUrn: orderUrn, data: null, meta: { action: "skipped", changed: [], code, reason, details } });
  expect(calls).toHaveLength(1);
});

type Synced = { meta: Record<string, unknown> };

test("with Continue on error, any error Cohost answers returns the object as failed, so a For each moves on", async () => {
  const orderUrn = "urn:1:co_1:conn_dice:/orders/O1";
  const data = { type: "order", urn: orderUrn, data: { order: { urn: orderUrn } } };
  const invalid = { status: 400, body: { status: "error", code: "ORDER_VALIDATION_FAILED", error: { message: "Order validation failed", details: { path: "order.customer.uid" } } } };
  expect(await action.execute({ type: "order", data, continueOnError: true }, mockCtx([invalid]).ctx)).toEqual({
    type: "order",
    mappedUrn: orderUrn,
    data: null,
    meta: { action: "failed", changed: [], status: 400, code: "ORDER_VALIDATION_FAILED", reason: "Order validation failed", details: { path: "order.customer.uid" } },
  });
  // A 5xx too, and an answer without Cohost's envelope (no code, no reason): still one failed object.
  const server = { status: 500, body: { status: "error", code: "INTERNAL_ERROR", error: { message: "boom" } } };
  expect(((await action.execute({ type: "order", data, continueOnError: true }, mockCtx([server]).ctx)) as Synced).meta).toEqual({
    action: "failed", changed: [], status: 500, code: "INTERNAL_ERROR", reason: "boom",
  });
  const gateway = { status: 502, statusText: "Bad Gateway", body: "<html>upstream</html>" };
  expect(((await action.execute({ type: "order", data, continueOnError: true }, mockCtx([gateway]).ctx)) as Synced).meta).toEqual({
    action: "failed", changed: [], status: 502, code: undefined, reason: undefined,
  });
  // Not synced stays "skipped" when Skip if not synced is on too, and is "failed" without it.
  const both = (await action.execute({ type: "order", data, skipUnsynced: true, continueOnError: true }, mockCtx([refusals.EVENT_NOT_SYNCED]).ctx)) as Synced;
  expect(both.meta).toMatchObject({ action: "skipped", code: "EVENT_NOT_SYNCED" });
  const failed = (await action.execute({ type: "order", data, continueOnError: true }, mockCtx([refusals.EVENT_NOT_SYNCED]).ctx)) as Synced;
  expect(failed.meta).toMatchObject({ action: "failed", status: 400, code: "EVENT_NOT_SYNCED" });
});

test("Continue on error still fails the step on its own settings and when Cohost can't be reached", async () => {
  await expect(action.execute({ type: "order", data: { order: {} }, continueOnError: true }, mockCtx([]).ctx)).rejects.toThrow(/No URN to sync by/);
  const { ctx } = mockCtx([]);
  const unreachable = { ...ctx, fetch: () => Promise.reject(new TypeError("fetch failed")) };
  const data = { type: "order", urn: "urn:1:co_1:conn_dice:/orders/O1", data: { order: {} } };
  await expect(action.execute({ type: "order", data, continueOnError: true }, unreachable)).rejects.toThrow(/fetch failed/);
});

test("skips only on Cohost's codes: without the option, on another code, or on refusal text alone, the step fails", async () => {
  const data = { type: "order", urn: "urn:1:co_1:conn_dice:/orders/O1", data: { order: {} } };
  await expect(action.execute({ type: "order", data }, mockCtx([refusals.EVENT_NOT_SYNCED]).ctx)).rejects.toThrow(/Cohost 400 .*EVENT_NOT_SYNCED/);
  const identity = { status: 400, body: { status: "error", code: "URN_INVALID_INPUT", error: { message: "Invalid or conflicting resource identity", details: { message: "data.urn must match urn or mappedUrn" } } } };
  await expect(action.execute({ type: "order", data, skipUnsynced: true }, mockCtx([identity]).ctx)).rejects.toThrow(/data.urn must match/);
  const uncoded = { status: 400, body: { status: "error", error: { message: eventRefusal } } };
  await expect(action.execute({ type: "order", data, skipUnsynced: true }, mockCtx([uncoded]).ctx)).rejects.toThrow(/not a synced event/);
  const server = { status: 500, body: { status: "error", code: "INTERNAL_ERROR", error: { message: "boom" } } };
  await expect(action.execute({ type: "order", data, skipUnsynced: true }, mockCtx([server]).ctx)).rejects.toThrow(/Cohost 500/);
});

test("sends our URN alone when given", async () => {
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: {} } }]);
  await action.execute({ type: "ticket", data: { event_urn: mappedUrn }, urn }, ctx);
  expect(JSON.parse(calls[0].body!)).toEqual({ type: "ticket", data: { event_urn: mappedUrn }, urn });
});

test.each([
  { type: "attendee", data: {}, urn },
  { type: "event", data: [], urn },
  { type: "event", data: null, urn },
  { type: "event", data: {} },
  { type: "event", data: {}, mappedUrn: "" },
  { type: "event", data: { urn: "" } },
  { type: "event", data: {}, mappedUrn: { urn: mappedUrn } },
  { type: "event", data: {}, mappedUrn, mappedUrnLabels: [] },
  { type: "event", data: {}, mappedUrn, mappedUrnLabels: "x" },
])("invalid input fails before making a request: %j", async input => {
  const { ctx, calls } = mockCtx([]);
  await expect(action.execute(input as never, ctx)).rejects.toThrow();
  expect(calls).toHaveLength(0);
});
