/**
 * Event mappers: Eventbrite Event ⇄ Cohost Event.
 *
 * Eventbrite and Cohost happen to share the same lifecycle vocabulary
 * (draft/live/started/ended/completed/canceled), so status maps 1:1; unknown
 * inbound values fall back to `draft`. Times: Eventbrite carries a datetime
 * triple per endpoint (`start.utc` + `start.timezone`); Cohost stores a single
 * ISO instant plus a separate `tz`. An expanded `venue` becomes the Cohost `location`.
 */
import { ebDateTime, idFromUrn, importedId } from "./outbound.ts";
import type {
  CohostAddress,
  CohostEvent,
  CohostEventStatus,
  CohostLocation,
  EbAddress,
  EbEvent,
  EbEventInput,
  EbVenue,
} from "./types.ts";

const SOURCE = "eventbrite";
/** Eventbrite's limit on an event summary. */
const SUMMARY_MAX = 140;

const EB_TO_COHOST_STATUS: Record<string, CohostEventStatus> = {
  draft: "draft",
  live: "live",
  started: "started",
  ended: "ended",
  completed: "completed",
  canceled: "canceled",
};

export function eventbriteEventToCohost(eb: EbEvent): CohostEvent {
  const start = eb.start?.utc ?? eb.start?.local ?? "";
  const end = eb.end?.utc ?? eb.end?.local ?? "";
  const tz = eb.start?.timezone ?? eb.end?.timezone ?? "UTC";
  const name = eb.name?.text?.trim() || "Untitled event";
  const summary = eb.summary?.trim() || eb.name?.text?.trim() || name;
  const logoUrl = eb.logo?.original?.url ?? eb.logo?.url;
  const location = eb.venue ? eventbriteVenueToLocation(eb.venue, tz) : undefined;

  return {
    name,
    summary,
    description: eb.description?.html ?? eb.description?.text ?? null,
    tz,
    start,
    end,
    status: EB_TO_COHOST_STATUS[eb.status ?? ""] ?? "draft",
    currency: (eb.currency ?? "USD").toUpperCase(),
    flyer: logoUrl
      ? {
          url: logoUrl,
          width: eb.logo?.original?.width,
          height: eb.logo?.original?.height,
        }
      : null,
    capacity: eb.capacity ?? null,
    ...(location ? { location } : {}),
    ...(typeof eb.listed === "boolean" ? { public: eb.listed } : {}),
    ...(eb.locale?.trim() ? { locale: eb.locale.trim().replace(/_/g, "-") } : {}),
    source: SOURCE,
    sourceId: eb.id,
  };
}

/**
 * An Eventbrite venue → a Cohost location, in the event's zone. The venue's name, else its
 * address, names it; a venue with neither is no location. `venueId` and `placeId` hold Cohost's
 * and Google's ids, so both stay `null`: the Eventbrite venue id has no place there.
 */
export function eventbriteVenueToLocation(venue: EbVenue, timezone?: string): CohostLocation | undefined {
  const address = venue.address ? eventbriteAddressToCohost(venue.address) : null;
  const name = text(venue.name) ?? address?.localized_address_display ?? (address?.address_1 || address?.city);
  if (!name) return undefined;
  const lat = coordinate(venue.latitude ?? venue.address?.latitude, 90);
  const lng = coordinate(venue.longitude ?? venue.address?.longitude, 180);
  return {
    venueId: null,
    placeId: null,
    name,
    // Eventbrite reports an unplaced venue at 0,0.
    geometry: lat !== undefined && lng !== undefined && (lat !== 0 || lng !== 0) ? { lat, lng } : null,
    address,
    ...(timezone ? { timezone } : {}),
  };
}

/**
 * An Eventbrite address → a Cohost address. Cohost requires its five lines as strings, so a
 * line Eventbrite leaves out is `""`; an address with none of them is no address.
 */
function eventbriteAddressToCohost(a: EbAddress): CohostAddress | null {
  const lines = {
    address_1: text(a.address_1) ?? "",
    city: text(a.city) ?? "",
    region: (text(a.region) ?? "").toUpperCase(),
    postal_code: text(a.postal_code) ?? "",
    country: text(a.country) ?? "",
  };
  if (!Object.values(lines).some(Boolean)) return null;
  const display = text(a.localized_address_display);
  const area = text(a.localized_area_display);
  const multiLine = (a.localized_multi_line_address_display ?? []).filter((l) => typeof l === "string" && l.trim());
  const line2 = text(a.address_2);
  return {
    ...lines,
    ...(line2 ? { address_2: line2 } : {}),
    ...(display ? { formattedAddress: display, localized_address_display: display } : {}),
    ...(area ? { localized_area_display: area } : {}),
    ...(multiLine.length ? { localized_multi_line_address_display: multiLine } : {}),
  };
}

/** A trimmed, non-empty string, else `undefined`. */
function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** A latitude/longitude given as a number or decimal string, within ±`max`. */
function coordinate(value: unknown, max: number): number | undefined {
  const n = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max ? n : undefined;
}

/**
 * Cohost event → the Eventbrite app's Create/Update Event inputs. `eventId` is set
 * only for an event imported from Eventbrite, so its presence picks update over create.
 * Eventbrite treats `summary` and the deprecated `description` as mutually exclusive,
 * so only the summary is sent (falling back to the description's text).
 */
export function cohostEventToEventbrite(ev: CohostEvent): EbEventInput {
  const summary = (ev.summary?.trim() || descriptionText(ev.description)).slice(0, SUMMARY_MAX).trim();
  const eventId = idFromUrn(ev.urn, "events") ?? importedId(ev);
  return {
    ...(eventId ? { eventId } : {}),
    name: ev.name,
    ...(summary ? { summary } : {}),
    ...(ev.start ? { startUtc: ebDateTime(ev.start) } : {}),
    ...(ev.end ? { endUtc: ebDateTime(ev.end) } : {}),
    ...(ev.tz ? { timezone: ev.tz } : {}),
    currency: ev.currency.toUpperCase(),
    ...(typeof ev.capacity === "number" ? { capacity: ev.capacity } : {}),
    ...(typeof ev.public === "boolean" ? { listed: ev.public } : {}),
  };
}

/** Plain text of a description given as an HTML string or Cohost multipart text. */
function descriptionText(description: CohostEvent["description"]): string {
  if (!description) return "";
  if (typeof description === "string") return stripHtml(description);
  if (typeof description.text === "string") return description.text.trim();
  if (typeof description.html === "string") return stripHtml(description.html);
  return typeof description.md === "string" ? description.md.trim() : "";
}

/** Very small HTML→text fallback. */
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}
