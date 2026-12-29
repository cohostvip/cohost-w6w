import { expect, test } from "vitest";
import app from "../../index.ts";
import { eventOptions, formOptions, ticketOptions } from "../../lib/pickers.ts";
import { mockCtx } from "../_helpers.ts";

const action = (key: string) => app.actions.find((a) => a.key === key)! as any;
const param = (key: string, name: string) => action(key).params.find((p: any) => p.key === name);
const ask = (fields: string[], form: Record<string, unknown> = {}) => ({ reason: "init" as const, form, fields, unresolved: [] });

test("every single Event field is a picker, and a Ticket field waits for it", () => {
  for (const a of app.actions as any[]) {
    const event = a.params?.find((p: any) => ["event", "eventId"].includes(p.key) && p.type === "string");
    if (!event) continue;
    expect(event.options?.source, a.key).toBe("resolveFields");
    expect(event.config?.allowCustom, a.key).toBe(true);
    expect(a.resolveFields, a.key).toBeTypeOf("function");
    const ticket = a.params.find((p: any) => ["ticket", "offeringId"].includes(p.key));
    if (!ticket) continue;
    expect(ticket.options, a.key).toEqual({ source: "resolveFields", refreshOn: [event.key] });
    expect(ticket.showIf, a.key).toEqual({ field: event.key, truthy: true });
  }
});

test("a form with any dynamic field has the hook that fills it", () => {
  for (const a of app.actions as any[]) {
    if (a.params?.some((p: any) => p.options?.source === "resolveFields")) expect(a.resolveFields, a.key).toBeTypeOf("function");
  }
});

test("events: the next one first, then the latest past one; the label has the local date and an unusual status", () => {
  const now = Date.parse("2027-01-10T00:00:00Z");
  const event = (id: string, start: string, status = "live") => ({ id, name: `Event ${id}`, start, tz: "America/New_York", status });
  const options = eventOptions({
    results: [
      event("old", "2026-01-01T20:00:00Z", "ended"),
      event("far", "2027-06-01T20:00:00Z", "draft"),
      event("recent", "2027-01-02T02:00:00Z", "ended"),
      event("next", "2027-01-11T20:00:00Z"),
      { id: "undated", name: " " },
    ],
  }, now);
  expect(options.map((o) => o.label)).toEqual([
    "Event next · Jan 11, 2027",
    "Event far · Jun 1, 2027 · draft",
    "Event recent · Jan 1, 2027",
    "Event old · Jan 1, 2026",
    "undated",
  ]);
  expect(eventOptions(null)).toEqual([]);
});

test("tickets: a status other than live is named, deleted ones are left out", () => {
  expect(ticketOptions([
    { id: "t1", name: "General Admission", status: "live" },
    { id: "t2", name: "VIP", status: "sold-out" },
    { id: "t3", name: "Gone", status: "deleted" },
  ]).map((o) => [o.value, o.label])).toEqual([["t1", "General Admission"], ["t2", "VIP · sold-out"]]);
});

test("options that would read the same carry their id", () => {
  expect(ticketOptions([{ id: "t1", name: "VIP" }, { id: "t2", name: "VIP" }, { id: "t3", name: "GA" }]).map((o) => o.label))
    .toEqual(["VIP · t1", "VIP · t2", "GA"]);
});

test("List Orders loads your events, then the tickets of the chosen one", async () => {
  const { ctx, calls } = mockCtx([
    { body: { status: "ok", data: { results: [{ id: "e1", name: "Gala" }] } } },
    { body: { status: "ok", data: [{ id: "t1", name: "VIP", status: "live" }] } },
  ]);
  const { resolveFields } = action("list-orders");
  expect((await resolveFields(ask(["event"]), ctx)).fields.event.options[0].value).toBe("e1");
  expect(new URL(calls[0].url).pathname).toBe("/v1/events");
  expect((await resolveFields(ask(["ticket"], { event: "urn:1:co:cohost-falcon:/events/e1" }), ctx)).fields.ticket.options[0].value).toBe("t1");
  expect(calls[1].url).toContain("/v1/events/e1/tickets?status=all");
});

test("no event, or several, asks for no tickets", async () => {
  const { ctx, calls } = mockCtx();
  const { resolveFields } = action("list-orders");
  expect(await resolveFields(ask(["ticket"]), ctx)).toEqual({ fields: { ticket: { options: [] } } });
  expect(await resolveFields(ask(["ticket"], { event: "a,b" }), ctx)).toEqual({ fields: { ticket: { options: [] } } });
  expect(calls).toHaveLength(0);
});

test("a channel's form lists the events on that channel, all pages of them", async () => {
  const page = (id: string) => ({ body: { status: "ok", data: { items: [{ id, name: id }], total: 150 } } });
  const { ctx, calls } = mockCtx([page("a"), page("b")]);
  const out = await action("remove-channel-event").resolveFields(ask(["event"], { channelId: "ch 1" }), ctx);
  expect(out.fields.event.options.map((o: any) => o.value)).toEqual(["a", "b"]);
  expect(calls.map((c) => new URL(c.url).searchParams.get("offset"))).toEqual(["0", "100"]);
  expect(new URL(calls[0].url).pathname).toBe("/v1/company/sales-channels/ch%201/events");
  expect(param("remove-channel-event", "event").options.refreshOn).toEqual(["channelId"]);
});

test("a failed list is that field's error", async () => {
  const { ctx } = mockCtx([{ status: 403, body: { error: "no" } }]);
  const out = await action("list-orders").resolveFields(ask(["event"]), ctx);
  expect(out.fields.event.error).toBeTruthy();
});

test("a ticket left behind by a cleared event is refused, not silently applied", async () => {
  const { ctx, calls } = mockCtx();
  await expect(action("list-orders").execute({ ticket: "t1" }, ctx)).rejects.toThrow("Ticket: choose its event too.");
  expect(calls).toHaveLength(0);
});

test("List Orders keeps only the common filters in the main form", () => {
  const main = action("list-orders").params.filter((p: any) => !p.advanced).map((p: any) => p.key);
  expect(main).toEqual(["status", "search", "startDate", "endDate", "event", "ticket", "page", "size"]);
});

test("List Events filters by start date in the main form, not by running day", () => {
  const main = action("list-events").params.filter((p: any) => !p.advanced).map((p: any) => p.key);
  expect(main).toEqual(["status", "startFrom", "startTo", "tags", "page", "size"]);
});

test("fields sharing a row are next to each other in the same part of the form", () => {
  for (const a of app.actions as any[]) {
    for (const part of [false, true]) {
      const rows = a.params.filter((p: any) => (!!p.advanced && !p.required) === part).map((p: any) => p.row);
      const runs = rows.filter((r: any, i: number) => r && r !== rows[i - 1]);
      expect(new Set(runs).size, a.key).toBe(runs.length);
    }
  }
});

test("every Form field is a picker that also takes a typed ID", () => {
  const withForm = (app.actions as any[]).filter((a) => a.params?.some((p: any) => p.key === "form" && p.type === "string"));
  expect(withForm.map((a) => a.key)).toEqual(expect.arrayContaining(["list-events", "list-form-events", "get-form", "list-form-attachments"]));
  for (const a of withForm) {
    const form = param(a.key, "form");
    expect(form.options, a.key).toEqual({ source: "resolveFields" });
    expect(form.config?.allowCustom, a.key).toBe(true);
    expect(a.resolveFields, a.key).toBeTypeOf("function");
  }
});

test("forms load page by page", async () => {
  const page = (id: string, nextCursor: string | null) =>
    ({ body: { status: "ok", data: { forms: [{ id, name: "Waiver", publishedVersion: 1 }], nextCursor } } });
  const { ctx, calls } = mockCtx([page("f1", "f1"), page("f2", null)]);
  const out = await action("list-events").resolveFields(ask(["form"]), ctx);
  expect(out.fields.form.options.map((o: any) => o.label)).toEqual(["Waiver · f1", "Waiver · f2"]);
  expect(calls.map((c) => new URL(c.url).searchParams.get("cursor"))).toEqual([null, "f1"]);
});

test("a form never published is named a draft", () => {
  expect(formOptions([{ id: "f1", name: "Waiver", publishedVersion: null }]).map((o) => o.label)).toEqual(["Waiver · draft"]);
});

test("List Events and List Events With Form filter by the form", async () => {
  for (const key of ["list-events", "list-form-events"]) {
    const { ctx, calls } = mockCtx([{ body: { status: "ok", data: [{ id: "e1" }], pagination: { total: 1 } } }]);
    const out = await action(key).execute({ form: "f1" }, ctx);
    const url = new URL(calls[0].url);
    expect([url.pathname, url.searchParams.get("formId"), url.searchParams.has("form")], key).toEqual(["/v1/events", "f1", false]);
    expect(out.results, key).toEqual([{ id: "e1" }]);
  }
  await expect(action("list-form-events").execute({}, mockCtx().ctx)).rejects.toThrow("Form ID is required.");
});
