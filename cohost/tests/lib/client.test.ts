/**
 * The client mirrors `@cohostvip/cohost-node`'s envelope handling so actions see
 * the same shapes the SDK returns.
 */
import { expect, test } from "vitest";
import { mockCtx } from "../_helpers.ts";
import { API_URL, CohostApiError, CohostClient, PROD_API_URL } from "../../lib/client.ts";

test("defaults to the production API when the bundle sets no COHOST_API_URL", () => {
  expect(PROD_API_URL).toBe("https://api.cohost.vip/v1");
  expect(API_URL).toBe(PROD_API_URL);
});

test("unwraps { status: ok, data } to data", async () => {
  const { ctx } = mockCtx([{ body: { status: "ok", data: { id: "ord_1" } } }]);
  expect(await new CohostClient(ctx).request("/orders/ord_1")).toEqual({ id: "ord_1" });
});

test("unwraps { status: ok, data, pagination } to { results, pagination }", async () => {
  const { ctx } = mockCtx([
    { body: { status: "ok", data: [{ id: "e1" }], pagination: { page: 1, size: 20, total: 1 } } },
  ]);
  expect(await new CohostClient(ctx).request("/events")).toEqual({
    results: [{ id: "e1" }],
    pagination: { page: 1, size: 20, total: 1 },
  });
});

test("passes an un-enveloped body through verbatim", async () => {
  const { ctx } = mockCtx([{ body: { id: "ord_1", status: "placed" } }]);
  expect(await new CohostClient(ctx).request("/orders/ord_1")).toEqual({
    id: "ord_1",
    status: "placed",
  });
});

test("does not unwrap when status is not ok", async () => {
  const { ctx } = mockCtx([{ body: { status: "partial", data: { id: "x" } } }]);
  expect(await new CohostClient(ctx).request("/x")).toEqual({
    status: "partial",
    data: { id: "x" },
  });
});

test("returns undefined for 204 and for an empty 200 body", async () => {
  const { ctx } = mockCtx([{ status: 204 }, { status: 200, body: "" }]);
  const client = new CohostClient(ctx);
  expect(await client.request("/a", { method: "DELETE" })).toBeUndefined();
  expect(await client.request("/b", { method: "DELETE" })).toBeUndefined();
});

test("throws with status, method and path on a non-2xx", async () => {
  const { ctx } = mockCtx([{ status: 404, statusText: "Not Found", body: "missing" }]);
  await expect(new CohostClient(ctx).request("/orders/nope")).rejects.toThrow(
    /Cohost 404 Not Found for GET \/v1\/orders\/nope: missing/,
  );
});

test("a non-2xx error carries Cohost's status, code, description and details", async () => {
  const body = {
    status: "error",
    code: "EVENT_NOT_SYNCED",
    error: { message: "data.event_urn urn:1:co:conn:/events/E9 is not a synced event; sync the event first", details: { urn: "urn:1:co:conn:/events/E9" } },
  };
  const { ctx } = mockCtx([{ status: 400, statusText: "Bad Request", body }]);
  const error = await new CohostClient(ctx).request("/rms/sync", { method: "POST", body: {} }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(CohostApiError);
  expect(error).toMatchObject({
    status: 400,
    code: "EVENT_NOT_SYNCED",
    description: body.error.message,
    details: { urn: "urn:1:co:conn:/events/E9" },
  });
  // The message still names the call and keeps the body, for the run log.
  expect((error as Error).message).toBe(`Cohost 400 Bad Request for POST /v1/rms/sync: ${JSON.stringify(body)}`);
});

test("a bare coded error body (the auth middleware's) carries its code, description and details too", async () => {
  const body = { code: "INVALID_TOKEN", error: "Invalid or expired FB token", details: { reason: "expired" } };
  const { ctx } = mockCtx([{ status: 403, statusText: "Forbidden", body }]);
  const error = await new CohostClient(ctx).request("/events").catch((e: unknown) => e);
  expect(error).toMatchObject({ status: 403, code: "INVALID_TOKEN", description: body.error, details: { reason: "expired" } });
});

test("an error without Cohost's envelope has its status and no code", async () => {
  const { ctx } = mockCtx([{ status: 502, statusText: "Bad Gateway", body: "<html>upstream</html>" }]);
  const error = await new CohostClient(ctx).request("/events").catch((e: unknown) => e);
  expect(error).toMatchObject({ status: 502, code: undefined, description: undefined, details: undefined });
});

test("drops empty query values but keeps false and 0", async () => {
  const { ctx, calls } = mockCtx([{ body: {} }]);
  await new CohostClient(ctx).request("/x", {
    query: { a: undefined, b: null, c: "", d: false, e: 0 },
  });
  const params = new URL(calls[0].url).searchParams;
  expect(params.get("a")).toBeNull();
  expect(params.get("b")).toBeNull();
  expect(params.get("c")).toBeNull();
  expect(params.get("d")).toBe("false");
  expect(params.get("e")).toBe("0");
});
