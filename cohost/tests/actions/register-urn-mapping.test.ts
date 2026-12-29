import { expect, test } from "vitest";
import app from "../../index.ts";
import action from "../../actions/register-urn-mapping.ts";
import { mockCtx } from "../_helpers.ts";

const urn = "urn:1:co_1:cohost-falcon:/events/e1";
const mappedUrn = "urn:1:co_1:conn_eb:/events/123";

test("register-urn-mapping: registers both resources and searchable labels on the mapped URN", async () => {
  const labels = { source: "eventbrite", purpose: "sync", capabilities: ["sync_upstream"], custom: { enabled: true } };
  const result = { urn: mappedUrn, labels, resourceUrns: [mappedUrn, urn] };
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: result } }]);
  expect(await action.execute({ urn, mappedUrn, labels }, ctx)).toEqual(result);
  expect(calls[0].method).toBe("POST");
  expect(new URL(calls[0].url).pathname).toBe("/v1/rms/urn/mappings");
  expect(JSON.parse(calls[0].body!)).toEqual({
    urn: mappedUrn, labels, resources: [{ ...labels, urn: mappedUrn }, { urn }],
  });
  expect(app.actions.find(a => a.key === action.key)).toBeDefined();
  expect(action.idempotent).toBe(true);
});

test("no labels are preset, and a label named urn cannot redirect the mapping", async () => {
  const { ctx, calls } = mockCtx([{ body: {} }, { body: {} }]);
  await action.execute({ urn, mappedUrn }, ctx);
  expect(JSON.parse(calls[0].body!).labels).toEqual({});
  await action.execute({ urn, mappedUrn, labels: { urn: "custom-label-value" } }, ctx);
  expect(JSON.parse(calls[1].body!).resources[0].urn).toBe(mappedUrn);
});

test.each([
  { urn: "not-a-urn", mappedUrn },
  { urn, mappedUrn: "urn:1:other:conn_eb:/events/123" },
  { urn, mappedUrn: urn },
  { urn, mappedUrn: urn.replace("cohost-falcon", "cohost-puma") },
  { urn: mappedUrn, mappedUrn: urn },
  { urn, mappedUrn, labels: [] },
])("invalid mapping fails before making a request: %j", async input => {
  const { ctx, calls } = mockCtx([]);
  await expect(action.execute(input as Parameters<typeof action.execute>[0], ctx)).rejects.toThrow();
  expect(calls).toHaveLength(0);
});

const ticketUrn = "urn:1:co_1:conn_eb:/events/123/ticket_classes/9";
const cohostTicket = "urn:1:co_1:cohost-falcon:/events/e1/tickets/t1";

test("dependencies are sent with the mapping, and only when given", async () => {
  const { ctx, calls } = mockCtx([{ body: {} }, { body: {} }]);
  await action.execute({ urn: cohostTicket, mappedUrn: ticketUrn, dependencies: [mappedUrn] }, ctx);
  expect(JSON.parse(calls[0].body!).dependencies).toEqual([mappedUrn]);
  await action.execute({ urn: cohostTicket, mappedUrn: ticketUrn, dependencies: [] }, ctx);
  expect(JSON.parse(calls[1].body!)).not.toHaveProperty("dependencies");
});

test.each([
  { dependencies: "urn:1:co_1:conn_eb:/events/123" },
  { dependencies: [42] },
  { dependencies: ["not-a-urn"] },
  { dependencies: ["urn:1:other:conn_eb:/events/123"] },
  { dependencies: [ticketUrn] },
])("invalid dependencies fail before making a request: %j", async (extra) => {
  const { ctx, calls } = mockCtx([]);
  await expect(action.execute({ urn: cohostTicket, mappedUrn: ticketUrn, ...extra } as never, ctx)).rejects.toThrow(/[Dd]epend|URN/);
  expect(calls).toHaveLength(0);
});

test("replace unmaps the mapped resource's other Cohost resources first, then registers", async () => {
  const stale = "urn:1:co_1:cohost-falcon:/events/old/tickets/t0";
  const resolved = {
    urn: ticketUrn,
    resources: [
      { urn: ticketUrn },
      { urn: stale },
      { urn: cohostTicket.replace("cohost-falcon", "cohost-puma") },
      cohostTicket,
      { urn: "urn:1:co_1:conn_other:/events/7" },
      { name: "no urn" },
    ],
  };
  const { ctx, calls } = mockCtx([
    { body: { status: "ok", data: resolved } },
    { body: { deletedUrns: [], updatedUrns: [ticketUrn] } },
    { body: { status: "ok", data: { urn: ticketUrn } } },
  ]);
  const out = await action.execute({ urn: cohostTicket, mappedUrn: ticketUrn, replace: true }, ctx);
  expect(calls.map(c => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
    "POST /v1/rms/urn/resolve", "DELETE /v1/rms/urn/mappings", "POST /v1/rms/urn/mappings",
  ]);
  expect(JSON.parse(calls[0].body!)).toEqual({ urn: ticketUrn });
  const del = new URL(calls[1].url).searchParams;
  expect([del.get("urn"), del.get("target"), del.get("direction")]).toEqual([ticketUrn, stale, "bi"]);
  expect(out).toEqual({ urn: ticketUrn, replacedUrns: [stale] });
});

test("replace on a resource with no mapping yet (404) just registers; other errors stop before registering", async () => {
  const fresh = mockCtx([
    { status: 404, body: { status: "error", code: "URN_NOT_FOUND", error: { message: "nope" } } },
    { body: { status: "ok", data: { urn: ticketUrn } } },
  ]);
  expect(await action.execute({ urn: cohostTicket, mappedUrn: ticketUrn, replace: true }, fresh.ctx))
    .toEqual({ urn: ticketUrn, replacedUrns: [] });
  expect(fresh.calls).toHaveLength(2);

  const broken = mockCtx([{ status: 500, body: { status: "error", code: "INTERNAL" } }]);
  await expect(action.execute({ urn: cohostTicket, mappedUrn: ticketUrn, replace: true }, broken.ctx)).rejects.toThrow(/500/);
  expect(broken.calls).toHaveLength(1);
});

test("without replace nothing is resolved or removed, and the output is unchanged", async () => {
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: { urn: ticketUrn } } }]);
  expect(await action.execute({ urn: cohostTicket, mappedUrn: ticketUrn, replace: false }, ctx)).toEqual({ urn: ticketUrn });
  expect(calls).toHaveLength(1);
});
