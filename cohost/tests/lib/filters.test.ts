import { expect, test } from "vitest";
import { csv, eventContextIds, filterQuery, utc } from "../../lib/filters.ts";
import { targetId } from "../../lib/target.ts";
import type { OutputField } from "@w6w/types";
import app from "../../index.ts";

test("Other Filters are sent as is; a filled-in field wins, an empty one does not", () => {
  expect(filterQuery('{"a":1,"b":["x","y"],"c":{"d":1},"e":null}', { a: "form", b: "" })).toEqual({
    a: "form",
    b: "x,y",
    c: '{"d":1}',
  });
  expect(filterQuery("", {})).toEqual({});
  expect(() => filterQuery("[1]", {})).toThrow("Other Filters: expected a JSON object.");
  expect(() => filterQuery("{a", {})).toThrow("Other Filters: not valid JSON.");
});

test("a time without a zone is UTC; a date or a zoned time is left alone", () => {
  expect(utc("2027-01-02T10:00")).toBe("2027-01-02T10:00Z");
  expect(utc("2027-01-02 10:00:30")).toBe("2027-01-02T10:00:30Z");
  expect(utc("2027-01-02")).toBe("2027-01-02");
  expect(utc("2027-01-02T10:00-05:00")).toBe("2027-01-02T10:00-05:00");
});

test("a date field takes a step's whole date object, and names the field for any other object", () => {
  expect(utc({ iso: "2027-01-02T10:00:00.000Z", epoch: 1 })).toBe("2027-01-02T10:00:00.000Z");
  expect(utc({ kind: "date", utc: "2027-01-02T10:00:00Z" })).toBe("2027-01-02T10:00:00Z");
  expect(() => utc({ id: "e1" }, "Ordered After")).toThrow("Ordered After: expected a date, not an object.");
});

test("ids: lists, order contexts and form targets", () => {
  expect(csv(["a", " b "])).toBe("a,b");
  expect(eventContextIds("e1, evt_e2, urn:1:co:cohost-falcon:/events/e3")).toBe("evt_e1,evt_e2,evt_e3");
  expect(targetId("ord_1")).toBe("ord_1");
  expect(targetId("urn:1:co:cohost-falcon:/events/e1/tickets/t1")).toBe("off_t1");
  expect(() => targetId("urn:1:co:cohost-falcon:/coupons/c1")).toThrow(/cannot|not something/);
});

test("every list action takes Other Filters", () => {
  const lists = app.actions.filter((a) => (a.output as OutputField[]).some((f) => f.key === "results") && a.type !== "perform");
  expect(lists.length).toBeGreaterThan(40);
  const without = lists.filter((a) => !a.params?.some((p) => p.key === "filters")).map((a) => a.key);
  expect(without).toEqual([]);
});

test("paging fields and date ranges share a row", () => {
  for (const action of app.actions) {
    const params = (action.params ?? []) as Array<{ key: string; row?: string }>;
    for (const [a, b] of [["page", "size"], ["startDate", "endDate"], ["limit", "offset"]]) {
      const [x, y] = [params.find((p) => p.key === a), params.find((p) => p.key === b)];
      if (!x || !y || action.type === "perform") continue;
      expect(x.row, `${action.key}: ${a} has a row`).toBeTruthy();
      expect(y.row, `${action.key}: ${a} + ${b}`).toBe(x.row);
    }
  }
});
