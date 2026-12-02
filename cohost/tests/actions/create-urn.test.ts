import { expect, test } from "vitest";
import { mockCtx } from "../_helpers.ts";
import createUrn from "../../actions/create-urn.ts";

const run = (input: Record<string, unknown>) => {
  const { ctx, calls } = mockCtx([]);
  const out = createUrn.execute({ companyId: "co_1", ...input } as never, ctx);
  expect(calls).toHaveLength(0);
  return out;
};

test("builds the URN for a resource path and a connection id", async () => {
  expect(await run({ resourceUri: "/events/1234", connection: "conn_abc" })).toEqual({
    urn: "urn:1:co_1:conn_abc:/events/1234",
    resourcePath: "/events/1234",
    companyId: "co_1",
    connectionId: "conn_abc",
  });
});

test("reads the connection id from a bound connection, a step's meta, the whole step or JSON", async () => {
  const bound = { id: "conn_bound", app: "io.w6w.dice", name: "DICE", state: "connected", profile: {} };
  const meta = { app: "io.w6w.dice", version: "1.0.0", action: "extras-list", connectionId: "conn_meta" };

  expect((await run({ resourceUri: "/events/1", connection: bound })).connectionId).toBe("conn_bound");
  expect((await run({ resourceUri: "/events/1", connection: meta })).connectionId).toBe("conn_meta");
  expect((await run({ resourceUri: "/events/1", connection: { status: "succeeded", meta } })).connectionId).toBe("conn_meta");
  expect((await run({ resourceUri: "/events/1", connection: JSON.stringify(bound) })).connectionId).toBe("conn_bound");
});

test("takes the path of an API URL and canonicalizes it", async () => {
  expect((await run({ resourceUri: "https://api.example.com/events/1234/?expand=x#top", connection: "conn_a" })).urn).toBe(
    "urn:1:co_1:conn_a:/events/1234"
  );
  expect((await run({ resourceUri: " /events//a%20b/tickets/t 1/ ", connection: "conn_a" })).resourcePath).toBe(
    "/events/a%20b/tickets/t%201"
  );
  expect((await run({ resourceUri: "/events/1?x=1", connection: "conn_a" })).resourcePath).toBe("/events/1");
});

test("refuses a URI that names no resource", async () => {
  for (const resourceUri of ["", "events/1", "/", "/events/../1", 42]) {
    await expect(async () => run({ resourceUri, connection: "conn_a" })).rejects.toThrow(/Resource URI/);
  }
});

test("refuses a missing connection, and a step that ran without one", async () => {
  for (const connection of ["", "  ", {}, ["conn_a"], null, "{not json"]) {
    await expect(async () => run({ resourceUri: "/events/1", connection })).rejects.toThrow(/Connection: expected/);
  }
  await expect(async () =>
    run({ resourceUri: "/events/1", connection: { app: "@w6w/http", connectionId: null } })
  ).rejects.toThrow(/ran without a connection/);
  await expect(async () => run({ resourceUri: "/events/1", connection: "conn a" })).rejects.toThrow(/connectionId/);
});

test("the company is a hidden param defaulting to the account const, and no Cohost auth is needed", () => {
  const company = createUrn.params?.find((p) => p.key === "companyId");
  expect(company).toMatchObject({ hidden: true, default: "{{ const.account_id }}", required: true });
  expect(createUrn.requiresAuth).toBe(false);
  expect(createUrn.params?.find((p) => p.key === "connection")).toMatchObject({ required: true });
});
