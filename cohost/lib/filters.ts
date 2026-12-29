/**
 * Query building shared by every list action: the named filters of the form plus **Other Filters**,
 * a JSON object of any filter the form does not name, sent to the API as is.
 */
import type { Param } from "@w6w/types";
import { resourceId } from "./resource-id.ts";
import type {} from "./w6w-fields.ts";

type QueryValue = string | number | boolean | undefined;

/** The escape hatch at the end of every list form. */
export const otherFiltersParam: Param = {
  key: "filters",
  label: "Other Filters",
  type: "json",
  advanced: true,
  hint: 'Any other filter the API takes, as JSON: {"name": "value"}. A field filled in above wins.',
};

export interface OtherFiltersInput {
  filters?: Record<string, unknown> | string;
}

const isUnset = (v: unknown): boolean => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** A `json` param's value: already parsed, or the text an expression produced. */
export function jsonValue(label: string, value: unknown): unknown {
  if (typeof value !== "string") return value;
  if (value.trim() === "") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    throw new TypeError(`${label}: not valid JSON.`);
  }
}

/** A `json` param that must hold an object. */
export function jsonObject(label: string, value: unknown): Record<string, unknown> {
  const parsed = jsonValue(label, value);
  if (isUnset(parsed)) return {};
  if (typeof parsed !== "object" || Array.isArray(parsed)) throw new TypeError(`${label}: expected a JSON object.`);
  return parsed as Record<string, unknown>;
}

/** `a, b` or `["a", "b"]` → `a,b`. */
export function csv(value: unknown): string | undefined {
  if (isUnset(value)) return undefined;
  const parts = (Array.isArray(value) ? value : String(value).split(",")).map((v) => String(v).trim()).filter(Boolean);
  return parts.length ? parts.join(",") : undefined;
}

/** A date field's text. A step's whole date object (the Now step's output, a friendly date) gives its time. */
export function dateText(label: string, value: unknown): string {
  if (typeof value !== "object" || value === null) return String(value).trim();
  const { iso, utc } = value as { iso?: unknown; utc?: unknown };
  const time = iso ?? utc;
  if (typeof time === "string" && time) return time.trim();
  throw new TypeError(`${label}: expected a date, not an object. Pick the date inside it.`);
}

/** A date-time with no zone (what the form's picker stores) is UTC, like every time Cohost returns. */
export function utc(value: unknown, label = "Date"): string | undefined {
  if (isUnset(value)) return undefined;
  const text = dateText(label, value);
  return /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(text) ? `${text.replace(" ", "T")}Z` : text;
}

/** Event ids, `evt_…` ids or URNs, one or several → the `evt_…` ids an order's context is keyed by. */
export function eventContextIds(value: unknown): string | undefined {
  return csv(value)
    ?.split(",")
    .map((v) => resourceId(v, "events"))
    .map((id) => (id.startsWith("evt_") ? id : `evt_${id}`))
    .join(",");
}

/** Other Filters first, then the named filters that hold a value. */
export function filterQuery(filters: unknown, named: Record<string, unknown>): Record<string, QueryValue> {
  const out: Record<string, QueryValue> = {};
  for (const source of [jsonObject("Other Filters", filters), named]) {
    for (const [key, value] of Object.entries(source)) {
      if (isUnset(value)) continue;
      out[key] = Array.isArray(value)
        ? csv(value)
        : typeof value === "object"
        ? JSON.stringify(value)
        : (value as QueryValue);
    }
  }
  return out;
}
