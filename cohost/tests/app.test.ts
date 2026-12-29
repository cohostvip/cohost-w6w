/**
 * App-manifest invariants. These guard the property that matters most about the
 * action set: it is a faithful, non-colliding mirror of Cohost's backend-ops endpoints —
 * the cart-session/checkout endpoints are deliberately excluded, see `index.ts`.
 */
import { expect, test } from "vitest";
import app from "../index.ts";

test("action keys are unique", () => {
  const keys = app.actions.map((a) => a.key);
  expect(new Set(keys).size).toBe(keys.length);
});

test("the action set is the size the README says", () => {
  // The `format` actions are local conversions; the `urn` ones have their own README section.
  expect(app.actions.filter((a) => a.resource !== "format" && a.resource !== "urn")).toHaveLength(223);
});

test("every fetch action takes a friendly flag, off by default", () => {
  for (const action of app.actions) {
    const flag = action.params?.find((p) => p.key === "friendly");
    if (action.type === "read" || action.type === "search") {
      expect(flag, `${action.key} has the friendly flag`).toMatchObject({ type: "boolean", default: false });
      expect(flag?.required, `${action.key} friendly flag is optional`).toBeFalsy();
    } else {
      expect(flag, `${action.key} has no friendly flag`).toBeUndefined();
    }
  }
});

test("every action is fully declared", () => {
  for (const action of app.actions) {
    expect(action.key, `${action.key} key is kebab-case`).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(action.title, `${action.key} has a title`).toBeTruthy();
    expect(action.description, `${action.key} has a description`).toBeTruthy();
    expect(action.resource, `${action.key} has a resource`).toBeTruthy();
    expect(action.output, `${action.key} declares output`).toBeTruthy();
    expect(typeof action.execute, `${action.key} has an execute hook`).toBe("function");
  }
});

test("every required select has a default", () => {
  // The step form shows a select's first option when it holds no value, but stores nothing:
  // a required select without a default looks filled yet keeps the step's Next disabled.
  for (const action of app.actions) {
    for (const p of action.params ?? []) {
      if (p.required && Array.isArray(p.options) && p.options.length) {
        expect(p.default, `${action.key}.${p.key} has a default`).toBeDefined();
      }
    }
  }
});

test("an optional select without a default shows an empty choice first", () => {
  for (const action of app.actions) {
    for (const p of action.params ?? []) {
      if (p.type !== "select" || p.required || p.default !== undefined || !Array.isArray(p.options)) continue;
      expect(p.options[0], `${action.key}.${p.key}`).toEqual({ value: "", label: "Not set" });
    }
  }
});

test("required params come before optional ones in every form", () => {
  for (const action of app.actions) {
    const flags = (action.params ?? []).map((p) => p.required === true);
    const lastRequired = flags.lastIndexOf(true);
    const firstOptional = flags.indexOf(false);
    if (lastRequired !== -1 && firstOptional !== -1) {
      expect(firstOptional, `${action.key} params are ordered`).toBeGreaterThan(lastRequired);
    }
  }
});

test("write actions declare an idempotency stance", () => {
  for (const action of app.actions) {
    if (action.type === "perform") {
      expect(typeof action.idempotent, `${action.key} declares idempotent`).toBe("boolean");
    }
  }
});

test("actions that create or send are not marked idempotent", () => {
  const unsafe = [
    "create-event",
    "create-event-tickets",
    "create-coupon",
    "create-organizer",
    "send-order-confirmation",
    "refund-order",
    "approve-refund-request",
    "bump-ticket-price",
    "send-form",
    "api-request",
  ];
  for (const key of unsafe) {
    const action = app.actions.find((a) => a.key === key);
    expect(action, `${key} exists`).toBeDefined();
    expect(action!.idempotent, `${key} is not idempotent`).toBe(false);
  }
});
