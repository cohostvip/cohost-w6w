import { expect, test } from "vitest";
import app from "../../index.ts";
import action from "../../actions/remove-urn.ts";
import { mockCtx } from "../_helpers.ts";

const urn = "urn:1:co_1:cohost-falcon:/events/e1";

test("remove-urn: removes the URN with all of its mappings", async () => {
  const data = { deletedUrns: ["urn:1:co_1:conn_eb:/events/1"], updatedUrns: ["urn:1:co_1:conn_jb:/events/9"] };
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data } }]);
  expect(await action.execute({ urn }, ctx)).toEqual({ removed: true, urn, ...data });
  expect(calls[0].method).toBe("DELETE");
  const url = new URL(calls[0].url);
  expect(url.pathname).toBe("/v1/rms/urn");
  expect(Object.fromEntries(url.searchParams)).toEqual({ urn });
  expect(app.actions.find(a => a.key === action.key)).toBeDefined();
  expect(action.idempotent).toBe(true);
});

test("a mapped (remote) URN works too; an unknown one reports removed: false", async () => {
  const remote = "urn:1:co_1:conn_eb:/events/1";
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: { deletedUrns: [], updatedUrns: [] } } }]);
  expect(await action.execute({ urn: remote }, ctx)).toEqual({ removed: false, urn: remote, deletedUrns: [], updatedUrns: [] });
  expect(new URL(calls[0].url).searchParams.get("urn")).toBe(remote);
});

test.each(["", "not-a-urn", "urn:1:co_1:conn_eb:events/1", "urn:1:co_1:conn_eb:/events/../x"])(
  "invalid URN fails before making a request: %j",
  async bad => {
    const { ctx, calls } = mockCtx([]);
    await expect(action.execute({ urn: bad }, ctx)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  },
);
