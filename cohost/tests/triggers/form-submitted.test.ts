import { expect, test } from "vitest";
import formSubmitted from "../../triggers/form-submitted.ts";
import { deliver, mockCtx } from "../_helpers.ts";

const subscribe = async (actions?: string[]) => {
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: { id: "wh_1" } } }]);
  const state = await formSubmitted.onSubscribe!(
    { params: { actions }, subscriptionId: "sub_1", callbackUrl: "https://example.com/hook", hostUrl: "https://example.com" },
    ctx,
  );
  return { state, body: JSON.parse(calls[0].body!) };
};

test("subscribes to submitted unless other actions are picked", async () => {
  expect((await subscribe()).body.events).toEqual(["form.submitted"]);
  const picked = await subscribe(["accepted", "changes_requested"]);
  expect(picked.body.events).toEqual(["form.accepted", "form.changes_requested"]);
  expect(picked.state).toEqual({ webhookId: "wh_1" });
  await expect(subscribe(["deleted"])).rejects.toThrow(/Unknown value/);
});

test("hands the workflow the answers and the plain id of who gave them", async () => {
  const urn = "urn:1:co_1:cohost-falcon:/formSubmissions/s1";
  const ping = {
    id: "trg_1",
    action: "form.submitted",
    timestamp: "2026-12-26T00:00:00.000Z",
    urn,
    context: { companyId: "co_1", service: "cohost-falcon", resourcePath: "/formSubmissions/s1" },
  };
  const { ctx, calls } = mockCtx([{ body: { status: "ok", data: { id: "s1", subject: "ord_o1", answers: { size: "M" } } } }]);
  const [event] = await deliver(
    formSubmitted,
    { raw: { body: ping }, params: {}, state: { webhookId: "wh_1" }, subscriptionId: "sub_1" },
    ctx,
  );
  expect(new URL(calls[0].url).pathname).toBe("/v1/forms/submissions/s1");
  expect(event).toMatchObject({
    type: "form",
    id: "s1",
    data: { answers: { size: "M" }, subjectType: "order", subjectId: "o1" },
    meta: { eventId: null },
  });
});
