/**
 * Forms and waitlists attach to a "target": any Cohost element, named by its prefixed id
 * (`evt_…`, `off_…`, `ord_…`). Triggers and other actions hand out URNs, so those work too.
 */
const PREFIX_BY_COLLECTION: Record<string, string> = {
  events: "evt",
  tickets: "off",
  offerings: "off",
  orders: "ord",
  attendees: "att",
  users: "usr",
  organizers: "org",
  "sales-channels": "chn",
  channels: "chn",
};

export const TARGET_HINT =
  "Prefixed ID or URN: evt_ event, off_ ticket, ord_ order, att_ attendee, usr_ person, org_ organizer, chn_ sales channel.";

export function targetId(value: unknown): string {
  const text = String(value).trim();
  if (!text.startsWith("urn:")) return text;
  const segments = text.slice(text.indexOf(":/") + 2).split("/").filter(Boolean).map(decodeURIComponent);
  const prefix = PREFIX_BY_COLLECTION[segments.at(-2) ?? ""];
  if (!prefix) throw new TypeError(`${text} is not something a form or waitlist can be attached to.`);
  return `${prefix}_${segments.at(-1)}`;
}
