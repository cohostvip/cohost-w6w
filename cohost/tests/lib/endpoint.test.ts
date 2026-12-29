import { expect, test } from "vitest";
import { mockCtx } from "../_helpers.ts";
import { endpoint, id, json, multi, out, text } from "../../lib/endpoint.ts";

const base = { key: "t", resource: "t", title: "T", description: "T.", output: out.success };
const thing = id("thing", "Thing", { collection: "things" });

test("params go to the path, the query of a GET and the body of a write", async () => {
  const get = endpoint({ ...base, endpoint: "GET /things/{thing}", params: [thing, text("q", "Q", { as: "search" })] });
  const read = mockCtx([{ body: { id: "a b" } }]);
  await get.execute({ thing: "urn:1:co:cohost-falcon:/things/a%20b", q: " x " }, read.ctx);
  expect(read.calls[0].url).toMatch(/\/v1\/things\/a%20b\?search=x$/);
  expect(read.calls[0].body).toBeNull();

  const patch = endpoint({
    ...base,
    endpoint: "PATCH /things/{thing}",
    params: [thing, text("name", "Name"), text("notify", "Notify", { in: "query" })],
    shape: (body) => ({ thing: body }),
  });
  const write = mockCtx([{ body: { id: "a" } }]);
  await patch.execute({ thing: "a", name: "New", notify: "yes" }, write.ctx);
  expect(write.calls[0]).toMatchObject({ method: "PATCH", body: JSON.stringify({ thing: { name: "New" } }) });
  expect(new URL(write.calls[0].url).search).toBe("?notify=yes");
});

test("empty fields are not sent, a missing path value fails before any request", async () => {
  const patch = endpoint({ ...base, endpoint: "PATCH /things/{thing}", params: [thing, text("name", "Name")] });
  const { ctx, calls } = mockCtx([{ body: {} }]);
  await patch.execute({ thing: "a", name: "" }, ctx);
  expect(calls[0].body).toBe("{}");
  await expect(patch.execute({ thing: " " }, ctx)).rejects.toThrow("Thing is required.");
  expect(calls).toHaveLength(1);
});

test("a path param the table forgot fails at load", () => {
  expect(() => endpoint({ ...base, endpoint: "GET /things/{thing}" })).toThrow(/needs a required param/);
});

test("formats: lists, multi-selects, targets and JSON", async () => {
  const post = endpoint({
    ...base,
    endpoint: "POST /things",
    params: [
      text("tags", "Tags", { format: "list" }),
      multi("kinds", "Kinds", ["a", "b"]),
      text("target", "Target", { format: "target" }),
      json("rules", "Rules"),
    ],
  });
  const { ctx, calls } = mockCtx([{ body: {} }]);
  await post.execute(
    { tags: "x, y", kinds: "a,b", target: "urn:1:co:cohost-falcon:/events/e1", rules: '{"n":1}' },
    ctx,
  );
  expect(JSON.parse(calls[0].body!)).toEqual({ tags: ["x", "y"], kinds: ["a", "b"], target: "evt_e1", rules: { n: 1 } });
  await expect(post.execute({ rules: "{" }, ctx)).rejects.toThrow("Rules: not valid JSON.");
});

test("a list is always { results }, whatever the API calls it", async () => {
  const list = endpoint({ ...base, endpoint: "GET /things", list: "things", params: [text("q", "Q")] });
  const { ctx, calls } = mockCtx([
    { body: { things: [1], nextCursor: "c" } },
    { body: [1, 2] },
    { body: { status: "ok", data: [3], pagination: { page: 1 } } },
  ]);
  expect(await list.execute({ q: "form wins", filters: { q: "loses", extra: "kept" } }, ctx))
    .toEqual({ results: [1], nextCursor: "c" });
  expect(Object.fromEntries(new URL(calls[0].url).searchParams)).toEqual({ q: "form wins", extra: "kept" });
  expect(await list.execute({}, ctx)).toEqual({ results: [1, 2] });
  expect(await list.execute({}, ctx)).toMatchObject({ results: [3] });
});

test("empty answers: deleted for a DELETE, success for other writes", async () => {
  const del = endpoint({ ...base, endpoint: "DELETE /things/{thing}", params: [thing], output: out.deleted });
  const run = endpoint({ ...base, endpoint: "POST /things/{thing}/run", params: [thing] });
  const { ctx } = mockCtx([{ status: 204 }, { body: { status: "ok" } }, { status: 204 }]);
  expect(await del.execute({ thing: "a" }, ctx)).toEqual({ deleted: true, id: "a" });
  expect(await del.execute({ thing: "a" }, ctx)).toEqual({ deleted: true, id: "a" });
  expect(await run.execute({ thing: "a" }, ctx)).toEqual({ success: true });
});

test("replaces: the stored record is kept under the changes; omit: a secret never leaves", async () => {
  const put = endpoint({
    ...base,
    endpoint: "PUT /things/{thing}",
    params: [thing, text("name", "Name")],
    replaces: true,
    omit: ["secret"],
  });
  const { ctx, calls } = mockCtx([{ body: { name: "Old", size: 4 } }, { body: { name: "New", secret: "s" } }]);
  expect(await put.execute({ thing: "a", name: "New" }, ctx)).toEqual({ name: "New" });
  expect(calls.map((c) => c.method)).toEqual(["GET", "PUT"]);
  expect(JSON.parse(calls[1].body!)).toEqual({ name: "New", size: 4 });
});
