import { expect, test } from "vitest";
import app from "../index.ts";
import diceToCohost from "../actions/dice-to-cohost.ts";
import type { Converted } from "../lib/resolve.ts";
import { URN, context, freeRsvp } from "./fixtures.ts";

// Actions are pure transforms: no HookContext needed.
const ctx = undefined as never;

test("every action is an offline, no-auth, idempotent perform action", () => {
  expect(app.actions.map((action) => action.key)).toEqual(["dice-to-cohost"]);
  for (const action of app.actions) {
    expect(action.type).toBe("perform");
    expect(action.requiresAuth).toBe(false);
    expect(action.idempotent).toBe(true);
  }
});

test("dice-to-cohost: the company is hidden and defaults to this account; data and connection are required", () => {
  const params = diceToCohost.params ?? [];
  const byKey = (key: string) => params.find((param) => param.key === key) as Record<string, unknown> | undefined;

  expect(byKey("data")?.required).toBe(true);
  expect(byKey("connectionId")?.required).toBe(true);
  expect(byKey("companyId")).toMatchObject({ required: true, hidden: true, default: "{{ const.account_id }}" });
  expect(byKey("enrich")).toMatchObject({ type: "boolean", default: false });
  const advanced = byKey("advanced") as { type: string; collapsed: boolean; children: Array<{ key: string }> };
  expect(advanced).toMatchObject({ type: "section", collapsed: true });
  expect(advanced.children.map((child) => child.key)).toEqual(["orderNumberPrefix"]);
});

test("dice-to-cohost: converts an order with the step's company, connection and options", async () => {
  const out = (await diceToCohost.execute(
    { ...context, data: freeRsvp(), enrich: true, orderNumberPrefix: "DICE-" },
    ctx,
  )) as Converted;

  expect(out).toMatchObject({
    type: "order",
    urn: `${URN}/orders/T3JkZXI6NjE1MjI4MDU%3D`,
    data: { order: { orderNumber: "DICE-61522805" }, source: { system: "dice" } },
  });
  expect(out.data.attendees).toHaveLength(1);
});

test("dice-to-cohost: no enrichment unless asked", async () => {
  const out = (await diceToCohost.execute({ ...context, data: freeRsvp() }, ctx)) as Converted;

  expect(out.data).not.toHaveProperty("attendees");
  expect(out.data.order.orderNumber).toBe("61522805");
});
