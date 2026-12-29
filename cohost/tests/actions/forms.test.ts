import { describe, expect, test } from "vitest";
import app from "../../index.ts";
import { mockCtx, type MockResponse } from "../_helpers.ts";

const run = async (key: string, input: Record<string, unknown>, responses: MockResponse[] = [{ body: { status: "ok", data: {} } }]) => {
  const { ctx, calls, logs } = mockCtx(responses);
  const action = app.actions.find((a) => a.key === key)!;
  const out = await action.execute(input, ctx);
  const sent = calls.map((c) => {
    const url = new URL(c.url);
    return { call: `${c.method} ${url.pathname.replace("/v1", "")}${url.search}`, body: c.body ? JSON.parse(c.body) : null };
  });
  return { out: out as any, sent, logs };
};
const ok = (data: unknown): MockResponse => ({ body: { status: "ok", data } });
const refused = (status: number, code: string): MockResponse => ({
  status,
  body: { status: "error", code, error: { message: "no" } },
});

describe("send-form", () => {
  const link = { id: "l1", subject: "ord_o1", url: "https://cohost.vip/respond#cfl_secret", token: "cfl_secret" };

  test("asks an order by its plain id and hands on the link, which is never logged", async () => {
    const answer = { formId: "f1", target: "ord_o1", alreadyAsked: false, status: "missing", link };
    const { out, sent, logs } = await run("send-form", { formId: "f1", targetType: "order", target: "o1" }, [ok(answer)]);
    expect(sent).toEqual([{ call: "POST /forms/f1/send", body: { target: "ord_o1" } }]);
    expect(out).toEqual(answer);
    expect(JSON.stringify(logs)).not.toContain("secret");
  });

  test.each([
    [{ targetType: "attendee", target: "i1.0" }, "att_i1.0"],
    [{ targetType: "order", target: "att_i1.0" }, "att_i1.0"],
    [{ target: "o1" }, "ord_o1"],
    [{ target: "urn:1:co_1:cohost-falcon:/orders/o1" }, "ord_o1"],
    [{ target: "urn:1:co_1:cohost-falcon:/events/e1/attendees/i1.0" }, "att_i1.0"],
  ])("names %o as %s", async (input, target) => {
    const { sent } = await run("send-form", { formId: "f1", ...input });
    expect(sent[0].body.target).toBe(target);
  });

  test("turns days into a date Cohost accepts, up to a full year", async () => {
    const { sent } = await run("send-form", { formId: "f1", target: "o1", expiresInDays: 365 });
    const days = (Date.parse(sent[0].body.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(364.99);
    expect(days).toBeLessThan(365);
  });

  test.each([
    [{ target: "evt_e1" }, /must be one of order, attendee, person/],
    [{ target: "urn:1:co_1:cohost-falcon:/coupons/c1" }, /cannot be asked/],
    [{ target: " " }, /Target ID: required/],
    [{ target: "o1", expiresInDays: 400 }, /from 1 to 365/],
  ])("refuses %o without calling Cohost", async (input, message) => {
    await expect(run("send-form", { formId: "f1", ...input }, [])).rejects.toThrow(message);
  });
});

describe("ask-form", () => {
  test.each([
    [{ targetType: "event", target: "e1" }, "evt_e1", "attendee"],
    [{ targetType: "ticket", target: "t1" }, "off_t1", "attendee"],
    [{ targetType: "order", target: "o1" }, "ord_o1", "self"],
    [{ targetType: "event", target: "e1", ask: "manual" }, "evt_e1", "manual"],
  ])("%o asks %s of %s", async (input, target, ask) => {
    const { out, sent } = await run("ask-form", { formId: "f1", ...input }, [ok({ id: "a1" })]);
    expect(sent).toEqual([{ call: "POST /forms/f1/attachments", body: { target, ask } }]);
    expect(out).toEqual({ id: "a1", alreadyAsked: false });
  });

  test("asking the same twice returns the ask that is there, not an inherited or different one", async () => {
    const row = { id: "a2", formId: "f1", target: "ord_o1", ask: "self", formName: "F", targetName: "#1", inherited: false };
    const { out, sent } = await run("ask-form", { formId: "f1", target: "ord_o1" }, [
      refused(409, "FORM_ALREADY_ATTACHED"),
      ok([{ ...row, id: "up", inherited: true }, { ...row, id: "other", formId: "f2" }, row]),
    ]);
    expect(sent[1].call).toBe("GET /forms/attachments?target=ord_o1");
    expect(out).toEqual({ id: "a2", formId: "f1", target: "ord_o1", ask: "self", alreadyAsked: true });
  });

  test("any other refusal fails the step", async () => {
    await expect(run("ask-form", { formId: "f1", target: "o1" }, [refused(409, "FORM_NOT_PUBLISHED")])).rejects.toThrow(
      /FORM_NOT_PUBLISHED/,
    );
  });
});

test.each([
  ["list-forms", { q: "wai", archived: true }, "GET /forms?q=wai&archived=true", null],
  ["get-form", { formId: "f1" }, "GET /forms/f1", null],
  ["get-form", { formId: "f1", which: "draft" }, "GET /forms/f1/draft", null],
  ["get-form", { formId: "f1", which: "number", version: 2 }, "GET /forms/f1/versions/2", null],
  ["create-form", { name: " W ", form: '{"type":"object"}', ui: {} }, "POST /forms", { name: "W", form: { type: "object" }, ui: {} }],
  ["update-form", { formId: "f1", archived: false }, "PATCH /forms/f1", { archived: false }],
  ["save-form-draft", { formId: "f1", form: {}, ui: {}, title: "T" }, "PUT /forms/f1/draft", { form: {}, ui: {}, title: "T" }],
  ["publish-form", { formId: "f1" }, "POST /forms/f1/publish", { requireResubmission: false }],
  ["list-form-asks", { targetType: "event", target: "e1", under: true }, "GET /forms/attachments?target=evt_e1&under=true", null],
  ["update-form-ask", { askId: "a1", required: false }, "PATCH /forms/attachments/a1", { required: false }],
  ["update-form-ask", { askId: "a1", clearAppliesFrom: true }, "PATCH /forms/attachments/a1", { appliesFrom: null }],
  ["exempt-from-form", { formId: "f1", target: "o1", reason: "VIP" }, "PUT /forms/f1/exemptions", { subject: "ord_o1", reason: "VIP" }],
  ["create-form-link", { targetType: "attendee", target: "i1.0" }, "POST /forms/links", { subject: "att_i1.0" }],
  ["list-form-links", { target: "o1" }, "GET /forms/links?subject=ord_o1", null],
  ["get-form-submission", { submissionId: "s1" }, "GET /forms/submissions/s1", null],
  ["review-form-submission", { submissionId: "s1", decision: "accept" }, "POST /forms/submissions/s1/review", { decision: "accept" }],
  ["delete-form-submission-files", { submissionId: "s1", reason: "done" }, "DELETE /forms/submissions/s1/files", { reason: "done" }],
])("%s %o → %s", async (key, input, call, body) => {
  const data = key === "list-forms" ? { forms: [], nextCursor: null } : {};
  const { sent } = await run(key, input, [ok(data)]);
  expect(sent).toEqual([{ call, body }]);
});

test("lists hand on plain ids a later step can use", async () => {
  const reqs = await run("list-form-requirements", { formId: "f1", status: "missing" }, [
    ok({ totals: { missing: 1 }, requirements: [{ subject: "att_i1.0" }], nextCursor: "c" }),
  ]);
  expect(reqs.sent[0].call).toBe("GET /forms/requirements?formId=f1&status=missing");
  expect(reqs.out).toEqual({
    totals: { missing: 1 },
    results: [{ subject: "att_i1.0", subjectType: "attendee", subjectId: "i1.0" }],
    nextCursor: "c",
  });
  const subs = await run("list-form-submissions", { target: "o1" }, [ok({ submissions: [{ subject: "ord_o1" }], nextCursor: null })]);
  expect(subs.sent[0].call).toBe("GET /forms/submissions?target=ord_o1");
  expect(subs.out.results[0]).toMatchObject({ subjectType: "order", subjectId: "o1" });
});

test.each([
  ["stop-asking-form", { askId: "x1" }, "/forms/attachments/x1", "FORM_ATTACHMENT_NOT_FOUND"],
  ["revoke-form-link", { linkId: "x1" }, "/forms/links/x1", "FORM_LINK_NOT_FOUND"],
  ["remove-form-exemption", { formId: "f1", exemptionId: "x1" }, "/forms/f1/exemptions/x1", "FORM_EXEMPTION_NOT_FOUND"],
])("%s can be repeated", async (key, input, path, gone) => {
  const first = await run(key, input, [ok(null)]);
  expect(first.sent[0].call).toBe(`DELETE ${path}`);
  expect(first.out).toEqual({ removed: true, id: "x1" });
  expect((await run(key, input, [refused(404, gone)])).out).toEqual({ removed: false, id: "x1" });
  await expect(run(key, input, [refused(403, "FORM_FORBIDDEN")])).rejects.toThrow(/FORM_FORBIDDEN/);
});

test.each([
  ["update-form", { formId: "f1" }, /Nothing to change/],
  ["update-form-ask", { askId: "a1" }, /Nothing to change/],
  ["list-form-asks", { formId: "f1", target: "o1" }, /either the form or the target/],
  ["list-form-requirements", {}, /form, the target, or both/],
  ["get-form", { formId: "f1", which: "number" }, /Version number/],
  ["create-form", { name: "W", form: "{", ui: {} }, /not valid JSON/],
  ["review-form-submission", { submissionId: "s1", decision: "request_changes" }, /what needs to change/],
])("%s refuses %o without calling Cohost", async (key, input, message) => {
  await expect(run(key, input, [])).rejects.toThrow(message);
});

describe("the form picker", () => {
  const resolve = (responses: MockResponse[], fields = ["formId"]) => {
    const { ctx, calls } = mockCtx(responses);
    const hook = app.actions.find((a) => a.key === "send-form")!.resolveFields!;
    return Promise.resolve(hook({ reason: "init", form: {}, fields, unresolved: [] }, ctx)).then((out) => ({ out, calls }));
  };

  test("reads every page and puts unpublished forms last", async () => {
    const { out, calls } = await resolve([
      ok({ forms: [{ id: "f1", name: "A draft", publishedVersion: null }], nextCursor: "f1" }),
      ok({ forms: [{ id: "f2", name: "Waiver", publishedVersion: 1 }], nextCursor: null }),
    ]);
    expect(new URL(calls[1].url).search).toBe("?cursor=f1");
    expect(out.fields.formId.options).toEqual([
      { value: "f2", label: "Waiver", description: "f2" },
      { value: "f1", label: "A draft", description: "not published · f1" },
    ]);
  });

  test("a refusal is the field's error, and other fields make no request", async () => {
    expect((await resolve([refused(403, "FORM_FORBIDDEN")])).out.fields.formId.error).toMatch(/403/);
    expect((await resolve([], ["other"])).out).toEqual({ fields: {} });
  });
});
