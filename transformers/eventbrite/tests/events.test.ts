import { expect, test } from "vitest";
import { cohostEventToEventbrite, eventbriteEventToCohost } from "../lib/events.ts";
import type { EbEvent } from "../lib/types.ts";

const ebEvent: EbEvent = {
  id: "ev_123",
  name: { text: "Spring Concert", html: "<b>Spring Concert</b>" },
  summary: "An evening of music",
  description: { html: "<p>Come <i>join</i> us</p>", text: "Come join us" },
  start: { timezone: "America/New_York", utc: "2026-05-01T23:00:00Z" },
  end: { timezone: "America/New_York", utc: "2026-05-02T02:00:00Z" },
  currency: "USD",
  status: "live",
  capacity: 300,
  logo: { url: "https://img.evbuc.com/logo.jpg", original: { url: "https://img.evbuc.com/orig.jpg" } },
};

test("eventbriteEventToCohost: maps core fields", () => {
  const c = eventbriteEventToCohost(ebEvent);
  expect(c.name).toBe("Spring Concert");
  expect(c.summary).toBe("An evening of music");
  expect(c.tz).toBe("America/New_York");
  expect(c.start).toBe("2026-05-01T23:00:00Z");
  expect(c.end).toBe("2026-05-02T02:00:00Z");
  expect(c.status).toBe("live");
  expect(c.currency).toBe("USD");
  expect(c.flyer?.url).toBe("https://img.evbuc.com/orig.jpg");
  expect(c.capacity).toBe(300);
  expect(c.source).toBe("eventbrite");
  expect(c.sourceId).toBe("ev_123");
});

/** The Westin Copley NYE event as Eventbrite returns it with `expand=venue` (trimmed). */
const westin: EbEvent = {
  id: "1995119607453",
  name: { text: "Westin Copley 30+ Back Bay Ball New Years Eve 2027" },
  start: { utc: "2027-01-01T00:00:00Z", local: "2026-12-31T19:00:00", timezone: "America/New_York" },
  end: { utc: "2027-01-01T07:00:00Z", local: "2027-01-01T02:00:00", timezone: "America/New_York" },
  listed: true,
  locale: "en_US",
  status: "live",
  currency: "USD",
  venue_id: "298703656",
  venue: {
    id: "298703656",
    name: "The Westin Copley Place, Boston",
    address: {
      city: "Boston",
      region: "MA",
      country: "US",
      latitude: "42.3483206",
      address_1: "10 Huntington Avenue",
      address_2: "",
      longitude: "-71.0774615",
      postal_code: "02116",
      localized_area_display: "Boston, MA",
      localized_address_display: "10 Huntington Avenue, Boston, MA 02116",
      localized_multi_line_address_display: ["10 Huntington Avenue", "Boston, MA 02116"],
    },
    capacity: null,
    latitude: "42.3483206",
    longitude: "-71.0774615",
  },
};

test("eventbriteEventToCohost: the venue becomes the Cohost location, with numeric coordinates", () => {
  const c = eventbriteEventToCohost(westin);
  expect(c.location).toEqual({
    venueId: null,
    placeId: null,
    name: "The Westin Copley Place, Boston",
    geometry: { lat: 42.3483206, lng: -71.0774615 },
    address: {
      address_1: "10 Huntington Avenue",
      city: "Boston",
      region: "MA",
      postal_code: "02116",
      country: "US",
      formattedAddress: "10 Huntington Avenue, Boston, MA 02116",
      localized_address_display: "10 Huntington Avenue, Boston, MA 02116",
      localized_area_display: "Boston, MA",
      localized_multi_line_address_display: ["10 Huntington Avenue", "Boston, MA 02116"],
    },
    timezone: "America/New_York",
  });
  expect(c.public).toBe(true);
  expect(c.locale).toBe("en-US");
});

test("eventbriteEventToCohost: a partial venue still makes a location; none makes none", () => {
  // No name: the address names it. Lines Eventbrite leaves out are "" (Cohost requires them); 0,0 is unplaced.
  expect(
    eventbriteEventToCohost({ ...westin, venue: { address: { address_1: "1 Main St", city: "Austin", region: "tx", latitude: "0", longitude: "0" } } })
      .location,
  ).toEqual({
    venueId: null,
    placeId: null,
    name: "1 Main St",
    geometry: null,
    address: { address_1: "1 Main St", city: "Austin", region: "TX", postal_code: "", country: "" },
    timezone: "America/New_York",
  });
  // Coordinates on the address alone are used; a nameless venue without an address is no location.
  expect(eventbriteEventToCohost({ ...westin, venue: { name: "Rooftop", address: { latitude: 40.7, longitude: -74 } } }).location)
    .toMatchObject({ name: "Rooftop", geometry: { lat: 40.7, lng: -74 }, address: null });
  expect(eventbriteEventToCohost({ ...westin, venue: { address: null } }).location).toBeUndefined();
  // Online / TBA events have no venue, and nothing is invented.
  const online = eventbriteEventToCohost({ ...westin, venue: null, listed: undefined, locale: undefined });
  expect(online).not.toHaveProperty("location");
  expect(online).not.toHaveProperty("public");
  expect(online).not.toHaveProperty("locale");
  expect(eventbriteEventToCohost({ ...westin, listed: false }).public).toBe(false);
});

test("eventbriteEventToCohost: unknown status falls back to draft, missing name is safe", () => {
  const c = eventbriteEventToCohost({ status: "weird", start: {}, end: {} });
  expect(c.status).toBe("draft");
  expect(c.name).toBe("Untitled event");
  expect(c.flyer).toBeNull();
});

test("cohostEventToEventbrite: an imported event becomes Update Event inputs", () => {
  expect(cohostEventToEventbrite(eventbriteEventToCohost(ebEvent))).toEqual({
    eventId: "ev_123",
    name: "Spring Concert",
    summary: "An evening of music",
    startUtc: "2026-05-01T23:00:00Z",
    endUtc: "2026-05-02T02:00:00Z",
    timezone: "America/New_York",
    currency: "USD",
    capacity: 300,
  });
});

test("cohostEventToEventbrite: a Cohost-native event becomes Create Event inputs", () => {
  const input = cohostEventToEventbrite({ ...base(), id: "cohost-1", public: true, capacity: null });
  expect(input).not.toHaveProperty("eventId");
  expect(input).toEqual({
    name: "X", summary: "Y", startUtc: "2026-01-01T00:00:00Z", endUtc: "2026-01-01T01:00:00Z",
    timezone: "UTC", currency: "USD", listed: true,
  });
});

test("cohostEventToEventbrite: the event id comes from a connection URN, never a Cohost one", () => {
  expect(cohostEventToEventbrite({ ...base(), urn: "urn:1:co:conn_abc:/events/987" }).eventId).toBe("987");
  expect(cohostEventToEventbrite({ ...base(), urn: "urn:1:co:cohost-falcon:/events/987" })).not.toHaveProperty("eventId");
  expect(cohostEventToEventbrite({ ...base(), source: "other", sourceId: "x" })).not.toHaveProperty("eventId");
});

test("cohostEventToEventbrite: times drop fractional seconds and offsets, as Eventbrite requires", () => {
  const input = cohostEventToEventbrite({ ...base(), start: "2026-10-31T22:00:00.000Z", end: "2026-10-31T21:00:00-05:00" });
  expect(input.startUtc).toBe("2026-10-31T22:00:00Z");
  expect(input.endUtc).toBe("2026-11-01T02:00:00Z");
  expect(() => cohostEventToEventbrite({ ...base(), start: "soon" })).toThrow(/invalid datetime/);
});

test("cohostEventToEventbrite: the summary falls back to the description text, capped at 140", () => {
  const text = (description: unknown) => cohostEventToEventbrite({ ...base(), summary: "", description } as never).summary;
  expect(text({ text: "Bars & bites" })).toBe("Bars & bites");
  expect(text({ html: "<p>Come <i>join</i></p>" })).toBe("Come join");
  expect(text("<b>Hi</b>")).toBe("Hi");
  expect(text("x".repeat(200))).toHaveLength(140);
  expect(cohostEventToEventbrite({ ...base(), summary: "" })).not.toHaveProperty("summary");
  expect(cohostEventToEventbrite({ ...base(), description: { text: "long" } }).summary).toBe("Y");
});

function base() {
  return {
    name: "X",
    summary: "Y",
    tz: "UTC",
    start: "2026-01-01T00:00:00Z",
    end: "2026-01-01T01:00:00Z",
    currency: "USD",
    status: "draft" as const,
  };
}
