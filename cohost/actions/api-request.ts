import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { jsonObject, jsonValue } from "../lib/filters.ts";

interface Input {
  method: string;
  path: string;
  query?: unknown;
  body?: unknown;
}

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** Any Cohost endpoint this app has no action for, with the connection's own access. */
const apiRequest: ActionDefinition<Input> = {
  key: "api-request",
  type: "perform",
  resource: "api",
  title: "Call the Cohost API",
  description: "Call any Cohost API endpoint this app has no action for.",
  // GET repeats safely, the rest may not.
  idempotent: false,
  params: [
    {
      key: "method",
      label: "Method",
      type: "select",
      required: true,
      default: "GET",
      options: METHODS.map((value) => ({ value, label: value })),
    },
    { key: "path", label: "Path", type: "string", required: true, hint: "e.g. /events/evt_1/tickets. See docs.cohost.vip." },
    { key: "query", label: "Query", type: "json", hint: 'e.g. { "status": "live" }' },
    { key: "body", label: "Body", type: "json" },
  ],
  output: [{ key: "result", type: "object", label: "The API's answer" }],

  async execute(input, ctx) {
    const method = String(input.method ?? "GET").toUpperCase();
    if (!METHODS.includes(method)) throw new TypeError(`Method: expected one of ${METHODS.join(", ")}.`);
    const path = String(input.path ?? "").trim();
    // Only paths under the API: the request carries the connection's token.
    if (!/^\/(?!\/)/.test(path) || path.includes("\\") || /(^|\/)(\.|%2e){1,2}(\/|$|\?)/i.test(path)) {
      throw new TypeError("Path: start with /, relative to the API, e.g. /events.");
    }
    const body = method === "GET" || input.body === undefined || input.body === "" ? undefined : jsonValue("Body", input.body);
    ctx.log("info", `${method} ${path.split("?")[0]}`);
    const result = await new CohostClient(ctx).request(path, {
      method,
      query: jsonObject("Query", input.query) as Record<string, never>,
      ...(body === undefined ? {} : { body }),
    });
    return { result: result ?? null };
  },
};

export default apiRequest;
