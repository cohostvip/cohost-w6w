/**
 * Inputs to a connection's source URN (`urn:1:<company>:<connection>:<path>`, built by
 * `shared/urn.ts`): the resource path a URI names, and the id of the connection it came from.
 */

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The canonical resource path a URI names: `/events/1234` as is, or the path of an API URL
 * (`https://api.example.com/events/1234/` → `/events/1234`). The query, fragment and a trailing
 * slash are dropped, and each segment is encoded once, as the transformers stamp source ids.
 * An API version prefix (`/v1`, `/v3`) is kept: pass the path the connection's own URNs use.
 */
export function resourcePathOf(resourceUri: unknown): string {
  const invalid = () =>
    new TypeError(`Resource URI: expected a path like /events/1234 or the resource's URL, got ${JSON.stringify(resourceUri)}.`);
  if (typeof resourceUri !== "string" || !resourceUri.trim()) throw invalid();
  const raw = resourceUri.trim();
  let path: string;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try {
      path = new URL(raw).pathname;
    } catch {
      throw invalid();
    }
  } else if (raw.startsWith("/")) {
    path = raw.replace(/[?#].*$/, "");
  } else {
    throw invalid();
  }
  const segments = path.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((s) => s === "." || s === "..")) throw invalid();
  return "/" + segments.map(encodeSegment).join("/");
}

function encodeSegment(segment: string): string {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // A lone `%` is not an escape: encode the segment as written.
  }
  return encodeURIComponent(decoded);
}

/**
 * The id of a connection as a workflow hands it over: a bound connection
 * (`{{ connections.<name> }}` → `{ id, app, name, … }`), a step's meta
 * (`{{ steps.<id>.meta }}` → `{ connectionId, … }`), the whole step (`{{ steps.<id> }}`),
 * or the `conn_…` id itself. A JSON-encoded object is read the same way.
 */
export function connectionIdOf(connection: unknown): string {
  let value = connection;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text.startsWith("{")) {
      if (!text) throw missingConnection();
      return text;
    }
    try {
      value = JSON.parse(text);
    } catch {
      throw missingConnection();
    }
  }
  if (!isObject(value)) throw missingConnection();
  const meta = isObject(value.meta) ? value.meta : undefined;
  for (const candidate of [value.connectionId, meta?.connectionId, value.id]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  if ("connectionId" in value || (meta && "connectionId" in meta)) {
    throw new TypeError("Connection: that step ran without a connection. Pick a step that uses one, or a bound connection.");
  }
  throw missingConnection();
}

const missingConnection = () =>
  new TypeError(
    "Connection: expected a bound connection ({{ connections.<name> }}), a step's meta ({{ steps.<id>.meta }}) or a connection id (conn_…)."
  );
