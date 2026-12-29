/**
 * One action per API endpoint, declared as data. The older actions each have a file with their own
 * `execute`; these endpoints need no logic beyond "put each param where the API expects it", so
 * they are tables (`actions/forms.ts`, `actions/waitlists.ts`, …) over this one function.
 *
 * Where a param goes: into the path when the path names it (`/forms/{form}`), else into the query of
 * a `GET`, else into the JSON body. `in` overrides that, `as` renames it on the wire.
 *
 * What an action returns follows the app's conventions: a bare array is `{ results }`, a list the
 * API nests under a name (`{ forms, nextCursor }`, set `list: "forms"`) becomes
 * `{ results, nextCursor }`, and an empty answer is `{ deleted: true, id }` / `{ success: true }`.
 */
import type { ActionDefinition, AnyActionDefinition, OutputField, Param } from "@w6w/types";
import { channelIdParam, resolveChannelFields } from "./channels.ts";
import { CohostClient } from "./client.ts";
import { csv, dateText, eventContextIds, filterQuery, jsonObject, jsonValue, otherFiltersParam, utc } from "./filters.ts";
import { DEFAULT_PAGE_SIZE, paginationParams } from "./params.ts";
import { resourceId } from "./resource-id.ts";
import { targetId } from "./target.ts";
import type {} from "./w6w-fields.ts";
import type { OutputField as NestedOutputField } from "./w6w-triggers.ts";

export interface EndpointParam extends Param {
  /** Where the value goes, when not where the endpoint's defaults put it. */
  in?: "query" | "body";
  /** The API's name for it, when the param key differs. */
  as?: string;
  /** Accept a URN ending in `/<collection>/<id>`. */
  collection?: string;
  /**
   * `target`: a prefixed id or URN. `targets`: a list of them. `list`: `a, b` → `["a", "b"]`.
   * `csv`: ids or URNs → `a,b`. `eventContext`: event ids or URNs → `evt_a,evt_b`.
   * `eventTime`: a time sent as typed, which the API reads in the event's own timezone.
   * `amount`: `500` (major units) or `USD,50000` (cents), sent as typed.
   */
  format?: "target" | "targets" | "list" | "csv" | "eventContext" | "eventTime" | "amount";
}

export interface EndpointSpec {
  key: string;
  resource: string;
  title: string;
  description: string;
  /** `GET /forms/{form}` — the method and path, with params in braces. */
  endpoint: `${"GET" | "POST" | "PUT" | "PATCH" | "DELETE"} /${string}`;
  params?: EndpointParam[];
  /** Sent with every call. */
  query?: Record<string, string>;
  /** Repeating the call changes nothing more. Defaults to true except for `POST`. */
  idempotent?: boolean;
  /** The API's name for the array in a list answer; `""` for a bare array. Makes this a list action. */
  list?: string;
  /** Rearrange the body the params make, for an endpoint that nests it. */
  shape?: (body: Record<string, unknown>) => unknown;
  /** The API replaces the whole record: start from the stored one, so unset fields keep their value. */
  replaces?: boolean;
  /** Fields left out of the result: a secret has no place in a run's log. */
  omit?: string[];
  /** Let the caller add body fields the form does not name. */
  otherFields?: boolean;
  output: NestedOutputField[];
}

/** Any body field the form does not name. */
const otherFieldsParam: Param = {
  key: "fields",
  label: "Other Fields",
  type: "json",
  advanced: true,
  hint: "Any other field the API takes, as a JSON object; null clears a field. A field filled in above wins.",
};

function wireValue(param: EndpointParam, value: unknown): unknown {
  if (value === undefined || value === null || value === "") return undefined;
  if (param.format === "target") return targetId(value);
  if (param.format === "targets") return csv(value)?.split(",").map(targetId);
  if (param.format === "list") return csv(value)?.split(",");
  if (param.format === "eventContext") return eventContextIds(value);
  if (param.format === "csv") {
    return csv(value)?.split(",").map((v) => (param.collection ? resourceId(v, param.collection) : v)).join(",");
  }
  if (param.type === "json") return jsonValue(param.label, value);
  // The API reads a time without a zone on each event's own clock; `utc` would pin it to UTC.
  if (param.format === "eventTime") return dateText(param.label, value).replace(" ", "T");
  if (param.type === "datetime") return utc(value, param.label);
  if (param.format === "amount") {
    const amount = String(value).trim();
    if (/^[a-z]{3},\d+$/i.test(amount) || (amount && Number.isFinite(Number(amount)))) return amount;
    throw new TypeError(`${param.label}: expected an amount such as 500, or USD,50000 in cents.`);
  }
  if (param.type === "multiselect") return csv(value)?.split(",");
  if (param.type === "number") {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new TypeError(`${param.label}: expected a number.`);
    return number;
  }
  if (param.type === "boolean") return value === true || value === "true";
  return typeof value === "string" ? value.trim() : value;
}

function toParam({ in: _in, as: _as, collection: _collection, format: _format, ...param }: EndpointParam): Param {
  return param;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function endpoint(spec: EndpointSpec): AnyActionDefinition {
  const space = spec.endpoint.indexOf(" ");
  const method = spec.endpoint.slice(0, space);
  const template = spec.endpoint.slice(space + 1);
  const params = spec.params ?? [];
  const pathKeys = [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const isRead = method === "GET";
  const isList = spec.list !== undefined;

  // A path param the table forgot would otherwise only show up as a 404 at run time.
  for (const key of pathKeys) {
    if (!params.some((p) => p.key === key && p.required)) throw new Error(`${spec.key}: {${key}} needs a required param`);
  }

  const action: ActionDefinition<Record<string, unknown>> = {
    key: spec.key,
    type: isRead ? "read" : "perform",
    resource: spec.resource,
    title: spec.title,
    description: spec.description,
    ...(isRead ? {} : { idempotent: spec.idempotent ?? method !== "POST" }),
    params: [
      ...params.map(toParam),
      ...(isList ? [otherFiltersParam] : []),
      ...(spec.otherFields ? [otherFieldsParam] : []),
    ],
    output: spec.output as OutputField[],
    ...(params.some((p) => p.key === "channelId") ? { resolveFields: resolveChannelFields } : {}),

    async execute(input, ctx) {
      const query: Record<string, unknown> = { ...spec.query };
      let body: Record<string, unknown> = spec.otherFields ? jsonObject("Other Fields", input.fields) : {};
      let hasBody = !isRead && method !== "DELETE";
      const path = template.replace(/\{(\w+)\}/g, (_, key: string) => {
        const param = params.find((p) => p.key === key)!;
        const id = String(input[key] ?? "").trim();
        if (!id) throw new TypeError(`${param.label} is required.`);
        return encodeURIComponent(param.collection ? resourceId(id, param.collection) : id);
      });
      for (const param of params) {
        if (pathKeys.includes(param.key)) continue;
        let raw = input[param.key];
        // The attendee list pages only when a size is sent; a page alone would return every row.
        if (param.key === "size" && input.page && !raw && spec.query?.size === undefined) raw = DEFAULT_PAGE_SIZE;
        if (param.collection && !param.format && typeof raw === "string" && raw) {
          raw = resourceId(raw.trim(), param.collection);
        }
        const value = wireValue(param, raw);
        if (value === undefined) {
          // Sent without it, a filter would be ignored and the answer would hold everything.
          if (param.required) throw new TypeError(`${param.label} is required.`);
          continue;
        }
        if (param.in === "query" || (isRead && param.in !== "body")) query[param.as ?? param.key] = value;
        else {
          body[param.as ?? param.key] = value;
          hasBody = true;
        }
      }

      const client = new CohostClient(ctx);
      if (spec.replaces) {
        const stored = await client.request(path);
        if (!isObject(stored)) throw new Error(`${path} was not found.`);
        body = { ...stored, ...body };
      }
      ctx.log("info", `${method} ${path}`);
      let result = await client.request(path, {
        method,
        query: filterQuery(isList ? input.filters : undefined, query),
        ...(hasBody ? { body: spec.shape ? spec.shape(body) : body } : {}),
      });

      // `{ status: "ok" }` with no data is an empty answer too.
      if (isObject(result) && result.status === "ok" && Object.keys(result).length === 1) result = null;
      if (Array.isArray(result)) return { results: result };
      if (isList && isObject(result)) {
        // Already `{ results, pagination }`, or the array under the API's own name.
        if (!spec.list || spec.list === "results") return result;
        const { [spec.list]: results, ...rest } = result;
        return { results: results ?? [], ...rest };
      }
      const deleted = { deleted: true, ...(template.endsWith("}") ? { id: decodeURIComponent(path.split("/").at(-1)!) } : {}) };
      if (result === undefined || result === null) {
        if (method !== "DELETE") return isRead ? null : { success: true };
        return deleted;
      }
      if (!isObject(result)) return { result };
      for (const key of spec.omit ?? []) delete result[key];
      return spec.output.some((f) => f.key === "deleted") ? { ...deleted, ...result } : result;
    },
  };
  return action;
}

// ---- param shorthands ---------------------------------------------------------------------------

type Extra = Partial<EndpointParam>;
const of = (type: Param["type"]) => (key: string, label: string, extra: Extra = {}): EndpointParam => ({
  key,
  label,
  type,
  ...extra,
});

export const text = of("string");
export const longText = of("text");
export const number = of("number");
export const integer = (key: string, label: string, extra: Extra = {}) =>
  number(key, label, { validation: { integer: true, min: 0 }, ...extra });
export const flag = of("boolean");
export const datetime = of("datetime");
export const json = of("json");
export const id = (key: string, label: string, extra: Extra = {}) => text(key, label, { required: true, ...extra });

/** Options from `value` or `[value, label]`; a bare value's label is the value in sentence case. */
const optionsOf = (values: ReadonlyArray<string | readonly [string, string]>) =>
  values.map((v) => {
    if (typeof v !== "string") return { value: v[0], label: v[1] };
    const words = v.replace(/[_-]/g, " ");
    return { value: v, label: words[0].toUpperCase() + words.slice(1) };
  });
type Values = ReadonlyArray<string | readonly [string, string]>;

export const select = (key: string, label: string, values: Values, extra: Extra = {}): EndpointParam => ({
  key,
  label,
  type: "select",
  options: optionsOf(values),
  ...extra,
});
/** Pick any number; sent as `a,b` in a query, as an array in a body. */
export const multi = (key: string, label: string, values: Values, extra: Extra = {}): EndpointParam => ({
  key,
  label,
  type: "multiselect",
  options: optionsOf(values),
  config: { valueFormat: "csv" },
  ...extra,
});

export const eventId = id("event", "Event", { collection: "events" });
export const orderId = id("order", "Order (ID or URN)", { collection: "orders" });
/** A picker of your sales channels. */
export const channelId: EndpointParam = channelIdParam({ required: true });
export const ticketId = id("ticket", "Ticket", { collection: "tickets" });

export const direction = (row: string): EndpointParam =>
  select("order", "Order", [["asc", "Ascending"], ["desc", "Descending"]], { row, advanced: true });
export const dateRange = (from: string, to: string, extra: Extra = {}): EndpointParam[] => [
  datetime(from, "From", { row: "dates", hint: "On or after. UTC unless it names a zone.", ...extra }),
  datetime(to, "To", { row: "dates", hint: "Before this time.", ...extra }),
];
export const pages: EndpointParam[] = paginationParams;
export const limitOffset = (max: number): EndpointParam[] => [
  integer("limit", "Limit", { row: "page", hint: `Up to ${max}.`, validation: { integer: true, min: 1, max } }),
  integer("offset", "Offset", { row: "page", hint: "How many to skip." }),
];
export const cursor = text("cursor", "Cursor", { hint: "nextCursor from the previous page. Empty for the first page." });

// ---- output shorthands --------------------------------------------------------------------------

const field = (type: OutputField["type"]) => (key: string, label: string): NestedOutputField => ({ key, type, label });
export const out = {
  s: field("string"),
  n: field("number"),
  b: field("boolean"),
  o: field("object"),
  a: field("array"),
  results: (label: string, items?: NestedOutputField[]): NestedOutputField => ({
    key: "results",
    type: "array",
    label,
    ...(items ? { items } : {}),
  }),
  nextCursor: { key: "nextCursor", type: "string", label: "Next cursor (null on the last page)" } as NestedOutputField,
  pagination: [
    { key: "pagination.page", type: "number", label: "Page" },
    { key: "pagination.size", type: "number", label: "Page Size" },
    { key: "pagination.total", type: "number", label: "Total" },
  ] as NestedOutputField[],
  deleted: [
    { key: "deleted", type: "boolean", label: "Deleted" },
    { key: "id", type: "string", label: "ID" },
  ] as NestedOutputField[],
  success: [{ key: "success", type: "boolean", label: "Success" }] as NestedOutputField[],
};
