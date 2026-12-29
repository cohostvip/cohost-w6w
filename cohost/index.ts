import type { AppDefinition } from "@w6w/types";
import tenant from "./auth/tenant.ts";
import apiToken from "./auth/api-token.ts";
import orderPlaced from "./triggers/order-placed.ts";
import orderChanged from "./triggers/order-changed.ts";
import orderConfirmationRequested from "./triggers/order-confirmation-requested.ts";
import eventChanged from "./triggers/event-changed.ts";
import ticketChanged from "./triggers/ticket-changed.ts";
import channelChanged from "./triggers/channel-changed.ts";
import attendeeChanged from "./triggers/attendee-changed.ts";
import formResponseChanged from "./triggers/form-response-changed.ts";
import objectChanged from "./triggers/object-changed.ts";
import channelEventChanged from "./triggers/channel-event-changed.ts";

// Events
import listEvents from "./actions/list-events.ts";
import getEvent from "./actions/get-event.ts";
import searchEvents from "./actions/search-events.ts";
import createEvent from "./actions/create-event.ts";
import updateEvent from "./actions/update-event.ts";
import getEventBlocks from "./actions/get-event-blocks.ts";
import listEventAttendees from "./actions/list-event-attendees.ts";
import getEventAttendee from "./actions/get-event-attendee.ts";

// Tickets (nested under events)
import listEventTickets from "./actions/list-event-tickets.ts";
import getEventTicket from "./actions/get-event-ticket.ts";
import createEventTickets from "./actions/create-event-tickets.ts";
import updateEventTicket from "./actions/update-event-ticket.ts";
import setChannelListingProperties from "./actions/set-channel-listing-properties.ts";
import assignPriceFormula from "./actions/assign-price-formula.ts";
import createPriceFormula from "./actions/create-price-formula.ts";
import deletePriceFormula from "./actions/delete-price-formula.ts";
import getPriceFormula from "./actions/get-price-formula.ts";
import listPriceFormulas from "./actions/list-price-formulas.ts";
import updatePriceFormula from "./actions/update-price-formula.ts";
import listChannels from "./actions/list-channels.ts";
import getChannel from "./actions/get-channel.ts";
import createChannel from "./actions/create-channel.ts";
import updateChannel from "./actions/update-channel.ts";
import deleteChannel from "./actions/delete-channel.ts";
import listChannelEvents from "./actions/list-channel-events.ts";
import listChannelEventListings from "./actions/list-channel-event-listings.ts";
import setChannelEventVisibility from "./actions/set-channel-event-visibility.ts";
import removeChannelEvent from "./actions/remove-channel-event.ts";
import getChannelEvent from "./actions/get-channel-event.ts";
import getChannelEventSnapshot from "./actions/get-channel-event-snapshot.ts";
import registerUrnMappings from "./actions/register-urn-mappings.ts";
import listChannelEventTickets from "./actions/list-channel-event-tickets.ts";
import deleteEventTicket from "./actions/delete-event-ticket.ts";

// Orders
import listOrders from "./actions/list-orders.ts";
import getOrder from "./actions/get-order.ts";
import listOrderAttendees from "./actions/list-order-attendees.ts";
import sendOrderConfirmation from "./actions/send-order-confirmation.ts";
import upsertOrder from "./actions/upsert-order.ts";

// Coupons
import listCoupons from "./actions/list-coupons.ts";
import createCoupon from "./actions/create-coupon.ts";
import updateCoupon from "./actions/update-coupon.ts";
import deleteCoupon from "./actions/delete-coupon.ts";

// Organizers
import listOrganizers from "./actions/list-organizers.ts";
import getOrganizer from "./actions/get-organizer.ts";
import createOrganizer from "./actions/create-organizer.ts";
import updateOrganizer from "./actions/update-organizer.ts";
import deleteOrganizer from "./actions/delete-organizer.ts";

// Users
import getMe from "./actions/get-me.ts";
import getUser from "./actions/get-user.ts";
import listUsers from "./actions/list-users.ts";

// URN mappings
import findMappedResources from "./actions/find-mapped-resources.ts";
import resolveUrn from "./actions/resolve-urn.ts";
import registerUrnMapping from "./actions/register-urn-mapping.ts";
import removeUrnMapping from "./actions/remove-urn-mapping.ts";
import removeUrnMappings from "./actions/remove-urn-mappings.ts";
import removeUrn from "./actions/remove-urn.ts";
import syncObject from "./actions/sync-object.ts";
import createUrn from "./actions/create-urn.ts";

// Tables of plain endpoints (lib/endpoint.ts), one file per domain
import channelOperations from "./actions/channel-operations.ts";
import companyOperations from "./actions/company-operations.ts";
import contacts from "./actions/contacts.ts";
import eventOperations from "./actions/event-operations.ts";
import forms from "./actions/forms.ts";
import getFormResponseFile from "./actions/get-form-response-file.ts";
import orderOperations from "./actions/order-operations.ts";
import pricing from "./actions/pricing.ts";
import waitlists from "./actions/waitlists.ts";
import apiRequest from "./actions/api-request.ts";

// Formatting (pure, no API call)
import friendlyValue from "./actions/friendly-value.ts";
import friendlyData from "./actions/friendly-data.ts";
import { withFriendlyOutput } from "./lib/friendly-output.ts";
import { withPickers } from "./lib/pickers.ts";
import { withEmptyOption } from "./lib/params.ts";

/**
 * The Cohost w6w app.
 *
 * Triggers are how workflows *start* (`order-placed`, `order-changed`,
 * `order-confirmation-requested`, `event-changed`, `ticket-changed`,
 * `attendee-changed`, `form-response-changed` and the general `object-changed`); actions are how they read and write
 * Cohost. The action set covers the **backend-ops** API: events, tickets, orders,
 * coupons, organizers, forms, contacts and the rest. `api-request` reaches any
 * endpoint without an action of its own.
 *
 * The cart-session/checkout endpoints (`start-cart-session`,
 * `update-cart-item`, `apply-cart-coupon`, `process-cart-payment`, etc.) are
 * deliberately NOT mirrored: they exist to drive a live checkout from the
 * Node/React SDK in the browser, one HTTP round-trip per user keystroke —
 * not something a backend workflow orchestrates. w6w is for backend ops.
 *
 * The `urn` actions (`find-mapped-resources`, `resolve-urn`, `register-urn-mapping`, `sync-object`)
 * also sit outside it: they read and write the private RMS endpoints
 * (`/rms/urn/*`, `/rms/sync`), which the SDK does not publish, so a workflow can follow a Cohost record
 * to its connected copies, and upsert synced events, tickets and orders by URN in one step.
 * `remove-urn-mapping` (and its batch `remove-urn-mappings`) undoes one mapping, keeping the
 * others; `remove-urn` removes a URN with all of its mappings. Neither deletes the objects.
 * `create-urn` builds a connected service's source URN (`urn:1:<company>:<connection>:<path>`)
 * locally, from a resource URI and the connection it came from, with no API call.
 *
 * Two more actions sit outside that mirror: `friendly-value` and `friendly-data`
 * turn Cohost amounts and UTC timestamps into display-ready fields (see
 * `lib/friendly.ts`), for templates that have no formatting helpers. Every
 * fetch action also takes a `friendly` flag (off by default) that applies the
 * same conversion to its result — `lib/friendly-output.ts`.
 *
 * Every trigger registers a real webhook subscription via
 * `onSubscribe`/`onUnsubscribe` (`POST`/`DELETE /v1/webhooks`) and hands the
 * workflow the same payload (`lib/payload.ts`):
 * `{ urn, action, type, id, timestamp, data, meta }` — `data` is the changed
 * object, fetched in `handleIngest` (the webhook itself never carries it), and
 * `meta` holds `changedFields`, `companyId`, `eventId`, `resourcePath`,
 * `deliveryId` (+ `transactions` for orders).
 *
 * The two production Joonbug ("JB") workflows this app replaces map onto
 * this as:
 *   - "send confirmation email" (`wf_jb_send_emails-2`, legacy trigger
 *     `order.confirmation-requested`) → subscribe to
 *     `order-confirmation-requested`, then send via `send-order-confirmation`
 *     or a bespoke template — the legacy version used a Joonbug-specific
 *     template + SendGrid bcc, which has no 1:1 cohost action; that half is a
 *     w6w-native SendGrid step, not something this app provides.
 *   - "sync updates to jb" (`wf_jb_sync_order`/`wf_jb_sync_order_changed`,
 *     legacy triggers `order.placed`/`order.changed`) → subscribe to
 *     `order-placed` or `order-changed`, then an outbound HTTP-POST step (a
 *     w6w-native capability, not a cohost action) to Joonbug's own endpoint.
 */
export default {
  actions: [
    // events
    listEvents,
    getEvent,
    searchEvents,
    createEvent,
    updateEvent,
    getEventBlocks,
    listEventAttendees,
    getEventAttendee,
    // tickets
    listEventTickets,
    getEventTicket,
    createEventTickets,
    updateEventTicket,
    deleteEventTicket,
    // orders
    listOrders,
    getOrder,
    listOrderAttendees,
    sendOrderConfirmation,
    upsertOrder,
    // coupons
    listCoupons,
    createCoupon,
    updateCoupon,
    deleteCoupon,
    // organizers
    listOrganizers,
    getOrganizer,
    createOrganizer,
    updateOrganizer,
    deleteOrganizer,
    // sales channels
    listChannels,
    getChannel,
    createChannel,
    updateChannel,
    deleteChannel,
    listChannelEvents,
    getChannelEvent,
    getChannelEventSnapshot,
    listChannelEventTickets,
    listChannelEventListings,
    setChannelEventVisibility,
    removeChannelEvent,
    setChannelListingProperties,
    // price formulas
    listPriceFormulas,
    getPriceFormula,
    createPriceFormula,
    updatePriceFormula,
    deletePriceFormula,
    assignPriceFormula,
    // the rest of each domain: refunds, balances, groups, fees, series, tables, …
    ...eventOperations,
    ...orderOperations,
    ...pricing,
    ...channelOperations,
    // forms and their responses
    ...forms,
    getFormResponseFile,
    // people
    ...contacts,
    ...waitlists,
    // reports, webhooks, files, company, search
    ...companyOperations,
    // users
    getMe,
    getUser,
    listUsers,
    // urn mappings
    findMappedResources,
    resolveUrn,
    registerUrnMapping,
    registerUrnMappings,
    removeUrnMapping,
    removeUrnMappings,
    removeUrn,
    syncObject,
    createUrn,
    // anything else
    apiRequest,
    // formatting
    friendlyValue,
    friendlyData,
  ].map(withPickers).map(withFriendlyOutput).map(withEmptyOption),
  triggers: [
    orderPlaced,
    orderChanged,
    orderConfirmationRequested,
    eventChanged,
    ticketChanged,
    attendeeChanged,
    formResponseChanged,
    objectChanged,
    channelEventChanged,
    channelChanged,
  ],
  auth: [tenant, apiToken],
} satisfies AppDefinition;
