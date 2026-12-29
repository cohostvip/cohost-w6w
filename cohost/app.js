// lib/client.ts
var PROD_API_URL = "https://api.cohost.vip/v1";
var API_URL = typeof __COHOST_API_URL__ === "string" && __COHOST_API_URL__ !== "" ? __COHOST_API_URL__.replace(/\/+$/, "") : PROD_API_URL;
function unwrapEnvelope(body) {
  if (typeof body !== "object" || body === null) return body;
  const env = body;
  if (env.status !== "ok" || !("data" in env)) return body;
  if ("pagination" in env) return { results: env.data, pagination: env.pagination };
  return env.data;
}
var CohostApiError = class extends Error {
  status;
  code;
  description;
  details;
  constructor(status, statusText, method, path, body) {
    super(`Cohost ${status} ${statusText} for ${method} ${path}: ${body}`);
    this.name = "CohostApiError";
    this.status = status;
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const { code, error, message, details } = parsed;
      if (typeof code === "string") this.code = code;
      if (typeof error === "string") {
        this.description = error;
        this.details = details;
      } else if (error && typeof error === "object") {
        const inner = error;
        if (typeof inner.message === "string") this.description = inner.message;
        this.details = inner.details;
      } else if (typeof message === "string") this.description = message;
    }
  }
};
var CohostClient = class {
  constructor(ctx) {
    this.ctx = ctx;
  }
  ctx;
  async request(path, options = {}) {
    const url = new URL(path.startsWith("http") ? path : `${API_URL}${path}`);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v === void 0 || v === null || v === "") continue;
        url.searchParams.set(k, String(v));
      }
    }
    const headers = { ...options.headers ?? {} };
    const init = { method: options.method ?? "GET", headers };
    if (options.body !== void 0) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    const res = await this.ctx.fetch(url.toString(), init);
    if (!res.ok) {
      let detail = "";
      try {
        detail = await res.text();
      } catch {
      }
      throw new CohostApiError(res.status, res.statusText, init.method, url.pathname, detail);
    }
    if (res.status === 204) return void 0;
    const text3 = await res.text();
    if (text3 === "") return void 0;
    if (/^text\/(csv|plain)/.test(res.headers.get("content-type") ?? "")) return text3;
    return unwrapEnvelope(JSON.parse(text3));
  }
};

// auth/api-token.ts
var apiToken = {
  key: "api-token",
  type: "bearer",
  displayName: "Cohost API Token",
  description: "Paste a Cohost API token from your dashboard.",
  fields: [
    {
      key: "token",
      label: "API Token",
      type: "secret",
      required: true,
      hint: "Cohost Dashboard \u2192 Settings \u2192 API keys."
    }
  ],
  // The only hook handed the raw credential; it runs network-less and just stamps
  // the outbound request. Actions never set this header themselves.
  sign({ request, credential }) {
    const { token } = credential;
    request.headers["authorization"] = `Bearer ${token}`;
    return request;
  },
  // Verify the token is live with a bounded, authenticated read.
  async test({ credential }, ctx) {
    const { token } = credential;
    if (!token) return { ok: false, message: "credential missing token" };
    const res = await ctx.fetch(`${API_URL}/orders?limit=1`, {
      headers: { authorization: `Bearer ${token}` }
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: "token rejected (unauthorized)" };
    }
    if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
    return { ok: true };
  }
};
var api_token_default = apiToken;

// auth/tenant.ts
var tenant = {
  key: "cohost",
  type: "tenantAuth",
  displayName: "Cohost account",
  description: "Uses the Cohost account you are signed in with.",
  tenantAuth: { link: "vip.cohost.w6w" },
  // W6W hands the minted token over in the same shape as a bearer credential.
  sign({ request, credential }) {
    const { token } = credential;
    request.headers["authorization"] = `Bearer ${token}`;
    return request;
  },
  // The minted token has the same shape as a pasted one, so verify it the same way.
  test: api_token_default.test
};
var tenant_default = tenant;

// lib/notification.ts
function pingOf(raw) {
  return raw.body;
}
async function subscribeWebhook(ctx, name, callbackUrl, events, aggregate) {
  const client = new CohostClient(ctx);
  const webhook = await client.request("/webhooks", {
    method: "POST",
    body: { name, url: callbackUrl, events, ...aggregate ? { aggregate } : {} }
  });
  return { webhookId: webhook.id };
}
async function unsubscribeWebhook(ctx, state) {
  const client = new CohostClient(ctx);
  await client.request(`/webhooks/${encodeURIComponent(state.webhookId)}`, { method: "DELETE" });
}
function pickValues(field2, values, allowed, fallback) {
  const picked = Array.isArray(values) && values.length > 0 ? values.map(String) : [...fallback];
  const unknown = picked.filter((v) => !allowed.includes(v));
  if (unknown.length > 0) {
    throw new TypeError(`${field2}: Unknown value(s) ${unknown.join(", ")}; expected ${allowed.join(", ")}.`);
  }
  return picked;
}

// lib/outputs.ts
var s = (key, label) => ({ key, type: "string", label });
var n = (key, label) => ({ key, type: "number", label });
var b = (key, label) => ({ key, type: "boolean", label });
var o = (key, label) => ({ key, type: "object", label });
var a = (key, label, items) => items ? { key, type: "array", label, items } : { key, type: "array", label };
function prefixOutput(prefix, fields) {
  return fields.map((f) => ({ ...f, key: `${prefix}.${f.key}` }));
}
var ID = {
  company: "co_sample",
  organizer: "org_sample",
  event: "SampleEvent01",
  ticket: "SampleTicket01",
  order: "SampleOrder01",
  attendee: "SampleOrderItem01.0",
  venue: "ven_sample"
};
var COSTS_HINT = "(e.g. USD,5500)";
var address = (key, label) => [
  o(key, label),
  s(`${key}.address_1`, `${label} line 1`),
  s(`${key}.city`, `${label} city`),
  s(`${key}.region`, `${label} region`),
  s(`${key}.postal_code`, `${label} postal code`),
  s(`${key}.country`, `${label} country`)
];
var location = (key, label) => [
  o(key, label),
  s(`${key}.name`, `${label} name`),
  s(`${key}.venueId`, `${label} venue ID`),
  s(`${key}.timezone`, `${label} timezone`),
  ...address(`${key}.address`, `${label} address`),
  s(`${key}.address.formattedAddress`, `${label} formatted address`)
];
var LOCATION_SAMPLE = {
  name: "The Example Room",
  venueId: ID.venue,
  timezone: "America/New_York",
  address: {
    address_1: "100 Example St",
    city: "Baltimore",
    region: "MD",
    postal_code: "21230",
    country: "US",
    formattedAddress: "100 Example St Baltimore MD US 21230"
  }
};
var TICKET_OUTPUT = [
  s("id", "Ticket ID"),
  s("name", "Name"),
  s("type", "Type (admission, package, \u2026)"),
  s("status", "Status (live, hidden, sold-out, \u2026)"),
  s("category", "Category"),
  s("description", "Description (HTML)"),
  s("priceCategory", "Price category (free, paid, donation)"),
  n("capacity", "Capacity"),
  n("quantitySold", "Quantity sold"),
  n("minimumQuantity", "Minimum per order"),
  n("maximumQuantity", "Maximum per order"),
  n("sorting", "Sort order"),
  o("costs", "Costs"),
  s("costs.cost", `Price ${COSTS_HINT}`),
  s("costs.fee", "Fee"),
  s("costs.tax", "Tax"),
  s("costs.delivery", "Delivery"),
  s("costs.gross", "Gross"),
  s("costs.total", "Total"),
  s("created", "Created (UTC)"),
  s("changed", "Changed (UTC)")
];
var TICKET_SAMPLE = {
  id: ID.ticket,
  name: "General Admission",
  type: "admission",
  status: "live",
  category: "General Admission",
  description: "<ul><li>Admission for one guest</li></ul>",
  priceCategory: "paid",
  capacity: 200,
  quantitySold: 37,
  minimumQuantity: 1,
  maximumQuantity: 10,
  sorting: 0,
  costs: {
    cost: "USD,2500",
    fee: "USD,275",
    tax: "USD,0",
    delivery: "USD,0",
    gross: "USD,2775",
    total: "USD,2775"
  },
  created: "2026-10-01T15:00:00.000Z",
  changed: "2026-10-20T18:30:00.000Z"
};
var EVENT_OUTPUT = [
  s("id", "Event ID"),
  s("name", "Name"),
  s("summary", "Summary"),
  s("slug", "Slug"),
  s("status", "Status (draft, live, \u2026)"),
  b("public", "Public"),
  b("isSeries", "Is a series"),
  s("companyId", "Company ID"),
  s("organizerId", "Organizer ID"),
  s("start", "Start (ISO, event offset)"),
  s("end", "End (ISO, event offset)"),
  s("tz", "Timezone"),
  s("currency", "Currency"),
  n("capacity", "Capacity"),
  o("flyer", "Flyer"),
  s("flyer.url", "Flyer URL"),
  ...location("location", "Location"),
  a("tags", "Tags"),
  a("channels", "Channels")
];
var EVENT_SAMPLE = {
  id: ID.event,
  name: "Friday Night Social",
  summary: "Live DJs, a welcome drink and a packed room.",
  slug: "friday-night-social",
  status: "live",
  public: true,
  isSeries: false,
  companyId: ID.company,
  organizerId: ID.organizer,
  start: "2026-12-04T22:00:00.000-05:00",
  end: "2026-12-05T02:00:00.000-05:00",
  tz: "America/New_York",
  currency: "USD",
  capacity: 200,
  flyer: { url: "https://example.com/flyer.jpg" },
  location: LOCATION_SAMPLE,
  tags: ["nightlife"],
  channels: []
};
var ORDER_ITEM_FIELDS = [
  s("id", "Item ID"),
  n("quantity", "Quantity"),
  s("offeringId", "Ticket ID"),
  s("offeringType", "Ticket type"),
  s("details", "Details"),
  s("purchaseGroupId", "Purchase group ID"),
  s("includedWithItemId", "Included with item ID"),
  o("costs", "Item costs"),
  s("costs.cost", `Unit price ${COSTS_HINT}`),
  s("costs.subtotal", "Subtotal"),
  s("costs.discount", "Discount"),
  s("costs.fee", "Fee"),
  s("costs.tax", "Tax"),
  s("costs.delivery", "Delivery"),
  s("costs.total", "Total"),
  o("offering", "Ticket"),
  s("offering.id", "Ticket ID"),
  s("offering.name", "Ticket name"),
  s("offering.type", "Ticket type"),
  s("offering.category", "Ticket category"),
  s("offering.description", "Ticket description (HTML)")
];
var TRANSACTION_FIELDS = [
  s("provider", "Provider (authnet, stripe)"),
  s("status", "Status (approved, declined, \u2026)"),
  s("transId", "Provider transaction ID"),
  n("amount", "Amount (minor units)"),
  s("currency", "Currency"),
  s("created", "Created (UTC)"),
  s("contextId", "Context ID"),
  o("paymentMethod", "Payment method"),
  s("paymentMethod.type", "Payment method type")
];
var ORDER_OUTPUT = [
  s("id", "Order ID"),
  s("orderNumber", "Order number"),
  s("status", "Status (placed, refunded, \u2026)"),
  s("currency", "Currency"),
  s("companyId", "Company ID"),
  s("organizerId", "Organizer ID"),
  s("contextId", "Event context ID (evt_\u2026)"),
  s("uid", "Buyer user ID"),
  s("created", "Created (UTC)"),
  s("changed", "Changed (UTC)"),
  o("costs", "Costs"),
  s("costs.subtotal", `Subtotal ${COSTS_HINT}`),
  s("costs.preDiscount", "Before discount"),
  s("costs.discount", "Discount"),
  s("costs.fee", "Fees"),
  s("costs.tax", "Tax"),
  s("costs.delivery", "Delivery"),
  s("costs.gross", "Gross"),
  s("costs.total", "Total"),
  o("customer", "Customer"),
  s("customer.uid", "Customer user ID"),
  s("customer.first", "First name"),
  s("customer.last", "Last name"),
  s("customer.name", "Full name"),
  s("customer.email", "Email"),
  s("customer.phone", "Phone"),
  s("customer.birthdate", "Birthdate"),
  ...address("customer.billingAddress", "Billing address"),
  a("items", "Items", ORDER_ITEM_FIELDS),
  a("coupons", "Coupons"),
  o("answers", "Checkout answers"),
  o("agreements", "Agreements"),
  b("agreements.agreedToTerms", "Agreed to terms"),
  b("agreements.agreedToOrganizerTerms", "Agreed to organizer terms"),
  b("agreements.emailOptIn", "Email opt-in"),
  b("agreements.textOptIn", "Text opt-in"),
  o("context", "Checkout context"),
  s("context.channelId", "Channel ID"),
  s("context.originDomain", "Origin domain"),
  s("context.cartSessionId", "Cart session ID"),
  o("meta", "Meta"),
  o("meta.resolvedContext", "Event"),
  s("meta.resolvedContext.id", "Event ID"),
  s("meta.resolvedContext.title", "Event title"),
  s("meta.resolvedContext.start", "Event start (UTC)"),
  s("meta.resolvedContext.end", "Event end (UTC)"),
  o("meta.resolvedContext.logo", "Event image"),
  s("meta.resolvedContext.logo.url", "Event image URL"),
  ...location("meta.resolvedContext.location", "Event location")
];
var ORDER_SAMPLE = {
  id: ID.order,
  orderNumber: "10000000001",
  status: "placed",
  currency: "USD",
  companyId: ID.company,
  organizerId: ID.organizer,
  contextId: `evt_${ID.event}`,
  uid: "usr_sample",
  created: "2026-11-01T20:34:09.518Z",
  changed: "2026-11-01T20:34:09.518Z",
  costs: {
    subtotal: "USD,5000",
    preDiscount: "USD,5000",
    discount: "USD,0",
    fee: "USD,550",
    tax: "USD,0",
    delivery: "USD,295",
    gross: "USD,5845",
    total: "USD,5845"
  },
  customer: {
    uid: "usr_sample",
    first: "Sam",
    last: "Sample",
    name: "Sam Sample",
    email: "sam@example.com",
    phone: "+15555550100",
    birthdate: "1990-01-01",
    billingAddress: {
      address_1: "1 Sample Ave",
      city: "Springfield",
      region: "NY",
      postal_code: "10001",
      country: "US"
    }
  },
  items: [
    {
      id: "itm_sample",
      quantity: 2,
      offeringId: ID.ticket,
      offeringType: "admission",
      details: "",
      purchaseGroupId: null,
      includedWithItemId: null,
      costs: {
        cost: "USD,2500",
        subtotal: "USD,5000",
        discount: "USD,0",
        fee: "USD,550",
        tax: "USD,0",
        delivery: "USD,0",
        total: "USD,5550"
      },
      offering: {
        id: ID.ticket,
        name: "General Admission",
        type: "admission",
        category: "General Admission",
        description: "<ul><li>Admission for one guest</li></ul>"
      }
    }
  ],
  coupons: [],
  answers: {},
  agreements: { agreedToTerms: true, agreedToOrganizerTerms: true, emailOptIn: false, textOptIn: false },
  context: { channelId: null, originDomain: "example.com", cartSessionId: "cart_sample" },
  meta: {
    resolvedContext: {
      id: ID.event,
      title: "Friday Night Social",
      start: "2026-12-05T03:00:00.000Z",
      end: "2026-12-05T07:00:00.000Z",
      logo: { url: "https://example.com/flyer.jpg" },
      location: LOCATION_SAMPLE
    }
  }
};
var ORDER_DETAILS_OUTPUT = [
  o("order", "Order"),
  ...prefixOutput("order", ORDER_OUTPUT),
  o("organizer", "Organizer (currently always null)"),
  o("transaction", "Transaction (currently always null)"),
  a("transactions", "Payment transactions", TRANSACTION_FIELDS)
];
var ORDER_DETAILS_SAMPLE = {
  order: ORDER_SAMPLE,
  organizer: null,
  transaction: null,
  transactions: [
    {
      provider: "authnet",
      status: "approved",
      transId: "60000000001",
      amount: 5845,
      currency: "usd",
      created: "2026-11-01T20:34:09.368Z",
      contextId: `ord_${ID.order}`,
      paymentMethod: { type: "card" }
    }
  ]
};
var ATTENDEE_OUTPUT = [
  s("id", "Attendee ID"),
  s("orderId", "Order ID"),
  s("orderNumber", "Order number"),
  s("orderItemId", "Order item ID"),
  n("index", "Index within the order item"),
  s("offeringId", "Ticket ID"),
  s("status", "Status (attending, \u2026)"),
  s("source", "Source (online, imported, offline, onsite)"),
  b("checkedIn", "Checked in"),
  s("uid", "User ID"),
  a("barcodes", "Barcodes"),
  o("profile", "Attendee profile"),
  s("profile.first", "First name"),
  s("profile.last", "Last name"),
  s("profile.name", "Full name"),
  s("profile.email", "Email"),
  s("profile.phone", "Phone"),
  o("offeringSnapshot", "Ticket at purchase"),
  s("offeringSnapshot.id", "Ticket ID"),
  s("offeringSnapshot.name", "Ticket name"),
  s("offeringSnapshot.type", "Ticket type (admission, \u2026)"),
  s("offeringSnapshot.category", "Ticket category"),
  s("created", "Created (UTC)"),
  s("changed", "Changed (UTC)")
];
var ATTENDEE_SAMPLE = {
  id: ID.attendee,
  orderId: ID.order,
  orderNumber: "100123",
  orderItemId: "SampleOrderItem01",
  index: 0,
  offeringId: ID.ticket,
  status: "attending",
  source: "online",
  checkedIn: false,
  uid: "usr_sample",
  barcodes: ["SAMPLEBARCODE01"],
  profile: {
    first: "Sam",
    last: "Sample",
    name: "Sam Sample",
    email: "sam@example.com",
    phone: "+15555550100"
  },
  offeringSnapshot: {
    id: ID.ticket,
    name: "General Admission",
    type: "admission",
    category: "General"
  },
  created: "2026-11-01T20:34:09.000Z",
  changed: "2026-11-01T20:34:09.000Z"
};
var FORM_RESPONSE_OUTPUT = [
  s("id", "Response ID"),
  s("formId", "Form ID"),
  s("formName", "Form name"),
  n("version", "Form version answered"),
  s("subject", "Who or what it is about (a prefixed ID)"),
  s("subjectName", "Name of who or what it is about"),
  s("orderNumber", "Order number"),
  s("status", "Status (submitted, accepted, changes_requested, \u2026)"),
  s("createdAt", "Submitted (UTC)"),
  s("reviewedAt", "Reviewed (UTC)"),
  s("reviewedBy", "Reviewed by"),
  s("reviewNote", "Review note"),
  s("replacedBy", "Newer response that replaced it"),
  o("answers", "Answers, by question key"),
  o("form", "The form's questions"),
  o("documents", "Documents shown"),
  a("files", "Uploaded files"),
  o("signing", "Signature details (null when not signed)"),
  s("signing.signedAt", "Signed (UTC)"),
  o("certificate", "Signature certificate (null when not signed)")
];
var FORM_RESPONSE_SAMPLE = {
  id: "SampleResponse01",
  formId: "SampleForm01",
  formName: "Activity Waiver",
  version: 1,
  subject: `att_${ID.attendee}`,
  subjectName: "Sam Sample",
  orderNumber: "100123",
  status: "submitted",
  createdAt: "2026-11-01T20:34:09.000Z",
  reviewedAt: null,
  reviewedBy: null,
  reviewNote: null,
  replacedBy: null,
  answers: { emergency_contact: "Alex Sample", agree: true },
  form: {},
  documents: {},
  files: [],
  signing: { signedAt: "2026-11-01T20:34:09.000Z" },
  certificate: null
};
function payloadOutput(dataLabel, dataFields, extraMeta = []) {
  return [
    s("urn", "URN of the object that changed"),
    s("action", "Action (e.g. order.placed, event.updated)"),
    s("type", "Type (event, offering, order, attendee, form)"),
    s("id", "Object ID"),
    s("timestamp", "When it happened (UTC)"),
    o("data", `${dataLabel} (null once deleted)`),
    ...prefixOutput("data", dataFields),
    o("meta", "Meta"),
    a("meta.changedFields", "Changed fields (e.g. costs, costs.tax)"),
    s("meta.companyId", "Company ID"),
    s("meta.eventId", "Event ID (null when none)"),
    s("meta.resourcePath", "Resource path"),
    s("meta.deliveryId", "Delivery ID"),
    ...extraMeta
  ];
}
function payloadSample(action, resourcePath, data, changedFields, extraMeta = {}) {
  const segments = resourcePath.split("/").filter(Boolean);
  return {
    urn: `urn:1:${ID.company}:cohost-falcon:${resourcePath}`,
    action,
    type: action.slice(0, action.indexOf(".")),
    id: segments[segments.length - 1],
    timestamp: "2026-11-01T20:34:10.000Z",
    data,
    meta: {
      changedFields,
      companyId: ID.company,
      eventId: ID.event,
      resourcePath,
      deliveryId: "trg_sample",
      ...extraMeta
    }
  };
}
var ORDER_TRIGGER_OUTPUT = payloadOutput("Order", ORDER_OUTPUT, [
  a("meta.transactions", "Payment transactions", TRANSACTION_FIELDS)
]);
function orderTriggerSample(action, changedFields = []) {
  return payloadSample(action, `/orders/${ID.order}`, ORDER_SAMPLE, changedFields, {
    transactions: ORDER_DETAILS_SAMPLE.transactions
  });
}
var EVENT_CHANGED_OUTPUT = payloadOutput("Event", EVENT_OUTPUT);
var EVENT_CHANGED_SAMPLE = payloadSample("event.updated", `/events/${ID.event}`, EVENT_SAMPLE, [
  "name",
  "start"
]);
var TICKET_CHANGED_OUTPUT = payloadOutput("Ticket", TICKET_OUTPUT);
var TICKET_CHANGED_SAMPLE = payloadSample(
  "offering.updated",
  `/events/${ID.event}/tickets/${ID.ticket}`,
  TICKET_SAMPLE,
  ["costs", "costs.tax", "costs.total", "changed"]
);
var ATTENDEE_CHANGED_OUTPUT = payloadOutput("Attendee", ATTENDEE_OUTPUT);
var ATTENDEE_CHANGED_SAMPLE = payloadSample(
  "attendee.created",
  `/events/${ID.event}/attendees/${ID.attendee}`,
  ATTENDEE_SAMPLE,
  []
);
var FORM_RESPONSE_CHANGED_OUTPUT = payloadOutput("Form response", FORM_RESPONSE_OUTPUT);
var FORM_RESPONSE_CHANGED_SAMPLE = payloadSample(
  "form.submitted",
  `/formSubmissions/${FORM_RESPONSE_SAMPLE.id}`,
  FORM_RESPONSE_SAMPLE,
  [],
  { eventId: null }
);
var CHANNEL_OUTPUT = [
  s("id", "Channel ID"),
  s("name", "Name"),
  s("description", "Description"),
  s("type", "Type (website, social, promoter, affiliate, api, seller, other)"),
  s("status", "Status (active, inactive)"),
  b("isPublic", "Public in the marketplace (the owner's switch; before Cohost approves the channel it is a listing request)"),
  b("publicApproved", "Approved by Cohost for the marketplace (listed = public and approved)"),
  s("code", "Attribution code"),
  a("tags", "Tags"),
  o("listingOptions", "Listing options (description formats, fees, extra listings, bulk listings, properties)"),
  b("listingOptions.allowBulkListings", "Organizers may add several events at once"),
  o("pricing", "Default pricing for your own events' listings that set none"),
  s("pricing.formulaId", "Default price formula ID"),
  n("pricing.markupPercent", "Default markup %"),
  s("logo.url", "Logo (needed before the channel goes public)"),
  s("brandColor", "Brand color"),
  s("companyId", "Company ID"),
  s("created", "Created (UTC)"),
  s("changed", "Changed (UTC)")
];
var CHANNEL_LISTED_EVENT_OUTPUT = [
  s("id", "Event ID"),
  s("slug", "Slug"),
  s("name", "Name"),
  s("start", "Start (ISO)"),
  s("end", "End (ISO)"),
  s("tz", "Timezone"),
  s("status", "Event status"),
  s("flyer.url", "Flyer URL"),
  o("location", "Location"),
  s("listing.visibility", "Visibility on the channel (visible, hidden)"),
  a("listing.tags", "Listing tags"),
  o("listing.meta", "Listing meta"),
  n("listing.priority", "Listing priority"),
  b("listing.orphaned", "Orphaned (the event is no longer live, so the channel does not show it)")
];
var CHANNEL_LISTING_OUTPUT = [
  s("eventId", "Event ID"),
  s("channelId", "Channel ID"),
  s("listingId", "Listing ID (primary, or an extra listing's id)"),
  s("slug", "Listing slug"),
  o("properties", "Listing properties")
];
var CHANNEL_EVENT_OUTPUT = [
  ...EVENT_OUTPUT,
  a("contentBlocks", 'Content blocks (the "description" block holds the description on the channel)'),
  b("salesEnabled", "Ticket sales on (false while the organizer has paused them on the channel)")
];
var CHANNEL_EVENT_SAMPLE = {
  ...EVENT_SAMPLE,
  name: "Friday Night Social \u2014 on Sample Channel",
  contentBlocks: [
    {
      id: "details",
      type: "richtext",
      designation: "description",
      title: "Details",
      status: "live",
      order: 1,
      data: { content: { html: "<p>Live DJs, a welcome drink and a packed room.</p>" } }
    }
  ],
  salesEnabled: true
};
var CHANNEL_TICKET_OUTPUT = TICKET_OUTPUT.filter(
  (f) => f.key !== "capacity" && f.key !== "quantitySold"
).map(
  (f) => f.key === "status" ? { ...f, label: "Status (live, sold-out; unavailable while sales on the channel are paused)" } : f.key === "costs.cost" ? { ...f, label: `Price on the channel ${COSTS_HINT}` } : f
);
var { capacity: _capacity, quantitySold: _sold, ...CHANNEL_TICKET_SAMPLE_BASE } = TICKET_SAMPLE;
var CHANNEL_TICKET_SAMPLE = {
  ...CHANNEL_TICKET_SAMPLE_BASE,
  costs: { ...TICKET_SAMPLE.costs, cost: "USD,2750", gross: "USD,3025", total: "USD,3025" }
};
var CHANNEL_EVENT_CHANGED_OUTPUT = [
  ...payloadOutput("The event as the channel shows this listing", CHANNEL_EVENT_OUTPUT).map(
    (f) => f.key === "type" ? { ...f, label: "Type (channelEvent)" } : f.key === "meta.changedFields" ? { ...f, label: "Changed fields (e.g. event.name, tickets.<id>.costs, customization)" } : f
  ),
  s("meta.channelId", "Channel ID"),
  s("meta.listingId", "Listing ID (primary, or an extra listing's id)"),
  o("meta.properties", "Listing properties (values your channel keeps on this listing, e.g. a synced id)")
];
var CHANNEL_EVENT_CHANGED_SAMPLE = {
  ...payloadSample(
    "channelEvent.changed",
    `/channels/ch_sample/events/${ID.event}/listings/primary`,
    CHANNEL_EVENT_SAMPLE,
    ["tickets.SampleTicket01.costs"],
    { channelId: "ch_sample", listingId: "primary", properties: { eventbriteId: "1234567890" } }
  ),
  type: "channelEvent",
  id: ID.event
};
var OBJECT_CHANGED_OUTPUT = payloadOutput(
  "The object (fields depend on type; same as its get-* action)",
  [s("id", "Object ID")]
);
var OBJECT_CHANGED_SAMPLE = payloadSample(
  "offering.updated",
  `/events/${ID.event}/tickets/${ID.ticket}`,
  { id: ID.ticket },
  ["capacity"]
);
var CHANNEL_CHANGED_OUTPUT = [
  ...payloadOutput("The channel listing (event.change) or the ticket (ticket.change)", []).map(
    (f) => f.key === "action" ? { ...f, label: "Action (event.change | ticket.change)", enum: ["event.change", "ticket.change"] } : f.key === "type" ? { ...f, label: "Type (channelEvent | offering)" } : f.key === "id" ? { ...f, label: "Event ID (event.change) or ticket ID (ticket.change)" } : f
  ),
  s("meta.channelId", "Channel ID"),
  s("meta.change", "What happened (listed|changed|unlisted|created|updated|deleted)"),
  s("meta.ticketId", "Ticket ID (ticket.change only)"),
  s("meta.listingId", "Listing ID (event.change only)"),
  o("meta.properties", "Listing properties (event.change only)"),
  o("meta.aggregated", "Present only when changes are grouped: the folded changes of this delivery"),
  { key: "meta.aggregated.count", type: "number", label: "Changes folded into this delivery" },
  s("meta.aggregated.firstAt", "First folded change (ISO time)"),
  s("meta.aggregated.lastAt", "Last folded change (ISO time)"),
  { key: "meta.aggregated.urns", type: "array", label: "URNs of the folded changes (distinct, first seen first, max 100)" }
];
var CHANNEL_CHANGED_SAMPLE = {
  ...payloadSample(
    "channelEvent.changed",
    `/channels/ch_sample/events/${ID.event}/listings/primary`,
    CHANNEL_EVENT_SAMPLE,
    [],
    {
      channelId: "ch_sample",
      change: "changed",
      ticketId: null,
      listingId: "primary",
      properties: { eventbriteId: "1234567890" },
      aggregated: {
        count: 2,
        firstAt: "2026-11-01T20:34:10.000Z",
        lastAt: "2026-11-01T20:34:40.000Z",
        urns: [
          `urn:1:${ID.company}:cohost-falcon:/channels/ch_sample/events/${ID.event}/listings/primary`,
          `urn:1:${ID.company}:cohost-falcon:/channels/ch_sample/events/${ID.event}/listings/vip`
        ]
      }
    }
  ),
  action: "event.change",
  type: "channelEvent",
  id: ID.event
};

// lib/payload.ts
async function fetchObject(client, type, id2, eventId2) {
  const enc = encodeURIComponent;
  switch (type) {
    case "event":
      return { data: await client.request(`/events/${enc(id2)}`) };
    case "offering":
      return { data: eventId2 ? await client.request(`/events/${enc(eventId2)}/tickets/${enc(id2)}`) : null };
    case "attendee":
      return { data: eventId2 ? await client.request(`/events/${enc(eventId2)}/attendees/${enc(id2)}`) : null };
    case "order": {
      const details = await client.request(`/orders/${enc(id2)}`);
      const order = details && typeof details === "object" && "order" in details ? details.order : details;
      return { data: order ?? null, transactions: details?.transactions ?? [] };
    }
    // A response with its answers, which the webhook never carries.
    case "form":
      return { data: await client.request(`/forms/submissions/${enc(id2)}`) };
    default:
      return { data: null };
  }
}
function pingPayload(raw) {
  const ping = pingOf(raw);
  const { type } = actionParts(ping.action);
  const segments = ping.context.resourcePath.split("/").filter(Boolean);
  return {
    urn: ping.urn,
    action: ping.action,
    type,
    id: segments[segments.length - 1],
    timestamp: ping.timestamp,
    data: null,
    meta: {
      changedFields: ping.data?.changedFields ?? [],
      companyId: ping.context.companyId,
      eventId: segments[0] === "events" && segments[1] ? segments[1] : null,
      resourcePath: ping.context.resourcePath,
      deliveryId: ping.id
    }
  };
}
async function withObject(payload, ctx) {
  if (payload.data !== null) return payload;
  const { type, what } = actionParts(payload.action);
  const { data, transactions } = what === "deleted" ? { data: null, transactions: type === "order" ? [] : void 0 } : await fetchObject(new CohostClient(ctx), type, payload.id, payload.meta.eventId);
  let eventId2 = payload.meta.eventId;
  const contextId = type === "order" ? data?.contextId : void 0;
  if (!eventId2 && typeof contextId === "string" && contextId.startsWith("evt_")) eventId2 = contextId.slice(4);
  return {
    ...payload,
    data,
    meta: { ...payload.meta, eventId: eventId2, ...transactions ? { transactions } : {} }
  };
}
function toPayload(raw, ctx) {
  return withObject(pingPayload(raw), ctx);
}
var fetchOnDispatch = {
  handleIngest({ raw }) {
    return [pingPayload(raw)];
  },
  parseOutput({ normalized }, ctx) {
    return withObject(normalized, ctx);
  }
};
function actionParts(action) {
  const dot = action.indexOf(".");
  return dot > 0 ? { type: action.slice(0, dot), what: action.slice(dot + 1) } : { type: action, what: "" };
}

// triggers/order-placed.ts
var orderPlaced = {
  key: "order-placed",
  title: "Order Placed",
  description: "Fires when a Cohost order is placed.",
  output: ORDER_TRIGGER_OUTPUT,
  sample: orderTriggerSample("order.placed"),
  onSubscribe({ callbackUrl }, ctx) {
    return subscribeWebhook(ctx, "w6w: order placed", callbackUrl, ["order.placed"]);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput
};
var order_placed_default = orderPlaced;

// triggers/order-changed.ts
var orderChanged = {
  key: "order-changed",
  title: "Order Changed",
  description: "Fires when a Cohost order is changed.",
  output: ORDER_TRIGGER_OUTPUT,
  sample: orderTriggerSample("order.changed", ["status"]),
  onSubscribe({ callbackUrl }, ctx) {
    return subscribeWebhook(ctx, "w6w: order changed", callbackUrl, ["order.changed"]);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput
};
var order_changed_default = orderChanged;

// triggers/order-confirmation-requested.ts
var orderConfirmationRequested = {
  key: "order-confirmation-requested",
  title: "Order Confirmation Requested",
  description: "Fires when Cohost determines an order confirmation email is due.",
  output: ORDER_TRIGGER_OUTPUT,
  sample: orderTriggerSample("order.confirmation-requested"),
  onSubscribe({ callbackUrl }, ctx) {
    return subscribeWebhook(ctx, "w6w: order confirmation requested", callbackUrl, ["order.confirmation-requested"]);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput
};
var order_confirmation_requested_default = orderConfirmationRequested;

// triggers/event-changed.ts
var ACTIONS = ["created", "updated", "deleted", "published"];
var DEFAULT_ACTIONS = ["created", "updated", "deleted"];
var eventChanged = {
  key: "event-changed",
  title: "Event Changed",
  description: "Fires when a Cohost event is created, updated, deleted or published.",
  params: [
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for created, updated and deleted.",
      default: [...DEFAULT_ACTIONS],
      options: [
        { value: "created", label: "Created" },
        { value: "updated", label: "Updated" },
        { value: "deleted", label: "Deleted" },
        { value: "published", label: "Published" }
      ]
    }
  ],
  output: EVENT_CHANGED_OUTPUT,
  sample: EVENT_CHANGED_SAMPLE,
  async onSubscribe({ params, callbackUrl }, ctx) {
    const events = pickValues("actions", params.actions, ACTIONS, DEFAULT_ACTIONS).map((a2) => `event.${a2}`);
    return subscribeWebhook(ctx, "w6w: event changed", callbackUrl, events);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput
};
var event_changed_default = eventChanged;

// triggers/ticket-changed.ts
var ACTIONS2 = ["created", "updated", "deleted"];
var ticketChanged = {
  key: "ticket-changed",
  title: "Ticket Changed",
  description: "Fires when a ticket on a Cohost event is created, updated or deleted.",
  params: [
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for all.",
      default: [...ACTIONS2],
      options: [
        { value: "created", label: "Created" },
        { value: "updated", label: "Updated" },
        { value: "deleted", label: "Deleted" }
      ]
    }
  ],
  output: TICKET_CHANGED_OUTPUT,
  sample: TICKET_CHANGED_SAMPLE,
  async onSubscribe({ params, callbackUrl }, ctx) {
    const events = pickValues("actions", params.actions, ACTIONS2, ACTIONS2).map((a2) => `offering.${a2}`);
    return subscribeWebhook(ctx, "w6w: ticket changed", callbackUrl, events);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput
};
var ticket_changed_default = ticketChanged;

// lib/resource-id.ts
function resourceId(value, collection) {
  if (!value.startsWith("urn:")) return value;
  const invalid = () => new Error(`Expected a ${collection} resource URN ending in /${collection}/<id>.`);
  const match = /^urn:1:[^:\s/]+:[^:\s/]+:(\/[^?#\s]+)$/.exec(value);
  if (!match) throw invalid();
  let segments;
  try {
    segments = match[1].slice(1).split("/").map(decodeURIComponent);
  } catch {
    throw invalid();
  }
  if (segments.length % 2 !== 0 || segments.some((segment) => !segment || segment === "." || segment === ".." || /[/\\\u0000-\u001f]/.test(segment)) || segments.at(-2) !== collection) {
    throw invalid();
  }
  return segments.at(-1);
}

// lib/filters.ts
var otherFiltersParam = {
  key: "filters",
  label: "Other Filters",
  type: "json",
  advanced: true,
  hint: 'Any other filter the API takes, as JSON: {"name": "value"}. A field filled in above wins.'
};
var isUnset = (v) => v === void 0 || v === null || v === "" || Array.isArray(v) && v.length === 0;
function jsonValue(label, value) {
  if (typeof value !== "string") return value;
  if (value.trim() === "") return void 0;
  try {
    return JSON.parse(value);
  } catch {
    throw new TypeError(`${label}: not valid JSON.`);
  }
}
function jsonObject(label, value) {
  const parsed = jsonValue(label, value);
  if (isUnset(parsed)) return {};
  if (typeof parsed !== "object" || Array.isArray(parsed)) throw new TypeError(`${label}: expected a JSON object.`);
  return parsed;
}
function csv(value) {
  if (isUnset(value)) return void 0;
  const parts = (Array.isArray(value) ? value : String(value).split(",")).map((v) => String(v).trim()).filter(Boolean);
  return parts.length ? parts.join(",") : void 0;
}
function dateText(label, value) {
  if (typeof value !== "object" || value === null) return String(value).trim();
  const { iso, utc: utc2 } = value;
  const time = iso ?? utc2;
  if (typeof time === "string" && time) return time.trim();
  throw new TypeError(`${label}: expected a date, not an object. Pick the date inside it.`);
}
function utc(value, label = "Date") {
  if (isUnset(value)) return void 0;
  const text3 = dateText(label, value);
  return /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(text3) ? `${text3.replace(" ", "T")}Z` : text3;
}
function eventContextIds(value) {
  return csv(value)?.split(",").map((v) => resourceId(v, "events")).map((id2) => id2.startsWith("evt_") ? id2 : `evt_${id2}`).join(",");
}
function filterQuery(filters, named) {
  const out2 = {};
  for (const source of [jsonObject("Other Filters", filters), named]) {
    for (const [key, value] of Object.entries(source)) {
      if (isUnset(value)) continue;
      out2[key] = Array.isArray(value) ? csv(value) : typeof value === "object" ? JSON.stringify(value) : value;
    }
  }
  return out2;
}

// lib/channel-event.ts
function fetchChannelEvent(ctx, ref) {
  return new CohostClient(ctx).request(`/events/${encodeURIComponent(ref.eventId)}`, {
    query: { listingId: ref.listingId?.trim() },
    headers: { "x-cohost-channel-id": ref.channelId }
  });
}
function isCohostNotFound(error) {
  return error instanceof CohostApiError && error.status === 404;
}
function fetchChannelEventTickets(ctx, ref, filters) {
  return new CohostClient(ctx).request(`/events/${encodeURIComponent(ref.eventId)}/tickets`, {
    query: filterQuery(filters, { listingId: ref.listingId?.trim() }),
    headers: { "x-cohost-channel-id": ref.channelId }
  });
}
function notShownOnChannel(ref) {
  const listing2 = ref.listingId?.trim() && ref.listingId.trim() !== "primary" ? ` (listing ${ref.listingId.trim()})` : "";
  return new Error(
    `Event ${ref.eventId}${listing2} is not shown on channel ${ref.channelId}: not listed there, hidden, or not live`
  );
}

// lib/channels.ts
var CHANNEL_TYPES = ["website", "social", "promoter", "affiliate", "api", "seller", "other"];
var CHANNEL_TYPE_OPTIONS = CHANNEL_TYPES.map((value) => ({
  value,
  label: value[0].toUpperCase() + value.slice(1)
}));
var MAX_CHANNEL_OPTIONS = 1e3;
var channelIdParam = (extra = {}) => ({
  key: "channelId",
  label: "Channel",
  type: "string",
  options: { source: "resolveFields" },
  config: { allowCustom: true },
  ...extra
});
var channelOptions = (channels) => {
  const rows = Array.isArray(channels) ? channels : Array.isArray(channels?.results) ? channels.results : [];
  return rows.filter((c) => typeof c === "object" && c !== null && typeof c.id === "string").map((c) => {
    const id2 = c.id;
    const name = typeof c.name === "string" && c.name.trim() ? c.name.trim() : id2;
    const inactive = c.status === "inactive";
    const detail = [typeof c.type === "string" ? c.type : "", inactive ? "inactive" : "", id2].filter(Boolean);
    return { option: { value: id2, label: name, description: detail.join(" \xB7 ") }, inactive };
  }).sort((a2, b2) => Number(a2.inactive) - Number(b2.inactive) || a2.option.label.localeCompare(b2.option.label)).slice(0, MAX_CHANNEL_OPTIONS).map(({ option }) => option);
};
var resolveChannelFields = async (input, ctx) => {
  if (!input.fields.includes("channelId")) return { fields: {} };
  try {
    const channels = await new CohostClient(ctx).request("/company/sales-channels");
    return { fields: { channelId: { options: channelOptions(channels) } } };
  } catch (error) {
    return { fields: { channelId: { error: error instanceof Error ? error.message : String(error) } } };
  }
};
var channelPath = (channelId2, ...rest) => ["/company/sales-channels", channelId2, ...rest].map((part, i) => i === 0 ? part : encodeURIComponent(part.trim())).join("/");
var DEFAULT_PRICING_PARAMS = [
  {
    key: "pricingFormulaId",
    label: "Default price formula ID",
    type: "string",
    advanced: true,
    hint: "Optional. Prices your own events' listings on the channel that set no formula or markup of their own. Replaces the default markup."
  },
  {
    key: "pricingMarkupPercent",
    label: "Default markup %",
    type: "number",
    advanced: true,
    hint: "Optional. Used when no default price formula is given; 0 means no default."
  }
];
var defaultPricingOf = (input) => {
  const formulaId = input.pricingFormulaId?.trim();
  if (formulaId) return { formulaId };
  if (input.pricingMarkupPercent === void 0 || input.pricingMarkupPercent === "") return void 0;
  const markupPercent = Number(input.pricingMarkupPercent);
  if (!Number.isFinite(markupPercent) || markupPercent < 0 || markupPercent > 1e3) {
    throw new Error("Default markup % must be a number from 0 to 1000");
  }
  return markupPercent === 0 ? null : { markupPercent };
};

// triggers/channel-event-changed.ts
var ACTIONS3 = ["listed", "changed", "unlisted"];
var DEFAULT_ACTIONS2 = ["listed", "changed", "unlisted"];
function parseListingPath(resourcePath) {
  const [channels, channelId2, events, eventId2, listings, listingId, ...rest] = resourcePath.split("/").filter(Boolean);
  if (channels !== "channels" || events !== "events" || listings !== "listings" || rest.length > 0) return null;
  if (!channelId2 || !eventId2 || !listingId) return null;
  return {
    channelId: decodeURIComponent(channelId2),
    eventId: decodeURIComponent(eventId2),
    listingId: decodeURIComponent(listingId)
  };
}
var channelEventChanged = {
  key: "channel-event-changed",
  title: "Channel Event Changed",
  description: "Fires when an event is listed on, changes on, or is unlisted from one of your sales channels.",
  params: [
    channelIdParam({ hint: "Only this channel's listings. Leave empty for all of your channels." }),
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for all.",
      default: [...DEFAULT_ACTIONS2],
      options: [
        { value: "listed", label: "Listed" },
        { value: "changed", label: "Changed" },
        { value: "unlisted", label: "Unlisted" }
      ]
    }
  ],
  output: CHANNEL_EVENT_CHANGED_OUTPUT,
  sample: CHANNEL_EVENT_CHANGED_SAMPLE,
  // The Channel picker. Declared the way an Action declares it; w6w runs it once it serves
  // trigger forms too (see `TriggerDefinition.resolveFields`).
  resolveFields: resolveChannelFields,
  async onSubscribe({ params, callbackUrl }, ctx) {
    const events = pickValues("actions", params.actions, ACTIONS3, DEFAULT_ACTIONS2).map((a2) => `channelEvent.${a2}`);
    return subscribeWebhook(ctx, "w6w: channel event changed", callbackUrl, events);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  async handleIngest({ raw, params }, ctx) {
    const ping = pingOf(raw);
    const listing2 = parseListingPath(ping.context.resourcePath);
    if (!listing2) return [];
    const channelFilter = typeof params.channelId === "string" ? params.channelId.trim() : "";
    if (channelFilter && channelFilter !== listing2.channelId) return [];
    let data = null;
    if (ping.action !== "channelEvent.unlisted") {
      try {
        data = await fetchChannelEvent(ctx, listing2);
      } catch (error) {
        if (!isCohostNotFound(error)) throw error;
      }
    }
    return [{
      urn: ping.urn,
      action: ping.action,
      type: "channelEvent",
      id: listing2.eventId,
      timestamp: ping.timestamp,
      data: data ?? null,
      meta: {
        changedFields: ping.data?.changedFields ?? [],
        companyId: ping.context.companyId,
        eventId: listing2.eventId,
        resourcePath: ping.context.resourcePath,
        deliveryId: ping.id,
        channelId: listing2.channelId,
        listingId: listing2.listingId,
        properties: ping.data?.properties ?? {}
      }
    }];
  }
};
var channel_event_changed_default = channelEventChanged;

// triggers/channel-changed.ts
var ACTIONS4 = ["event.change", "ticket.change"];
var DEFAULT_AGGREGATE_SECONDS = 60;
function aggregateWindow(value) {
  if (value === void 0 || value === null || value === "") return DEFAULT_AGGREGATE_SECONDS;
  const n2 = typeof value === "string" ? Number(value.trim()) : value;
  if (typeof n2 !== "number" || !Number.isInteger(n2) || n2 < 1 || n2 > 3600) {
    throw new Error(`aggregateSeconds: must be a whole number of seconds from 1 to 3600, got ${JSON.stringify(value)}`);
  }
  return n2;
}
function resourcePathOfUrn(urn) {
  if (typeof urn !== "string") return null;
  const parts = urn.split(":");
  if (parts[0] !== "urn" || parts.length < 5) return null;
  return parts.slice(4).join(":");
}
function aggregatedMeta(agg) {
  if (!agg) return void 0;
  return { count: agg.count, firstAt: agg.firstAt, lastAt: agg.lastAt, urns: agg.urns };
}
function eventIdOf(resourcePath) {
  const [events, eventId2] = resourcePath.split("/").filter(Boolean);
  if (events !== "events" || !eventId2) return null;
  try {
    return decodeURIComponent(eventId2);
  } catch {
    return null;
  }
}
var channelChanged = {
  key: "channel-changed",
  title: "Channel Changed",
  description: "Fires when something changes on one of your sales channels: an event is listed, changed or unlisted (event.change), or a ticket of a listed event changes (ticket.change). Optionally group a burst of changes (e.g. a bulk ticket update) into one run per event.",
  params: [
    channelIdParam({ required: true, hint: "Only changes on this channel." }),
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for all.",
      default: [...ACTIONS4],
      options: [
        { value: "event.change", label: "Event change" },
        { value: "ticket.change", label: "Ticket change" }
      ]
    },
    {
      key: "aggregateBy",
      label: "Grouping",
      type: "select",
      default: "none",
      hint: "Group changes to cut a burst (a bulk update) down to one run per event.",
      options: [
        { value: "none", label: "Send every change" },
        { value: "event", label: "Group changes per event" }
      ]
    },
    {
      key: "aggregateSeconds",
      label: "Grouping window (seconds)",
      type: "number",
      default: DEFAULT_AGGREGATE_SECONDS,
      hint: "Applies only when grouping per event: wait this long after the first change, then send one run. 1-3600.",
      validation: { integer: true, min: 1, max: 3600 }
    }
  ],
  output: CHANNEL_CHANGED_OUTPUT,
  sample: CHANNEL_CHANGED_SAMPLE,
  resolveFields: resolveChannelFields,
  async onSubscribe({ params, callbackUrl }, ctx) {
    if (typeof params.channelId !== "string" || !params.channelId.trim()) {
      throw new Error("channelId: required \u2014 pick the sales channel to watch");
    }
    const picked = pickValues("actions", params.actions, ACTIONS4, ACTIONS4);
    const events = [
      ...picked.includes("event.change") ? ["listed", "changed", "unlisted"].map((a2) => `channelEvent.${a2}`) : [],
      ...picked.includes("ticket.change") ? ["created", "updated", "deleted"].map((a2) => `offering.${a2}`) : []
    ];
    const aggregate = params.aggregateBy === "event" ? { by: "event", windowSeconds: aggregateWindow(params.aggregateSeconds) } : void 0;
    return subscribeWebhook(ctx, "w6w: channel changed", callbackUrl, events, aggregate);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  async handleIngest({ raw, params }, ctx) {
    const channelId2 = typeof params.channelId === "string" ? params.channelId.trim() : "";
    if (!channelId2) throw new Error("channelId: required");
    const ping = pingOf(raw);
    const change = ping.action.slice(ping.action.indexOf(".") + 1);
    if (ping.action.startsWith("channelEvent.")) {
      const aggregated = aggregatedMeta(ping.data?.aggregated);
      const seen = /* @__PURE__ */ new Set();
      const listings = [];
      const add = (urn, resourcePath, latest) => {
        const listing2 = resourcePath ? parseListingPath(resourcePath) : null;
        if (!listing2 || !resourcePath || listing2.channelId !== channelId2) return;
        const key = `${listing2.eventId}/${listing2.listingId}`;
        if (seen.has(key)) return;
        seen.add(key);
        listings.push({ listing: listing2, urn, resourcePath, latest });
      };
      add(ping.urn, ping.context.resourcePath, true);
      for (const urn of ping.data?.aggregated?.urns ?? []) add(urn, resourcePathOfUrn(urn), false);
      const out2 = [];
      for (const { listing: listing2, urn, resourcePath, latest } of listings) {
        let data = null;
        if (!latest || ping.action !== "channelEvent.unlisted") {
          try {
            data = await fetchChannelEvent(ctx, listing2);
          } catch (error) {
            if (!isCohostNotFound(error)) throw error;
          }
        }
        out2.push({
          urn,
          action: "event.change",
          type: "channelEvent",
          id: listing2.eventId,
          timestamp: ping.timestamp,
          data: data ?? null,
          meta: {
            changedFields: ping.data?.changedFields ?? [],
            companyId: ping.context.companyId,
            eventId: listing2.eventId,
            resourcePath,
            deliveryId: ping.id,
            channelId: channelId2,
            change: latest ? change : "changed",
            listingId: listing2.listingId,
            properties: latest ? ping.data?.properties ?? {} : {},
            ...aggregated ? { aggregated } : {}
          }
        });
      }
      return out2;
    }
    if (ping.action.startsWith("offering.")) {
      const eventId2 = eventIdOf(ping.context.resourcePath);
      if (!eventId2) return [];
      let listed;
      try {
        const rows = await new CohostClient(ctx).request(channelPath(channelId2, "events", eventId2, "listings"));
        listed = Array.isArray(rows) && rows.length > 0;
      } catch (error) {
        if (!isCohostNotFound(error)) throw error;
        listed = false;
      }
      if (!listed) return [];
      const payload = await toPayload(raw, ctx);
      return [{
        ...payload,
        action: "ticket.change",
        meta: {
          ...payload.meta,
          channelId: channelId2,
          eventId: eventId2,
          change,
          ticketId: payload.id,
          ...ping.data?.aggregated ? { aggregated: aggregatedMeta(ping.data.aggregated) } : {}
        }
      }];
    }
    return [];
  }
};
var channel_changed_default = channelChanged;

// triggers/attendee-changed.ts
var ACTIONS5 = ["created", "checked_in", "deleted"];
var DEFAULT_ACTIONS3 = ["created"];
var attendeeChanged = {
  key: "attendee-changed",
  title: "Attendee Changed",
  description: "Fires when a Cohost attendee is created (one per ticket on a placed order), checked in or deleted.",
  params: [
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for Created only.",
      default: [...DEFAULT_ACTIONS3],
      options: [
        { value: "created", label: "Created" },
        { value: "checked_in", label: "Checked in" },
        { value: "deleted", label: "Deleted" }
      ]
    }
  ],
  output: ATTENDEE_CHANGED_OUTPUT,
  sample: ATTENDEE_CHANGED_SAMPLE,
  async onSubscribe({ params, callbackUrl }, ctx) {
    const events = pickValues("actions", params.actions, ACTIONS5, DEFAULT_ACTIONS3).map((a2) => `attendee.${a2}`);
    return subscribeWebhook(ctx, "w6w: attendee changed", callbackUrl, events);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput
};
var attendee_changed_default = attendeeChanged;

// triggers/form-response-changed.ts
var ACTIONS6 = ["submitted", "accepted", "changes_requested"];
var DEFAULT_ACTIONS4 = ["submitted"];
var formResponseChanged = {
  key: "form-response-changed",
  title: "Form Response Changed",
  description: "Fires when a form is submitted, or its response is accepted or sent back for changes.",
  params: [
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for Submitted only.",
      default: [...DEFAULT_ACTIONS4],
      options: [
        { value: "submitted", label: "Submitted" },
        { value: "accepted", label: "Accepted" },
        { value: "changes_requested", label: "Changes requested" }
      ]
    }
  ],
  output: FORM_RESPONSE_CHANGED_OUTPUT,
  sample: FORM_RESPONSE_CHANGED_SAMPLE,
  async onSubscribe({ params, callbackUrl }, ctx) {
    const events = pickValues("actions", params.actions, ACTIONS6, DEFAULT_ACTIONS4).map((a2) => `form.${a2}`);
    return subscribeWebhook(ctx, "w6w: form response changed", callbackUrl, events);
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput
};
var form_response_changed_default = formResponseChanged;

// triggers/object-changed.ts
var EVENTS = {
  event: ["created", "updated", "deleted", "published"],
  offering: ["created", "updated", "deleted"],
  order: ["created", "updated", "placed", "refunded"],
  attendee: ["created", "deleted", "checked_in"]
};
var TYPES = Object.keys(EVENTS);
var ACTIONS7 = [...new Set(Object.values(EVENTS).flat())];
var DEFAULT_ACTIONS5 = ["created", "updated", "deleted"];
function webhookEvents(params) {
  const types = pickValues("types", params.types, TYPES, TYPES);
  const actions = pickValues("actions", params.actions, ACTIONS7, DEFAULT_ACTIONS5);
  const events = types.flatMap((t) => actions.filter((a2) => EVENTS[t].includes(a2)).map((a2) => `${t}.${a2}`));
  if (events.length === 0) {
    throw new TypeError(`Cohost emits none of ${actions.join(", ")} for ${types.join(", ")}.`);
  }
  return events;
}
var objectChanged = {
  key: "object-changed",
  title: "Object Changed",
  description: "Fires when a Cohost event, ticket, order or attendee changes.",
  params: [
    {
      key: "types",
      label: "Types",
      type: "multiselect",
      hint: "Leave empty for all.",
      default: [...TYPES],
      options: [
        { value: "event", label: "Event" },
        { value: "offering", label: "Ticket (offering)" },
        { value: "order", label: "Order" },
        { value: "attendee", label: "Attendee" }
      ]
    },
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for created, updated and deleted.",
      default: [...DEFAULT_ACTIONS5],
      options: [
        { value: "created", label: "Created" },
        { value: "updated", label: "Updated" },
        { value: "deleted", label: "Deleted" },
        { value: "published", label: "Published (events)" },
        { value: "placed", label: "Placed (orders)" },
        { value: "refunded", label: "Refunded (orders)" },
        { value: "checked_in", label: "Checked in (attendees)" }
      ]
    }
  ],
  output: OBJECT_CHANGED_OUTPUT,
  sample: OBJECT_CHANGED_SAMPLE,
  async onSubscribe({ params, callbackUrl }, ctx) {
    return subscribeWebhook(ctx, "w6w: object changed", callbackUrl, webhookEvents(params));
  },
  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },
  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput
};
var object_changed_default = objectChanged;

// lib/params.ts
function withEmptyOption(action) {
  return {
    ...action,
    params: action.params?.map(
      (p) => p.type === "select" && !p.required && p.default === void 0 && Array.isArray(p.options) ? { ...p, options: [{ value: "", label: "Not set" }, ...p.options] } : p
    )
  };
}
var companyIdParam = (hint) => {
  const param = {
    key: "companyId",
    label: "Company ID",
    type: "string",
    required: true,
    hidden: true,
    default: "{{ const.account_id }}",
    hint
  };
  return param;
};
var paginationParams = [
  {
    key: "page",
    label: "Page",
    type: "number",
    row: "page",
    hint: "1-based page number.",
    validation: { integer: true, min: 1 }
  },
  {
    key: "size",
    label: "Page Size",
    type: "number",
    row: "page",
    hint: "Results per page, up to 100.",
    validation: { integer: true, min: 1 }
  }
];
var DEFAULT_PAGE_SIZE = 20;
var paginationQuery = (input) => ({
  page: input.page,
  size: input.size ?? (input.page === void 0 ? void 0 : DEFAULT_PAGE_SIZE)
});
var EVENT_STATUS_OPTIONS = [
  "draft",
  "queued",
  "live",
  "started",
  "ended",
  "completed",
  "canceled",
  "archived"
].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
var paginatedOutput = (label) => [
  { key: "results", type: "array", label },
  { key: "pagination.page", type: "number", label: "Page" },
  { key: "pagination.size", type: "number", label: "Page Size" },
  { key: "pagination.total", type: "number", label: "Total" }
];
var contextParam = {
  key: "context",
  label: "Context",
  type: "json",
  hint: "Optional free-form context object forwarded verbatim to the API."
};
var eventOutput = [
  { key: "id", type: "string", label: "Event ID" },
  { key: "name", type: "string", label: "Name" },
  { key: "summary", type: "string", label: "Summary" },
  { key: "status", type: "string", label: "Status" },
  { key: "start", type: "string", label: "Start" },
  { key: "end", type: "string", label: "End" },
  { key: "tz", type: "string", label: "Timezone" },
  { key: "currency", type: "string", label: "Currency" },
  { key: "public", type: "boolean", label: "Public" },
  { key: "capacity", type: "number", label: "Capacity" },
  { key: "companyId", type: "string", label: "Company ID" },
  { key: "organizerId", type: "string", label: "Organizer ID" },
  { key: "location", type: "object", label: "Location" },
  { key: "flyer", type: "object", label: "Flyer" }
];
var ticketOutput = [
  { key: "id", type: "string", label: "Ticket ID" },
  { key: "name", type: "string", label: "Name" },
  { key: "category", type: "string", label: "Category" },
  { key: "status", type: "string", label: "Status" },
  { key: "priceCategory", type: "string", label: "Price Category" },
  { key: "capacity", type: "number", label: "Capacity" },
  { key: "quantitySold", type: "number", label: "Quantity Sold" },
  { key: "minimumQuantity", type: "number", label: "Minimum Quantity" },
  { key: "maximumQuantity", type: "number", label: "Maximum Quantity" },
  { key: "sorting", type: "number", label: "Sorting" }
];
var couponOutput = [
  { key: "id", type: "string", label: "Coupon ID" },
  { key: "code", type: "string", label: "Code" },
  { key: "discountType", type: "string", label: "Discount Type" },
  { key: "discountValue", type: "number", label: "Discount Value" },
  { key: "maxUses", type: "number", label: "Max Uses" },
  { key: "usedCount", type: "number", label: "Used Count" },
  { key: "expiresAt", type: "string", label: "Expires At" },
  { key: "status", type: "string", label: "Status" },
  { key: "eventId", type: "string", label: "Event ID" },
  { key: "companyId", type: "string", label: "Company ID" }
];
var organizerOutput = [
  { key: "id", type: "string", label: "Organizer ID" },
  { key: "name", type: "string", label: "Name" },
  { key: "slug", type: "string", label: "Slug" },
  { key: "headline", type: "string", label: "Headline" },
  { key: "bio", type: "string", label: "Bio" },
  { key: "followers", type: "number", label: "Followers" },
  { key: "companyId", type: "string", label: "Company ID" },
  { key: "logo", type: "object", label: "Logo" },
  { key: "links", type: "array", label: "Links" },
  { key: "settings", type: "object", label: "Settings" }
];

// lib/target.ts
var PREFIX_BY_COLLECTION = {
  events: "evt",
  tickets: "off",
  offerings: "off",
  orders: "ord",
  attendees: "att",
  users: "usr",
  organizers: "org",
  "sales-channels": "chn",
  channels: "chn"
};
var TARGET_HINT = "Prefixed ID or URN: evt_ event, off_ ticket, ord_ order, att_ attendee, usr_ person, org_ organizer, chn_ sales channel.";
function targetId(value) {
  const text3 = String(value).trim();
  if (!text3.startsWith("urn:")) return text3;
  const segments = text3.slice(text3.indexOf(":/") + 2).split("/").filter(Boolean).map(decodeURIComponent);
  const prefix = PREFIX_BY_COLLECTION[segments.at(-2) ?? ""];
  if (!prefix) throw new TypeError(`${text3} is not something a form or waitlist can be attached to.`);
  return `${prefix}_${segments.at(-1)}`;
}

// lib/endpoint.ts
var otherFieldsParam = {
  key: "fields",
  label: "Other Fields",
  type: "json",
  advanced: true,
  hint: "Any other field the API takes, as a JSON object; null clears a field. A field filled in above wins."
};
function wireValue(param, value) {
  if (value === void 0 || value === null || value === "") return void 0;
  if (param.format === "target") return targetId(value);
  if (param.format === "targets") return csv(value)?.split(",").map(targetId);
  if (param.format === "list") return csv(value)?.split(",");
  if (param.format === "eventContext") return eventContextIds(value);
  if (param.format === "csv") {
    return csv(value)?.split(",").map((v) => param.collection ? resourceId(v, param.collection) : v).join(",");
  }
  if (param.type === "json") return jsonValue(param.label, value);
  if (param.format === "eventTime") return dateText(param.label, value).replace(" ", "T");
  if (param.type === "datetime") return utc(value, param.label);
  if (param.format === "amount") {
    const amount = String(value).trim();
    if (/^[a-z]{3},\d+$/i.test(amount) || amount && Number.isFinite(Number(amount))) return amount;
    throw new TypeError(`${param.label}: expected an amount such as 500, or USD,50000 in cents.`);
  }
  if (param.type === "multiselect") return csv(value)?.split(",");
  if (param.type === "number") {
    const number2 = Number(value);
    if (!Number.isFinite(number2)) throw new TypeError(`${param.label}: expected a number.`);
    return number2;
  }
  if (param.type === "boolean") return value === true || value === "true";
  return typeof value === "string" ? value.trim() : value;
}
function toParam({ in: _in, as: _as, collection: _collection, format: _format, ...param }) {
  return param;
}
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function endpoint(spec) {
  const space = spec.endpoint.indexOf(" ");
  const method = spec.endpoint.slice(0, space);
  const template = spec.endpoint.slice(space + 1);
  const params = spec.params ?? [];
  const pathKeys = [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const isRead = method === "GET";
  const isList = spec.list !== void 0;
  for (const key of pathKeys) {
    if (!params.some((p) => p.key === key && p.required)) throw new Error(`${spec.key}: {${key}} needs a required param`);
  }
  const action = {
    key: spec.key,
    type: isRead ? "read" : "perform",
    resource: spec.resource,
    title: spec.title,
    description: spec.description,
    ...isRead ? {} : { idempotent: spec.idempotent ?? method !== "POST" },
    params: [
      ...params.map(toParam),
      ...isList ? [otherFiltersParam] : [],
      ...spec.otherFields ? [otherFieldsParam] : []
    ],
    output: spec.output,
    ...params.some((p) => p.key === "channelId") ? { resolveFields: resolveChannelFields } : {},
    async execute(input, ctx) {
      const query = { ...spec.query };
      let body = spec.otherFields ? jsonObject("Other Fields", input.fields) : {};
      let hasBody = !isRead && method !== "DELETE";
      const path = template.replace(/\{(\w+)\}/g, (_, key) => {
        const param = params.find((p) => p.key === key);
        const id2 = String(input[key] ?? "").trim();
        if (!id2) throw new TypeError(`${param.label} is required.`);
        return encodeURIComponent(param.collection ? resourceId(id2, param.collection) : id2);
      });
      for (const param of params) {
        if (pathKeys.includes(param.key)) continue;
        let raw = input[param.key];
        if (param.key === "size" && input.page && !raw && spec.query?.size === void 0) raw = DEFAULT_PAGE_SIZE;
        if (param.collection && !param.format && typeof raw === "string" && raw) {
          raw = resourceId(raw.trim(), param.collection);
        }
        const value = wireValue(param, raw);
        if (value === void 0) {
          if (param.required) throw new TypeError(`${param.label} is required.`);
          continue;
        }
        if (param.in === "query" || isRead && param.in !== "body") query[param.as ?? param.key] = value;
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
        query: filterQuery(isList ? input.filters : void 0, query),
        ...hasBody ? { body: spec.shape ? spec.shape(body) : body } : {}
      });
      if (isObject(result) && result.status === "ok" && Object.keys(result).length === 1) result = null;
      if (Array.isArray(result)) return { results: result };
      if (isList && isObject(result)) {
        if (!spec.list || spec.list === "results") return result;
        const { [spec.list]: results, ...rest } = result;
        return { results: results ?? [], ...rest };
      }
      const deleted = { deleted: true, ...template.endsWith("}") ? { id: decodeURIComponent(path.split("/").at(-1)) } : {} };
      if (result === void 0 || result === null) {
        if (method !== "DELETE") return isRead ? null : { success: true };
        return deleted;
      }
      if (!isObject(result)) return { result };
      for (const key of spec.omit ?? []) delete result[key];
      return spec.output.some((f) => f.key === "deleted") ? { ...deleted, ...result } : result;
    }
  };
  return action;
}
var of = (type) => (key, label, extra = {}) => ({
  key,
  label,
  type,
  ...extra
});
var text = of("string");
var longText = of("text");
var number = of("number");
var integer = (key, label, extra = {}) => number(key, label, { validation: { integer: true, min: 0 }, ...extra });
var flag = of("boolean");
var datetime = of("datetime");
var json = of("json");
var id = (key, label, extra = {}) => text(key, label, { required: true, ...extra });
var optionsOf = (values) => values.map((v) => {
  if (typeof v !== "string") return { value: v[0], label: v[1] };
  const words = v.replace(/[_-]/g, " ");
  return { value: v, label: words[0].toUpperCase() + words.slice(1) };
});
var select = (key, label, values, extra = {}) => ({
  key,
  label,
  type: "select",
  options: optionsOf(values),
  ...extra
});
var multi = (key, label, values, extra = {}) => ({
  key,
  label,
  type: "multiselect",
  options: optionsOf(values),
  config: { valueFormat: "csv" },
  ...extra
});
var eventId = id("event", "Event", { collection: "events" });
var orderId = id("order", "Order (ID or URN)", { collection: "orders" });
var channelId = channelIdParam({ required: true });
var ticketId = id("ticket", "Ticket", { collection: "tickets" });
var direction = (row) => select("order", "Order", [["asc", "Ascending"], ["desc", "Descending"]], { row, advanced: true });
var dateRange = (from2, to2, extra = {}) => [
  datetime(from2, "From", { row: "dates", hint: "On or after. UTC unless it names a zone.", ...extra }),
  datetime(to2, "To", { row: "dates", hint: "Before this time.", ...extra })
];
var pages = paginationParams;
var limitOffset = (max) => [
  integer("limit", "Limit", { row: "page", hint: `Up to ${max}.`, validation: { integer: true, min: 1, max } }),
  integer("offset", "Offset", { row: "page", hint: "How many to skip." })
];
var cursor = text("cursor", "Cursor", { hint: "nextCursor from the previous page. Empty for the first page." });
var field = (type) => (key, label) => ({ key, type, label });
var out = {
  s: field("string"),
  n: field("number"),
  b: field("boolean"),
  o: field("object"),
  a: field("array"),
  results: (label, items) => ({
    key: "results",
    type: "array",
    label,
    ...items ? { items } : {}
  }),
  nextCursor: { key: "nextCursor", type: "string", label: "Next cursor (null on the last page)" },
  pagination: [
    { key: "pagination.page", type: "number", label: "Page" },
    { key: "pagination.size", type: "number", label: "Page Size" },
    { key: "pagination.total", type: "number", label: "Total" }
  ],
  deleted: [
    { key: "deleted", type: "boolean", label: "Deleted" },
    { key: "id", type: "string", label: "ID" }
  ],
  success: [{ key: "success", type: "boolean", label: "Success" }]
};

// actions/list-events.ts
var [startFrom, startTo] = dateRange("startFrom", "startTo", { format: "eventTime" });
var list_events_default = endpoint({
  key: "list-events",
  resource: "event",
  title: "List Events",
  description: "List Cohost events, filtered by status, start date, form, tag, organizer, channel or place.",
  endpoint: "GET /events",
  params: [
    multi("status", "Status", [], { options: EVENT_STATUS_OPTIONS, hint: "Leave empty for live and ended events." }),
    { ...startFrom, label: "Starts After", hint: "On or after this time, in the event's own timezone." },
    { ...startTo, label: "Starts Before", hint: "Before this time." },
    text("tags", "Tags", { hint: "Comma-separated." }),
    ...pages,
    text("form", "Has Form", { as: "formId", advanced: true, hint: "Only events asking for this form, on the event or one of its tickets." }),
    text("activeAt", "Runs On Date", { advanced: true, hint: "YYYY-MM-DD. Only events running that day." }),
    text("organizerId", "Organizer ID", { advanced: true, row: "owner", collection: "organizers" }),
    text("salesChannelId", "Sales Channel ID", { advanced: true, row: "owner", hint: "Only events listed on this channel." }),
    select("managedBy", "Managed By", [["own", "Your company"], ["partners", "Partners"], ["all", "Everyone"]], { advanced: true }),
    select("orderBy", "Order By", ["start", "end", "name", ["distance", "Distance (needs Near)"]], { advanced: true, row: "sort" }),
    direction("sort"),
    text("near", "Near", { advanced: true, hint: "Latitude and longitude, e.g. 40.7128,-74.0060." }),
    number("minDistance", "Minimum Distance", { advanced: true, row: "distance", hint: "Needs Near." }),
    number("maxDistance", "Maximum Distance", { advanced: true, row: "distance", hint: "Needs Near." }),
    select("unit", "Unit", [["mi", "Miles"], ["km", "Kilometers"], ["m", "Meters"]], { advanced: true, row: "distance" }),
    multi("expand", "Expand", ["description", "organizer"], { advanced: true, hint: "Extra parts to include on each event." }),
    select("mode", "View", [["profile", "Public profile"], ["edit", "Full, as in the editor"]], { advanced: true })
  ],
  list: "results",
  output: paginatedOutput("Events")
});

// actions/get-event.ts
var getEvent = {
  key: "get-event",
  type: "read",
  resource: "event",
  title: "Get Event",
  description: "Fetch a Cohost event by id or URN.",
  params: [
    { key: "event", label: "Event", type: "string", required: true }
  ],
  output: eventOutput,
  async execute(input, ctx) {
    ctx.log("info", "fetching event", { event: input.event });
    const client = new CohostClient(ctx);
    return client.request(`/events/${encodeURIComponent(resourceId(input.event, "events"))}`);
  }
};
var get_event_default = getEvent;

// actions/search-events.ts
var MAX_SIZE = 100;
var DEFAULT_SIZE = 20;
var searchEvents = {
  key: "search-events",
  type: "search",
  resource: "event",
  title: "Search Events",
  description: "Search Cohost events by text, paginated.",
  params: [
    { key: "q", label: "Query", type: "string", required: true, hint: "Free-text search term." },
    ...paginationParams,
    otherFiltersParam
  ],
  output: paginatedOutput("Events"),
  async execute(input, ctx) {
    ctx.log("info", "searching events", { q: input.q });
    const { page = 1, size = DEFAULT_SIZE } = paginationQuery(input);
    const limit = Math.min(size, MAX_SIZE);
    const client = new CohostClient(ctx);
    const res = await client.request("/search", {
      query: filterQuery(input.filters, { q: input.q, types: "event", limit, offset: (page - 1) * limit })
    });
    return {
      results: res.results.map(({ entityId, id: _indexRowId, ...hit }) => ({ ...hit, id: entityId })),
      pagination: { page, size: limit, total: res.total }
    };
  }
};
var search_events_default = searchEvents;

// actions/create-event.ts
var createEvent = {
  key: "create-event",
  type: "perform",
  resource: "event",
  title: "Create Event",
  description: "Create a Cohost event.",
  idempotent: false,
  params: [
    {
      key: "event",
      label: "Event",
      type: "json",
      required: true,
      hint: 'Event fields, e.g. { "name": "Summer Concert", "start": "2026-07-15T19:00:00Z" }.'
    },
    contextParam
  ],
  output: [{ key: "id", type: "string", label: "Event ID" }],
  async execute(input, ctx) {
    ctx.log("info", "creating event");
    const client = new CohostClient(ctx);
    return client.request("/events", {
      method: "POST",
      body: { event: input.event, context: input.context }
    });
  }
};
var create_event_default = createEvent;

// actions/update-event.ts
var updateEvent = {
  key: "update-event",
  type: "perform",
  resource: "event",
  title: "Update Event",
  description: "Partially update a Cohost event.",
  idempotent: true,
  params: [
    { key: "event", label: "Event", type: "string", required: true },
    {
      key: "patch",
      label: "Changes",
      type: "json",
      required: true,
      hint: 'Partial event fields, e.g. { "capacity": 5000 }.'
    },
    contextParam
  ],
  output: [{ key: "id", type: "string", label: "Event ID" }],
  async execute(input, ctx) {
    ctx.log("info", "updating event", { event: input.event });
    const client = new CohostClient(ctx);
    return client.request(`/events/${encodeURIComponent(input.event)}`, {
      method: "PATCH",
      body: { event: input.patch, context: input.context }
    });
  }
};
var update_event_default = updateEvent;

// actions/get-event-blocks.ts
var getEventBlocks = {
  key: "get-event-blocks",
  type: "read",
  resource: "event",
  title: "Get Event Content Blocks",
  description: "Fetch the content blocks of a Cohost event, in display order.",
  params: [
    { key: "event", label: "Event", type: "string", required: true }
  ],
  output: [{ key: "blocks", type: "array", label: "Content Blocks" }],
  async execute(input, ctx) {
    ctx.log("info", "fetching event blocks", { event: input.event });
    const client = new CohostClient(ctx);
    return client.request(`/events/${encodeURIComponent(resourceId(input.event, "events"))}/blocks`);
  }
};
var get_event_blocks_default = getEventBlocks;

// actions/list-event-attendees.ts
var list_event_attendees_default = endpoint({
  key: "list-event-attendees",
  resource: "attendee",
  title: "List Event Attendees",
  description: "List attendees on a Cohost event, paginated. Requires authentication.",
  endpoint: "GET /events/{event}/attendees",
  params: [
    eventId,
    text("orderId", "Order", { collection: "orders", hint: "Order ID or URN. Only this order's attendees." }),
    ...pages
  ],
  list: "results",
  output: paginatedOutput("Attendees")
});

// actions/get-event-attendee.ts
var getEventAttendee = {
  key: "get-event-attendee",
  type: "read",
  resource: "attendee",
  title: "Get Event Attendee",
  description: "Fetch one attendee on a Cohost event by id or URN.",
  params: [
    { key: "event", label: "Event", type: "string", required: true },
    { key: "attendee", label: "Attendee (ID or URN)", type: "string", required: true }
  ],
  output: ATTENDEE_OUTPUT,
  async execute(input, ctx) {
    ctx.log("info", "fetching event attendee", { event: input.event, attendee: input.attendee });
    const client = new CohostClient(ctx);
    return client.request(
      `/events/${encodeURIComponent(resourceId(input.event, "events"))}/attendees/${encodeURIComponent(resourceId(input.attendee, "attendees"))}`
    );
  }
};
var get_event_attendee_default = getEventAttendee;

// actions/list-event-tickets.ts
var list_event_tickets_default = endpoint({
  key: "list-event-tickets",
  resource: "ticket",
  title: "List Event Tickets",
  description: "List the ticket types on a Cohost event.",
  endpoint: "GET /events/{event}/tickets",
  params: [
    eventId,
    multi("status", "Status", [
      "live",
      "hidden",
      ["sold-out", "Sold out"],
      "unavailable",
      "draft",
      "archived",
      "deleted",
      ["all", "Every status"]
    ], { hint: "Leave empty for live tickets only." })
  ],
  list: "",
  output: [out.results("Tickets")]
});

// actions/get-event-ticket.ts
var getEventTicket = {
  key: "get-event-ticket",
  type: "read",
  resource: "ticket",
  title: "Get Event Ticket",
  description: "Fetch one ticket type on a Cohost event by id or URN.",
  params: [
    { key: "event", label: "Event", type: "string", required: true },
    { key: "ticket", label: "Ticket", type: "string", required: true }
  ],
  output: ticketOutput,
  async execute(input, ctx) {
    ctx.log("info", "fetching event ticket", { event: input.event, ticket: input.ticket });
    const client = new CohostClient(ctx);
    return client.request(
      `/events/${encodeURIComponent(resourceId(input.event, "events"))}/tickets/${encodeURIComponent(resourceId(input.ticket, "tickets"))}`
    );
  }
};
var get_event_ticket_default = getEventTicket;

// actions/create-event-tickets.ts
var createEventTickets = {
  key: "create-event-tickets",
  type: "perform",
  resource: "ticket",
  title: "Create Event Tickets",
  description: "Create one or more ticket types on a Cohost event.",
  idempotent: false,
  params: [
    { key: "event", label: "Event", type: "string", required: true },
    {
      key: "tickets",
      label: "Ticket(s)",
      type: "json",
      required: true,
      hint: 'One ticket object or an array, e.g. [{ "name": "VIP", "capacity": 20 }].'
    },
    contextParam
  ],
  output: [{ key: "ids", type: "object", label: "Created Ticket IDs (by reference)" }],
  async execute(input, ctx) {
    const many = Array.isArray(input.tickets);
    ctx.log("info", "creating event tickets", { event: input.event, many });
    const client = new CohostClient(ctx);
    return client.request(`/events/${encodeURIComponent(input.event)}/tickets`, {
      method: "POST",
      body: many ? { tickets: input.tickets, context: input.context } : { ticket: input.tickets, context: input.context }
    });
  }
};
var create_event_tickets_default = createEventTickets;

// actions/update-event-ticket.ts
var updateEventTicket = {
  key: "update-event-ticket",
  type: "perform",
  resource: "ticket",
  title: "Update Event Ticket",
  description: "Partially update a ticket type on a Cohost event.",
  idempotent: true,
  params: [
    { key: "event", label: "Event", type: "string", required: true },
    { key: "ticket", label: "Ticket", type: "string", required: true },
    {
      key: "patch",
      label: "Changes",
      type: "json",
      required: true,
      hint: 'Partial ticket fields, e.g. { "capacity": 120 }.'
    },
    contextParam
  ],
  output: ticketOutput,
  async execute(input, ctx) {
    ctx.log("info", "updating event ticket", { event: input.event, ticket: input.ticket });
    const client = new CohostClient(ctx);
    return client.request(
      `/events/${encodeURIComponent(input.event)}/tickets/${encodeURIComponent(input.ticket)}`,
      { method: "PATCH", body: { ticket: input.patch, context: input.context } }
    );
  }
};
var update_event_ticket_default = updateEventTicket;

// actions/set-channel-listing-properties.ts
var setChannelListingProperties = {
  key: "set-channel-listing-properties",
  type: "perform",
  resource: "channel",
  title: "Set Channel Listing Properties",
  description: "Set the values your sales channel keeps on an event's listing \u2014 e.g. the id an integration published it under.",
  idempotent: true,
  params: [
    channelIdParam({ required: true }),
    { key: "eventId", label: "Event", type: "string", required: true },
    {
      key: "properties",
      label: "Properties",
      type: "json",
      required: true,
      hint: 'Keys your channel declares, e.g. { "eventbriteId": "1234567890" }. null clears one.'
    },
    {
      key: "listingId",
      label: "Listing ID",
      type: "string",
      default: "primary",
      hint: "primary, or an extra listing's id (meta.listingId on Channel Event Changed)."
    }
  ],
  output: [
    { key: "eventId", type: "string", label: "Event ID" },
    { key: "channelId", type: "string", label: "Channel ID" },
    { key: "listingId", type: "string", label: "Listing ID" },
    { key: "slug", type: "string", label: "Listing slug" },
    { key: "properties", type: "object", label: "The listing's properties after the write" }
  ],
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    const listingId = input.listingId?.trim() || "primary";
    if (!input.properties || typeof input.properties !== "object" || Array.isArray(input.properties)) {
      throw new Error('Properties must be an object, e.g. { "eventbriteId": "1234567890" }');
    }
    ctx.log("info", "setting channel listing properties", {
      channelId: input.channelId,
      eventId: input.eventId,
      listingId
    });
    return new CohostClient(ctx).request(
      `/company/sales-channels/${encodeURIComponent(input.channelId)}/events/${encodeURIComponent(input.eventId)}/listings/${encodeURIComponent(listingId)}/properties`,
      { method: "PATCH", body: { properties: input.properties } }
    );
  }
};
var set_channel_listing_properties_default = setChannelListingProperties;

// actions/assign-price-formula.ts
var ticketIds = (value) => [
  ...new Set(
    (value ?? "").split(/[\s,]+/).map((part) => part.trim()).filter(Boolean).map(
      (part) => part.startsWith("urn:") ? part.split("/").pop() ?? part : part
    )
  )
];
var assignPriceFormula = {
  key: "assign-price-formula",
  type: "perform",
  resource: "price-formula",
  title: "Assign Price Formula",
  description: "Price an event's tickets on a sales channel by one of your price formulas.",
  idempotent: true,
  params: [
    channelIdParam({ required: true }),
    { key: "event", label: "Event", type: "string", required: true },
    {
      key: "formulaId",
      label: "Formula ID",
      type: "string",
      hint: "Blank removes the formula from the tickets (or the listing), which fall back to the listing's pricing."
    },
    {
      key: "tickets",
      label: "Ticket IDs",
      type: "text",
      hint: "Comma or line separated, e.g. the GA and fast pass tickets. Blank sets the formula for the whole listing."
    },
    {
      key: "listingId",
      label: "Listing ID",
      type: "string",
      default: "primary",
      hint: "primary, or an extra listing's id (meta.listingId on Channel Event Changed)."
    }
  ],
  output: [
    { key: "eventId", type: "string", label: "Event ID" },
    { key: "channelId", type: "string", label: "Channel ID" },
    { key: "listingId", type: "string", label: "Listing ID" },
    { key: "pricing.formulaId", type: "string", label: "The listing's formula" },
    { key: "pricing.formulas", type: "object", label: "Ticket ID \u2192 formula" },
    { key: "pricing.prices", type: "object", label: "Ticket ID \u2192 own channel price" },
    { key: "pricing.markupPercent", type: "number", label: "Markup %" }
  ],
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    const eventId2 = resourceId(input.event.trim(), "events");
    const channelId2 = input.channelId.trim();
    const listingId = input.listingId?.trim() || "primary";
    const formulaId = input.formulaId?.trim() || void 0;
    const tickets = ticketIds(input.tickets);
    const path = `/events/${encodeURIComponent(eventId2)}/channels/${encodeURIComponent(channelId2)}/customization`;
    const query = listingId === "primary" ? void 0 : { listingId };
    const client = new CohostClient(ctx);
    const view = await client.request(path, { query });
    const current = view.customization ?? {};
    const pricing = { ...current.pricing ?? {} };
    const prices = { ...pricing.prices ?? {} };
    const formulas = { ...pricing.formulas ?? {} };
    if (tickets.length === 0) {
      if (formulaId) pricing.formulaId = formulaId;
      else delete pricing.formulaId;
    } else {
      for (const ticketId2 of tickets) {
        if (formulaId) {
          formulas[ticketId2] = formulaId;
          delete prices[ticketId2];
        } else {
          delete formulas[ticketId2];
        }
      }
    }
    ctx.log("info", "assigning price formula", { eventId: eventId2, channelId: channelId2, listingId, formulaId, tickets: tickets.length });
    const saved = await client.request(path, {
      method: "PUT",
      query,
      body: { customization: { ...current, fees: current.fees ?? [], pricing: { ...pricing, prices, formulas } } }
    });
    return { eventId: eventId2, channelId: channelId2, listingId: saved.listingId ?? listingId, pricing: saved.customization?.pricing ?? null };
  }
};
var assign_price_formula_default = assignPriceFormula;

// lib/price-formulas.ts
var formulaPath = (formulaId) => formulaId === void 0 ? "/company/price-formulas" : `/company/price-formulas/${encodeURIComponent(formulaId.trim())}`;
var FORMULA_CURRENCY_OPTIONS = ["USD", "CAD", "EUR", "GBP", "AUD", "ILS"].map((value) => ({
  value,
  label: value
}));
var toAmount = (amount, currency) => {
  if (amount === void 0 || amount === null || Number.isNaN(Number(amount))) return void 0;
  const minor = Math.round(Number(amount) * 100);
  if (minor < 0) throw new Error("Amount cannot be negative");
  return minor > 0 ? `${(currency || "USD").trim().toUpperCase()},${minor}` : void 0;
};
var CAP_TYPE_OPTIONS = [
  { value: "none", label: "No cap" },
  { value: "amount", label: "At most an amount" },
  { value: "percent", label: "At most a percent of the price" }
];
var toCap = (type, cap, currency) => {
  if (type === "none") return {};
  const value = Number(cap);
  if (cap === void 0 || cap === null || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Cap must be a number above 0 when the cap type is "${type}"`);
  }
  if (type === "percent") return { capPercent: value };
  return { capAmount: `${(currency || "USD").trim().toUpperCase()},${Math.round(value * 100)}` };
};
var PRICE_FORMULA_OUTPUT = [
  { key: "id", type: "string", label: "Formula ID" },
  { key: "name", type: "string", label: "Name" },
  { key: "description", type: "string", label: "Description" },
  { key: "markupPercent", type: "number", label: "Markup %" },
  { key: "amount", type: "string", label: "Amount added (CUR,minor)" },
  { key: "capAmount", type: "string", label: "Cap: the most it adds (CUR,minor)" },
  { key: "capPercent", type: "number", label: "Cap: the most it adds, % of the price" },
  { key: "usage.events", type: "number", label: "Used on: events" },
  { key: "usage.listings", type: "number", label: "Used on: channel listings" },
  { key: "usage.tickets", type: "number", label: "Used on: tickets assigned it" },
  { key: "usage.channels", type: "number", label: "Used on: channels' default pricing" },
  { key: "created", type: "string", label: "Created" },
  { key: "changed", type: "string", label: "Changed" }
];
var ASSIGNMENT_OUTPUT = [
  { key: "eventId", type: "string", label: "Event ID" },
  { key: "channelId", type: "string", label: "Channel ID" },
  { key: "listingId", type: "string", label: "Listing ID" },
  { key: "offeringIds", type: "array", label: "Ticket IDs assigned the formula" },
  { key: "listingWide", type: "boolean", label: "The listing's formula (prices its other tickets)" }
];
var PRICE_FORMULA_DETAIL_OUTPUT = [
  ...PRICE_FORMULA_OUTPUT,
  { key: "assignments", type: "array", label: "Where it is assigned", items: ASSIGNMENT_OUTPUT },
  {
    key: "channels",
    type: "array",
    label: "Channels whose default pricing it is",
    items: [
      { key: "channelId", type: "string", label: "Channel ID" },
      { key: "name", type: "string", label: "Channel name" }
    ]
  }
];

// actions/create-price-formula.ts
var createPriceFormula = {
  key: "create-price-formula",
  type: "perform",
  resource: "price-formula",
  title: "Create Price Formula",
  description: "Save a named pricing rule (markup %, plus an amount, optionally capped) to assign to tickets on channels.",
  idempotent: false,
  params: [
    { key: "name", label: "Name", type: "string", required: true, hint: "e.g. Eventbrite VIP" },
    {
      key: "currency",
      label: "Amount currency",
      type: "select",
      required: true,
      default: "USD",
      options: FORMULA_CURRENCY_OPTIONS,
      hint: "The amount is only added to tickets priced in this currency."
    },
    {
      key: "markupPercent",
      label: "Markup %",
      type: "number",
      validation: { min: 0, max: 1e3 },
      hint: "Raises the ticket price by this percent, e.g. 15."
    },
    {
      key: "amount",
      label: "Amount added",
      type: "number",
      validation: { min: 0 },
      hint: "Added after the markup, in major units, e.g. 10 for $10.00."
    },
    {
      key: "capType",
      label: "Cap",
      type: "select",
      default: "none",
      options: CAP_TYPE_OPTIONS,
      hint: "Limits what the markup and amount together add to a ticket."
    },
    {
      key: "cap",
      label: "Cap value",
      type: "number",
      validation: { min: 0 },
      hint: "For an amount cap, major units in the amount currency (100 for $100.00); for a percent cap, the percent (20)."
    },
    { key: "description", label: "Description", type: "text" }
  ],
  output: PRICE_FORMULA_OUTPUT,
  async execute(input, ctx) {
    const body = { name: input.name.trim(), markupPercent: Number(input.markupPercent ?? 0) };
    const amount = toAmount(input.amount, input.currency);
    if (amount) body.amount = amount;
    Object.assign(body, toCap(input.capType ?? "none", input.cap, input.currency));
    if (input.description?.trim()) body.description = input.description.trim();
    ctx.log("info", "creating price formula", { name: body.name });
    return new CohostClient(ctx).request(formulaPath(), { method: "POST", body });
  }
};
var create_price_formula_default = createPriceFormula;

// actions/delete-price-formula.ts
var deletePriceFormula = {
  key: "delete-price-formula",
  type: "perform",
  resource: "price-formula",
  title: "Delete Price Formula",
  description: "Delete a price formula no channel listing uses any more.",
  idempotent: true,
  params: [{ key: "formulaId", label: "Formula ID", type: "string", required: true }],
  output: [
    { key: "deleted", type: "boolean", label: "Deleted" },
    { key: "id", type: "string", label: "Formula ID" }
  ],
  async execute(input, ctx) {
    ctx.log("info", "deleting price formula", { formulaId: input.formulaId });
    await new CohostClient(ctx).request(formulaPath(input.formulaId), { method: "DELETE" });
    return { deleted: true, id: input.formulaId.trim() };
  }
};
var delete_price_formula_default = deletePriceFormula;

// actions/get-price-formula.ts
var getPriceFormula = {
  key: "get-price-formula",
  type: "read",
  resource: "price-formula",
  title: "Get Price Formula",
  description: "Get a price formula and every channel listing and ticket it prices.",
  params: [{ key: "formulaId", label: "Formula ID", type: "string", required: true }],
  output: PRICE_FORMULA_DETAIL_OUTPUT,
  async execute(input, ctx) {
    ctx.log("info", "getting price formula", { formulaId: input.formulaId });
    return new CohostClient(ctx).request(formulaPath(input.formulaId));
  }
};
var get_price_formula_default = getPriceFormula;

// actions/list-price-formulas.ts
var list_price_formulas_default = endpoint({
  key: "list-price-formulas",
  resource: "price-formula",
  title: "List Price Formulas",
  description: "List your company's price formulas, with how many events, listings and tickets use each.",
  endpoint: "GET /company/price-formulas",
  list: "",
  output: [out.results("Price formulas", PRICE_FORMULA_OUTPUT)]
});

// actions/update-price-formula.ts
var given = (value) => value !== void 0 && value !== null && value !== "";
var nextCap = (input, current, currency) => {
  const currentType = current.capPercent ? "percent" : current.capAmount ? "amount" : "none";
  const type = given(input.capType) ? input.capType : currentType;
  if (type === "none") {
    if (given(input.cap) && !given(input.capType)) throw new Error('Choose a cap type to set a cap value: "amount" or "percent"');
    return {};
  }
  if (given(input.cap)) return toCap(type, input.cap, currency);
  if (type !== currentType) throw new Error(`Cap value is required to switch the cap to "${type}"`);
  if (type === "percent") return { capPercent: current.capPercent };
  const minor = (current.capAmount ?? "").split(",")[1];
  return { capAmount: `${currency},${minor}` };
};
var updatePriceFormula = {
  key: "update-price-formula",
  type: "perform",
  resource: "price-formula",
  title: "Update Price Formula",
  description: "Change a price formula (markup, amount, cap) \u2014 every ticket it is assigned to is repriced at once.",
  idempotent: true,
  params: [
    { key: "formulaId", label: "Formula ID", type: "string", required: true },
    { key: "name", label: "Name", type: "string", hint: "Blank keeps the name." },
    {
      key: "markupPercent",
      label: "Markup %",
      type: "number",
      validation: { min: 0, max: 1e3 },
      hint: "Blank keeps the markup; 0 removes it."
    },
    {
      key: "amount",
      label: "Amount added",
      type: "number",
      validation: { min: 0 },
      hint: "Major units, e.g. 10 for $10.00. Blank keeps the amount; 0 removes it."
    },
    {
      key: "currency",
      label: "Amount currency",
      type: "select",
      options: FORMULA_CURRENCY_OPTIONS,
      hint: "Blank keeps the amount's currency (USD for a new amount)."
    },
    {
      key: "capType",
      label: "Cap",
      type: "select",
      options: CAP_TYPE_OPTIONS,
      hint: "Blank keeps the cap; No cap removes it."
    },
    {
      key: "cap",
      label: "Cap value",
      type: "number",
      validation: { min: 0 },
      hint: "Amount cap: major units (100 for $100.00); percent cap: the percent (20). Blank keeps the value."
    },
    { key: "description", label: "Description", type: "text", hint: "Blank keeps the description." }
  ],
  output: PRICE_FORMULA_DETAIL_OUTPUT,
  async execute(input, ctx) {
    const client = new CohostClient(ctx);
    const current = await client.request(formulaPath(input.formulaId));
    const [currentCurrency, currentMinor] = (current.amount ?? "").split(",");
    const body = {
      name: input.name?.trim() || current.name,
      markupPercent: input.markupPercent ?? current.markupPercent ?? 0
    };
    const currency = input.currency?.trim() || currentCurrency || current.capAmount?.split(",")[0] || "USD";
    const amount = input.amount !== void 0 && input.amount !== null ? toAmount(input.amount, currency) : currentMinor ? `${currency},${currentMinor}` : void 0;
    if (amount) body.amount = amount;
    Object.assign(body, nextCap(input, current, currency));
    const description = input.description?.trim() || current.description;
    if (description) body.description = description;
    ctx.log("info", "updating price formula", { formulaId: input.formulaId });
    return client.request(formulaPath(input.formulaId), { method: "PUT", body });
  }
};
var update_price_formula_default = updatePriceFormula;

// actions/list-channels.ts
var OUTPUT = [{ key: "results", type: "array", label: "Channels", items: CHANNEL_OUTPUT }];
var listChannels = {
  key: "list-channels",
  type: "read",
  resource: "channel",
  title: "List Channels",
  description: "List the sales channels your company owns, or the marketplace's.",
  params: [
    {
      key: "type",
      label: "Type",
      type: "select",
      options: CHANNEL_TYPE_OPTIONS,
      hint: "Optional. Only channels of this type."
    },
    { key: "isPublic", label: "Marketplace Channels", type: "boolean", hint: "List other companies' public channels you can apply to, instead of your own." },
    otherFiltersParam
  ],
  output: OUTPUT,
  async execute(input, ctx) {
    ctx.log("info", "listing channels", { type: input.type });
    const results = await new CohostClient(ctx).request("/company/sales-channels", {
      query: filterQuery(input.filters, { type: input.type, isPublic: input.isPublic === true ? true : void 0 })
    });
    return { results };
  }
};
var list_channels_default = listChannels;

// actions/get-channel.ts
var getChannel = {
  key: "get-channel",
  type: "read",
  resource: "channel",
  title: "Get Channel",
  description: "Fetch one of your sales channels by id.",
  params: [channelIdParam({ required: true })],
  output: CHANNEL_OUTPUT,
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    ctx.log("info", "fetching channel", { channelId: input.channelId });
    return new CohostClient(ctx).request(channelPath(input.channelId));
  }
};
var get_channel_default = getChannel;

// actions/create-channel.ts
var createChannel = {
  key: "create-channel",
  type: "perform",
  resource: "channel",
  title: "Create Channel",
  description: "Create a sales channel for your company.",
  idempotent: false,
  params: [
    { key: "name", label: "Name", type: "string", required: true },
    { key: "type", label: "Type", type: "select", required: true, default: "website", options: CHANNEL_TYPE_OPTIONS },
    { key: "description", label: "Description", type: "text" },
    {
      key: "isPublic",
      label: "Public in the marketplace",
      type: "boolean",
      default: false,
      hint: "Listed in the marketplace, where other organizers apply to list their events on it, once Cohost approves the channel; until then it is a listing request. Needs a logo first (field: logo)."
    },
    ...DEFAULT_PRICING_PARAMS,
    {
      key: "fields",
      label: "Other fields",
      type: "json",
      advanced: true,
      hint: 'Optional. Any other channel fields, e.g. { "tags": ["nightlife"], "listingOptions": { "allowFees": true, "allowBulkListings": true } }.'
    }
  ],
  output: CHANNEL_OUTPUT,
  async execute(input, ctx) {
    const extra = input.fields && typeof input.fields === "object" && !Array.isArray(input.fields) ? input.fields : {};
    const channel2 = { filters: {}, ...extra, name: input.name.trim(), type: input.type };
    if (input.description?.trim()) channel2.description = input.description.trim();
    if (input.isPublic !== void 0) channel2.isPublic = input.isPublic;
    const pricing = defaultPricingOf(input);
    if (pricing) channel2.pricing = pricing;
    ctx.log("info", "creating channel", { name: channel2.name, type: channel2.type });
    return new CohostClient(ctx).request("/company/sales-channels", { method: "POST", body: { channel: channel2 } });
  }
};
var create_channel_default = createChannel;

// actions/update-channel.ts
var updateChannel = {
  key: "update-channel",
  type: "perform",
  resource: "channel",
  title: "Update Channel",
  description: "Change one of your sales channels; only the fields you fill in change.",
  idempotent: true,
  params: [
    channelIdParam({ required: true }),
    { key: "name", label: "Name", type: "string" },
    { key: "description", label: "Description", type: "text" },
    {
      key: "status",
      label: "Status",
      type: "select",
      options: [
        { value: "active", label: "Active" },
        { value: "inactive", label: "Inactive" }
      ]
    },
    {
      key: "isPublic",
      label: "Public in the marketplace",
      type: "boolean",
      hint: "The channel's public/private switch. Before Cohost approves the channel, public is a listing request; once approved, it lists and unlists the channel with no new approval. Turning it on needs a logo first."
    },
    ...DEFAULT_PRICING_PARAMS,
    {
      key: "clearPricing",
      label: "Clear the default pricing",
      type: "boolean",
      advanced: true,
      hint: "Drop the channel's default price formula or markup: its listings price at the event's own prices again."
    },
    {
      key: "changes",
      label: "Other changes",
      type: "json",
      advanced: true,
      hint: 'Optional. Any other channel fields, e.g. { "tags": ["nightlife"], "listingOptions": { "allowFees": true, "allowBulkListings": true } }.'
    }
  ],
  output: CHANNEL_OUTPUT,
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    const extra = input.changes && typeof input.changes === "object" && !Array.isArray(input.changes) ? input.changes : {};
    const channel2 = { ...extra };
    if (input.name?.trim()) channel2.name = input.name.trim();
    if (input.description !== void 0 && input.description !== "") channel2.description = input.description;
    if (input.status) channel2.status = input.status;
    if (input.isPublic !== void 0) channel2.isPublic = input.isPublic;
    const pricing = input.clearPricing ? null : defaultPricingOf(input);
    if (pricing !== void 0) channel2.pricing = pricing;
    if (Object.keys(channel2).length === 0) throw new Error("Nothing to change: fill in at least one field");
    ctx.log("info", "updating channel", { channelId: input.channelId, fields: Object.keys(channel2) });
    return new CohostClient(ctx).request(channelPath(input.channelId), { method: "PUT", body: { channel: channel2 } });
  }
};
var update_channel_default = updateChannel;

// actions/delete-channel.ts
var deleteChannel = {
  key: "delete-channel",
  type: "perform",
  resource: "channel",
  title: "Delete Channel",
  description: "Delete one of your sales channels.",
  idempotent: true,
  params: [channelIdParam({ required: true })],
  output: [
    { key: "deleted", type: "boolean", label: "Deleted" },
    { key: "id", type: "string", label: "Channel ID" }
  ],
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    ctx.log("info", "deleting channel", { channelId: input.channelId });
    await new CohostClient(ctx).request(channelPath(input.channelId), { method: "DELETE" });
    return { deleted: true, id: input.channelId.trim() };
  }
};
var delete_channel_default = deleteChannel;

// actions/list-channel-events.ts
var OUTPUT2 = [
  { key: "results", type: "array", label: "Events on the channel", items: CHANNEL_LISTED_EVENT_OUTPUT },
  { key: "total", type: "number", label: "Total events on the channel" }
];
var listChannelEvents = {
  key: "list-channel-events",
  type: "read",
  resource: "channel",
  title: "List Channel Events",
  description: "List the events listed on one of your sales channels.",
  params: [
    channelIdParam({ required: true }),
    {
      key: "status",
      label: "Event status",
      type: "multiselect",
      config: { valueFormat: "csv" },
      options: EVENT_STATUS_OPTIONS,
      hint: "Leave empty for every status."
    },
    {
      key: "activeAt",
      label: "Runs on date",
      type: "string",
      hint: "Optional YYYY-MM-DD: only events running on that date, in their own timezone."
    },
    {
      key: "orderBy",
      label: "Order by",
      type: "select",
      row: "sort",
      advanced: true,
      options: [
        { value: "start", label: "Start date" },
        { value: "priority", label: "Listing priority" }
      ]
    },
    {
      key: "order",
      label: "Order",
      type: "select",
      row: "sort",
      advanced: true,
      options: [
        { value: "asc", label: "Ascending" },
        { value: "desc", label: "Descending" }
      ]
    },
    { key: "limit", label: "Page size", type: "number", row: "page", default: 20, hint: "1 to 100." },
    { key: "offset", label: "Offset", type: "number", row: "page", default: 0 },
    otherFiltersParam
  ],
  output: OUTPUT2,
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    ctx.log("info", "listing channel events", { channelId: input.channelId });
    const page = await new CohostClient(ctx).request(
      channelPath(input.channelId, "events"),
      {
        query: filterQuery(input.filters, {
          status: csv(input.status),
          activeAt: input.activeAt?.trim(),
          orderBy: input.orderBy,
          order: input.order,
          limit: input.limit,
          offset: input.offset
        })
      }
    );
    return { results: page.items ?? [], total: page.total ?? 0 };
  }
};
var list_channel_events_default = listChannelEvents;

// actions/list-channel-event-listings.ts
var OUTPUT3 = [{ key: "results", type: "array", label: "Listings", items: CHANNEL_LISTING_OUTPUT }];
var listChannelEventListings = {
  key: "list-channel-event-listings",
  type: "read",
  resource: "channel",
  title: "List Channel Event Listings",
  description: "List an event's listings on one of your sales channels, with the properties your channel keeps on each.",
  params: [
    channelIdParam({ required: true }),
    { key: "event", label: "Event", type: "string", required: true },
    otherFiltersParam
  ],
  output: OUTPUT3,
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    const eventId2 = resourceId(input.event, "events");
    ctx.log("info", "listing channel event listings", { channelId: input.channelId, eventId: eventId2 });
    const results = await new CohostClient(ctx).request(
      channelPath(input.channelId, "events", eventId2, "listings"),
      { query: filterQuery(input.filters, {}) }
    );
    return { results };
  }
};
var list_channel_event_listings_default = listChannelEventListings;

// actions/set-channel-event-visibility.ts
var setChannelEventVisibility = {
  key: "set-channel-event-visibility",
  type: "perform",
  resource: "channel",
  title: "Show or Hide Channel Event",
  description: "Show or hide an event on one of your sales channels, without removing it.",
  idempotent: true,
  params: [
    channelIdParam({ required: true }),
    { key: "event", label: "Event", type: "string", required: true },
    {
      key: "visibility",
      label: "Visibility",
      type: "select",
      required: true,
      default: "hidden",
      options: [
        { value: "visible", label: "Visible" },
        { value: "hidden", label: "Hidden" }
      ]
    }
  ],
  output: [
    { key: "eventId", type: "string", label: "Event ID" },
    { key: "channelId", type: "string", label: "Channel ID" },
    { key: "visibility", type: "string", label: "Visibility" },
    { key: "slug", type: "string", label: "Listing slug" },
    { key: "tags", type: "array", label: "Listing tags" },
    { key: "meta", type: "object", label: "Listing meta" }
  ],
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    const eventId2 = resourceId(input.event, "events");
    ctx.log("info", "setting channel event visibility", { channelId: input.channelId, eventId: eventId2, visibility: input.visibility });
    return new CohostClient(ctx).request(channelPath(input.channelId, "events", eventId2, "listing"), {
      method: "PATCH",
      body: { visibility: input.visibility }
    });
  }
};
var set_channel_event_visibility_default = setChannelEventVisibility;

// actions/remove-channel-event.ts
var removeChannelEvent = {
  key: "remove-channel-event",
  type: "perform",
  resource: "channel",
  title: "Remove Channel Event",
  description: "Take an event off one of your sales channels.",
  idempotent: false,
  params: [
    channelIdParam({ required: true }),
    { key: "event", label: "Event", type: "string", required: true }
  ],
  output: [
    { key: "removed", type: "boolean", label: "Removed" },
    { key: "eventId", type: "string", label: "Event ID" },
    { key: "channelId", type: "string", label: "Channel ID" }
  ],
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    const eventId2 = resourceId(input.event, "events");
    ctx.log("info", "removing event from channel", { channelId: input.channelId, eventId: eventId2 });
    await new CohostClient(ctx).request(channelPath(input.channelId, "events", eventId2), { method: "DELETE" });
    return { removed: true, eventId: eventId2, channelId: input.channelId.trim() };
  }
};
var remove_channel_event_default = removeChannelEvent;

// actions/get-channel-event.ts
var OUTPUT4 = [
  ...CHANNEL_EVENT_OUTPUT,
  { key: "tickets", type: "array", label: "Tickets on the channel", items: CHANNEL_TICKET_OUTPUT }
];
var getChannelEvent = {
  key: "get-channel-event",
  type: "read",
  resource: "channel",
  title: "Get Channel Event",
  description: "Fetch an event as your sales channel shows it \u2014 its channel name, content blocks (with the description), whether sales are on, and its tickets at channel prices.",
  params: [
    channelIdParam({ required: true }),
    { key: "event", label: "Event", type: "string", required: true },
    {
      key: "listingId",
      label: "Listing ID",
      type: "string",
      default: "primary",
      hint: "primary, or an extra listing's id (meta.listingId on Channel Event Changed)."
    }
  ],
  output: OUTPUT4,
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    const ref = {
      channelId: input.channelId.trim(),
      eventId: resourceId(input.event, "events"),
      listingId: input.listingId
    };
    ctx.log("info", "fetching channel event", { ...ref });
    try {
      const [event, tickets] = await Promise.all([
        fetchChannelEvent(ctx, ref),
        fetchChannelEventTickets(ctx, ref)
      ]);
      return { ...event, tickets };
    } catch (error) {
      if (isCohostNotFound(error)) throw notShownOnChannel(ref);
      throw error;
    }
  }
};
var get_channel_event_default = getChannelEvent;

// lib/rms.ts
var SEARCH_BATCH = 200;
var FALLBACK_CONCURRENCY = 8;
async function searchMappedResources(ctx, urns, labels) {
  const unique = [...new Set(urns)];
  if (!unique.length) return {};
  const client = new CohostClient(ctx);
  const found = {};
  try {
    const chunks = [];
    for (let i = 0; i < unique.length; i += SEARCH_BATCH) chunks.push(unique.slice(i, i + SEARCH_BATCH));
    const parts = await Promise.all(chunks.map(
      (chunk) => client.request("/rms/urn/search", { method: "POST", body: { urns: chunk, labels } })
    ));
    for (const part of parts) Object.assign(found, part ?? {});
  } catch (error) {
    if (!isCohostNotFound(error)) throw error;
    ctx.log("warn", "batch URN search unavailable; searching one URN at a time", { urns: unique.length });
    let next = 0;
    const worker = async () => {
      while (next < unique.length) {
        const urn = unique[next++];
        found[urn] = await client.request("/rms/urn/search", {
          query: { urn, labels: labels === void 0 ? void 0 : JSON.stringify(labels) }
        });
      }
    };
    await Promise.all(Array.from({ length: Math.min(FALLBACK_CONCURRENCY, unique.length) }, worker));
  }
  return Object.fromEntries(unique.map((urn) => [urn, Array.isArray(found[urn]) ? found[urn] : []]));
}

// actions/get-channel-event-snapshot.ts
var PAGE = 100;
var companyIdParam2 = {
  key: "companyId",
  label: "Company ID",
  type: "string",
  required: true,
  hidden: true,
  default: "{{ const.account_id }}",
  hint: "The account's company; the owner event's own company wins when it reports one."
};
async function lookupVisibility(ctx, channelId2, eventId2) {
  const client = new CohostClient(ctx);
  for (let offset = 0; ; offset += PAGE) {
    const page = await client.request(channelPath(channelId2, "events"), {
      query: { status: "started", limit: PAGE, offset }
    });
    const p = page ?? {};
    const items = Array.isArray(page) ? page : Array.isArray(p.items) ? p.items : Array.isArray(p.results) ? p.results : [];
    const hit = items.find((i) => String(i.id) === eventId2);
    if (hit) {
      const v = hit.listing?.visibility;
      return typeof v === "string" ? v : null;
    }
    const total = typeof p.total === "number" ? p.total : p.pagination?.total;
    if (items.length < PAGE || typeof total === "number" && offset + PAGE >= total) return null;
  }
}
async function readMappings(ctx, eventUrn, ticketIds2, mappingLabels) {
  if (!mappingLabels) return { event: [], tickets: {} };
  const { kind: _kind, ...labels } = mappingLabels;
  const ids = [...new Set(ticketIds2)];
  const ticketUrn = (id2) => `${eventUrn}/tickets/${id2}`;
  const found = await searchMappedResources(ctx, [eventUrn, ...ids.map(ticketUrn)], labels);
  const ofKind = (urn, kind) => (found[urn] ?? []).filter((r) => r.labels?.kind === kind);
  return {
    event: ofKind(eventUrn, "event"),
    tickets: Object.fromEntries(ids.map((id2) => [id2, ofKind(ticketUrn(id2), "ticket")]))
  };
}
var getChannelEventSnapshot = {
  key: "get-channel-event-snapshot",
  type: "read",
  resource: "channel",
  title: "Get Channel Event Snapshot",
  description: "Read an event on a sales channel in one call: the channel's view, the owner's inventory and any URN mappings.",
  params: [
    { key: "channelId", label: "Channel ID", type: "string", required: true },
    { key: "eventId", label: "Event", type: "string", required: true },
    companyIdParam2,
    { key: "listingId", label: "Listing ID", type: "string", required: false },
    {
      key: "mappingLabels",
      label: "Mapping labels",
      type: "json",
      required: false,
      hint: "Label filters for the mapping lookups; without them no mappings are read."
    }
  ],
  output: [
    { key: "channelId", type: "string", label: "Channel ID" },
    { key: "eventId", type: "string", label: "Event ID" },
    { key: "companyId", type: "string", label: "Company ID" },
    { key: "eventUrn", type: "string", label: "Event URN" },
    { key: "listing", type: "object", label: "Listing" },
    { key: "visibility", type: "string", label: "Visibility" },
    { key: "shown", type: "boolean", label: "Shown on the channel" },
    { key: "channelEvent", type: "object", label: "Channel view of the event" },
    { key: "channelTickets", type: "array", label: "Channel view of the tickets" },
    { key: "event", type: "object", label: "Owner event" },
    { key: "tickets", type: "array", label: "Owner tickets" },
    { key: "mappings", type: "object", label: "URN mappings (event, tickets by id)" }
  ],
  async execute(input, ctx) {
    const channelId2 = input.channelId.trim();
    const eventId2 = input.eventId.trim();
    const client = new CohostClient(ctx);
    ctx.log("info", "reading channel event snapshot", { channelId: channelId2, eventId: eventId2 });
    const wanted = input.listingId?.trim();
    const ref = { channelId: channelId2, eventId: eventId2, listingId: wanted };
    const eventPath = `/events/${encodeURIComponent(eventId2)}`;
    const [listings, event, tickets, view] = await Promise.all([
      client.request(channelPath(channelId2, "events", eventId2, "listings")),
      client.request(eventPath),
      // default is live only; removed/hidden/sold-out tickets must reach the snapshot
      client.request(`${eventPath}/tickets`, { query: { status: "all" } }),
      Promise.all([fetchChannelEvent(ctx, ref), fetchChannelEventTickets(ctx, ref)]).then(
        ([channelEvent2, channelTickets2]) => ({ shown: true, channelEvent: channelEvent2, channelTickets: channelTickets2 }),
        (error) => {
          if (!isCohostNotFound(error)) throw error;
          return { shown: false, channelEvent: null, channelTickets: [] };
        }
      )
    ]);
    const all = Array.isArray(listings) ? listings : [];
    const listing2 = (wanted ? all.find((l) => l.listingId === wanted) : void 0) ?? all.find((l) => l.listingId === "primary") ?? null;
    const { shown, channelEvent, channelTickets } = view;
    const owner = typeof event.companyId === "string" && event.companyId.trim() ? event.companyId.trim() : void 0;
    const companyId = owner ?? (typeof input.companyId === "string" ? input.companyId.trim() : "");
    if (!companyId) throw new Error("companyId is required (the account's company) when the event reports none");
    const eventUrn = `urn:1:${companyId}:cohost-falcon:/events/${eventId2}`;
    const [mappings, visibility] = await Promise.all([
      readMappings(ctx, eventUrn, [...tickets, ...channelTickets].map((t) => String(t.id)), input.mappingLabels),
      shown ? "visible" : event.status === "started" ? lookupVisibility(ctx, channelId2, eventId2) : null
    ]);
    return { channelId: channelId2, eventId: eventId2, companyId, eventUrn, listing: listing2, visibility, shown, channelEvent, channelTickets, event, tickets, mappings };
  }
};
var get_channel_event_snapshot_default = getChannelEventSnapshot;

// lib/urn-mapping.ts
function parseUrn(urn) {
  const match = /^urn:1:([^:\s/]+):([^:\s/]+):(\/[^\s?#]+)$/.exec(typeof urn === "string" ? urn : "");
  if (!match || match[3].slice(1).split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Expected urn:1:<company>:<service>:/<resource-path>.");
  }
  return { company: match[1], service: match[2], path: match[3] };
}
var isCohostService = (service) => service === "cohost-falcon" || service === "cohost-puma";
function assertMappingPair(urn, mappedUrn) {
  const local = parseUrn(urn);
  const mapped = parseUrn(mappedUrn);
  if (!isCohostService(local.service)) throw new Error("Cohost URN must use cohost-falcon or cohost-puma.");
  if (local.company !== mapped.company) throw new Error("Both URNs must belong to the same company.");
  if (isCohostService(mapped.service) && local.path === mapped.path) throw new Error("Cannot map a resource to itself.");
}
function removalOf(body) {
  const r = body && typeof body === "object" ? body : {};
  return {
    deletedUrns: Array.isArray(r.deletedUrns) ? r.deletedUrns : [],
    updatedUrns: Array.isArray(r.updatedUrns) ? r.updatedUrns : []
  };
}

// actions/register-urn-mapping.ts
function dependenciesOf(raw, mappedUrn) {
  if (raw === void 0 || raw === null || raw === "") return [];
  if (!Array.isArray(raw)) throw new Error("Dependencies must be a JSON array of URNs.");
  const company = parseUrn(mappedUrn).company;
  return raw.map((dep) => {
    if (typeof dep !== "string") throw new Error("Dependencies must be a JSON array of URNs.");
    let depCompany;
    try {
      depCompany = parseUrn(dep).company;
    } catch (error) {
      throw new Error(`Dependency "${dep}": ${error.message}`);
    }
    if (depCompany !== company) throw new Error("Dependencies must belong to the mapped resource's company.");
    if (dep === mappedUrn) throw new Error("A resource cannot depend on itself.");
    return dep;
  });
}
async function otherCohostTargets(client, mappedUrn, urn) {
  let doc;
  try {
    doc = await client.request("/rms/urn/resolve", { method: "POST", body: { urn: mappedUrn } });
  } catch (error) {
    if (error instanceof CohostApiError && error.status === 404) return [];
    throw error;
  }
  const keep = parseUrn(urn).path;
  const targets = /* @__PURE__ */ new Set();
  for (const resource of doc?.resources ?? []) {
    const target3 = typeof resource === "string" ? resource : resource?.urn;
    if (typeof target3 !== "string" || target3 === mappedUrn) continue;
    let parsed;
    try {
      parsed = parseUrn(target3);
    } catch {
      continue;
    }
    if (isCohostService(parsed.service) && parsed.path !== keep) targets.add(target3);
  }
  return [...targets];
}
var registerUrnMapping = {
  key: "register-urn-mapping",
  type: "perform",
  resource: "urn",
  title: "Register URN Mapping",
  description: "Map a Cohost resource to another resource, such as an Eventbrite event, with searchable labels.",
  idempotent: true,
  params: [
    {
      key: "urn",
      label: "Cohost URN",
      type: "string",
      required: true,
      hint: "The existing Cohost resource, e.g. urn:1:<company>:cohost-falcon:/events/<id>."
    },
    {
      key: "mappedUrn",
      label: "Mapped Resource URN",
      type: "string",
      required: true,
      hint: "The resource you created, e.g. urn:1:<company>:conn_\u2026:/events/<eventbrite-id>."
    },
    {
      key: "labels",
      label: "Labels",
      type: "json",
      required: false,
      hint: "Optional JSON object saved on the mapped resource. Find Mapped Resources can filter by these labels. Existing labels are merged; no labels are added by default."
    },
    {
      key: "dependencies",
      label: "Depends On",
      type: "json",
      required: false,
      hint: "Optional JSON array of URNs the mapped resource belongs to, e.g. an Eventbrite ticket class's event (urn:1:<company>:conn_\u2026:/events/<id>). Cohost lists a mapped event's tickets through these. Added to any it already has."
    },
    {
      key: "replace",
      label: "Replace Other Cohost Mappings",
      type: "boolean",
      required: false,
      default: false,
      hint: "On: first unmap the mapped resource from every other Cohost resource, so it points only at this one (moving a link). Off: its other mappings stay."
    }
  ],
  output: [
    { key: "urn", type: "string", label: "Mapped Resource URN" },
    { key: "labels", type: "object", label: "Labels" },
    { key: "resourceUrns", type: "array", label: "Resource URNs" },
    { key: "resources", type: "object", label: "Mapped Resources" },
    { key: "replacedUrns", type: "array", label: "Cohost resources unmapped first (Replace only)" }
  ],
  async execute(input, ctx) {
    assertMappingPair(input.urn, input.mappedUrn);
    if (input.labels !== void 0 && (input.labels === null || typeof input.labels !== "object" || Array.isArray(input.labels))) {
      throw new Error("Labels must be a JSON object.");
    }
    const dependencies = dependenciesOf(input.dependencies, input.mappedUrn);
    const labels = input.labels ?? {};
    const client = new CohostClient(ctx);
    const replacedUrns = [];
    if (input.replace === true) {
      for (const target3 of await otherCohostTargets(client, input.mappedUrn, input.urn)) {
        ctx.log("info", "unmapping replaced cohost resource", { mappedUrn: input.mappedUrn, target: target3 });
        await client.request("/rms/urn/mappings", {
          method: "DELETE",
          query: { urn: input.mappedUrn, target: target3, direction: "bi" }
        });
        replacedUrns.push(target3);
      }
    }
    ctx.log("info", "registering urn mapping", { urn: input.urn, mappedUrn: input.mappedUrn });
    const result = await client.request("/rms/urn/mappings", {
      method: "POST",
      body: {
        urn: input.mappedUrn,
        labels,
        resources: [{ ...labels, urn: input.mappedUrn }, { urn: input.urn }],
        ...dependencies.length ? { dependencies } : {}
      }
    });
    return input.replace === true ? { ...result ?? {}, replacedUrns } : result;
  }
};
var register_urn_mapping_default = registerUrnMapping;

// actions/register-urn-mappings.ts
var registerUrnMappings = {
  key: "register-urn-mappings",
  type: "perform",
  resource: "urn",
  title: "Register URN Mappings",
  description: "Register several URN mappings in order, each exactly as Register URN Mapping does.",
  idempotent: true,
  params: [
    {
      key: "mappings",
      label: "Mappings",
      type: "json",
      required: true,
      hint: "JSON array of { urn, mappedUrn, labels?, dependencies?, replace? } \u2014 the inputs of Register URN Mapping."
    }
  ],
  output: [
    { key: "count", type: "number", label: "Mappings registered" },
    { key: "results", type: "array", label: "Results, one per mapping, in input order" }
  ],
  async execute(input, ctx) {
    if (!Array.isArray(input.mappings)) throw new Error("Mappings must be a JSON array.");
    const results = [];
    for (const item of input.mappings) results.push(await register_urn_mapping_default.execute(item, ctx));
    return { count: results.length, results };
  }
};
var register_urn_mappings_default = registerUrnMappings;

// actions/list-channel-event-tickets.ts
var OUTPUT5 = [
  { key: "results", type: "array", label: "Tickets on the channel", items: CHANNEL_TICKET_OUTPUT }
];
var listChannelEventTickets = {
  key: "list-channel-event-tickets",
  type: "read",
  resource: "channel",
  title: "List Channel Event Tickets",
  description: "List the tickets your sales channel sells for an event, at the channel's prices.",
  params: [
    channelIdParam({ required: true }),
    { key: "event", label: "Event", type: "string", required: true },
    {
      key: "listingId",
      label: "Listing ID",
      type: "string",
      default: "primary",
      hint: "primary, or an extra listing's id (meta.listingId on Channel Event Changed)."
    },
    otherFiltersParam
  ],
  output: OUTPUT5,
  resolveFields: resolveChannelFields,
  async execute(input, ctx) {
    const ref = {
      channelId: input.channelId.trim(),
      eventId: resourceId(input.event, "events"),
      listingId: input.listingId
    };
    ctx.log("info", "listing channel event tickets", { ...ref });
    try {
      return { results: await fetchChannelEventTickets(ctx, ref, input.filters) };
    } catch (error) {
      if (isCohostNotFound(error)) throw notShownOnChannel(ref);
      throw error;
    }
  }
};
var list_channel_event_tickets_default = listChannelEventTickets;

// actions/delete-event-ticket.ts
var deleteEventTicket = {
  key: "delete-event-ticket",
  type: "perform",
  resource: "ticket",
  title: "Delete Event Ticket",
  description: "Delete a ticket type from a Cohost event.",
  idempotent: true,
  params: [
    { key: "event", label: "Event", type: "string", required: true },
    { key: "ticket", label: "Ticket", type: "string", required: true }
  ],
  output: [
    { key: "deleted", type: "boolean", label: "Deleted" },
    { key: "id", type: "string", label: "Ticket ID" }
  ],
  async execute(input, ctx) {
    ctx.log("info", "deleting event ticket", { event: input.event, ticket: input.ticket });
    const client = new CohostClient(ctx);
    await client.request(
      `/events/${encodeURIComponent(input.event)}/tickets/${encodeURIComponent(input.ticket)}`,
      { method: "DELETE" }
    );
    return { deleted: true, id: input.ticket };
  }
};
var delete_event_ticket_default = deleteEventTicket;

// actions/list-orders.ts
var [startDate, endDate] = dateRange("startDate", "endDate");
var list_orders_default = endpoint({
  key: "list-orders",
  resource: "order",
  title: "List Orders",
  description: "List Cohost orders, newest first, filtered by status, date, event, ticket or total.",
  endpoint: "GET /orders",
  params: [
    multi("status", "Status", ["placed", "voided", "refunded"], { hint: "Leave empty for every status." }),
    text("search", "Search", { hint: "Order number, or the buyer's name, email or phone." }),
    { ...startDate, as: "createdFrom", label: "Ordered After", hint: "When the order was placed, not the event's date. UTC unless it names a zone." },
    { ...endDate, as: "createdTo", label: "Ordered Before", hint: "Orders placed before this time." },
    text("event", "Event", {
      as: "contextId",
      format: "eventContext",
      row: "event",
      hint: "Several: type them with commas."
    }),
    text("ticket", "Ticket", {
      as: "offeringId",
      format: "csv",
      collection: "tickets",
      row: "event",
      hint: "Orders holding this ticket."
    }),
    ...pages,
    text("totalMin", "Minimum Total", { advanced: true, row: "total", format: "amount", hint: "500 is $500.00. USD,50000 is the same in cents, and only USD orders." }),
    text("totalMax", "Maximum Total", { advanced: true, row: "total", format: "amount", hint: "Inclusive. Written the same way." }),
    select("orderBy", "Order By", [["created", "Created"], ["total", "Total"], ["orderNumber", "Order number"]], {
      advanced: true,
      row: "sort"
    }),
    direction("sort"),
    select("linked", "Linked Orders", [["include", "Include"], ["exclude", "Exclude"], ["only", "Only linked orders"]], {
      advanced: true,
      hint: "Orders created from another order, such as a ticket transfer."
    })
  ],
  list: "results",
  output: paginatedOutput("Orders")
});

// actions/get-order.ts
var getOrder = {
  key: "get-order",
  type: "read",
  resource: "order",
  title: "Get Order",
  description: "Fetch a Cohost order by id or URN.",
  params: [
    {
      key: "order",
      label: "Order (ID or URN)",
      type: "string",
      required: true
    },
    {
      key: "uid",
      label: "User ID",
      type: "string",
      hint: "Optional. Forwarded as ?uid= for auth context."
    }
  ],
  output: [
    { key: "id", type: "string", label: "Order ID" },
    { key: "orderNumber", type: "string", label: "Order Number" },
    { key: "status", type: "string", label: "Status" },
    { key: "currency", type: "string", label: "Currency" },
    { key: "companyId", type: "string", label: "Company ID" },
    { key: "organizerId", type: "string", label: "Organizer ID" },
    { key: "customer", type: "object", label: "Customer" },
    { key: "items", type: "array", label: "Items" },
    { key: "costs", type: "object", label: "Costs" }
  ],
  async execute(input, ctx) {
    ctx.log("info", "fetching order", { order: input.order });
    const client = new CohostClient(ctx);
    return client.request(`/orders/${encodeURIComponent(resourceId(input.order, "orders"))}`, {
      query: { uid: input.uid }
    });
  }
};
var get_order_default = getOrder;

// actions/list-order-attendees.ts
var listOrderAttendees = {
  key: "list-order-attendees",
  type: "read",
  resource: "attendee",
  title: "List Order Attendees",
  description: "List the attendees belonging to a Cohost order.",
  params: [
    { key: "order", label: "Order (ID or URN)", type: "string", required: true },
    {
      key: "uid",
      label: "User ID",
      type: "string",
      hint: "Optional. Forwarded as ?uid= for auth context."
    },
    otherFiltersParam
  ],
  output: [{ key: "results", type: "array", label: "Attendees" }],
  async execute(input, ctx) {
    ctx.log("info", "listing order attendees", { order: input.order });
    const client = new CohostClient(ctx);
    const results = await client.request(
      `/orders/${encodeURIComponent(resourceId(input.order, "orders"))}/attendees`,
      { query: filterQuery(input.filters, { uid: input.uid }) }
    );
    return { results };
  }
};
var list_order_attendees_default = listOrderAttendees;

// actions/send-order-confirmation.ts
var sendOrderConfirmation = {
  key: "send-order-confirmation",
  type: "perform",
  resource: "order",
  title: "Send Order Confirmation",
  description: "Send the confirmation email for a Cohost order to the customer.",
  idempotent: false,
  params: [
    { key: "order", label: "Order (ID or URN)", type: "string", required: true }
  ],
  output: [{ key: "response", type: "object", label: "Response" }],
  async execute(input, ctx) {
    ctx.log("info", "sending order confirmation", { order: input.order });
    const client = new CohostClient(ctx);
    return client.request(`/orders/${encodeURIComponent(input.order)}/send-confirmation`, {
      method: "POST"
    });
  }
};
var send_order_confirmation_default = sendOrderConfirmation;

// actions/upsert-order.ts
var BODY_KEYS = ["order", "context", "source", "attendees"];
var isObject2 = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var upsertOrder = {
  key: "upsert-order",
  type: "perform",
  resource: "order",
  title: "Upsert Order",
  description: "Insert or update a Cohost order by its URN. Pass a transformer's converted data ({ order, source, attendees }) as is; the order's event may be given by its remote URN. Returns the saved order.",
  idempotent: true,
  params: [
    {
      key: "data",
      label: "Order Data",
      type: "json",
      required: true,
      hint: "{ order, source?, attendees?, context? } \u2014 e.g. the Eventbrite \u2192 Cohost transformer's data. order.urn (the remote order's URN) is required; order.contextId may be the event's remote URN."
    }
  ],
  output: [
    { key: "order", type: "object", label: "Saved Order" },
    { key: "meta", type: "object", label: "Write Meta (action, changed)" }
  ],
  async execute(input, ctx) {
    const data = input.data;
    if (!isObject2(data)) throw new Error("Order Data must be a JSON object: { order, source?, attendees? }.");
    if (!isObject2(data.order)) {
      throw new Error("Order Data needs an order object: { order, source?, attendees? } (pass the transformer's data, not data.order).");
    }
    const stray = Object.keys(data).filter((k) => !BODY_KEYS.includes(k));
    if (stray.length) throw new Error(`Order Data takes ${BODY_KEYS.join(", ")}; got ${stray.join(", ")}.`);
    const urn = data.order.urn;
    if (typeof urn !== "string" || !urn) throw new Error("order.urn is required so a retry updates the same order.");
    if (data.attendees !== void 0 && !Array.isArray(data.attendees)) throw new Error("attendees must be an array.");
    ctx.log("info", "upserting order", { urn, attendees: Array.isArray(data.attendees) ? data.attendees.length : 0 });
    return new CohostClient(ctx).request("/orders", { method: "POST", query: { meta: 1 }, body: data });
  }
};
var upsert_order_default = upsertOrder;

// actions/list-coupons.ts
var list_coupons_default = endpoint({
  key: "list-coupons",
  resource: "coupon",
  title: "List Coupons",
  description: "List Cohost coupons for the authenticated company.",
  endpoint: "GET /coupons",
  params: [
    text("eventId", "Event", { collection: "events", hint: "Only coupons for this event." })
  ],
  list: "",
  output: [out.results("Coupons")]
});

// actions/create-coupon.ts
var createCoupon = {
  key: "create-coupon",
  type: "perform",
  resource: "coupon",
  title: "Create Coupon",
  description: "Create a Cohost coupon for the authenticated company.",
  idempotent: false,
  params: [
    { key: "code", label: "Code", type: "string", required: true },
    {
      key: "discountType",
      label: "Discount Type",
      type: "select",
      required: true,
      default: "percentage",
      options: [
        { value: "percentage", label: "Percentage" },
        { value: "fixed", label: "Fixed amount" }
      ]
    },
    {
      key: "discountValue",
      label: "Discount Value",
      type: "number",
      required: true,
      validation: { min: 0 }
    },
    { key: "maxUses", label: "Max Uses", type: "number", validation: { integer: true, min: 1 } },
    { key: "expiresAt", label: "Expires At", type: "datetime" },
    {
      key: "eventId",
      label: "Event",
      type: "string",
      hint: "Optional. Scope the coupon to a single event."
    }
  ],
  output: couponOutput,
  async execute(input, ctx) {
    ctx.log("info", "creating coupon", { code: input.code });
    const client = new CohostClient(ctx);
    return client.request("/coupons", {
      method: "POST",
      body: {
        code: input.code,
        discountType: input.discountType,
        discountValue: input.discountValue,
        maxUses: input.maxUses,
        expiresAt: input.expiresAt,
        eventId: input.eventId ? resourceId(input.eventId.trim(), "events") : void 0
      }
    });
  }
};
var create_coupon_default = createCoupon;

// actions/update-coupon.ts
var updateCoupon = {
  key: "update-coupon",
  type: "perform",
  resource: "coupon",
  title: "Update Coupon",
  description: "Partially update a Cohost coupon.",
  idempotent: true,
  params: [
    { key: "coupon", label: "Coupon ID", type: "string", required: true },
    {
      key: "patch",
      label: "Changes",
      type: "json",
      required: true,
      hint: 'Partial coupon fields, e.g. { "discountValue": 25, "maxUses": 150 }. id/companyId/created/updated are not accepted.'
    }
  ],
  output: couponOutput,
  async execute(input, ctx) {
    ctx.log("info", "updating coupon", { coupon: input.coupon });
    const client = new CohostClient(ctx);
    return client.request(`/coupons/${encodeURIComponent(input.coupon)}`, {
      method: "PATCH",
      body: input.patch
    });
  }
};
var update_coupon_default = updateCoupon;

// actions/delete-coupon.ts
var deleteCoupon = {
  key: "delete-coupon",
  type: "perform",
  resource: "coupon",
  title: "Delete Coupon",
  description: "Delete a Cohost coupon.",
  idempotent: true,
  params: [
    { key: "coupon", label: "Coupon ID", type: "string", required: true }
  ],
  output: [
    { key: "deleted", type: "boolean", label: "Deleted" },
    { key: "id", type: "string", label: "Coupon ID" }
  ],
  async execute(input, ctx) {
    ctx.log("info", "deleting coupon", { coupon: input.coupon });
    const client = new CohostClient(ctx);
    await client.request(`/coupons/${encodeURIComponent(input.coupon)}`, { method: "DELETE" });
    return { deleted: true, id: input.coupon };
  }
};
var delete_coupon_default = deleteCoupon;

// actions/list-organizers.ts
var list_organizers_default = endpoint({
  key: "list-organizers",
  resource: "organizer",
  title: "List Organizers",
  description: "List the Cohost organizers of the authenticated company.",
  endpoint: "GET /organizers",
  params: [
    select("scope", "Scope", [["own", "Your company's"], ["partners", "Partners'"]]),
    ...limitOffset(100).map((p) => ({ ...p, hint: `${p.hint} Partners only.` }))
  ],
  list: "organizers",
  output: [out.results("Organizers"), out.n("total", "Total")]
});

// actions/get-organizer.ts
var getOrganizer = {
  key: "get-organizer",
  type: "read",
  resource: "organizer",
  title: "Get Organizer",
  description: "Fetch a Cohost organizer by id or URN.",
  params: [
    { key: "organizer", label: "Organizer (ID or URN)", type: "string", required: true }
  ],
  output: organizerOutput,
  async execute(input, ctx) {
    ctx.log("info", "fetching organizer", { organizer: input.organizer });
    const client = new CohostClient(ctx);
    const { organizer } = await client.request(
      `/organizers/${encodeURIComponent(resourceId(input.organizer, "organizers"))}`
    );
    return organizer;
  }
};
var get_organizer_default = getOrganizer;

// actions/create-organizer.ts
var createOrganizer = {
  key: "create-organizer",
  type: "perform",
  resource: "organizer",
  title: "Create Organizer",
  description: "Create a Cohost organizer for the authenticated company.",
  idempotent: false,
  params: [
    { key: "name", label: "Name", type: "string", required: true },
    {
      key: "organizer",
      label: "Additional Fields",
      type: "json",
      hint: 'Optional extra fields, e.g. { "headline": "\u2026", "bio": "\u2026", "links": [ \u2026 ] }. companyId is ignored.'
    }
  ],
  output: organizerOutput,
  async execute(input, ctx) {
    ctx.log("info", "creating organizer", { name: input.name });
    const client = new CohostClient(ctx);
    const { organizer } = await client.request("/organizers", {
      method: "POST",
      body: { organizer: { ...input.organizer, name: input.name } }
    });
    return organizer;
  }
};
var create_organizer_default = createOrganizer;

// actions/update-organizer.ts
var updateOrganizer = {
  key: "update-organizer",
  type: "perform",
  resource: "organizer",
  title: "Update Organizer",
  description: "Update a Cohost organizer.",
  idempotent: true,
  params: [
    { key: "organizer", label: "Organizer ID", type: "string", required: true },
    {
      key: "patch",
      label: "Changes",
      type: "json",
      required: true,
      hint: "Organizer fields \u2014 the API requires `name`. id/companyId are ignored."
    }
  ],
  output: organizerOutput,
  async execute(input, ctx) {
    ctx.log("info", "updating organizer", { organizer: input.organizer });
    const client = new CohostClient(ctx);
    const { organizer } = await client.request(
      `/organizers/${encodeURIComponent(input.organizer)}`,
      { method: "PATCH", body: { organizer: input.patch } }
    );
    return organizer;
  }
};
var update_organizer_default = updateOrganizer;

// actions/delete-organizer.ts
var deleteOrganizer = {
  key: "delete-organizer",
  type: "perform",
  resource: "organizer",
  title: "Delete Organizer",
  description: "Delete a Cohost organizer.",
  idempotent: true,
  params: [
    { key: "organizer", label: "Organizer ID", type: "string", required: true }
  ],
  output: [
    { key: "deleted", type: "boolean", label: "Deleted" },
    { key: "id", type: "string", label: "Organizer ID" }
  ],
  async execute(input, ctx) {
    ctx.log("info", "deleting organizer", { organizer: input.organizer });
    const client = new CohostClient(ctx);
    await client.request(`/organizers/${encodeURIComponent(input.organizer)}`, {
      method: "DELETE"
    });
    return { deleted: true, id: input.organizer };
  }
};
var delete_organizer_default = deleteOrganizer;

// actions/get-me.ts
var getMe = {
  key: "get-me",
  type: "read",
  resource: "user",
  title: "Get My Profile",
  description: "Fetch the profile of the authenticated Cohost user.",
  params: [],
  output: [
    { key: "uid", type: "string", label: "User ID" },
    { key: "email", type: "string", label: "Email" },
    { key: "phone", type: "string", label: "Phone" },
    { key: "first", type: "string", label: "First Name" },
    { key: "last", type: "string", label: "Last Name" },
    { key: "name", type: "string", label: "Name" },
    { key: "displayName", type: "string", label: "Display Name" },
    { key: "photoURL", type: "string", label: "Photo URL" },
    { key: "gender", type: "string", label: "Gender" },
    { key: "birthdate", type: "string", label: "Birthdate" }
  ],
  async execute(_input, ctx) {
    ctx.log("info", "fetching my profile");
    const client = new CohostClient(ctx);
    return client.request("/me");
  }
};
var get_me_default = getMe;

// actions/get-user.ts
var getUser = {
  key: "get-user",
  type: "read",
  resource: "user",
  title: "Get User Profile",
  description: "Fetch a Cohost user's channel profile.",
  params: [
    { key: "user", label: "User (ID or URN)", type: "string", required: true },
    {
      key: "channelId",
      label: "Channel ID",
      type: "string",
      required: true,
      hint: 'Which channel profile to read, e.g. "groov" or "cohost".'
    }
  ],
  output: [
    { key: "uid", type: "string", label: "User ID" },
    { key: "id", type: "string", label: "Profile ID" },
    { key: "channelId", type: "string", label: "Channel ID" },
    { key: "username", type: "string", label: "Username" },
    { key: "displayName", type: "string", label: "Display Name" },
    { key: "bio", type: "string", label: "Bio" },
    { key: "photoURL", type: "string", label: "Photo URL" },
    { key: "website", type: "string", label: "Website" },
    { key: "location", type: "string", label: "Location" },
    { key: "visibility", type: "string", label: "Visibility" },
    { key: "verified", type: "boolean", label: "Verified" },
    { key: "socialLinks", type: "object", label: "Social Links" }
  ],
  async execute(input, ctx) {
    ctx.log("info", "fetching user profile", { user: input.user, channelId: input.channelId });
    const client = new CohostClient(ctx);
    return client.request(`/users/${encodeURIComponent(resourceId(input.user, "users"))}`, {
      headers: { "x-cohost-channel-id": input.channelId }
    });
  }
};
var get_user_default = getUser;

// actions/list-users.ts
var listUsers = {
  key: "list-users",
  type: "read",
  resource: "user",
  title: "List User Profiles",
  description: "List public Cohost channel profiles.",
  params: [
    {
      key: "channelId",
      label: "Channel ID",
      type: "string",
      required: true,
      hint: 'Which channel to list, e.g. "groov" or "cohost".'
    },
    {
      key: "limit",
      label: "Limit",
      type: "number",
      row: "page",
      hint: "Default 20, max 100.",
      validation: { integer: true, min: 1, max: 100 }
    },
    {
      key: "offset",
      label: "Offset",
      type: "number",
      row: "page",
      hint: "Default 0.",
      validation: { integer: true, min: 0 }
    },
    { key: "verified", label: "Verified Only", type: "boolean" },
    otherFiltersParam
  ],
  output: [
    { key: "results", type: "array", label: "Profiles" },
    { key: "pagination.total", type: "number", label: "Total" },
    { key: "pagination.limit", type: "number", label: "Limit" },
    { key: "pagination.offset", type: "number", label: "Offset" },
    { key: "pagination.hasMore", type: "boolean", label: "Has More" }
  ],
  async execute(input, ctx) {
    ctx.log("info", "listing user profiles", { channelId: input.channelId });
    const client = new CohostClient(ctx);
    return client.request("/users", {
      query: filterQuery(input.filters, { limit: input.limit, offset: input.offset, verified: input.verified }),
      headers: { "x-cohost-channel-id": input.channelId }
    });
  }
};
var list_users_default = listUsers;

// actions/find-mapped-resources.ts
var RESOURCE_FIELDS = [
  { key: "urn", type: "string", label: "URN" },
  { key: "labels", type: "object", label: "Labels" },
  { key: "labels.id", type: "string", label: "Provider ID" },
  { key: "labels.name", type: "string", label: "Name" },
  { key: "labels.source", type: "string", label: "Source (eventbrite, \u2026)" },
  { key: "labels.category", type: "string", label: "Category (ticket, event, \u2026)" },
  { key: "labels.eventId", type: "string", label: "Provider event ID" },
  { key: "meta", type: "object", label: "Meta" },
  { key: "meta.implementation", type: "object", label: "Connection app" },
  { key: "meta.implementation.id", type: "string", label: "Connection app ID (eventbrite@1.0.0, \u2026)" },
  { key: "meta.implementation.name", type: "string", label: "Connection app name" }
];
var OUTPUT6 = [{ key: "results", type: "array", label: "Mapped resources", items: RESOURCE_FIELDS }];
var findMappedResources = {
  key: "find-mapped-resources",
  type: "read",
  resource: "urn",
  title: "Find Mapped Resources",
  description: "List every resource mapped to a Cohost URN, e.g. the Eventbrite ticket classes linked to a ticket.",
  params: [
    {
      key: "urn",
      label: "URN",
      type: "string",
      required: true,
      hint: "e.g. urn:1:<company>:cohost-falcon:/events/<eventId>/tickets/<ticketId> \u2014 a change trigger's urn."
    },
    {
      key: "labels",
      label: "Label filters",
      type: "json",
      required: false,
      hint: "Optional JSON object with any label keys and values to match on mapped resources. All supplied labels must match; extra stored labels are allowed. Leave empty for no label filtering."
    },
    { key: "type", label: "Resource Type", type: "string", hint: "Optional. Only mapped resources of this type." },
    otherFiltersParam
  ],
  output: OUTPUT6,
  sample: {
    results: [
      {
        urn: "urn:1:co_sample:conn_sample:/events/1000000001/ticket_classes/1000000005",
        labels: {
          id: "1000000005",
          name: "General Admission",
          source: "eventbrite",
          category: "ticket",
          eventId: "1000000001",
          "-resource.connectionId": "conn_sample"
        },
        meta: {
          implementation: { id: "eventbrite@1.0.0", name: "Eventbrite" }
        }
      }
    ]
  },
  async execute(input, ctx) {
    ctx.log("info", "finding mapped resources", { urn: input.urn });
    const client = new CohostClient(ctx);
    const results = await client.request("/rms/urn/search", {
      query: filterQuery(input.filters, {
        urn: input.urn,
        type: input.type,
        labels: input.labels === void 0 ? void 0 : JSON.stringify(input.labels)
      })
    });
    return { results };
  }
};
var find_mapped_resources_default = findMappedResources;

// actions/resolve-urn.ts
var OUTPUT7 = [
  { key: "urn", type: "string", label: "URN" },
  { key: "labels", type: "object", label: "Labels" },
  { key: "resources", type: "array", label: "Resources", items: [{ key: "urn", type: "string", label: "URN" }] }
];
var resolveUrn = {
  key: "resolve-urn",
  type: "read",
  resource: "urn",
  title: "Resolve URN",
  description: "Get a URN's mapping: its labels and the resources mapped to it, optionally only Cohost records.",
  params: [
    {
      key: "urn",
      label: "URN",
      type: "string",
      required: true,
      hint: "e.g. urn:1:<company>:conn_\u2026:/events/<id>/ticket_classes/<id>"
    },
    {
      key: "type",
      label: "Resource Type",
      type: "string",
      hint: "Optional. system-resource returns only the Cohost records. Empty returns every resource."
    }
  ],
  output: OUTPUT7,
  async execute(input, ctx) {
    ctx.log("info", "resolving urn", { urn: input.urn, type: input.type });
    const client = new CohostClient(ctx);
    return client.request("/rms/urn/resolve", {
      method: "POST",
      body: { urn: input.urn, ...input.type ? { type: input.type } : {} }
    });
  }
};
var resolve_urn_default = resolveUrn;

// actions/remove-urn-mapping.ts
var removeUrnMapping = {
  key: "remove-urn-mapping",
  type: "perform",
  resource: "urn",
  title: "Remove URN Mapping",
  description: "Unmap a Cohost resource from one mapped resource, such as an Eventbrite event. Their other mappings stay, and neither object is deleted.",
  idempotent: true,
  params: [
    {
      key: "urn",
      label: "Cohost URN",
      type: "string",
      required: true,
      hint: "The Cohost resource, e.g. urn:1:<company>:cohost-falcon:/events/<id>."
    },
    {
      key: "mappedUrn",
      label: "Mapped Resource URN",
      type: "string",
      required: true,
      hint: "The resource to unmap from it, e.g. urn:1:<company>:conn_\u2026:/events/<eventbrite-id>. The next Sync Object of it creates a new Cohost object."
    }
  ],
  output: [
    { key: "removed", type: "boolean", label: "Removed" },
    { key: "urn", type: "string", label: "Cohost URN" },
    { key: "mappedUrn", type: "string", label: "Mapped Resource URN" },
    { key: "deletedUrns", type: "array", label: "Mapping records deleted" },
    { key: "updatedUrns", type: "array", label: "Mapping records updated" }
  ],
  async execute(input, ctx) {
    assertMappingPair(input.urn, input.mappedUrn);
    ctx.log("info", "removing urn mapping", { urn: input.urn, mappedUrn: input.mappedUrn });
    const removal = removalOf(await new CohostClient(ctx).request("/rms/urn/mappings", {
      method: "DELETE",
      query: { urn: input.mappedUrn, target: input.urn, direction: "bi" }
    }));
    return {
      removed: removal.deletedUrns.length + removal.updatedUrns.length > 0,
      urn: input.urn,
      mappedUrn: input.mappedUrn,
      ...removal
    };
  }
};
var remove_urn_mapping_default = removeUrnMapping;

// actions/remove-urn-mappings.ts
var removeUrnMappings = {
  key: "remove-urn-mappings",
  type: "perform",
  resource: "urn",
  title: "Remove URN Mappings",
  description: "Remove several URN mappings in order, each exactly as Remove URN Mapping does.",
  idempotent: true,
  params: [
    {
      key: "mappings",
      label: "Mappings",
      type: "json",
      required: true,
      hint: "JSON array of { urn, mappedUrn }: the inputs of Remove URN Mapping."
    }
  ],
  output: [
    { key: "count", type: "number", label: "Mappings removed" },
    { key: "results", type: "array", label: "Results, one per mapping, in input order" }
  ],
  async execute(input, ctx) {
    if (!Array.isArray(input.mappings)) throw new Error("Mappings must be a JSON array.");
    for (const item of input.mappings) assertMappingPair(item?.urn, item?.mappedUrn);
    const results = [];
    for (const item of input.mappings) results.push(await remove_urn_mapping_default.execute(item, ctx));
    return { count: results.filter((r) => r.removed).length, results };
  }
};
var remove_urn_mappings_default = removeUrnMappings;

// actions/remove-urn.ts
var removeUrn = {
  key: "remove-urn",
  type: "perform",
  resource: "urn",
  title: "Remove URN",
  description: "Remove a URN and all of its mappings, from a Cohost URN or a mapped one. The Cohost or remote object itself is not deleted.",
  idempotent: true,
  params: [
    {
      key: "urn",
      label: "URN",
      type: "string",
      required: true,
      hint: "A Cohost URN (urn:1:<company>:cohost-falcon:/events/<id>) or a mapped one (urn:1:<company>:conn_\u2026:/events/<id>). Every mapping it has is removed; the next Sync Object of a mapped resource creates a new Cohost object."
    }
  ],
  output: [
    { key: "removed", type: "boolean", label: "Removed" },
    { key: "urn", type: "string", label: "URN" },
    { key: "deletedUrns", type: "array", label: "Mapping records deleted" },
    { key: "updatedUrns", type: "array", label: "Mapping records updated" }
  ],
  async execute(input, ctx) {
    parseUrn(input.urn);
    ctx.log("info", "removing urn and all of its mappings", { urn: input.urn });
    const removal = removalOf(await new CohostClient(ctx).request("/rms/urn", {
      method: "DELETE",
      query: { urn: input.urn }
    }));
    return { removed: removal.deletedUrns.length + removal.updatedUrns.length > 0, urn: input.urn, ...removal };
  }
};
var remove_urn_default = removeUrn;

// actions/sync-object.ts
var TYPES2 = ["event", "ticket", "order"];
var isObject3 = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var isEnvelope = (value) => Object.keys(value).every((k) => k === "type" || k === "urn" || k === "data") && TYPES2.includes(value.type) && typeof value.urn === "string" && value.urn !== "" && isObject3(value.data);
var isCohostUrn = (urn) => /^urn:1:[^:]+:cohost-(falcon|puma):/.test(urn);
var NOT_SYNCED = /* @__PURE__ */ new Set(["EVENT_NOT_SYNCED", "TICKET_NOT_SYNCED"]);
var ownUrn = (data) => {
  const urn = isObject3(data.order) ? data.order.urn : data.urn;
  return typeof urn === "string" && urn ? urn : void 0;
};
var syncObject = {
  key: "sync-object",
  type: "perform",
  resource: "urn",
  title: "Sync Object",
  description: "Insert or update a Cohost event, ticket or order. Pass a transformer's output as data (or the object, its type, and the remote URN it came from); Cohost updates the object that URN is mapped to, or inserts and maps it. Returns the saved object.",
  idempotent: true,
  params: [
    {
      key: "type",
      label: "Type",
      type: "select",
      required: true,
      default: "event",
      options: [
        { value: "event", label: "Event" },
        { value: "ticket", label: "Ticket" },
        { value: "order", label: "Order" }
      ]
    },
    {
      key: "data",
      label: "Data",
      type: "json",
      required: true,
      hint: "The object to save, in Cohost's shape. A transformer's whole output ({ type, urn, data }) works as is: its type and urn are used, so Type and Mapped URN can stay as they are."
    },
    {
      key: "mappedUrn",
      label: "Mapped URN",
      type: "string",
      required: false,
      hint: "The remote resource's URN, e.g. the transformer's urn (urn:1:<company>:conn_\u2026:/events/<id>). Updates the Cohost object it is mapped to, or inserts the object and maps it."
    },
    {
      key: "mappedUrnLabels",
      label: "Mapped URN Labels",
      type: "json",
      required: false,
      hint: 'Labels merged onto the mapping, e.g. { "source": "eventbrite" }; searchable with Find Mapped Resources.'
    },
    {
      key: "urn",
      label: "Cohost URN",
      type: "string",
      required: false,
      hint: "Optional: force a specific Cohost object (urn:1:<company>:cohost-falcon:/events/<id>). Usually left empty."
    },
    {
      key: "skipUnsynced",
      label: "Skip if not synced",
      type: "boolean",
      default: false,
      hint: "When Cohost answers EVENT_NOT_SYNCED or TICKET_NOT_SYNCED (the object's event or tickets aren't synced yet), return it as skipped (meta.action: skipped, with meta.code and meta.reason) instead of failing the step, so a loop moves on to the next one. Cohost creates nothing for it; a later run syncs it once they are."
    },
    {
      key: "continueOnError",
      label: "Continue on error",
      type: "boolean",
      default: false,
      hint: "When Cohost refuses or fails the object (any error answer), return it as failed (meta.action: failed, with meta.status, meta.code, meta.reason and meta.details) instead of failing the step, so a For each goes on to the next one and its output lists every object's outcome. A missing setting (no data, no URN) and an unreachable Cohost still fail the step."
    }
  ],
  output: [
    { key: "type", type: "string", label: "Type" },
    { key: "urn", type: "string", label: "Cohost URN" },
    { key: "mappedUrn", type: "string", label: "Mapped URN" },
    { key: "mappedUrnLabels", type: "object", label: "Mapped URN Labels" },
    { key: "id", type: "string", label: "Cohost ID" },
    { key: "data", type: "object", label: "Saved Object" },
    {
      key: "meta",
      type: "object",
      label: "Write Meta (action: create, update, unchanged, skipped or failed; changed; code, reason and details when skipped or failed, plus status when failed)"
    }
  ],
  async execute(input, ctx) {
    if (!isObject3(input.data)) throw new Error("Data must be a JSON object.");
    const { mappedUrnLabels } = input;
    let { type, data, mappedUrn, urn } = input;
    if (mappedUrn !== void 0 && mappedUrn !== "" && typeof mappedUrn !== "string") {
      throw new Error("Mapped URN must be a URN string.");
    }
    if (urn !== void 0 && urn !== "" && typeof urn !== "string") throw new Error("Cohost URN must be a URN string.");
    if (urn && !isCohostUrn(urn) && !mappedUrn) {
      mappedUrn = urn;
      urn = void 0;
    }
    if (isEnvelope(data)) {
      if (type !== data.type) ctx.log("info", "using the type of the transformer output", { type: data.type });
      type = data.type;
      if (!mappedUrn && !urn) mappedUrn = data.urn;
      data = data.data;
    }
    if (!TYPES2.includes(type)) throw new Error(`Type must be one of ${TYPES2.join(", ")}.`);
    if (mappedUrnLabels !== void 0 && !isObject3(mappedUrnLabels)) {
      throw new Error('Mapped URN Labels must be a JSON object, e.g. { "source": "eventbrite" }.');
    }
    if (!urn && !mappedUrn) {
      const own = ownUrn(data);
      if (own && isCohostUrn(own)) urn = own;
      else mappedUrn = own;
    }
    if (!urn && !mappedUrn) {
      throw new Error("No URN to sync by: pass a transformer's output as Data, or set the Mapped URN (or a Cohost URN).");
    }
    ctx.log("info", "syncing object", { type, mappedUrn, urn });
    try {
      return await new CohostClient(ctx).request("/rms/sync", {
        method: "POST",
        body: {
          type,
          data,
          ...mappedUrn ? { mappedUrn } : {},
          ...mappedUrnLabels ? { mappedUrnLabels } : {},
          ...urn ? { urn } : {}
        }
      });
    } catch (error) {
      if (!(error instanceof CohostApiError)) throw error;
      const skip = input.skipUnsynced === true && NOT_SYNCED.has(error.code ?? "");
      if (!skip && input.continueOnError !== true) throw error;
      const { status, code, description: reason2, details } = error;
      const outcome = {
        action: skip ? "skipped" : "failed",
        changed: [],
        ...skip ? {} : { status },
        code,
        reason: reason2,
        ...details !== void 0 ? { details } : {}
      };
      ctx.log("warn", skip ? "skipped: not synced" : "failed, continuing", { type, mappedUrn, urn, status, code, reason: reason2 });
      return {
        type,
        ...mappedUrn ? { mappedUrn } : {},
        ...urn ? { urn } : {},
        data: null,
        meta: outcome
      };
    }
  }
};
var sync_object_default = syncObject;

// ../shared/urn.ts
function validateConversionContext(context) {
  if (!context || typeof context !== "object") {
    throw new TypeError("context: Expected source identity.");
  }
  for (const key of ["companyId", "connectionId"]) {
    if (typeof context[key] !== "string" || !context[key].trim()) {
      throw new TypeError(`context.${key}: Expected a non-empty string.`);
    }
    if (!/^[A-Za-z0-9._-]+$/.test(context[key])) {
      throw new TypeError(`context.${key}: Expected letters, digits, dots, underscores, or hyphens.`);
    }
  }
}
function generateUrn(resourcePath, context) {
  validateConversionContext(context);
  if (typeof resourcePath !== "string" || !resourcePath.startsWith("/") || resourcePath === "/" || /[\s?#]/.test(resourcePath) || resourcePath.split("/").slice(1).some((segment) => !segment || segment === "." || segment === "..")) {
    throw new TypeError("resourcePath: Expected a canonical absolute resource path without a query or fragment.");
  }
  return `urn:1:${context.companyId}:${context.connectionId}:${resourcePath}`;
}

// lib/source-urn.ts
var isObject4 = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function resourcePathOf(resourceUri) {
  const invalid = () => new TypeError(`Resource URI: expected a path like /events/1234 or the resource's URL, got ${JSON.stringify(resourceUri)}.`);
  if (typeof resourceUri !== "string" || !resourceUri.trim()) throw invalid();
  const raw = resourceUri.trim();
  let path;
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
  if (segments.length === 0 || segments.some((s2) => s2 === "." || s2 === "..")) throw invalid();
  return "/" + segments.map(encodeSegment).join("/");
}
function encodeSegment(segment) {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
  }
  return encodeURIComponent(decoded);
}
function connectionIdOf(connection) {
  let value = connection;
  if (typeof value === "string") {
    const text3 = value.trim();
    if (!text3.startsWith("{")) {
      if (!text3) throw missingConnection();
      return text3;
    }
    try {
      value = JSON.parse(text3);
    } catch {
      throw missingConnection();
    }
  }
  if (!isObject4(value)) throw missingConnection();
  const meta = isObject4(value.meta) ? value.meta : void 0;
  for (const candidate of [value.connectionId, meta?.connectionId, value.id]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  if ("connectionId" in value || meta && "connectionId" in meta) {
    throw new TypeError("Connection: that step ran without a connection. Pick a step that uses one, or a bound connection.");
  }
  throw missingConnection();
}
var missingConnection = () => new TypeError(
  "Connection: expected a bound connection ({{ connections.<name> }}), a step's meta ({{ steps.<id>.meta }}) or a connection id (conn_\u2026)."
);

// actions/create-urn.ts
var createUrn = {
  key: "create-urn",
  type: "perform",
  resource: "urn",
  title: "Create URN",
  description: "Build the source URN for a connected service's resource from its URI and connection, e.g. /events/1234 \u2192 urn:1:<company>:conn_\u2026:/events/1234. The company is this account.",
  idempotent: true,
  requiresAuth: false,
  params: [
    {
      key: "resourceUri",
      label: "Resource URI",
      type: "string",
      required: true,
      hint: "The resource's path, e.g. /events/1234, or its API URL (only the path is used)."
    },
    {
      key: "connection",
      label: "Connection",
      type: "string",
      required: true,
      hint: "The connection the resource comes from: {{ connections.<name> }}, a step's {{ steps.<id>.meta }}, or its id (conn_\u2026)."
    },
    companyIdParam("The Cohost company the URN belongs to. Always this account.")
  ],
  output: [
    { key: "urn", type: "string", label: "URN" },
    { key: "resourcePath", type: "string", label: "Resource Path" },
    { key: "companyId", type: "string", label: "Company ID" },
    { key: "connectionId", type: "string", label: "Connection ID" }
  ],
  execute(input) {
    const resourcePath = resourcePathOf(input.resourceUri);
    const connectionId = connectionIdOf(input.connection);
    const { companyId } = input;
    return { urn: generateUrn(resourcePath, { companyId, connectionId }), resourcePath, companyId, connectionId };
  }
};
var create_urn_default = createUrn;

// actions/channel-operations.ts
var channel = id("channel", "Sales Channel ID", { hint: "Yours or another company's. See List Selling Channels." });
var applicationId = id("application", "Application ID");
var listing = text("listing", "Listing ID", { as: "listingId", in: "query", hint: "Empty for the main listing." });
var reviewStatus = ["pending", "approved", "rejected"];
var marketplaceChannel = { ...channel, hint: "See List Channels with Marketplace Channels on." };
var applicationAnswers = json("answers", "Answers", {
  as: "fields",
  required: true,
  hint: "The channel's application questions, by field key."
});
var applicationOutput = [
  out.s("id", "Application ID"),
  out.s("eventId", "Event ID"),
  out.s("channelId", "Channel ID"),
  out.s("status", "Status")
];
var channel_operations_default = [
  // an event's channels
  endpoint({
    key: "list-event-channels",
    resource: "event-channel",
    title: "List Event Channels",
    description: "List the channels an event is on.",
    endpoint: "GET /events/{event}/channels",
    params: [eventId],
    output: [out.a("channelIds", "Channel IDs")]
  }),
  endpoint({
    key: "list-event-listings",
    resource: "event-channel",
    title: "List Event Listings",
    description: "List an event's listings on every channel.",
    endpoint: "GET /events/{event}/channels/listings",
    params: [eventId],
    list: "listings",
    output: [out.results("Listings")]
  }),
  endpoint({
    key: "add-event-to-channel",
    resource: "event-channel",
    title: "Add Event to Channel",
    description: "Sell an event on a channel.",
    endpoint: "PUT /events/{event}/channels/{channel}",
    params: [eventId, channel],
    output: out.success
  }),
  endpoint({
    key: "remove-event-from-channel",
    resource: "event-channel",
    title: "Remove Event from Channel",
    description: "Stop selling an event on a channel.",
    endpoint: "DELETE /events/{event}/channels/{channel}",
    params: [eventId, channel],
    output: out.success
  }),
  endpoint({
    key: "get-event-channel-settings",
    resource: "event-channel",
    title: "Get Event Channel Settings",
    description: "Fetch an event's name, description, prices and tickets on a channel.",
    endpoint: "GET /events/{event}/channels/{channel}/customization",
    params: [eventId, channel, listing],
    output: [out.o("customization", "Settings")]
  }),
  endpoint({
    key: "update-event-channel-settings",
    resource: "event-channel",
    title: "Set Event Channel Settings",
    description: "Set an event's name, description, prices and tickets on a channel. Replaces what is there.",
    endpoint: "PUT /events/{event}/channels/{channel}/customization",
    params: [
      eventId,
      channel,
      json("customization", "Settings", {
        required: true,
        hint: "All of them, as Get Event Channel Settings returns them: name, description, fees, pricing, salesEnabled, ticketSelection."
      }),
      listing
    ],
    output: [out.o("customization", "Settings")]
  }),
  endpoint({
    key: "create-event-listing",
    resource: "event-channel",
    title: "Create Event Listing",
    description: "List an event once more on the same channel, with its own name and prices.",
    endpoint: "POST /events/{event}/channels/{channel}/listings",
    params: [eventId, channel, json("customization", "Settings", { hint: "As in Set Event Channel Settings." })],
    output: []
  }),
  endpoint({
    key: "delete-event-listing",
    resource: "event-channel",
    title: "Delete Event Listing",
    description: "Remove an extra listing of an event.",
    endpoint: "DELETE /events/{event}/channels/{channel}/listings/{listingId}",
    params: [eventId, channel, id("listingId", "Listing ID")],
    output: out.deleted
  }),
  endpoint({
    key: "list-event-applications",
    resource: "channel-application",
    title: "List Event Applications",
    description: "List the channels an event applied to.",
    endpoint: "GET /events/{event}/channel-applications",
    params: [eventId, select("status", "Status", reviewStatus)],
    list: "",
    output: [out.results("Applications", applicationOutput)]
  }),
  endpoint({
    key: "withdraw-event-application",
    resource: "channel-application",
    title: "Withdraw Event Application",
    description: "Withdraw an event's application to a channel.",
    endpoint: "DELETE /events/{event}/channel-applications/{application}",
    params: [eventId, applicationId],
    output: out.deleted
  }),
  // channels you sell on
  endpoint({
    key: "list-selling-channels",
    resource: "selling-channel",
    title: "List Selling Channels",
    description: "List the channels your events can sell on, yours and others'.",
    endpoint: "GET /company/selling-channels",
    list: "",
    output: [out.results("Channels")]
  }),
  endpoint({
    key: "get-selling-channel",
    resource: "selling-channel",
    title: "Get Selling Channel",
    description: "Fetch another company's channel you sell on, with your settings for it.",
    endpoint: "GET /company/selling-channels/{channel}",
    params: [channel],
    output: []
  }),
  endpoint({
    key: "set-channel-sell-all",
    resource: "selling-channel",
    title: "Sell All Events on Channel",
    description: "Offer every event of yours on another company's channel, new ones too, or stop.",
    endpoint: "PUT /company/selling-channels/{channel}/sell-all",
    params: [
      channel,
      flag("enabled", "Sell All Events", { required: true, default: true }),
      text("contactEmail", "Contact Email"),
      longText("message", "Message to the Channel")
    ],
    output: []
  }),
  endpoint({
    key: "get-channel-fee-policies",
    resource: "selling-channel",
    title: "Get Channel Fee Policies",
    description: "Fetch who pays which fees on a channel you sell on.",
    endpoint: "GET /company/selling-channels/{channel}/fee-policies",
    params: [channel],
    output: []
  }),
  endpoint({
    key: "set-channel-fee-policies",
    resource: "selling-channel",
    title: "Set Channel Fee Policies",
    description: "Set who pays which fees on a channel you sell on. Replaces what is there.",
    endpoint: "PUT /company/selling-channels/{channel}/fee-policies",
    params: [channel, json("feePolicies", "Fee Policies", { required: true, hint: 'Every fee by ID, on, off or optional: { "fee-id": "on" }.' })],
    output: []
  }),
  endpoint({
    key: "get-channel-pricing",
    resource: "selling-channel",
    title: "Get Channel Pricing",
    description: "Fetch your default pricing on a channel you sell on.",
    endpoint: "GET /company/selling-channels/{channel}/pricing",
    params: [channel],
    output: []
  }),
  endpoint({
    key: "set-channel-pricing",
    resource: "selling-channel",
    title: "Set Channel Pricing",
    description: "Set your default pricing on a channel you sell on. Replaces what is there.",
    endpoint: "PUT /company/selling-channels/{channel}/pricing",
    params: [channel, json("pricing", "Pricing", { required: true, hint: '{ "formulaId": "\u2026" } or { "markupPercent": 10 }' })],
    output: []
  }),
  // channels you own
  endpoint({
    key: "list-channel-stats",
    resource: "channel",
    title: "List Channel Stats",
    description: "List sales figures for each channel you own.",
    endpoint: "GET /company/sales-channels/stats",
    list: "",
    output: [out.results("Channels")]
  }),
  endpoint({
    key: "get-channel-overview",
    resource: "channel",
    title: "Get Channel Overview",
    description: "Fetch the figures of one channel you own.",
    endpoint: "GET /company/sales-channels/{channelId}/overview",
    params: [channelId],
    output: []
  }),
  endpoint({
    key: "list-channel-organizers",
    resource: "channel",
    title: "List Channel Organizers",
    description: "List the organizers selling on a channel you own.",
    endpoint: "GET /company/sales-channels/{channelId}/organizers",
    params: [channelId, multi("status", "Status", ["listed", "delisted"]), ...limitOffset(100)],
    list: "items",
    output: [out.results("Organizers"), out.n("total", "Total")]
  }),
  endpoint({
    key: "update-channel-organizer",
    resource: "channel",
    title: "Update Channel Organizer",
    description: "Show or hide an organizer on a channel you own.",
    endpoint: "PATCH /company/sales-channels/{channelId}/organizers/{organizer}",
    params: [
      channelId,
      id("organizer", "Organizer ID"),
      select("status", "Status", ["listed", "delisted"], { required: true, default: "listed" })
    ],
    output: []
  }),
  endpoint({
    key: "remove-channel-organizer",
    resource: "channel",
    title: "Remove Channel Organizer",
    description: "Remove an organizer from a channel you own.",
    endpoint: "DELETE /company/sales-channels/{channelId}/organizers/{organizer}",
    params: [channelId, id("organizer", "Organizer ID")],
    output: out.deleted
  }),
  endpoint({
    key: "set-channel-listing-meta",
    resource: "channel",
    title: "Set Channel Listing Tags",
    description: "Set the tags and meta of an event on a channel you own.",
    endpoint: "PUT /company/sales-channels/{channelId}/events/{event}/listing/meta",
    params: [channelId, eventId, text("tags", "Tags", { format: "list", hint: "Comma-separated." }), json("meta", "Meta")],
    output: []
  }),
  endpoint({
    key: "list-channel-applications",
    resource: "channel-application",
    title: "List Channel Applications",
    description: "List the applications to a channel you own.",
    endpoint: "GET /company/sales-channels/{channelId}/applications",
    params: [channelId, select("status", "Status", reviewStatus)],
    list: "",
    output: [out.results("Applications", applicationOutput)]
  }),
  endpoint({
    key: "get-channel-application",
    resource: "channel-application",
    title: "Get Channel Application",
    description: "Fetch one application to a channel you own.",
    endpoint: "GET /company/sales-channels/{channelId}/applications/{application}",
    params: [channelId, applicationId],
    output: applicationOutput
  }),
  endpoint({
    key: "apply-to-channel",
    resource: "channel-application",
    title: "Apply to Channel",
    description: "Ask another company's channel to sell an event of yours.",
    endpoint: "POST /company/sales-channels/{channel}/applications",
    params: [
      marketplaceChannel,
      { ...eventId, as: "eventId" },
      applicationAnswers,
      text("tags", "Tags", { format: "list", hint: "Comma-separated." })
    ],
    output: applicationOutput
  }),
  endpoint({
    key: "apply-events-to-channel",
    resource: "channel-application",
    title: "Apply Several Events to Channel",
    description: "Ask another company's channel to sell several events, when it takes them together.",
    endpoint: "POST /company/sales-channels/{channel}/applications/bulk",
    params: [
      marketplaceChannel,
      id("events", "Events", { as: "eventIds", format: "list", hint: "Event IDs, comma-separated." }),
      applicationAnswers,
      text("tags", "Tags", { format: "list", hint: "Comma-separated." })
    ],
    output: []
  }),
  endpoint({
    key: "approve-channel-applications",
    resource: "channel-application",
    title: "Approve Channel Applications",
    description: "Approve one or more applications to a channel you own.",
    endpoint: "POST /company/sales-channels/{channelId}/applications/approve",
    params: [
      channelId,
      id("applications", "Application IDs", { as: "applicationIds", format: "list", hint: "Comma-separated." }),
      longText("note", "Note")
    ],
    idempotent: true,
    output: []
  }),
  endpoint({
    key: "review-channel-application",
    resource: "channel-application",
    title: "Review Channel Application",
    description: "Accept, reject or block an application to a channel you own.",
    endpoint: "PATCH /company/sales-channels/{channelId}/applications/{application}",
    params: [
      channelId,
      applicationId,
      select("status", "Decision", [["accepted", "Accept"], ["rejected", "Reject"], ["blocked", "Block"]], {
        required: true,
        default: "accepted"
      }),
      longText("rejectionReason", "Reason", { hint: "Shown to the organizer." }),
      flag("allowReapplication", "Let Them Apply Again"),
      longText("note", "Note")
    ],
    output: applicationOutput
  }),
  endpoint({
    key: "delete-channel-application",
    resource: "channel-application",
    title: "Delete Channel Application",
    description: "Delete an application to a channel you own.",
    endpoint: "DELETE /company/sales-channels/{channelId}/applications/{application}",
    params: [channelId, applicationId],
    output: out.deleted
  }),
  endpoint({
    key: "list-approval-passes",
    resource: "channel-application",
    title: "List Approval Passes",
    description: "List the organizers whose events a channel you own approves automatically.",
    endpoint: "GET /company/sales-channels/{channelId}/approval-passes",
    params: [channelId],
    list: "",
    output: [out.results("Organizers")]
  }),
  endpoint({
    key: "set-approval-pass",
    resource: "channel-application",
    title: "Set Approval Pass",
    description: "Approve an organizer's events automatically on a channel you own, or stop.",
    endpoint: "PUT /company/sales-channels/{channelId}/approval-passes/{company}",
    params: [
      channelId,
      id("company", "Organizer's Company ID"),
      flag("enabled", "Approve Automatically", { required: true, default: true }),
      flag("approvePending", "Approve Waiting Applications Too")
    ],
    output: []
  })
];

// actions/company-operations.ts
var reportId = id("report", "Report ID");
var webhookId = id("webhook", "Webhook ID");
var assetId = id("asset", "File ID");
var reportOutput = [
  out.s("id", "Report ID"),
  out.s("name", "Name"),
  out.s("type", "Type"),
  out.o("filters", "Filters"),
  out.s("description", "Description")
];
var webhookOutput = [
  out.s("id", "Webhook ID"),
  out.s("name", "Name"),
  out.s("url", "URL"),
  out.a("events", "Events"),
  out.s("status", "Status")
];
var assetOutput = [out.s("id", "File ID"), out.s("name", "Name"), out.s("url", "URL"), out.s("parentUrn", "Belongs to")];
var WEBHOOK_EVENTS = [
  "order.created",
  "order.updated",
  "order.placed",
  "order.changed",
  "order.confirmation-requested",
  "order.refunded",
  "order.refund-requested",
  "order.balance-due",
  "order.balance-paid",
  "offering.created",
  "offering.updated",
  "offering.changed",
  "offering.deleted",
  "event.created",
  "event.updated",
  "event.changed",
  "event.deleted",
  "event.published",
  "attendee.created",
  "attendee.deleted",
  "attendee.checked_in",
  "attendee.ticket-issued",
  "payment.completed",
  "payment.failed",
  "refund.processed",
  "cartSession.abandoned",
  "form.submitted",
  "form.accepted",
  "form.changes_requested",
  "channelEvent.listed",
  "channelEvent.changed",
  "channelEvent.unlisted"
].map((e) => [e, e]);
var company_operations_default = [
  endpoint({
    key: "search",
    resource: "search",
    title: "Search Everything",
    description: "Search events, orders, tickets, carts and group purchases at once.",
    endpoint: "GET /search",
    params: [
      id("search", "Search", { as: "q" }),
      multi(
        "types",
        "Look In",
        [["event", "Events"], ["order", "Orders"], ["offering", "Tickets"], ["cart_session", "Carts"], [
          "purchase_group",
          "Group purchases"
        ]],
        { hint: "Empty: events, orders and tickets." }
      ),
      ...limitOffset(100)
    ],
    list: "results",
    output: [out.results("Results"), out.n("total", "Total"), out.o("countsByEntityType", "How many of each")]
  }),
  // reports
  endpoint({
    key: "list-reports",
    resource: "report",
    title: "List Reports",
    description: "List your saved reports.",
    endpoint: "GET /reports",
    params: [text("type", "Type")],
    list: "",
    output: [out.results("Reports", reportOutput)]
  }),
  endpoint({
    key: "get-report",
    resource: "report",
    title: "Get Report",
    description: "Fetch one saved report.",
    endpoint: "GET /reports/{report}",
    params: [reportId],
    output: reportOutput
  }),
  endpoint({
    key: "create-report",
    resource: "report",
    title: "Create Report",
    description: "Save a report.",
    endpoint: "POST /reports",
    params: [
      id("name", "Name"),
      id("type", "Type", { hint: "As List Reports shows it." }),
      json("filters", "Filters", { required: true, default: {} }),
      longText("description", "Description")
    ],
    output: reportOutput
  }),
  endpoint({
    key: "update-report",
    resource: "report",
    title: "Update Report",
    description: "Change a saved report.",
    endpoint: "PATCH /reports/{report}",
    params: [reportId, text("name", "Name"), text("type", "Type"), json("filters", "Filters"), longText("description", "Description")],
    output: reportOutput
  }),
  endpoint({
    key: "delete-report",
    resource: "report",
    title: "Delete Report",
    description: "Delete a saved report.",
    endpoint: "DELETE /reports/{report}",
    params: [reportId],
    output: out.deleted
  }),
  // webhooks
  endpoint({
    key: "list-webhooks",
    resource: "webhook",
    title: "List Webhooks",
    description: "List your webhooks. This app's triggers appear here too.",
    endpoint: "GET /webhooks",
    list: "",
    output: [out.results("Webhooks", webhookOutput)]
  }),
  endpoint({
    key: "get-webhook",
    resource: "webhook",
    title: "Get Webhook",
    description: "Fetch one webhook.",
    endpoint: "GET /webhooks/{webhook}",
    params: [webhookId],
    omit: ["secret"],
    output: webhookOutput
  }),
  endpoint({
    key: "create-webhook",
    resource: "webhook",
    title: "Create Webhook",
    description: "Have Cohost call a URL when something happens. To start a workflow, use a trigger instead.",
    endpoint: "POST /webhooks",
    params: [
      id("name", "Name"),
      id("url", "URL"),
      multi("events", "Events", WEBHOOK_EVENTS, { required: true, default: ["order.placed"] }),
      json("aggregate", "Combine", { advanced: true, hint: '{ "by": "resource", "windowSeconds": 60 }' }),
      json("metadata", "Meta", { advanced: true })
    ],
    output: webhookOutput
  }),
  endpoint({
    key: "update-webhook",
    resource: "webhook",
    title: "Update Webhook",
    description: "Change a webhook, or turn it on or off.",
    endpoint: "PATCH /webhooks/{webhook}",
    params: [
      webhookId,
      text("name", "Name"),
      text("url", "URL"),
      multi("events", "Events", WEBHOOK_EVENTS),
      select("status", "Status", ["active", "inactive"]),
      json("aggregate", "Combine", { advanced: true, hint: '{ "by": "resource", "windowSeconds": 60 }' }),
      json("metadata", "Meta", { advanced: true })
    ],
    omit: ["secret"],
    output: webhookOutput
  }),
  endpoint({
    key: "delete-webhook",
    resource: "webhook",
    title: "Delete Webhook",
    description: "Delete a webhook.",
    endpoint: "DELETE /webhooks/{webhook}",
    params: [webhookId],
    omit: ["secret"],
    output: out.deleted
  }),
  // files
  endpoint({
    key: "list-assets",
    resource: "asset",
    title: "List Files",
    description: "List your company's images and files.",
    endpoint: "GET /company/assets",
    params: [text("parentUrn", "Belongs To", { hint: "The URN of an event, ticket, \u2026" })],
    list: "",
    output: [out.results("Files", assetOutput)]
  }),
  endpoint({
    key: "get-asset",
    resource: "asset",
    title: "Get File",
    description: "Fetch one file's details.",
    endpoint: "GET /company/assets/{asset}",
    params: [assetId],
    output: assetOutput
  }),
  endpoint({
    key: "upload-asset",
    resource: "asset",
    title: "Upload File from URL",
    description: "Copy a file from a URL into Cohost.",
    endpoint: "POST /media/upload-url",
    params: [
      id("url", "File URL"),
      select("uploadType", "Kind", [["assets", "Image"], ["flyers", "Flyer"], ["docs", "Document"], ["user-content", "User content"]], {
        required: true,
        default: "assets"
      }),
      flag("makePublic", "Public"),
      text("path", "Folder", { advanced: true }),
      json("metadata", "Meta", { advanced: true })
    ],
    output: []
  }),
  endpoint({
    key: "delete-asset",
    resource: "asset",
    title: "Delete File",
    description: "Delete a file.",
    endpoint: "DELETE /company/assets/{asset}",
    params: [assetId],
    output: out.deleted
  }),
  // company
  endpoint({
    key: "get-company",
    resource: "company",
    title: "Get Company",
    description: "Fetch your company.",
    endpoint: "GET /company",
    output: [out.s("id", "Company ID"), out.s("name", "Name"), out.s("created", "Created"), out.s("changed", "Changed")]
  }),
  endpoint({
    key: "list-team",
    resource: "company",
    title: "List Team",
    description: "List the people on your team.",
    endpoint: "GET /company/team",
    list: "",
    output: [out.results("People")]
  }),
  endpoint({
    key: "list-team-invites",
    resource: "company",
    title: "List Team Invites",
    description: "List the people invited to your team who have not joined yet.",
    endpoint: "GET /company/team/pending",
    list: "",
    output: [out.results("Invites")]
  }),
  endpoint({
    key: "list-invoices",
    resource: "company",
    title: "List Invoices",
    description: "List your company's invoices.",
    endpoint: "GET /company/invoices",
    list: "",
    output: [out.results("Invoices")]
  }),
  endpoint({
    key: "get-invoice",
    resource: "company",
    title: "Get Invoice",
    description: "Fetch one invoice.",
    endpoint: "GET /company/invoices/{invoice}",
    params: [id("invoice", "Invoice ID")],
    output: []
  }),
  endpoint({
    key: "list-company-docs",
    resource: "company",
    title: "List Company Documents",
    description: "List your company's documents.",
    endpoint: "GET /company/docs",
    list: "",
    output: [out.results("Documents")]
  })
];

// actions/contacts.ts
var contactId = id("contact", "Contact ID");
var contactFields = [
  text("email", "Email", { row: "reach" }),
  text("phone", "Phone", { row: "reach" }),
  text("first", "First Name", { row: "name" }),
  text("last", "Last Name", { row: "name" }),
  longText("notes", "Notes"),
  flag("emailConsent", "Agreed to Email"),
  flag("smsConsent", "Agreed to Texts"),
  text("birthdate", "Birthdate", { advanced: true, hint: "YYYY-MM-DD." }),
  text("gender", "Gender", { advanced: true }),
  text("timezone", "Timezone", { advanced: true, hint: "e.g. America/New_York." }),
  json("address", "Address", { advanced: true })
];
var contactOutput = [
  out.s("id", "Contact ID"),
  out.s("name", "Name"),
  out.s("first", "First name"),
  out.s("last", "Last name"),
  out.s("email", "Email"),
  out.s("phone", "Phone"),
  out.s("status", "Status"),
  out.b("emailConsent", "Agreed to email"),
  out.b("smsConsent", "Agreed to texts")
];
var contacts_default = [
  endpoint({
    key: "list-contacts",
    resource: "contact",
    title: "List Contacts",
    description: "List or search your company's contacts.",
    endpoint: "GET /company/contacts",
    params: [
      text("search", "Search", { as: "q", hint: "Name, email or phone." }),
      select("status", "Status", ["active", "archived", "all"], { row: "kind" }),
      select("source", "Source", ["order", ["manual", "Added by hand"], "import"], { row: "kind" }),
      text("fromChannel", "Sales Channel ID", { advanced: true, as: "channelId", hint: "Only people who bought through it." }),
      flag("emailConsent", "Agreed to Email", { advanced: true }),
      flag("smsConsent", "Agreed to Texts", { advanced: true }),
      integer("limit", "Page Size", { hint: "1 to 200.", validation: { integer: true, min: 1, max: 200 } }),
      cursor
    ],
    list: "items",
    output: [out.results("Contacts", contactOutput), out.nextCursor]
  }),
  endpoint({
    key: "get-contact",
    resource: "contact",
    title: "Get Contact",
    description: "Fetch one contact.",
    endpoint: "GET /company/contacts/{contact}",
    params: [contactId],
    output: contactOutput
  }),
  endpoint({
    key: "create-contact",
    resource: "contact",
    title: "Create Contact",
    description: "Add a contact. An email or a phone is required.",
    endpoint: "POST /company/contacts",
    params: contactFields,
    otherFields: true,
    output: contactOutput
  }),
  endpoint({
    key: "update-contact",
    resource: "contact",
    title: "Update Contact",
    description: "Change a contact's details. Fields left empty stay as they are.",
    endpoint: "PATCH /company/contacts/{contact}",
    params: [contactId, ...contactFields, select("status", "Status", ["active", "archived"])],
    otherFields: true,
    output: contactOutput
  }),
  endpoint({
    key: "delete-contact",
    resource: "contact",
    title: "Archive Contact",
    description: "Archive a contact. Set its status back to active to restore it.",
    endpoint: "DELETE /company/contacts/{contact}",
    params: [contactId],
    output: contactOutput
  }),
  endpoint({
    key: "list-contact-orders",
    resource: "contact",
    title: "List Contact Orders",
    description: "List a contact's orders.",
    endpoint: "GET /company/contacts/{contact}/orders",
    params: [
      contactId,
      integer("limit", "Limit", { hint: "1 to 500.", validation: { integer: true, min: 1, max: 500 } })
    ],
    list: "",
    output: [out.results("Orders")]
  }),
  endpoint({
    key: "import-contacts",
    resource: "contact",
    title: "Import Contacts",
    description: "Add or update up to 500 contacts at once.",
    endpoint: "POST /company/contacts/import",
    params: [json("contacts", "Contacts", { required: true, hint: 'A list: [{ "email": "\u2026", "first": "\u2026", "last": "\u2026" }].' })],
    output: []
  })
];

// actions/event-operations.ts
var instanceId = id("instance", "Instance ID");
var tableId = id("table", "Table ID");
var costId = id("costComponent", "Fee ID");
var period = [
  datetime("start", "Start", { required: true, row: "dates" }),
  datetime("end", "End", { required: true, row: "dates" })
];
var costComponentFields = [
  id("name", "Name"),
  select("bucket", "Kind", ["fee", "tax", "delivery", ["item", "Part of the ticket price"]], { required: true, default: "fee" }),
  select("base", "Charged Per", [["order", "Order"], ["item", "Ticket"]], { required: true, default: "order" }),
  json("ops", "Amount", {
    required: true,
    hint: 'Steps applied in order. $2.50: [{ "op": "+", "value": 250 }] (cents). 10%: [{ "op": "*", "value": 0.1 }].'
  }),
  select("payer", "Paid By", [["attendee", "Buyer"], "organizer"], { required: true, default: "attendee", row: "who" }),
  select("recipient", "Goes To", ["organizer", "platform", "tax"], { required: true, default: "organizer", row: "who" }),
  text("currency", "Currency", { advanced: true, hint: "e.g. USD. Empty for any." }),
  flag("enabled", "On", { advanced: true }),
  json("rules", "Rules", { advanced: true, hint: "When it applies." })
];
var costComponentOutput = [
  out.s("id", "Fee ID"),
  out.s("name", "Name"),
  out.s("bucket", "Kind"),
  out.s("base", "Charged per"),
  out.s("payer", "Paid by"),
  out.s("recipient", "Goes to"),
  out.s("currency", "Currency"),
  out.b("enabled", "On"),
  out.a("ops", "Amount")
];
var optional = ({ required: _r, default: _d, ...p }) => p;
var newCostComponent = (fields) => ({
  costComponent: { currency: "*", rules: [], ...fields }
});
var asCostComponent = (costComponent) => ({ costComponent });
var event_operations_default = [
  endpoint({
    key: "delete-event",
    resource: "event",
    title: "Delete Event",
    description: "Delete an event. A series needs a choice about its instances.",
    endpoint: "DELETE /events/{event}",
    params: [
      eventId,
      flag("cascade", "Delete Its Instances Too", { in: "query", hint: "For a series. Use this or the next one." }),
      flag("orphan", "Keep Its Instances", { in: "query", hint: "For a series: they become events of their own." })
    ],
    output: out.deleted
  }),
  endpoint({
    key: "clone-event",
    resource: "event",
    title: "Clone Event",
    description: "Copy an event to a new date.",
    endpoint: "POST /events/{event}/clone",
    params: [
      eventId,
      ...period,
      flag("includeTickets", "Copy Tickets", { default: true }),
      flag("includePricing", "Copy Pricing", { default: true, advanced: true }),
      flag("includeCostComponents", "Copy Fees", { default: true, advanced: true }),
      flag("includeDescription", "Copy Description", { default: true, advanced: true }),
      flag("includeLocation", "Copy Location", { default: true, advanced: true }),
      flag("includeSettings", "Copy Settings", { default: true, advanced: true }),
      flag("includeProxyTickets", "Copy Proxy Tickets", { advanced: true })
    ],
    shape: ({ start, end, ...config }) => ({ start, end, config }),
    output: [out.s("id", "New event ID")]
  }),
  endpoint({
    key: "set-event-location",
    resource: "event",
    title: "Set Event Location",
    description: "Set an event's location from a Google place.",
    endpoint: "POST /events/{event}/set-location",
    params: [eventId, id("placeId", "Google Place ID")],
    idempotent: true,
    output: [out.o("location", "Location")]
  }),
  endpoint({
    key: "get-event-stats",
    resource: "event",
    title: "Get Series Stats",
    description: "Fetch the totals of an event series. Works for a series only.",
    endpoint: "GET /events/{event}/stats",
    params: [eventId],
    output: []
  }),
  endpoint({
    key: "get-event-trends",
    resource: "event",
    title: "Get Series Trends",
    description: "Fetch a series' revenue or attendance over time. Works for a series only.",
    endpoint: "GET /events/{event}/analytics/trends",
    params: [
      eventId,
      select("metric", "Metric", ["revenue", "attendance"], { row: "trend" }),
      select("period", "Period", ["weekly", "monthly"], { row: "trend" })
    ],
    output: []
  }),
  // instances
  endpoint({
    key: "create-event-series",
    resource: "event-instance",
    title: "Create Event Series",
    description: "Create an event that repeats.",
    endpoint: "POST /events/series",
    params: [
      id("name", "Name"),
      id("summary", "Summary"),
      ...period,
      id("tz", "Timezone", { hint: "e.g. America/New_York." }),
      id("companyId", "Company ID", { hint: "See Get Company." }),
      id("organizer", "Organizer (ID or URN)", { as: "organizerId", collection: "organizers" }),
      text("currency", "Currency", { hint: "e.g. USD." })
    ],
    otherFields: true,
    // The API checks a series against the stored event's schema, so it wants these spelled out.
    shape: (event) => ({
      event: {
        id: crypto.randomUUID().replaceAll("-", ""),
        appId: "cohost",
        locale: "en-US",
        currency: "USD",
        status: "draft",
        isSeries: true,
        meta: { series: {} },
        ...event
      }
    }),
    output: [out.s("id", "Series event ID")]
  }),
  endpoint({
    key: "list-event-instances",
    resource: "event-instance",
    title: "List Event Instances",
    description: "List the dates of an event series.",
    endpoint: "GET /events/{event}/instances",
    params: [eventId, text("status", "Status"), ...limitOffset(100)],
    list: "results",
    output: [
      out.results("Instances", [
        out.s("id", "Event ID"),
        out.s("name", "Name"),
        out.s("start", "Start"),
        out.s("end", "End"),
        out.s("status", "Status")
      ]),
      ...out.pagination
    ]
  }),
  endpoint({
    key: "get-event-instance",
    resource: "event-instance",
    title: "Get Event Instance",
    description: "Fetch one date of an event series.",
    endpoint: "GET /events/{event}/instances/{instance}",
    params: [eventId, instanceId],
    output: [out.s("id", "Event ID"), out.s("name", "Name"), out.s("start", "Start"), out.s("end", "End")]
  }),
  endpoint({
    key: "create-event-instance",
    resource: "event-instance",
    title: "Create Event Instance",
    description: "Add a date to an event series.",
    endpoint: "POST /events/{event}/instances",
    params: [eventId, ...period],
    output: [out.s("id", "New event ID")]
  }),
  endpoint({
    key: "create-event-instances",
    resource: "event-instance",
    title: "Create Event Instances",
    description: "Add several dates to an event series at once.",
    endpoint: "POST /events/{event}/instances/bulk",
    params: [eventId, json("instances", "Dates", { required: true, hint: '[{ "start": "\u2026", "end": "\u2026" }], in UTC.' })],
    output: [out.n("created", "Dates added"), out.a("ids", "New event IDs")]
  }),
  endpoint({
    key: "update-event-instance",
    resource: "event-instance",
    title: "Update Event Instance",
    description: "Change one date of a series without touching the others.",
    endpoint: "PATCH /events/{event}/instances/{instance}",
    params: [eventId, instanceId, json("patch", "Fields to Change", { required: true, hint: '{ "name": "\u2026" }' })],
    shape: ({ patch }) => patch,
    output: [out.b("updated", "Updated")]
  }),
  endpoint({
    key: "revert-event-instance",
    resource: "event-instance",
    title: "Revert Event Instance",
    description: "Make fields of one date follow the series again.",
    endpoint: "POST /events/{event}/instances/{instance}/revert",
    params: [eventId, instanceId, id("fields", "Fields", { format: "list", hint: "Comma-separated, e.g. name,flyer." })],
    idempotent: true,
    output: out.success
  }),
  endpoint({
    key: "delete-event-instance",
    resource: "event-instance",
    title: "Delete Event Instance",
    description: "Delete one date of an event series.",
    endpoint: "DELETE /events/{event}/instances/{instance}",
    params: [eventId, instanceId],
    output: out.deleted.slice(0, 1)
  }),
  // tables
  endpoint({
    key: "list-event-tables",
    resource: "table",
    title: "List Event Tables",
    description: "List the tables of an event.",
    endpoint: "GET /events/{event}/tables",
    params: [eventId],
    list: "",
    output: [out.results("Tables")]
  }),
  endpoint({
    key: "get-event-table",
    resource: "table",
    title: "Get Event Table",
    description: "Fetch one table.",
    endpoint: "GET /events/{event}/tables/{table}",
    params: [eventId, tableId],
    output: [out.s("id", "Table ID"), out.s("section", "Section"), out.n("capacity", "Seats"), out.b("active", "Active")]
  }),
  endpoint({
    key: "create-event-table",
    resource: "table",
    title: "Create Event Table",
    description: "Add a table to an event.",
    endpoint: "POST /events/{event}/tables",
    params: [
      eventId,
      id("id", "New Table ID", { hint: "Your own, unique in the event: lowercase letters, numbers, - and _, e.g. a1." }),
      id("section", "Section"),
      integer("capacity", "Seats", { required: true }),
      text("label", "Label"),
      text("ticketTypeId", "Ticket ID", { hint: "The ticket that sells it." }),
      flag("active", "Active", { default: true, advanced: true })
    ],
    otherFields: true,
    shape: (table) => ({
      table: {
        active: true,
        allowedGroupings: [],
        availableGroupings: [],
        availableGroupSizes: [],
        confirmedCommittedSeats: 0,
        softCommittedSeats: 0,
        ...table
      }
    }),
    output: []
  }),
  endpoint({
    key: "update-event-table",
    resource: "table",
    title: "Update Event Table",
    description: "Change a table.",
    endpoint: "PATCH /events/{event}/tables/{table}",
    params: [
      eventId,
      tableId,
      text("section", "Section"),
      integer("capacity", "Seats"),
      text("label", "Label"),
      text("ticketTypeId", "Ticket ID"),
      flag("active", "Active", { advanced: true })
    ],
    otherFields: true,
    replaces: true,
    shape: (table) => ({ table }),
    output: []
  }),
  endpoint({
    key: "delete-event-table",
    resource: "table",
    title: "Delete Event Table",
    description: "Delete a table.",
    endpoint: "DELETE /events/{event}/tables/{table}",
    params: [eventId, tableId],
    output: out.deleted
  }),
  // fees
  endpoint({
    key: "list-event-fees",
    resource: "fee",
    title: "List Event Fees",
    description: "List the fees and taxes of an event.",
    endpoint: "GET /events/{event}/cost-components",
    params: [eventId],
    list: "",
    output: [out.results("Fees", costComponentOutput)]
  }),
  endpoint({
    key: "get-event-fee",
    resource: "fee",
    title: "Get Event Fee",
    description: "Fetch one fee or tax of an event.",
    endpoint: "GET /events/{event}/cost-components/{costComponent}",
    params: [eventId, costId],
    output: costComponentOutput
  }),
  endpoint({
    key: "create-event-fee",
    resource: "fee",
    title: "Create Event Fee",
    description: "Add a fee or tax to an event. Orders already placed are not charged.",
    endpoint: "POST /events/{event}/cost-components",
    params: [eventId, ...costComponentFields],
    otherFields: true,
    shape: newCostComponent,
    output: costComponentOutput
  }),
  endpoint({
    key: "attach-event-fee",
    resource: "fee",
    title: "Attach Fee to Event",
    description: "Use one of your company's fees on an event.",
    endpoint: "POST /events/{event}/cost-components/{costComponent}/attach",
    params: [eventId, costId],
    idempotent: true,
    output: []
  }),
  endpoint({
    key: "update-event-fee",
    resource: "fee",
    title: "Update Event Fee",
    description: "Change a fee or tax of an event.",
    endpoint: "PATCH /events/{event}/cost-components/{costComponent}",
    params: [eventId, costId, ...costComponentFields.map(optional)],
    otherFields: true,
    shape: asCostComponent,
    output: costComponentOutput
  }),
  endpoint({
    key: "delete-event-fee",
    resource: "fee",
    title: "Delete Event Fee",
    description: "Remove a fee or tax from an event.",
    endpoint: "DELETE /events/{event}/cost-components/{costComponent}",
    params: [eventId, costId],
    output: out.deleted
  }),
  // ticket pricing
  endpoint({
    key: "reorder-event-tickets",
    resource: "ticket",
    title: "Reorder Event Tickets",
    description: "Set the order tickets are shown in.",
    endpoint: "PATCH /events/{event}/tickets/reorder",
    params: [eventId, json("tickets", "Order", { required: true, hint: '[{ "id": "\u2026", "sorting": 1 }]' })],
    output: []
  }),
  endpoint({
    key: "get-ticket-current-price",
    resource: "ticket-pricing",
    title: "Get Ticket Current Price",
    description: "Fetch what a ticket costs right now, after any price schedule.",
    endpoint: "GET /events/{event}/tickets/{ticket}/current-price",
    params: [eventId, ticketId],
    output: [out.s("price", "Price now"), out.s("model", "Pricing model"), out.n("offset", "Added to the base price")]
  }),
  endpoint({
    key: "get-ticket-pricing",
    resource: "ticket-pricing",
    title: "Get Ticket Pricing",
    description: "Fetch how a ticket's price changes over time.",
    endpoint: "GET /events/{event}/tickets/{ticket}/pricing",
    params: [eventId, ticketId],
    output: []
  }),
  endpoint({
    key: "set-ticket-pricing",
    resource: "ticket-pricing",
    title: "Set Ticket Pricing",
    description: "Set how a ticket's price changes over time.",
    endpoint: "POST /events/{event}/tickets/{ticket}/pricing",
    params: [
      eventId,
      ticketId,
      select("model", "Model", [["LADDER", "Ladder"], ["TIME", "Time"], ["VELOCITY", "Sales speed"], ["TIERED", "Tiered"]]),
      json("config", "Settings", { hint: `The model's settings. Ladder: { "tranches": [{ "quantity": 50, "offset": 0 }, { "quantity": 50, "offset": 500 }] }, offsets in cents.` }),
      text("sourceUrn", "Source URN", { advanced: true })
    ],
    idempotent: true,
    output: []
  }),
  endpoint({
    key: "delete-ticket-pricing",
    resource: "ticket-pricing",
    title: "Delete Ticket Pricing",
    description: "Remove a ticket's price schedule. It keeps its base price.",
    endpoint: "DELETE /events/{event}/tickets/{ticket}/pricing",
    params: [eventId, ticketId],
    output: out.success
  }),
  endpoint({
    key: "bump-ticket-price",
    resource: "ticket-pricing",
    title: "Bump Ticket Price",
    description: "Raise or lower the price of a ticket that has a price schedule.",
    endpoint: "POST /events/{event}/tickets/{ticket}/bump",
    params: [
      eventId,
      ticketId,
      { ...integer("amount", "Amount", { required: true }), validation: { integer: true }, hint: "In cents: 500 adds $5.00, -500 takes it off." },
      longText("note", "Note")
    ],
    output: []
  }),
  endpoint({
    key: "list-ticket-price-changes",
    resource: "ticket-pricing",
    title: "List Ticket Price Changes",
    description: "List the price changes a ticket went through.",
    endpoint: "GET /events/{event}/tickets/{ticket}/pricing-audit",
    params: [
      eventId,
      ticketId,
      datetime("from", "From", { row: "dates" }),
      datetime("to", "To", { row: "dates" }),
      ...limitOffset(100)
    ],
    list: "results",
    output: [out.results("Changes")]
  })
];

// actions/forms.ts
var formId = id("form", "Form ID");
var responseId = id("response", "Response ID", { collection: "formSubmissions" });
var target = id("target", "Target", { format: "target", hint: TARGET_HINT });
var subject = id("subject", "Person or Order", {
  format: "target",
  hint: "ord_ order, att_ attendee or usr_ person: prefixed ID or URN."
});
var optionalForm = text("form", "Form ID", { as: "formId", row: "scope" });
var optionalTarget = text("target", "Target", { format: "target", row: "scope", hint: TARGET_HINT });
var formOutput = [
  out.s("id", "Form ID"),
  out.s("name", "Name"),
  out.n("publishedVersion", "Published version (null while a draft)"),
  out.n("draftVersion", "Draft version (null without one)"),
  out.b("allowMultipleSubmissions", "Can be answered more than once"),
  out.n("attachmentCount", "Places it is attached to"),
  out.s("createdAt", "Created"),
  out.s("updatedAt", "Updated"),
  out.s("archivedAt", "Archived (null while active)")
];
var contentOutput = [
  ...formOutput,
  out.n("version", "Version"),
  out.s("status", "Status"),
  out.s("title", "Title"),
  out.o("form", "Fields"),
  out.o("ui", "Layout"),
  out.o("documents", "Documents")
];
var draftOutput = [...contentOutput, out.a("issues", "What stops it from being published")];
var attachmentOutput = [
  out.s("id", "Attachment ID"),
  out.s("formId", "Form ID"),
  out.s("formName", "Form name"),
  out.s("target", "Target"),
  out.s("targetName", "Target name"),
  out.s("ask", "Who completes it"),
  out.b("required", "Required"),
  out.b("review", "Needs review"),
  out.b("holdTickets", "Holds tickets"),
  out.b("holdCheckIn", "Holds check-in"),
  out.s("createdAt", "Attached at"),
  out.s("appliesFrom", "Applies from")
];
var ASK_OPTIONS = [
  ["attendee", "Every attendee"],
  ["order", "Each order, once"],
  ["self", "The target itself"],
  ["manual", "Only those you send it to (events only)"]
];
var definition = (required) => [
  json("definition", "Fields", { as: "form", required, hint: 'JSON Schema of the questions: { type: "object", properties: { \u2026 }, additionalProperties: false }.' }),
  json("ui", "Layout", { required, hint: 'JSON Forms UI schema: { type: "VerticalLayout", elements: [ \u2026 ] }.' })
];
var definitionExtras = [
  text("title", "Title", { hint: "What the person sees at the top." }),
  json("documents", "Documents", { advanced: true, hint: "Documents to read or sign, by key." }),
  json("translations", "Translations", { advanced: true, hint: "Texts by language code." })
];
var attachmentRules = [
  flag("required", "Required"),
  flag("review", "Needs Review", { hint: "You accept each response before it counts." }),
  flag("holdTickets", "Hold Tickets", { hint: "Tickets are not sent until the form is complete." }),
  flag("holdCheckIn", "Hold Check-in", { hint: "Check-in is refused until the form is complete." }),
  datetime("appliesFrom", "Applies From", { advanced: true, hint: "Only orders created from this time on." })
];
var forms_default = [
  // definitions
  endpoint({
    key: "list-forms",
    resource: "form",
    title: "List Forms",
    description: "List your company's forms.",
    endpoint: "GET /forms",
    params: [text("search", "Search", { as: "q", hint: "Part of the name." }), flag("archived", "Archived"), cursor],
    list: "forms",
    output: [out.results("Forms", formOutput), out.nextCursor]
  }),
  endpoint({
    key: "get-form",
    resource: "form",
    title: "Get Form",
    description: "Fetch a form with its published questions, or its draft while nothing is published.",
    endpoint: "GET /forms/{form}",
    params: [formId],
    output: contentOutput
  }),
  endpoint({
    key: "create-form",
    resource: "form",
    title: "Create Form",
    description: "Create a form as a draft. Publish it before anyone can answer it.",
    endpoint: "POST /forms",
    params: [
      id("name", "Name"),
      ...definition(true),
      ...definitionExtras,
      flag("allowMultipleSubmissions", "Allow Several Responses", { hint: "The same person can answer more than once." })
    ],
    output: draftOutput
  }),
  endpoint({
    key: "update-form",
    resource: "form",
    title: "Update Form",
    description: "Rename or archive a form, or change whether it can be answered more than once.",
    endpoint: "PATCH /forms/{form}",
    params: [
      formId,
      text("name", "Name"),
      flag("archived", "Archived"),
      flag("allowMultipleSubmissions", "Allow Several Responses")
    ],
    output: formOutput
  }),
  endpoint({
    key: "get-form-draft",
    resource: "form",
    title: "Get Form Draft",
    description: "Fetch the unpublished version of a form's questions.",
    endpoint: "GET /forms/{form}/draft",
    params: [formId],
    output: draftOutput
  }),
  endpoint({
    key: "update-form-draft",
    resource: "form",
    title: "Update Form Draft",
    description: "Replace a form's draft questions. Nothing changes for respondents until you publish.",
    endpoint: "PUT /forms/{form}/draft",
    params: [formId, ...definition(true), ...definitionExtras],
    output: draftOutput
  }),
  endpoint({
    key: "publish-form",
    resource: "form",
    title: "Publish Form",
    description: "Publish a form's draft as its next version.",
    endpoint: "POST /forms/{form}/publish",
    params: [
      formId,
      flag("requireResubmission", "Ask Everyone Again", { hint: "People who already answered must answer the new version." })
    ],
    output: contentOutput
  }),
  endpoint({
    key: "get-form-version",
    resource: "form",
    title: "Get Form Version",
    description: "Fetch one published version of a form.",
    endpoint: "GET /forms/{form}/versions/{version}",
    params: [formId, id("version", "Version", { hint: "The version number, e.g. 2." })],
    output: contentOutput
  }),
  // who must complete it
  endpoint({
    key: "attach-form",
    resource: "form",
    title: "Attach Form",
    description: "Ask for a form on an event, ticket, order or other target.",
    endpoint: "POST /forms/{form}/attachments",
    params: [
      formId,
      target,
      select("ask", "Who Completes It", ASK_OPTIONS, { required: true, default: "attendee" }),
      ...attachmentRules
    ],
    output: attachmentOutput
  }),
  endpoint({
    key: "list-form-attachments",
    resource: "form",
    title: "List Form Attachments",
    description: "List where a form is attached, or which forms a target asks for. Give one of the two.",
    endpoint: "GET /forms/attachments",
    params: [
      optionalForm,
      optionalTarget,
      flag("under", "Include What Is Under It", { hint: "With an event: also its tickets, orders and attendees." }),
      datetime("attachedFrom", "Attached After", { row: "dates", hint: "Attached at or after this time. UTC unless it names a zone." }),
      datetime("attachedTo", "Attached Before", { row: "dates", hint: "Attached before this time." }),
      ...pages.map((p) => p.key === "size" ? { ...p, hint: "Results per page, up to 100. 100 when empty." } : p),
      select("ask", "Who Completes It", ASK_OPTIONS, { advanced: true }),
      select("required", "Required", [["true", "Required only"], ["false", "Optional only"]], { advanced: true })
    ],
    // The API returns every attachment at once when no size is sent.
    query: { size: "100" },
    list: "results",
    output: [out.results("Attachments", attachmentOutput), ...out.pagination, out.b("pagination.hasMore", "Has more pages")]
  }),
  endpoint({
    key: "list-form-events",
    resource: "form",
    title: "List Events With Form",
    description: "List the events a form is attached to, on the event or one of its tickets.",
    endpoint: "GET /events",
    params: [
      id("form", "Form ID", { as: "formId" }),
      multi("status", "Status", [], { options: EVENT_STATUS_OPTIONS, hint: "Leave empty for every status." }),
      ...pages
    ],
    // Drafts too: without it the API lists only live and ended events.
    query: { mode: "edit" },
    list: "results",
    output: paginatedOutput("Events")
  }),
  endpoint({
    key: "update-form-attachment",
    resource: "form",
    title: "Update Form Attachment",
    description: "Change the rules of a form attached to a target.",
    endpoint: "PATCH /forms/attachments/{attachment}",
    params: [id("attachment", "Attachment ID"), ...attachmentRules],
    otherFields: true,
    output: attachmentOutput
  }),
  endpoint({
    key: "delete-form-attachment",
    resource: "form",
    title: "Detach Form",
    description: "Stop asking for a form on a target. Responses already sent are kept.",
    endpoint: "DELETE /forms/attachments/{attachment}",
    params: [id("attachment", "Attachment ID")],
    output: out.deleted
  }),
  endpoint({
    key: "ask-for-form",
    resource: "form",
    title: "Ask for Form",
    description: "Require a form from particular orders, attendees or people.",
    endpoint: "POST /forms/{form}/ask",
    params: [
      formId,
      id("targets", "People or Orders", { format: "targets", hint: "Up to 100, comma-separated: ord_, att_ or usr_ IDs, or URNs." })
    ],
    output: [
      out.s("formId", "Form ID"),
      out.a("asked", "Asked (target, alreadyAsked, status)"),
      out.a("failed", "Failed (target, code, message)")
    ]
  }),
  endpoint({
    key: "send-form",
    resource: "form",
    title: "Send Form",
    description: "Ask one person or order for a form and get their personal link. Nothing is emailed: send link.url yourself.",
    endpoint: "POST /forms/{form}/send",
    params: [
      formId,
      { ...subject, key: "target", label: "Send To" },
      datetime("expiresAt", "Link Expires", { hint: "30 days from now when empty, at most 365." })
    ],
    output: [
      out.s("formId", "Form ID"),
      out.s("target", "Person or order"),
      out.b("alreadyAsked", "Was already asked"),
      out.s("status", "Status"),
      out.o("link", "Link"),
      out.s("link.id", "Link ID"),
      out.s("link.url", "Link address"),
      out.s("link.expiresAt", "Link expires")
    ]
  }),
  // links
  endpoint({
    key: "create-form-link",
    resource: "form",
    title: "Create Form Link",
    description: "Create a private link where a person completes their forms. Nothing is emailed.",
    endpoint: "POST /forms/links",
    params: [
      subject,
      text("form", "Form ID", { as: "formId", hint: "Leave empty for every form they owe." }),
      datetime("expiresAt", "Expires", { hint: "30 days from now when empty, at most 365." })
    ],
    output: [
      out.s("id", "Link ID"),
      out.s("url", "Link (shown only now)"),
      out.s("token", "Token (shown only now)"),
      out.s("expiresAt", "Expires")
    ]
  }),
  endpoint({
    key: "list-form-links",
    resource: "form",
    title: "List Form Links",
    description: "List the form links created for a person or order.",
    endpoint: "GET /forms/links",
    params: [subject],
    list: "",
    output: [out.results("Links")]
  }),
  endpoint({
    key: "delete-form-link",
    resource: "form",
    title: "Revoke Form Link",
    description: "Revoke a form link so it stops working.",
    endpoint: "DELETE /forms/links/{link}",
    params: [id("link", "Link ID")],
    output: out.deleted
  }),
  // who still owes one
  endpoint({
    key: "list-form-requirements",
    resource: "form",
    title: "List Form Requirements",
    description: "List who owes a form and where each stands. Give a form, a target, or both.",
    endpoint: "GET /forms/requirements",
    params: [
      optionalForm,
      optionalTarget,
      select("status", "Status", ["missing", "in_review", "changes_requested", "complete", "exempt"]),
      cursor
    ],
    list: "requirements",
    output: [
      out.results("Requirements", [
        out.s("subject", "Person or order"),
        out.s("name", "Name"),
        out.s("orderNumber", "Order number"),
        out.s("eventName", "Event"),
        out.s("formId", "Form ID"),
        out.s("formName", "Form name"),
        out.b("required", "Required"),
        out.s("status", "Status"),
        out.s("submissionId", "Response ID"),
        out.s("submittedAt", "Sent at"),
        out.s("exemptionId", "Exemption ID")
      ]),
      out.o("totals", "Totals by status"),
      out.nextCursor
    ]
  }),
  endpoint({
    key: "exempt-from-form",
    resource: "form",
    title: "Exempt from Form",
    description: "Excuse a person or order from completing a form.",
    endpoint: "PUT /forms/{form}/exemptions",
    params: [formId, subject, id("reason", "Reason")],
    output: [out.s("id", "Exemption ID")]
  }),
  endpoint({
    key: "delete-form-exemption",
    resource: "form",
    title: "Remove Form Exemption",
    description: "Ask for a form again from someone who was excused.",
    endpoint: "DELETE /forms/{form}/exemptions/{exemption}",
    params: [formId, id("exemption", "Exemption ID")],
    output: out.deleted
  }),
  // responses
  endpoint({
    key: "list-form-responses",
    resource: "form-response",
    title: "List Form Responses",
    description: "List the responses people sent, by form or by target.",
    endpoint: "GET /forms/submissions",
    params: [
      optionalForm,
      optionalTarget,
      select("status", "Status", ["in_review", "changes_requested", "complete"]),
      flag("includeReplaced", "Include Replaced", { advanced: true, hint: "Also earlier responses the person has since replaced." }),
      cursor
    ],
    list: "submissions",
    output: [
      out.results("Responses", [
        out.s("id", "Response ID"),
        out.s("formId", "Form ID"),
        out.s("formName", "Form name"),
        out.s("subject", "Person or order"),
        out.s("subjectName", "Name"),
        out.s("orderNumber", "Order number"),
        out.s("status", "Status"),
        out.s("createdAt", "Sent at")
      ]),
      out.nextCursor
    ]
  }),
  endpoint({
    key: "get-form-response",
    resource: "form-response",
    title: "Get Form Response",
    description: "Fetch a response with its answers, files and signatures.",
    endpoint: "GET /forms/submissions/{response}",
    params: [responseId],
    output: FORM_RESPONSE_OUTPUT
  }),
  endpoint({
    key: "review-form-response",
    resource: "form-response",
    title: "Review Form Response",
    description: "Accept a response, or ask the person to change it.",
    endpoint: "POST /forms/submissions/{response}/review",
    params: [
      responseId,
      select("decision", "Decision", [["accept", "Accept"], ["request_changes", "Request changes"]], {
        required: true,
        default: "accept"
      }),
      longText("note", "Note", { hint: "What to change. Required when requesting changes; the person sees it." })
    ],
    output: [out.s("status", "Status")]
  }),
  endpoint({
    key: "delete-form-response-files",
    resource: "form-response",
    title: "Delete Form Response Files",
    description: "Permanently delete the files uploaded with a response. The answers stay.",
    endpoint: "DELETE /forms/submissions/{response}/files",
    params: [responseId, id("reason", "Reason")],
    output: [out.n("deleted", "Files deleted")]
  })
];

// actions/get-form-response-file.ts
var MAX_BYTES = 10 * 1024 * 1024;
function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}
var getFormResponseFile = {
  key: "get-form-response-file",
  type: "read",
  resource: "form-response",
  title: "Get Form Response File",
  description: "Download a file uploaded with a form response, such as an ID or a signed document.",
  params: [
    { key: "response", label: "Response ID", type: "string", required: true },
    { key: "file", label: "File ID", type: "string", required: true, hint: "From the response's answers." }
  ],
  output: [
    { key: "id", type: "string", label: "File ID" },
    { key: "contentType", type: "string", label: "Content type" },
    { key: "size", type: "number", label: "Size in bytes" },
    { key: "content", type: "string", label: "Base64 content" }
  ],
  async execute(input, ctx) {
    const response = resourceId(input.response.trim(), "formSubmissions");
    const path = `/forms/submissions/${encodeURIComponent(response)}/files/${encodeURIComponent(input.file.trim())}`;
    ctx.log("info", `GET ${path}`);
    const res = await ctx.fetch(`${API_URL}${path}`, { method: "GET" });
    if (!res.ok) throw new CohostApiError(res.status, res.statusText, "GET", path, await res.text());
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) throw new Error(`The file is ${bytes.length} bytes; this step returns up to ${MAX_BYTES}.`);
    return {
      id: input.file.trim(),
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      size: bytes.length,
      content: toBase64(bytes)
    };
  }
};
var get_form_response_file_default = getFormResponseFile;

// actions/order-operations.ts
var requestId = id("request", "Refund Request ID");
var reason = longText("reason", "Reason");
var [from, to] = dateRange("startDate", "endDate");
var orderAction = (action) => (data) => ({ action, data });
var ACTIONS8 = "POST /orders/{order}/actions";
var lineItems = (extra) => json("lineItems", "Tickets", {
  required: true,
  hint: `[{ "offeringId": "\u2026", "offeringName": "\u2026", "quantity": 1${extra} }]`
});
var requestOutput = [
  out.s("id", "Refund request ID"),
  out.s("status", "Status"),
  out.s("reason", "Reason"),
  out.a("lineItems", "Tickets")
];
var customerNotification = json("customerNotification", "Message to the Buyer", {
  advanced: true,
  hint: '{ "enabled": true, "message": "\u2026" }'
});
var order_operations_default = [
  endpoint({
    key: "update-order",
    resource: "order",
    title: "Update Order",
    description: "Change fields of an order, such as its customer or meta.",
    endpoint: "PATCH /orders/{order}",
    params: [
      orderId,
      json("customer", "Customer", { hint: '{ "first": "\u2026", "last": "\u2026", "email": "\u2026", "phone": "\u2026" }' }),
      json("meta", "Meta")
    ],
    otherFields: true,
    output: out.success
  }),
  endpoint({
    key: "list-order-audit",
    resource: "order",
    title: "List Order History",
    description: "List everything that happened to an order.",
    endpoint: "GET /orders/{order}/audit",
    params: [orderId],
    list: "",
    output: [
      out.results("Entries", [
        out.s("id", "Entry ID"),
        out.s("timestamp", "When"),
        out.s("eventType", "Type"),
        out.s("title", "Title"),
        out.s("message", "Message"),
        out.o("actor", "Who")
      ])
    ]
  }),
  endpoint({
    key: "list-order-transactions",
    resource: "transaction",
    title: "List Order Transactions",
    description: "List the payments and refunds of an order.",
    endpoint: "GET /orders/{order}/transactions",
    params: [orderId],
    list: "",
    output: [out.results("Transactions")]
  }),
  endpoint({
    key: "list-transactions",
    resource: "transaction",
    title: "List Transactions",
    description: "List payments across your orders.",
    endpoint: "GET /transactions",
    params: [
      text("customerName", "Customer Name"),
      text("status", "Status", { format: "csv", hint: "Comma-separated." }),
      { ...from, label: "Start Date" },
      { ...to, label: "End Date" },
      number("amountMin", "Minimum Amount", { advanced: true, row: "amount" }),
      number("amountMax", "Maximum Amount", { advanced: true, row: "amount" }),
      text("context", "Order or Event Context", { advanced: true, hint: "The transaction's context ID." }),
      ...pages
    ],
    list: "results",
    output: [out.results("Transactions"), ...out.pagination]
  }),
  endpoint({
    key: "search-attendees",
    resource: "attendee",
    title: "Search Attendees",
    description: "Search and list attendees across your events.",
    endpoint: "GET /orders/attendees",
    params: [
      text("search", "Search", { hint: "Name, email, order number or barcode." }),
      text("status", "Status", { format: "csv", hint: "Comma-separated, e.g. attending,cancelled." }),
      text("events", "Events", { as: "eventIds", format: "csv", collection: "events", hint: "Event IDs or URNs, comma-separated." }),
      text("excludeEvents", "Except Events", {
        as: "excludeEventIds",
        format: "csv",
        collection: "events",
        advanced: true,
        hint: "Event IDs or URNs, comma-separated."
      }),
      ...pages,
      select("orderBy", "Order By", ["created", "name", "status"], { advanced: true, row: "sort" }),
      direction("sort")
    ],
    list: "results",
    output: [
      out.results("Attendees", [
        out.s("id", "Attendee ID"),
        out.s("eventId", "Event ID"),
        out.s("eventName", "Event"),
        out.s("orderId", "Order ID"),
        out.s("orderNumber", "Order number"),
        out.s("offeringId", "Ticket ID"),
        out.s("ticketName", "Ticket"),
        out.s("status", "Status"),
        out.b("checkedIn", "Checked in"),
        out.o("profile", "Person"),
        out.s("barcode", "Barcode")
      ]),
      ...out.pagination
    ]
  }),
  // actions
  endpoint({
    key: "add-order-note",
    resource: "order",
    title: "Add Order Note",
    description: "Add an internal note to an order.",
    endpoint: ACTIONS8,
    params: [orderId, longText("note", "Note", { required: true })],
    shape: (data) => ({ action: "add_note", data: { visibility: "internal", ...data } }),
    output: []
  }),
  endpoint({
    key: "refund-order",
    resource: "order",
    title: "Refund Order",
    description: "Return money to the buyer: the whole order or part of it.",
    endpoint: ACTIONS8,
    params: [
      orderId,
      select("mode", "Refund", [["full", "Everything"], ["partial", "Part of it"]], { required: true, default: "full" }),
      integer("amount", "Amount", { hint: "For a partial refund, in cents: 500 is $5.00." }),
      reason
    ],
    shape: orderAction("issue_refund"),
    output: []
  }),
  endpoint({
    key: "void-order",
    resource: "order",
    title: "Void Order",
    description: "Cancel an order and its tickets. No money is returned.",
    endpoint: ACTIONS8,
    params: [orderId, longText("reason", "Reason", { required: true })],
    shape: orderAction("void"),
    output: []
  }),
  endpoint({
    key: "change-order-tickets",
    resource: "order",
    title: "Change Order Tickets",
    description: "Swap tickets on an order for other tickets of the same event.",
    endpoint: ACTIONS8,
    params: [
      orderId,
      json("changes", "Changes", { required: true, hint: '[{ "fromUrn": "\u2026", "toUrn": "\u2026", "quantity": 1 }], with ticket URNs.' }),
      reason
    ],
    shape: orderAction("change_tickets"),
    output: []
  }),
  endpoint({
    key: "add-order-comp",
    resource: "order",
    title: "Add Free Tickets to Order",
    description: "Add complimentary tickets to an order.",
    endpoint: ACTIONS8,
    params: [
      orderId,
      id("offeringUrn", "Ticket URN"),
      integer("quantity", "Quantity", { required: true, validation: { integer: true, min: 1 } }),
      longText("reason", "Reason", { required: true })
    ],
    shape: orderAction("add_comp"),
    output: []
  }),
  endpoint({
    key: "move-order-to-event",
    resource: "order",
    title: "Move Order to Event",
    description: "Move a whole order to another event.",
    endpoint: ACTIONS8,
    params: [
      orderId,
      id("targetEvent", "New Event (ID or URN)", { as: "targetContextId", format: "eventContext" }),
      json("mappings", "Tickets", { required: true, hint: '[{ "fromUrn": "\u2026", "toUrn": "\u2026" }], with ticket URNs.' }),
      longText("reason", "Reason", { required: true })
    ],
    shape: orderAction("transfer_event"),
    output: []
  }),
  endpoint({
    key: "transfer-order-tickets",
    resource: "order",
    title: "Transfer Order Tickets",
    description: "Move some of an order's tickets to another ticket or event, on a new linked order.",
    endpoint: ACTIONS8,
    params: [
      orderId,
      json("transfers", "Transfers", {
        required: true,
        hint: '[{ "fromUrn": "\u2026", "toUrn": "\u2026", "quantity": 1, "attendeeIds": ["\u2026"] }], with ticket URNs.'
      }),
      longText("reason", "Reason", { required: true }),
      text("targetEvent", "New Event", {
        as: "targetContextId",
        format: "eventContext",
        hint: "Event ID or URN, when the tickets move to another event."
      })
    ],
    shape: orderAction("transfer"),
    output: []
  }),
  // refund requests
  endpoint({
    key: "list-refund-requests",
    resource: "refund-request",
    title: "List Refund Requests",
    description: "List the refund requests of an order.",
    endpoint: "GET /orders/{order}/refund-requests",
    params: [orderId],
    list: "",
    output: [out.results("Refund requests", requestOutput)]
  }),
  endpoint({
    key: "get-refund-request",
    resource: "refund-request",
    title: "Get Refund Request",
    description: "Fetch one refund request.",
    endpoint: "GET /orders/{order}/refund-requests/{request}",
    params: [orderId, requestId],
    output: requestOutput
  }),
  endpoint({
    key: "create-refund-request",
    resource: "refund-request",
    title: "Create Refund Request",
    description: "Ask for a refund on an order, to be approved or rejected.",
    endpoint: "POST /orders/{order}/refund-requests",
    params: [orderId, longText("reason", "Reason", { required: true }), lineItems("")],
    output: requestOutput
  }),
  endpoint({
    key: "update-refund-request",
    resource: "refund-request",
    title: "Update Refund Request",
    description: "Change the reason or tickets of a pending refund request.",
    endpoint: "PATCH /orders/{order}/refund-requests/{request}",
    params: [orderId, requestId, lineItems(""), reason],
    output: requestOutput
  }),
  endpoint({
    key: "approve-refund-request",
    resource: "refund-request",
    title: "Approve Refund Request",
    description: "Approve a refund request and return the money.",
    endpoint: "POST /orders/{order}/refund-requests/{request}/approve",
    params: [orderId, requestId, lineItems(', "refundAmount": 500, "attendeesToCancel": ["\u2026"]'), customerNotification],
    output: requestOutput
  }),
  endpoint({
    key: "reject-refund-request",
    resource: "refund-request",
    title: "Reject Refund Request",
    description: "Turn down a refund request.",
    endpoint: "POST /orders/{order}/refund-requests/{request}/reject",
    params: [orderId, requestId, longText("rejectionReason", "Reason", { required: true }), customerNotification],
    output: requestOutput
  }),
  endpoint({
    key: "record-offline-refund",
    resource: "refund-request",
    title: "Record Offline Refund",
    description: "Record a refund paid outside Cohost. No money moves.",
    endpoint: "POST /orders/{order}/refund-requests/{request}/record-offline",
    params: [
      orderId,
      requestId,
      lineItems(', "refundAmount": 500, "attendeesToCancel": ["\u2026"]'),
      id("offlineMethod", "Method", { hint: "How it was paid, e.g. cash or check." }),
      longText("offlineReason", "Reason", { required: true }),
      text("offlineReference", "Reference")
    ],
    output: requestOutput
  }),
  endpoint({
    key: "add-refund-request-note",
    resource: "refund-request",
    title: "Add Refund Request Note",
    description: "Add a note to a refund request.",
    endpoint: "POST /orders/{order}/refund-requests/{request}/notes",
    params: [orderId, requestId, longText("content", "Note", { required: true }), id("authorName", "Your Name")],
    output: []
  }),
  // balance
  endpoint({
    key: "get-order-balance",
    resource: "balance",
    title: "Get Order Balance",
    description: "Fetch what an order still owes, and the checkout that collects it.",
    endpoint: "GET /orders/{order}/balance",
    params: [orderId],
    output: [
      out.o("balance", "Amount due (null when none)"),
      out.a("history", "Earlier charges"),
      out.o("gap", "Fees added to the event since"),
      out.o("cart", "Cart session that collects it"),
      out.o("settles", "The order this one settles")
    ]
  }),
  endpoint({
    key: "bill-order-balance",
    resource: "balance",
    title: "Bill Order Balance",
    description: "Charge a placed order for more fees or taxes. Cohost emails nobody.",
    endpoint: "POST /orders/{order}/balance",
    params: [
      orderId,
      json("items", "Charges", {
        hint: '[{ "name": "\u2026", "amount": 500, "bucket": "fee" }], in cents; bucket is fee, tax or delivery. Empty bills what the event added since.'
      }),
      text("excludeComponentIds", "Leave Out Fees", { format: "list", hint: "Cost component IDs, comma-separated." }),
      longText("note", "Note")
    ],
    output: [out.o("balance", "Amount due"), out.s("balance.cartSessionId", "Cart session that collects it")]
  }),
  endpoint({
    key: "cancel-order-balance",
    resource: "balance",
    title: "Cancel Order Balance",
    description: "Cancel what an order still owes.",
    endpoint: "DELETE /orders/{order}/balance",
    params: [orderId],
    output: [out.o("balance", "The cancelled balance")]
  }),
  endpoint({
    key: "list-event-fee-gaps",
    resource: "balance",
    title: "List Event Fee Gaps",
    description: "List placed orders that miss fees or taxes added to the event later.",
    endpoint: "GET /events/{event}/fee-gaps",
    params: [eventId],
    list: "orders",
    output: [
      out.results("Orders"),
      out.s("eventId", "Event ID"),
      out.s("currency", "Currency"),
      out.a("components", "The fees"),
      out.o("totals", "Totals")
    ]
  }),
  endpoint({
    key: "bill-event-fee-gaps",
    resource: "balance",
    title: "Bill Event Fee Gaps",
    description: "Charge placed orders the fees or taxes added to the event later.",
    endpoint: "POST /events/{event}/fee-gaps/bill",
    params: [
      eventId,
      text("orderIds", "Orders", { format: "list", hint: "Order IDs, comma-separated. Empty bills every order that misses them." }),
      text("excludeComponentIds", "Leave Out Fees", { format: "list", hint: "Cost component IDs, comma-separated." }),
      longText("note", "Note")
    ],
    output: []
  }),
  // group orders
  endpoint({
    key: "search-purchase-groups",
    resource: "purchase-group",
    title: "Search Purchase Groups",
    description: "Search and list group purchases across your events.",
    endpoint: "GET /orders/purchase-groups",
    params: [
      text("search", "Search", { hint: "Group code, contact, event, ticket or member order." }),
      select("status", "Status", ["complete", "incomplete"]),
      text("events", "Events", { as: "eventIds", format: "csv", collection: "events", hint: "Event IDs or URNs, comma-separated." }),
      ...pages,
      select("orderBy", "Order By", ["created", "event"], { advanced: true, row: "sort" }),
      direction("sort")
    ],
    list: "results",
    output: [out.results("Purchase groups"), ...out.pagination]
  }),
  endpoint({
    key: "list-event-purchase-groups",
    resource: "purchase-group",
    title: "List Event Purchase Groups",
    description: "List the group purchases of an event.",
    endpoint: "GET /events/{event}/purchase-groups",
    params: [eventId],
    list: "",
    output: [out.results("Purchase groups")]
  }),
  endpoint({
    key: "get-purchase-group",
    resource: "purchase-group",
    title: "Get Purchase Group",
    description: "Fetch one group purchase with its orders.",
    endpoint: "GET /events/{event}/purchase-groups/{group}",
    params: [eventId, id("group", "Group Code")],
    output: [out.s("id", "Group code"), out.n("groupSize", "Group size"), out.n("ticketsPurchased", "Tickets bought")]
  }),
  endpoint({
    key: "update-purchase-group",
    resource: "purchase-group",
    title: "Update Purchase Group",
    description: "Change a group's size, contact or code, or mark it complete.",
    endpoint: "PATCH /events/{event}/purchase-groups/{group}",
    params: [
      eventId,
      id("group", "Group Code"),
      integer("groupSize", "Group Size"),
      flag("completed", "Complete"),
      text("description", "Description"),
      json("contactPerson", "Contact", { hint: '{ "name": "\u2026", "email": "\u2026", "phone": "\u2026" }' }),
      text("newId", "New Group Code", { advanced: true }),
      longText("note", "Note")
    ],
    otherFields: true,
    output: []
  }),
  endpoint({
    key: "delete-purchase-group",
    resource: "purchase-group",
    title: "Delete Purchase Group",
    description: "Delete a group purchase. Its orders stay.",
    endpoint: "DELETE /events/{event}/purchase-groups/{group}",
    params: [eventId, id("group", "Group Code")],
    output: out.deleted
  }),
  endpoint({
    key: "merge-purchase-groups",
    resource: "purchase-group",
    title: "Merge Purchase Groups",
    description: "Move another group's orders into this one.",
    endpoint: "POST /events/{event}/purchase-groups/{group}/merge",
    params: [
      eventId,
      id("group", "Group Code"),
      id("sourceGroupId", "Group to Merge In"),
      integer("combinedSize", "Combined Size", { required: true }),
      longText("note", "Note", { required: true })
    ],
    output: []
  }),
  endpoint({
    key: "split-purchase-group",
    resource: "purchase-group",
    title: "Split Purchase Group",
    description: "Split a group into several.",
    endpoint: "POST /events/{event}/purchase-groups/{group}/split",
    params: [
      eventId,
      id("group", "Group Code"),
      json("groups", "New Groups", { required: true, hint: '[{ "size": 4, "orderIds": ["\u2026"] }]' }),
      longText("note", "Note", { required: true })
    ],
    output: []
  }),
  endpoint({
    key: "move-order-to-purchase-group",
    resource: "purchase-group",
    title: "Move Order to Purchase Group",
    description: "Move an order from one group to another.",
    endpoint: "POST /events/{event}/purchase-groups/{group}/orders/{order}/move",
    params: [eventId, id("group", "Group Code"), orderId, id("toGroupId", "New Group Code"), longText("note", "Note")],
    output: []
  }),
  // attendees
  endpoint({
    key: "upsert-event-attendees",
    resource: "attendee",
    title: "Add or Update Event Attendees",
    description: "Add attendees to an event, or update the ones that already exist.",
    endpoint: "POST /events/{event}/attendees",
    params: [
      eventId,
      json("attendees", "Attendees", {
        required: true,
        hint: 'A list of whole attendees, as List Event Attendees returns them, each with an "id" or a "urn".'
      }),
      flag("generateBarcodeIfMissing", "Create Missing Barcodes"),
      flag("allowOverwrite", "Overwrite Existing", { hint: "Replace an attendee matched by ID." })
    ],
    shape: ({ attendees, ...options }) => ({ attendees, ...Object.keys(options).length ? { options } : {} }),
    output: [out.results("Attendees")]
  }),
  endpoint({
    key: "delete-event-attendee",
    resource: "attendee",
    title: "Delete Event Attendee",
    description: "Delete one attendee and their barcodes.",
    endpoint: "DELETE /events/{event}/attendees/{attendee}",
    params: [eventId, id("attendee", "Attendee (ID or URN)", { collection: "attendees" })],
    output: out.deleted
  }),
  endpoint({
    key: "delete-event-attendees",
    resource: "attendee",
    title: "Delete Event Attendees",
    description: "Delete several attendees: by ID, or all those of a ticket or an order.",
    endpoint: "DELETE /events/{event}/attendees",
    params: [
      eventId,
      text("ids", "Attendee IDs", { format: "list", hint: "Comma-separated." }),
      { ...ticketId, key: "offeringId", label: "Ticket", required: false, hint: "Every attendee of this ticket: ID or URN." },
      { ...orderId, key: "orderId", label: "Order", required: false, hint: "Every attendee of this order: ID or URN." }
    ],
    output: [out.n("deleted", "Attendees deleted"), out.n("barcodes", "Barcodes deleted")]
  }),
  endpoint({
    key: "invite-event-attendee",
    resource: "attendee",
    title: "Invite Event Attendee",
    description: "Send an attendee their invitation again.",
    endpoint: "POST /events/{event}/attendees/{attendee}/invite",
    params: [eventId, id("attendee", "Attendee (ID or URN)", { collection: "attendees" })],
    output: []
  }),
  endpoint({
    key: "export-event-barcodes",
    resource: "attendee",
    title: "Export Event Barcodes",
    description: "Export every barcode of an event as a file's text.",
    endpoint: "GET /events/{event}/barcodes",
    params: [eventId, select("format", "Format", [["csv", "CSV"], ["json", "JSON"]])],
    output: [out.s("data", "File text"), out.s("filename", "File name"), out.s("contentType", "Content type")]
  })
];

// actions/pricing.ts
var feeId = id("costComponent", "Fee ID");
var adjustmentId = id("adjustment", "Price Adjustment ID");
var TYPES3 = ["coupon", "promotion", "calculated", "dynamic"];
var APPLICATIONS = [["at-display", "When prices are shown"], ["at-checkout", "At checkout"], ["baked-in", "Built into the price"]];
var adjustmentFields = [
  id("name", "Name"),
  select("type", "Type", TYPES3, { required: true, default: "promotion" }),
  select("application", "Applied", APPLICATIONS, { required: true, default: "at-checkout" }),
  json("effect", "Effect", {
    required: true,
    hint: '{ "kind": "percentage_off", "percent": 10 } or { "kind": "fixed_off", "amount": "USD,500" }. Also percentage_add, fixed_add, override_price, tiered, quantity_bundle.'
  }),
  json("targets", "Applies To", { required: true, hint: '[{ "urn": "\u2026" }], with event, ticket or channel URNs.' }),
  longText("description", "Description", { advanced: true }),
  select("status", "Status", ["active", "inactive", "scheduled", "expired"]),
  json("conditions", "Conditions", { hint: 'e.g. { "code": "SUMMER", "effectiveTo": "2027-06-01T00:00:00Z", "minQuantity": 2 }' }),
  json("exclusions", "Except", { advanced: true, hint: '[{ "urn": "\u2026" }]' }),
  select("effectBase", "Calculated On", ["subtotal", "list-price", "running-total"], { advanced: true }),
  select("stacking", "With Others", [["replace-within-category", "Replace others in its category"], ["stack", "Add up"]], {
    advanced: true
  }),
  integer("priority", "Priority", { advanced: true }),
  text("category", "Category", { advanced: true, hint: "Empty: same as the type." })
];
var adjustmentOutput = [
  out.s("id", "Price adjustment ID"),
  out.s("name", "Name"),
  out.s("type", "Type"),
  out.s("status", "Status"),
  out.s("application", "Applied"),
  out.o("effect", "Effect"),
  out.o("conditions", "Conditions"),
  out.o("targets", "Applies to")
];
var pricing_default = [
  endpoint({
    key: "list-fees",
    resource: "fee",
    title: "List Company Fees",
    description: "List the fees and taxes in your company's library.",
    endpoint: "GET /cost-components",
    params: [flag("enabled", "Only Those Turned On")],
    list: "",
    output: [out.results("Fees", costComponentOutput)]
  }),
  endpoint({
    key: "get-fee",
    resource: "fee",
    title: "Get Company Fee",
    description: "Fetch one fee or tax of your company's library.",
    endpoint: "GET /cost-components/{costComponent}",
    params: [feeId],
    output: costComponentOutput
  }),
  endpoint({
    key: "create-fee",
    resource: "fee",
    title: "Create Company Fee",
    description: "Add a fee or tax to your company's library.",
    endpoint: "POST /cost-components",
    params: costComponentFields,
    otherFields: true,
    shape: newCostComponent,
    output: costComponentOutput
  }),
  endpoint({
    key: "update-fee",
    resource: "fee",
    title: "Update Company Fee",
    description: "Change a fee or tax of your company's library.",
    endpoint: "PATCH /cost-components/{costComponent}",
    params: [feeId, ...costComponentFields.map(optional)],
    otherFields: true,
    shape: asCostComponent,
    output: costComponentOutput
  }),
  endpoint({
    key: "delete-fee",
    resource: "fee",
    title: "Delete Company Fee",
    description: "Delete a fee or tax from your company's library.",
    endpoint: "DELETE /cost-components/{costComponent}",
    params: [feeId],
    output: out.deleted
  }),
  endpoint({
    key: "list-price-adjustments",
    resource: "price-adjustment",
    title: "List Price Adjustments",
    description: "List promotions, coupons and other rules that change prices.",
    endpoint: "GET /pricing/adjustments",
    params: [
      select("type", "Type", TYPES3, { row: "kind" }),
      select("status", "Status", ["active", "inactive", "scheduled", "expired"], { row: "kind" }),
      select("application", "Applied", APPLICATIONS, { advanced: true }),
      text("event", "Event", { as: "eventId", collection: "events" }),
      text("ticket", "Ticket", { as: "offeringId", collection: "tickets" }),
      text("target", "Target", { as: "targetUrn", advanced: true, hint: TARGET_HINT }),
      text("category", "Category", { advanced: true })
    ],
    list: "",
    output: [out.results("Price adjustments", adjustmentOutput)]
  }),
  endpoint({
    key: "get-price-adjustment",
    resource: "price-adjustment",
    title: "Get Price Adjustment",
    description: "Fetch one price adjustment.",
    endpoint: "GET /pricing/adjustments/{adjustment}",
    params: [adjustmentId],
    output: adjustmentOutput
  }),
  endpoint({
    key: "create-price-adjustment",
    resource: "price-adjustment",
    title: "Create Price Adjustment",
    description: "Add a rule that changes prices.",
    endpoint: "POST /pricing/adjustments",
    params: adjustmentFields,
    otherFields: true,
    shape: (body) => ({
      category: body.type,
      origin: body.type === "coupon" || body.type === "promotion" ? body.type : "company",
      ...body
    }),
    output: adjustmentOutput
  }),
  endpoint({
    key: "update-price-adjustment",
    resource: "price-adjustment",
    title: "Update Price Adjustment",
    description: "Change a price adjustment, or turn it on or off.",
    endpoint: "PATCH /pricing/adjustments/{adjustment}",
    params: [adjustmentId, ...adjustmentFields.map(optional)],
    otherFields: true,
    output: adjustmentOutput
  }),
  endpoint({
    key: "delete-price-adjustment",
    resource: "price-adjustment",
    title: "Delete Price Adjustment",
    description: "Delete a price adjustment.",
    endpoint: "DELETE /pricing/adjustments/{adjustment}",
    params: [adjustmentId],
    output: out.deleted
  }),
  endpoint({
    key: "get-effective-fees",
    resource: "fee",
    title: "Get Effective Fees",
    description: "Fetch the fees that apply to an event after your rules.",
    endpoint: "GET /pricing/adjustments/effective-fees",
    params: [id("event", "Event", { as: "eventId", collection: "events" })],
    output: [out.a("appliedIds", "Rules applied"), out.a("fees", "Fees")]
  })
];

// actions/waitlists.ts
var waitlistId = id("waitlist", "Waitlist ID");
var entryId = id("entry", "Entry ID");
var target2 = id("target", "Target", { format: "target", hint: TARGET_HINT });
var waitlistOutput = [
  out.s("id", "Waitlist ID"),
  out.s("target", "Target"),
  out.b("open", "Open"),
  out.n("maxPeople", "Most people (null = unlimited)"),
  out.n("maxTickets", "Most tickets (null = unlimited)"),
  out.a("questions", "Questions")
];
var entryOutput = [
  out.s("id", "Entry ID"),
  out.s("name", "Name"),
  out.s("email", "Email"),
  out.s("phone", "Phone"),
  out.n("quantity", "Tickets wanted"),
  out.s("status", "Status")
];
var entryStatus = ["waiting", "contacted"];
var waitlists_default = [
  endpoint({
    key: "list-waitlists",
    resource: "waitlist",
    title: "List Waitlists",
    description: "List the waitlists of a target. For an event, its tickets' waitlists too.",
    endpoint: "GET /waitlists",
    params: [target2],
    list: "",
    output: [out.results("Waitlists", waitlistOutput)]
  }),
  endpoint({
    key: "create-waitlist",
    resource: "waitlist",
    title: "Create Waitlist",
    description: "Open a waitlist for an event, a ticket or another target.",
    endpoint: "POST /waitlists",
    params: [target2],
    output: waitlistOutput
  }),
  endpoint({
    key: "update-waitlist",
    resource: "waitlist",
    title: "Update Waitlist",
    description: "Open or close a waitlist, or change its limits and questions.",
    endpoint: "PATCH /waitlists/{waitlist}",
    params: [
      waitlistId,
      flag("open", "Open"),
      integer("maxPeople", "Most People", { row: "limits" }),
      integer("maxTickets", "Most Tickets", { row: "limits" }),
      json("questions", "Questions", {
        hint: 'The full list: [{ "kind": "text", "label": "\u2026", "required": true }]. Kinds: text, long_text, choice, multi_choice (with options).'
      })
    ],
    otherFields: true,
    output: waitlistOutput
  }),
  endpoint({
    key: "list-waitlist-entries",
    resource: "waitlist",
    title: "List Waitlist Entries",
    description: "List the people on a waitlist, in the order they joined.",
    endpoint: "GET /waitlists/{waitlist}/entries",
    params: [waitlistId, select("status", "Status", entryStatus), cursor],
    list: "entries",
    output: [out.results("Entries", entryOutput), out.nextCursor]
  }),
  endpoint({
    key: "add-waitlist-entry",
    resource: "waitlist",
    title: "Add Waitlist Entry",
    description: "Add a person to a waitlist, even when it is closed or full.",
    endpoint: "POST /waitlists/{waitlist}/entries",
    params: [
      waitlistId,
      id("name", "Name"),
      id("email", "Email"),
      text("phone", "Phone"),
      integer("quantity", "Tickets Wanted", { hint: "1 to 100.", validation: { integer: true, min: 1, max: 100 } }),
      json("answers", "Answers", { hint: "By question ID." })
    ],
    output: entryOutput
  }),
  endpoint({
    key: "update-waitlist-entry",
    resource: "waitlist",
    title: "Update Waitlist Entry",
    description: "Mark a person as contacted, or back to waiting.",
    endpoint: "PATCH /waitlists/{waitlist}/entries/{entry}",
    params: [waitlistId, entryId, select("status", "Status", entryStatus, { required: true, default: "contacted" })],
    output: entryOutput
  }),
  endpoint({
    key: "delete-waitlist-entry",
    resource: "waitlist",
    title: "Delete Waitlist Entry",
    description: "Remove a person from a waitlist, with their details and answers.",
    endpoint: "DELETE /waitlists/{waitlist}/entries/{entry}",
    params: [waitlistId, entryId],
    output: out.deleted
  })
];

// actions/api-request.ts
var METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
var apiRequest = {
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
      options: METHODS.map((value) => ({ value, label: value }))
    },
    { key: "path", label: "Path", type: "string", required: true, hint: "e.g. /events/evt_1/tickets. See docs.cohost.vip." },
    { key: "query", label: "Query", type: "json", hint: 'e.g. { "status": "live" }' },
    { key: "body", label: "Body", type: "json" }
  ],
  output: [{ key: "result", type: "object", label: "The API's answer" }],
  async execute(input, ctx) {
    const method = String(input.method ?? "GET").toUpperCase();
    if (!METHODS.includes(method)) throw new TypeError(`Method: expected one of ${METHODS.join(", ")}.`);
    const path = String(input.path ?? "").trim();
    if (!/^\/(?!\/)/.test(path) || path.includes("\\") || /(^|\/)(\.|%2e){1,2}(\/|$|\?)/i.test(path)) {
      throw new TypeError("Path: start with /, relative to the API, e.g. /events.");
    }
    const body = method === "GET" || input.body === void 0 || input.body === "" ? void 0 : jsonValue("Body", input.body);
    ctx.log("info", `${method} ${path.split("?")[0]}`);
    const result = await new CohostClient(ctx).request(path, {
      method,
      query: jsonObject("Query", input.query),
      ...body === void 0 ? {} : { body }
    });
    return { result: result ?? null };
  }
};
var api_request_default = apiRequest;

// lib/friendly.ts
var AMOUNT = /^([A-Za-z]{3}),(-?\d+)$/;
var TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
var DEFAULT_LOCALE = "en-US";
function isTimezone(tz) {
  if (typeof tz !== "string" || tz.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
function resolveTimezone(tz) {
  if (tz === void 0 || tz === "") return "UTC";
  if (!isTimezone(tz)) throw new Error(`unknown timezone: ${JSON.stringify(tz)} (expected an IANA zone like "America/New_York")`);
  return tz;
}
var currencies;
var isCurrency = (code) => (currencies ??= new Set(Intl.supportedValuesOf("currency"))).has(code);
function friendlyCurrency(raw, currency, value, locale) {
  if (!isCurrency(currency)) return null;
  const padded = new Intl.NumberFormat(locale, { style: "currency", currency });
  const decimals = padded.resolvedOptions().maximumFractionDigits ?? 2;
  const major = value / 10 ** decimals;
  const whole2 = Number.isInteger(major);
  const display = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: whole2 ? 0 : decimals,
    maximumFractionDigits: decimals
  }).format(major);
  const symbol = padded.formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
  return {
    kind: "currency",
    value,
    major,
    display,
    displayPadded: padded.format(major),
    displayCode: `${major.toFixed(decimals)} ${currency}`,
    currency,
    symbol,
    decimals,
    isZero: value === 0,
    isNegative: value < 0,
    raw
  };
}
var pad = (n2, width = 2) => String(Math.abs(n2)).padStart(width, "0");
function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).formatToParts(date);
  const get = (type) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}
var whole = (n2) => Math.trunc(n2) || 0;
var COMPACT = [
  ["years", "y", "year"],
  ["months", "mo", "month"],
  ["weeks", "w", "week"],
  ["days", "d", "day"],
  ["hours", "h", "hour"],
  ["minutes", "m", "minute"]
];
function relative(epoch, now, locale) {
  const ms = epoch - now.getTime();
  const seconds = ms / 1e3;
  const days = seconds / 86400;
  const units = {
    seconds: whole(seconds),
    minutes: whole(seconds / 60),
    hours: whole(seconds / 3600),
    days: whole(days),
    weeks: whole(days / 7),
    months: whole(days / 30.436875),
    years: whole(days / 365.2425)
  };
  const largest = COMPACT.find(([key]) => units[key] !== 0);
  const amount = largest ? units[largest[0]] : units.seconds;
  const display = largest ? amount > 0 ? `in ${amount}${largest[1]}` : `${-amount}${largest[1]} ago` : "now";
  const text3 = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(amount, largest ? largest[2] : "second");
  return { display, text: text3, isPast: ms < 0, ...units };
}
function friendlyDate(raw, epoch, timezone, locale, now) {
  const date = new Date(epoch);
  const fmt = (opts) => new Intl.DateTimeFormat(locale, { timeZone: timezone, ...opts }).format(date);
  const p = zonedParts(date, timezone);
  const offsetMinutes = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(epoch / 1e3) * 1e3) / 6e4);
  const offset = `${offsetMinutes < 0 ? "-" : "+"}${pad(Math.trunc(offsetMinutes / 60))}:${pad(offsetMinutes % 60)}`;
  const isoDate = `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
  const time24 = `${pad(p.hour)}:${pad(p.minute)}`;
  const timezoneName = new Intl.DateTimeFormat(locale, { timeZone: timezone, timeZoneName: "short" }).formatToParts(date).find((part) => part.type === "timeZoneName")?.value ?? timezone;
  return {
    kind: "date",
    utc: date.toISOString(),
    local: `${isoDate}T${time24}:${pad(p.second)}.${pad(date.getUTCMilliseconds(), 3)}${offset}`,
    timezone,
    timezoneName,
    offset,
    epoch,
    short: fmt({ dateStyle: "short", timeStyle: "short" }),
    medium: fmt({ dateStyle: "medium", timeStyle: "short" }),
    long: fmt({ dateStyle: "long", timeStyle: "short" }),
    full: fmt({ dateStyle: "full", timeStyle: "short" }),
    dateShort: fmt({ dateStyle: "short" }),
    dateMedium: fmt({ dateStyle: "medium" }),
    dateLong: fmt({ dateStyle: "long" }),
    dateFull: fmt({ dateStyle: "full" }),
    time: fmt({ timeStyle: "short" }),
    time24,
    isoDate,
    year: p.year,
    month: p.month,
    monthName: fmt({ month: "long" }),
    monthShort: fmt({ month: "short" }),
    day: p.day,
    weekday: fmt({ weekday: "long" }),
    weekdayShort: fmt({ weekday: "short" }),
    hour: p.hour,
    minute: p.minute,
    relative: relative(epoch, now, locale),
    raw
  };
}
function toFriendly(value, opts = {}) {
  if (typeof value !== "string") return null;
  const locale = opts.locale || DEFAULT_LOCALE;
  const trimmed = value.trim();
  const amount = AMOUNT.exec(trimmed);
  if (amount) return friendlyCurrency(value, amount[1].toUpperCase(), Number(amount[2]), locale);
  if (TIMESTAMP.test(trimmed)) {
    const epoch = Date.parse(trimmed);
    if (!Number.isNaN(epoch)) {
      return friendlyDate(value, epoch, resolveTimezone(opts.timezone), locale, opts.now ?? /* @__PURE__ */ new Date());
    }
  }
  return null;
}
var TIMEZONE_KEYS = /* @__PURE__ */ new Set(["timezone", "timeZone", "tz"]);
function findTimezone(data) {
  if (Array.isArray(data)) {
    for (const item of data) {
      const tz = findTimezone(item);
      if (tz) return tz;
    }
    return void 0;
  }
  if (data === null || typeof data !== "object") return void 0;
  for (const [key, value] of Object.entries(data)) {
    if (TIMEZONE_KEYS.has(key) && isTimezone(value)) return value;
  }
  for (const value of Object.values(data)) {
    const tz = findTimezone(value);
    if (tz) return tz;
  }
  return void 0;
}
function walk(value, opts) {
  if (typeof value === "string") return toFriendly(value, opts) ?? value;
  if (Array.isArray(value)) return value.map((item) => walk(item, opts));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, walk(v, opts)]));
  }
  return value;
}
function friendlyData(data, opts = {}) {
  const timezone = resolveTimezone(opts.timezone || findTimezone(data));
  return walk(data, { ...opts, timezone, now: opts.now ?? /* @__PURE__ */ new Date() });
}

// actions/friendly-value.ts
var friendlyValue = {
  key: "friendly-value",
  type: "perform",
  resource: "format",
  title: "Make Value Friendly",
  description: 'Turn a Cohost amount ("USD,5500") or a UTC timestamp into display-ready fields: $55, June 14, 2027, in 7mo, and more.',
  idempotent: true,
  requiresAuth: false,
  params: [
    { key: "value", label: "Value", type: "string", required: true, hint: "An amount like USD,5500 or a timestamp like 2027-06-14T23:00:00.000Z." },
    { key: "timezone", label: "Timezone", type: "string", placeholder: "America/New_York", hint: "IANA zone for the local date fields. Defaults to UTC." },
    { key: "locale", label: "Locale", type: "string", placeholder: "en-US", hint: "Language and region for the display strings. Defaults to en-US." }
  ],
  output: [
    { key: "kind", type: "string", label: "Kind (currency, date or unknown)" },
    { key: "display", type: "string", label: "Display (currency)" },
    { key: "displayPadded", type: "string", label: "Display, padded (currency)" },
    { key: "major", type: "number", label: "Major Units (currency)" },
    { key: "value", type: "number", label: "Minor Units (currency)" },
    { key: "currency", type: "string", label: "Currency" },
    { key: "isZero", type: "boolean", label: "Is Zero (currency)" },
    { key: "local", type: "string", label: "Local Time (date)" },
    { key: "long", type: "string", label: "Long Format (date)" },
    { key: "dateLong", type: "string", label: "Long Date (date)" },
    { key: "time", type: "string", label: "Time (date)" },
    { key: "relative", type: "object", label: "Relative (date)" },
    { key: "raw", type: "string", label: "Original Value" }
  ],
  sample: {
    kind: "currency",
    value: 5500,
    major: 55,
    display: "$55",
    displayPadded: "$55.00",
    displayCode: "55.00 USD",
    currency: "USD",
    symbol: "$",
    decimals: 2,
    isZero: false,
    isNegative: false,
    raw: "USD,5500"
  },
  execute(input) {
    return toFriendly(input.value, { timezone: input.timezone, locale: input.locale }) ?? { kind: "unknown", raw: input.value };
  }
};
var friendly_value_default = friendlyValue;

// actions/friendly-data.ts
var friendlyDataAction = {
  key: "friendly-data",
  type: "perform",
  resource: "format",
  title: "Make Data Friendly",
  description: 'Replace every amount ("USD,5500") and UTC timestamp in an order, event, ticket or any object with display-ready fields, so a template can print them without helpers.',
  idempotent: true,
  requiresAuth: false,
  params: [
    { key: "data", label: "Data (JSON)", type: "json", required: true },
    { key: "timezone", label: "Timezone", type: "string", placeholder: "America/New_York", hint: "IANA zone for the local date fields. Defaults to the first timezone found in the data (an order's event zone), else UTC." },
    { key: "locale", label: "Locale", type: "string", placeholder: "en-US", hint: "Language and region for the display strings. Defaults to en-US." }
  ],
  // The result has the shape of whatever went in.
  output: [],
  execute(input) {
    return friendlyData(input.data, { timezone: input.timezone, locale: input.locale });
  }
};
var friendly_data_default = friendlyDataAction;

// lib/friendly-output.ts
var friendlyParam = {
  key: "friendly",
  label: "Friendly Format",
  type: "boolean",
  default: false,
  advanced: true,
  hint: 'Return amounts and dates pre-formatted (e.g. costs.total.display \u2192 "$55") instead of "USD,5500" and ISO strings.'
};
function withFriendlyOutput(action) {
  if (action.type !== "read" && action.type !== "search") return action;
  return {
    ...action,
    params: [...action.params ?? [], friendlyParam],
    async execute(input, ctx) {
      const result = await action.execute(input, ctx);
      return input?.friendly === true ? friendlyData(result) : result;
    }
  };
}

// lib/pickers.ts
var EVENT_KEYS = ["event", "eventId"];
var TICKET_KEYS = ["ticket", "offeringId"];
var FORM_KEY = "form";
var MAX_OPTIONS = 1e3;
var CHANNEL_PAGE = 100;
var MAX_FORM_PAGES = 10;
var text2 = (v) => typeof v === "string" ? v.trim() : "";
var rowsOf = (v) => {
  const list = Array.isArray(v) ? v : v?.results ?? v?.items;
  return Array.isArray(list) ? list.filter((r) => typeof r === "object" && r !== null && !!text2(r.id)) : [];
};
function dayOf(start, tz) {
  const date = new Date(text2(start));
  if (Number.isNaN(date.getTime())) return "";
  const format = (timeZone) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).format(date);
  try {
    return format(text2(tz) || "UTC");
  } catch {
    return format("UTC");
  }
}
var NOTABLE_EVENT = /* @__PURE__ */ new Set(["draft", "queued", "canceled", "archived"]);
function distinct(options) {
  const seen = /* @__PURE__ */ new Map();
  for (const { label } of options) seen.set(label, (seen.get(label) ?? 0) + 1);
  return options.map((o2) => seen.get(o2.label) > 1 ? { ...o2, label: `${o2.label} \xB7 ${o2.value}` } : o2);
}
function eventOptions(events, now = Date.now()) {
  const startOf = (e) => Date.parse(text2(e.start));
  const options = rowsOf(events).sort((a2, b2) => {
    const [x, y] = [startOf(a2), startOf(b2)];
    if (Number.isNaN(x) || Number.isNaN(y)) return Number(Number.isNaN(x)) - Number(Number.isNaN(y));
    const [xPast, yPast] = [x < now, y < now];
    if (xPast !== yPast) return Number(xPast) - Number(yPast);
    return xPast ? y - x : x - y;
  }).slice(0, MAX_OPTIONS).map((e) => {
    const id2 = text2(e.id);
    const status = text2(e.status);
    const label = [text2(e.name) || id2, dayOf(e.start, e.tz), NOTABLE_EVENT.has(status) ? status : ""];
    return { value: id2, label: label.filter(Boolean).join(" \xB7 "), description: id2 };
  });
  return distinct(options);
}
var ticketOptions = (tickets) => distinct(rowsOf(tickets).filter((t) => t.status !== "deleted").slice(0, MAX_OPTIONS).map((t) => {
  const id2 = text2(t.id);
  const status = text2(t.status);
  return {
    value: id2,
    label: [text2(t.name) || id2, status && status !== "live" ? status : ""].filter(Boolean).join(" \xB7 "),
    description: id2
  };
}));
async function loadEvents(client, channelId2) {
  if (!channelId2) {
    return eventOptions(
      await client.request("/events", { query: { mode: "edit", orderBy: "start", order: "desc", size: MAX_OPTIONS } })
    );
  }
  const page = (offset) => client.request(channelPath(channelId2, "events"), {
    query: { orderBy: "start", order: "desc", limit: CHANNEL_PAGE, offset }
  });
  const first = await page(0);
  const total = Math.min(first?.total ?? 0, MAX_OPTIONS);
  const offsets = [];
  for (let offset = CHANNEL_PAGE; offset < total; offset += CHANNEL_PAGE) offsets.push(offset);
  const rest = await Promise.all(offsets.map(page));
  return eventOptions([first, ...rest].flatMap(rowsOf));
}
async function loadTickets(client, event) {
  if (!event || event.includes(",")) return [];
  const id2 = resourceId(event, "events").replace(/^evt_/, "");
  return ticketOptions(await client.request(`/events/${encodeURIComponent(id2)}/tickets`, { query: { status: "all" } }));
}
var formOptions = (forms) => distinct(rowsOf(forms).slice(0, MAX_OPTIONS).map((f) => {
  const id2 = text2(f.id);
  return { value: id2, label: [text2(f.name) || id2, f.publishedVersion ? "" : "draft"].filter(Boolean).join(" \xB7 "), description: id2 };
}));
async function loadForms(client) {
  const forms = [];
  let cursor2;
  for (let page = 0; page < MAX_FORM_PAGES; page++) {
    const answer = await client.request("/forms", { query: { cursor: cursor2 } });
    forms.push(...rowsOf(answer?.forms));
    cursor2 = answer?.nextCursor ?? void 0;
    if (!cursor2) break;
  }
  return formOptions(forms);
}
var resolverFor = (eventKey, ofChannel) => async (input, ctx) => {
  const client = new CohostClient(ctx);
  const load = (key) => {
    if (key === "channelId") return client.request("/company/sales-channels").then(channelOptions);
    if (key === FORM_KEY) return loadForms(client);
    if (!eventKey) return;
    if (key === eventKey) return loadEvents(client, ofChannel ? text2(input.form.channelId) : "");
    if (TICKET_KEYS.includes(key)) return loadTickets(client, text2(input.form[eventKey]));
  };
  const fields = {};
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
function withPickers(action) {
  const params = action.params ?? [];
  const event = params.find((p) => EVENT_KEYS.includes(p.key) && p.type === "string");
  const form = params.find((p) => p.key === FORM_KEY && p.type === "string");
  if (!event && !form) return action;
  const ticket = event && params.find((p) => TICKET_KEYS.includes(p.key) && p.type === "string");
  const ofChannel = action.resource === "channel" && params.some((p) => p.key === "channelId");
  const picker = (p) => {
    if (p === event) {
      return {
        ...p,
        placeholder: "Pick an event, or type its ID or URN",
        options: { source: "resolveFields", ...ofChannel ? { refreshOn: ["channelId"] } : {} },
        config: { ...p.config, allowCustom: true }
      };
    }
    if (p === form) {
      return {
        ...p,
        placeholder: "Pick a form, or type its ID",
        options: { source: "resolveFields" },
        config: { ...p.config, allowCustom: true }
      };
    }
    if (event && p === ticket) {
      return {
        ...p,
        placeholder: "Pick a ticket, or type its ID or URN",
        options: { source: "resolveFields", refreshOn: [event.key] },
        config: { ...p.config, allowCustom: true },
        showIf: { field: event.key, truthy: true }
      };
    }
    return p;
  };
  return {
    ...action,
    params: params.map(picker),
    resolveFields: resolverFor(event?.key, ofChannel),
    execute(input, ctx) {
      if (event && ticket && text2(input?.[ticket.key]) && !text2(input?.[event.key])) {
        throw new TypeError(`${ticket.label}: choose its event too.`);
      }
      return action.execute(input, ctx);
    }
  };
}

// index.ts
var index_default = {
  actions: [
    // events
    list_events_default,
    get_event_default,
    search_events_default,
    create_event_default,
    update_event_default,
    get_event_blocks_default,
    list_event_attendees_default,
    get_event_attendee_default,
    // tickets
    list_event_tickets_default,
    get_event_ticket_default,
    create_event_tickets_default,
    update_event_ticket_default,
    delete_event_ticket_default,
    // orders
    list_orders_default,
    get_order_default,
    list_order_attendees_default,
    send_order_confirmation_default,
    upsert_order_default,
    // coupons
    list_coupons_default,
    create_coupon_default,
    update_coupon_default,
    delete_coupon_default,
    // organizers
    list_organizers_default,
    get_organizer_default,
    create_organizer_default,
    update_organizer_default,
    delete_organizer_default,
    // sales channels
    list_channels_default,
    get_channel_default,
    create_channel_default,
    update_channel_default,
    delete_channel_default,
    list_channel_events_default,
    get_channel_event_default,
    get_channel_event_snapshot_default,
    list_channel_event_tickets_default,
    list_channel_event_listings_default,
    set_channel_event_visibility_default,
    remove_channel_event_default,
    set_channel_listing_properties_default,
    // price formulas
    list_price_formulas_default,
    get_price_formula_default,
    create_price_formula_default,
    update_price_formula_default,
    delete_price_formula_default,
    assign_price_formula_default,
    // the rest of each domain: refunds, balances, groups, fees, series, tables, …
    ...event_operations_default,
    ...order_operations_default,
    ...pricing_default,
    ...channel_operations_default,
    // forms and their responses
    ...forms_default,
    get_form_response_file_default,
    // people
    ...contacts_default,
    ...waitlists_default,
    // reports, webhooks, files, company, search
    ...company_operations_default,
    // users
    get_me_default,
    get_user_default,
    list_users_default,
    // urn mappings
    find_mapped_resources_default,
    resolve_urn_default,
    register_urn_mapping_default,
    register_urn_mappings_default,
    remove_urn_mapping_default,
    remove_urn_mappings_default,
    remove_urn_default,
    sync_object_default,
    create_urn_default,
    // anything else
    api_request_default,
    // formatting
    friendly_value_default,
    friendly_data_default
  ].map(withPickers).map(withFriendlyOutput).map(withEmptyOption),
  triggers: [
    order_placed_default,
    order_changed_default,
    order_confirmation_requested_default,
    event_changed_default,
    ticket_changed_default,
    attendee_changed_default,
    form_response_changed_default,
    object_changed_default,
    channel_event_changed_default,
    channel_changed_default
  ],
  auth: [tenant_default, api_token_default]
};
export {
  index_default as default
};
