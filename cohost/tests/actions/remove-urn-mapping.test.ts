import { expect, test } from "vitest";
import app from "../../index.ts";
import action from "../../actions/remove-urn-mapping.ts";
import batch from "../../actions/remove-urn-mappings.ts";
import { mockCtx } from "../_helpers.ts";

const urn = "urn:1:co_1:cohost-falcon:/events/e1";
const mappedUrn = "urn:1:co_1:conn_eb:/events/123";

test("remove-urn-mapping: deletes the one pair, keyed by the mapped URN that owns the record", async () => {
  const data = { deletedUrns: [mappedUrn], updatedUrns: [] };
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data } }]);
  expect(await action.execute({ urn, mappedUrn }, ctx)).toEqual({ removed: true, urn, mappedUrn, ...data });
  expect(calls).toHaveLength(1);
  expect(calls[0].method).toBe("DELETE");
  const url = new URL(calls[0].url);
  expect(url.pathname).toBe("/v1/rms/urn/mappings");
  expect(Object.fromEntries(url.searchParams)).toEqual({ urn: mappedUrn, target: urn, direction: "bi" });
  expect(calls[0].body).toBeNull();
  expect(app.actions.find(a => a.key === action.key)).toBeDefined();
  expect(action.idempotent).toBe(true);
});

test("a pair that is not mapped reports removed: false (and so does an older Cohost's null)", async () => {
  const { ctx } = mockCtx([{ body: { status: "ok", data: { deletedUrns: [], updatedUrns: [] } } }, { body: { status: "ok", data: null } }]);
  expect(await action.execute({ urn, mappedUrn }, ctx)).toMatchObject({ removed: false, deletedUrns: [], updatedUrns: [] });
  expect(await action.execute({ urn, mappedUrn }, ctx)).toMatchObject({ removed: false, deletedUrns: [], updatedUrns: [] });
});

test.each([
  { urn: "not-a-urn", mappedUrn },
  { urn, mappedUrn: "urn:1:other:conn_eb:/events/123" },
  { urn, mappedUrn: urn },
  { urn, mappedUrn: urn.replace("cohost-falcon", "cohost-puma") },
  { urn: mappedUrn, mappedUrn: urn },
  { urn, mappedUrn: "" },
])("invalid pair fails before making a request: %j", async input => {
  const { ctx, calls } = mockCtx([]);
  await expect(action.execute(input, ctx)).rejects.toThrow();
  expect(calls).toHaveLength(0);
});

test("remove-urn-mappings: removes each pair in order and counts the ones that were mapped", async () => {
  const other = "urn:1:co_1:conn_eb:/events/456";
  const { ctx, calls } = mockCtx([
    { body: { status: "ok", data: { deletedUrns: [mappedUrn], updatedUrns: [] } } },
    { body: { status: "ok", data: { deletedUrns: [], updatedUrns: [] } } },
  ]);
  const out = await batch.execute({ mappings: [{ urn, mappedUrn }, { urn, mappedUrn: other }] }, ctx) as { count: number; results: Array<{ removed: boolean }> };
  expect(out.count).toBe(1);
  expect(out.results.map(r => r.removed)).toEqual([true, false]);
  expect(calls.map(c => new URL(c.url).searchParams.get("urn"))).toEqual([mappedUrn, other]);
  expect(app.actions.find(a => a.key === batch.key)).toBeDefined();
});

test("remove-urn-mappings: one invalid pair fails the step before anything is removed", async () => {
  const { ctx, calls } = mockCtx([]);
  await expect(batch.execute({ mappings: [{ urn, mappedUrn }, { urn, mappedUrn: "bad" }] }, ctx)).rejects.toThrow();
  await expect(batch.execute({ mappings: "nope" } as never, ctx)).rejects.toThrow("JSON array");
  expect(calls).toHaveLength(0);
});
