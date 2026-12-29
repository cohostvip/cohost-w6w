/**
 * Event, ticket and form pickers. Every action with an Event field gets a dropdown of the organizer's
 * events; a Ticket field next to it appears once an event is chosen and lists that event's tickets. A
 * Form field gets a dropdown of the company's forms.
 *
 * Applied once in `index.ts` over every action ({@link withPickers}), so a new action gets them by
 * naming its params `event` / `ticket` / `form`. `allowCustom` keeps a typed id, a URN or an expression legal.
 */
import type { AnyActionDefinition, HookContext, Option, Param } from "@w6w/types";
import { channelOptions, channelPath } from "./channels.ts";
import { CohostClient } from "./client.ts";
import { resourceId } from "./resource-id.ts";
import type { ResolveFieldsHook, ResolveFieldsOutput } from "./w6w-fields.ts";

const EVENT_KEYS = ["event", "eventId"];
const TICKET_KEYS = ["ticket", "offeringId"];
const FORM_KEY = "form";

/** The most options the host reads for one field. */
const MAX_OPTIONS = 1000;
/** The channel's event list serves at most this many at a time. */
const CHANNEL_PAGE = 100;
/** The host gives a dropdown ten seconds; past these, a form is typed by its id. */
const MAX_FORM_PAGES = 10;

type Row = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const rowsOf = (v: unknown): Row[] => {
  const list = Array.isArray(v) ? v : ((v as { results?: unknown; items?: unknown } | null)?.results ?? (v as Row | null)?.items);
  return Array.isArray(list) ? list.filter((r): r is Row => typeof r === "object" && r !== null && !!text(r.id)) : [];
};

/** `Jan 2, 2027`, in the event's own timezone. */
function dayOf(start: unknown, tz: unknown): string {
  const date = new Date(text(start));
  if (Number.isNaN(date.getTime())) return "";
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).format(date);
  try {
    return format(text(tz) || "UTC");
  } catch {
    return format("UTC");
  }
}

/** Statuses worth telling apart in the list; the date already says whether an event is over. */
const NOTABLE_EVENT = new Set(["draft", "queued", "canceled", "archived"]);

/** Two options reading the same get their id in the label: the dropdown shows nothing else. */
function distinct(options: Option[]): Option[] {
  const seen = new Map<string, number>();
  for (const { label } of options) seen.set(label, (seen.get(label) ?? 0) + 1);
  return options.map((o) => (seen.get(o.label)! > 1 ? { ...o, label: `${o.label} · ${o.value}` } : o));
}

/** Events as options: the next one first, then past ones from the latest back. The label carries the date. */
export function eventOptions(events: unknown, now = Date.now()): Option[] {
  const startOf = (e: Row) => Date.parse(text(e.start));
  const options = rowsOf(events)
    .sort((a, b) => {
      const [x, y] = [startOf(a), startOf(b)];
      if (Number.isNaN(x) || Number.isNaN(y)) return Number(Number.isNaN(x)) - Number(Number.isNaN(y));
      const [xPast, yPast] = [x < now, y < now];
      if (xPast !== yPast) return Number(xPast) - Number(yPast);
      return xPast ? y - x : x - y;
    })
    .slice(0, MAX_OPTIONS)
    .map((e) => {
      const id = text(e.id);
      const status = text(e.status);
      const label = [text(e.name) || id, dayOf(e.start, e.tz), NOTABLE_EVENT.has(status) ? status : ""];
      return { value: id, label: label.filter(Boolean).join(" · "), description: id };
    });
  return distinct(options);
}

/** Tickets as options, in the event's order; a status other than live is named. */
export const ticketOptions = (tickets: unknown): Option[] =>
  distinct(rowsOf(tickets)
    .filter((t) => t.status !== "deleted")
    .slice(0, MAX_OPTIONS)
    .map((t) => {
      const id = text(t.id);
      const status = text(t.status);
      return {
        value: id,
        label: [text(t.name) || id, status && status !== "live" ? status : ""].filter(Boolean).join(" · "),
        description: id,
      };
    }));

async function loadEvents(client: CohostClient, channelId: string): Promise<Option[]> {
  if (!channelId) {
    return eventOptions(
      await client.request("/events", { query: { mode: "edit", orderBy: "start", order: "desc", size: MAX_OPTIONS } }),
    );
  }
  const page = (offset: number) =>
    client.request<{ total?: number }>(channelPath(channelId, "events"), {
      query: { orderBy: "start", order: "desc", limit: CHANNEL_PAGE, offset },
    });
  const first = await page(0);
  const total = Math.min(first?.total ?? 0, MAX_OPTIONS);
  const offsets = [];
  for (let offset = CHANNEL_PAGE; offset < total; offset += CHANNEL_PAGE) offsets.push(offset);
  const rest = await Promise.all(offsets.map(page));
  return eventOptions([first, ...rest].flatMap(rowsOf));
}

async function loadTickets(client: CohostClient, event: string): Promise<Option[]> {
  // Several events typed by hand have no one ticket list.
  if (!event || event.includes(",")) return [];
  const id = resourceId(event, "events").replace(/^evt_/, "");
  return ticketOptions(await client.request(`/events/${encodeURIComponent(id)}/tickets`, { query: { status: "all" } }));
}

/** Forms as options, newest first; one never published says so. */
export const formOptions = (forms: unknown): Option[] =>
  distinct(rowsOf(forms).slice(0, MAX_OPTIONS).map((f) => {
    const id = text(f.id);
    return { value: id, label: [text(f.name) || id, f.publishedVersion ? "" : "draft"].filter(Boolean).join(" · "), description: id };
  }));

/** The API serves 50 forms at a time, each page naming the next, so they cannot be read at once. */
async function loadForms(client: CohostClient): Promise<Option[]> {
  const forms: Row[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_FORM_PAGES; page++) {
    const answer = await client.request<{ forms?: unknown; nextCursor?: string | null }>("/forms", { query: { cursor } });
    forms.push(...rowsOf(answer?.forms));
    cursor = answer?.nextCursor ?? undefined;
    if (!cursor) break;
  }
  return formOptions(forms);
}

/** One hook for all the pickers. A failed request is that field's error, never the form's. */
const resolverFor = (eventKey: string | undefined, ofChannel: boolean): ResolveFieldsHook => async (input, ctx: HookContext) => {
  const client = new CohostClient(ctx);
  const load = (key: string): Promise<Option[]> | undefined => {
    if (key === "channelId") return client.request("/company/sales-channels").then(channelOptions);
    if (key === FORM_KEY) return loadForms(client);
    if (!eventKey) return;
    if (key === eventKey) return loadEvents(client, ofChannel ? text(input.form.channelId) : "");
    if (TICKET_KEYS.includes(key)) return loadTickets(client, text(input.form[eventKey]));
  };
  const fields: ResolveFieldsOutput["fields"] = {};
  await Promise.all(input.fields.map(async (key) => {
    try {
      const options = await load(key);
      if (options) fields[key] = { options };
    } catch (error) {
      fields[key] = { error: error instanceof Error ? error.message : String(error) };
    }
  }));
  return { fields };
};

/** Turn an action's Event, Ticket and Form fields into pickers. An action without an Event or Form field is left alone. */
export function withPickers(action: AnyActionDefinition): AnyActionDefinition {
  const params = action.params ?? [];
  const event = params.find((p) => EVENT_KEYS.includes(p.key) && p.type === "string");
  const form = params.find((p) => p.key === FORM_KEY && p.type === "string");
  if (!event && !form) return action;
  const ticket = event && params.find((p) => TICKET_KEYS.includes(p.key) && p.type === "string");
  // A channel's own actions work on the events listed there, which may be another organizer's.
  const ofChannel = action.resource === "channel" && params.some((p) => p.key === "channelId");

  const picker = (p: Param): Param => {
    if (p === event) {
      return {
        ...p,
        placeholder: "Pick an event, or type its ID or URN",
        options: { source: "resolveFields", ...(ofChannel ? { refreshOn: ["channelId"] } : {}) },
        config: { ...p.config, allowCustom: true },
      };
    }
    if (p === form) {
      return {
        ...p,
        placeholder: "Pick a form, or type its ID",
        options: { source: "resolveFields" },
        config: { ...p.config, allowCustom: true },
      };
    }
    if (event && p === ticket) {
      return {
        ...p,
        placeholder: "Pick a ticket, or type its ID or URN",
        options: { source: "resolveFields", refreshOn: [event.key] },
        config: { ...p.config, allowCustom: true },
        showIf: { field: event.key, truthy: true },
      };
    }
    return p;
  };

  return {
    ...action,
    params: params.map(picker),
    resolveFields: resolverFor(event?.key, ofChannel),
    execute(input, ctx) {
      // The form hides the ticket once its event is cleared, but keeps the value: never filter by
      // something nobody can see.
      if (event && ticket && text(input?.[ticket.key]) && !text(input?.[event.key])) {
        throw new TypeError(`${ticket.label}: choose its event too.`);
      }
      return action.execute(input, ctx);
    },
  };
}
