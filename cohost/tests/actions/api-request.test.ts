import { expect, test } from "vitest";
import { mockCtx } from "../_helpers.ts";
import apiRequest from "../../actions/api-request.ts";

test("calls the path with its query and body", async () => {
  const { ctx, calls } = mockCtx([{ body: { id: "x" } }]);
  expect(await apiRequest.execute({ method: "POST", path: "/things", query: '{"a":1}', body: { b: 2 } }, ctx))
    .toEqual({ result: { id: "x" } });
  expect(calls[0]).toMatchObject({ method: "POST", body: '{"b":2}' });
  expect(calls[0].url).toMatch(/\/v1\/things\?a=1$/);
});

// The request carries the connection's token, so it may never leave the API.
test.each(["https://evil.example", "//evil.example", "events", "/../admin", "/a/%2e%2e/b", "/\\evil.example", ""])(
  "refuses %j without a request",
  async (path) => {
    const { ctx, calls } = mockCtx();
    await expect(apiRequest.execute({ method: "GET", path }, ctx)).rejects.toThrow(/^Path:/);
    expect(calls).toEqual([]);
  },
);
