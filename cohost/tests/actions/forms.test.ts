import { expect, test } from "vitest";
import { deliver, mockCtx } from "../_helpers.ts";
import app from "../../index.ts";
import formResponseChanged from "../../triggers/form-response-changed.ts";

const action = (key: string) => app.actions.find((a) => a.key === key)!;
const SUB = { subscriptionId: "sub_1", callbackUrl: "https://w6w.example/hooks/sub_1", hostUrl: "https://w6w.example" };

test("list-form-responses: filters by form and target", async () => {
  const { ctx, calls } = mockCtx([{ body: { submissions: [{ id: "s1" }], nextCursor: null } }]);
  const result = await action("list-form-responses").execute(
    { form: "f1", target: "urn:1:co:cohost-falcon:/orders/o1" },
    ctx,
  );
  expect(result).toMatchObject({ results: [{ id: "s1" }] });
  const url = new URL(calls[0].url);
  expect(url.pathname).toMatch(/^\/v1\/forms\//);
  expect(url.href).toContain("ord_o1");
});

test("list-form-attachments: always asks for a page, and filters by when it was attached", async () => {
  const pagination = { page: 1, size: 100, total: 101, pageCount: 2, hasMore: true };
  const run = async (input: Record<string, unknown>) => {
    const { ctx, calls } = mockCtx([{ body: { status: "ok", data: [{ id: "a1" }], pagination } }]);
    const result = await action("list-form-attachments").execute({ form: "f1", ...input }, ctx);
    expect(result).toEqual({ results: [{ id: "a1" }], pagination });
    return Object.fromEntries(new URL(calls[0].url).searchParams);
  };
  expect(await run({})).toEqual({ formId: "f1", size: "100" });
  expect(await run({ page: 2 })).toEqual({ formId: "f1", size: "100", page: "2" });
  expect(await run({ size: 10, attachedFrom: "2026-12-01", attachedTo: "2026-12-31T00:00", ask: "order", required: "false" })).toEqual({
    formId: "f1",
    size: "10",
    attachedFrom: "2026-12-01",
    attachedTo: "2026-12-31T00:00Z",
    ask: "order",
    required: "false",
  });
});

test("get-form-response-file: returns the bytes as base64", async () => {
  const { ctx, calls } = mockCtx([{ body: "hello", headers: { "content-type": "image/png" } }]);
  expect(await action("get-form-response-file").execute({ response: "s1", file: "f 1" }, ctx)).toEqual({
    id: "f 1",
    contentType: "image/png",
    size: 5,
    content: "aGVsbG8=",
  });
  expect(new URL(calls[0].url).pathname).toBe("/v1/forms/submissions/s1/files/f%201");
  const missing = mockCtx([{ status: 404, body: { error: "FILE_NOT_FOUND" } }]);
  await expect(action("get-form-response-file").execute({ response: "s1", file: "x" }, missing.ctx)).rejects.toThrow();
});

test("form-response-changed: Submitted by default, any of the three when picked", async () => {
  const events = async (params: Record<string, unknown>) => {
    const { ctx, calls } = mockCtx([{ status: 201, body: { id: "wh_1" } }]);
    await formResponseChanged.onSubscribe!({ params, ...SUB }, ctx);
    return JSON.parse(calls[0].body!).events;
  };
  expect(await events({})).toEqual(["form.submitted"]);
  expect(await events({ actions: ["accepted", "changes_requested"] })).toEqual(["form.accepted", "form.changes_requested"]);
});

test("form-response-changed: the run gets the response with its answers", async () => {
  const sample = formResponseChanged.sample as { urn: string; id: string };
  const response = { id: sample.id, formId: "f1", answers: { ok: true } };
  const { ctx, calls } = mockCtx([{ body: response }]);
  const resourcePath = sample.urn.slice(sample.urn.indexOf(":/") + 1);
  const [event] = await deliver(formResponseChanged, {
    raw: {
      body: {
        id: "trg_1",
        action: "form.submitted",
        timestamp: "2027-01-01T00:00:00.000Z",
        urn: sample.urn,
        context: { companyId: "co_1", service: "cohost-falcon", resourcePath },
      },
    },
    params: {},
    state: { webhookId: "wh_1" },
    subscriptionId: "sub_1",
  }, ctx);
  expect(new URL(calls[0].url).pathname).toBe(`/v1/forms/submissions/${sample.id}`);
  expect(event).toMatchObject({ type: "form", id: sample.id, action: "form.submitted", data: response });
});
