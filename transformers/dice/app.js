// lib/params.ts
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
var collapsibleSection = (key, title, children) => {
  const section = {
    key,
    label: title,
    type: "section",
    section: "collapsible",
    title,
    collapsed: true,
    children
  };
  return section;
};

// lib/currency.ts
function cohostAmount(currency, minorUnits) {
  return `${currency.toUpperCase()},${Math.max(0, Math.round(minorUnits))}`;
}
function cents(value) {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;
}

// lib/relay.ts
var ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeBase64(value) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) return void 0;
  const body = value.replace(/=+$/, "");
  let bits = 0;
  let buffer = 0;
  let out = "";
  for (const char of body) {
    buffer = buffer << 6 | ALPHABET.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode(buffer >> bits & 255);
    }
  }
  return out;
}
function relayInnerId(value, type) {
  const decoded = decodeBase64(value);
  const prefix = `${type}:`;
  if (!decoded?.startsWith(prefix)) return void 0;
  const inner = decoded.slice(prefix.length);
  return /^[A-Za-z0-9_-]+$/.test(inner) ? inner : void 0;
}

// lib/orders.ts
var SOURCE = "dice";
var isSalesTax = (fee) => (fee.category ?? "").toUpperCase() === "SALES_TAX";
function breakdown(priced, fees) {
  const cost = cents(priced.fullPrice);
  const commissions = cents(priced.commission) + cents(priced.diceCommission);
  const tax = Math.min(
    commissions,
    fees.filter(isSalesTax).reduce((sum, fee) => sum + cents(fee.promoter) + cents(fee.dice), 0)
  );
  const charged = typeof priced.total === "number" && Number.isFinite(priced.total) ? Math.round(priced.total) : cost + commissions;
  const gap = charged - (cost + commissions);
  return { cost, fee: commissions - tax + Math.max(0, gap), tax, discount: Math.max(0, -gap) };
}
function lineCosts(b, currency) {
  const amount = (minor) => cohostAmount(currency, minor);
  return {
    cost: amount(b.cost),
    fee: amount(b.fee),
    tax: amount(b.tax),
    delivery: amount(0),
    discount: amount(b.discount),
    subtotal: amount(b.cost),
    gross: amount(b.cost + b.fee - b.discount),
    preDiscount: amount(b.cost + b.fee),
    total: amount(b.cost + b.fee - b.discount + b.tax)
  };
}
function orderCosts(b, currency) {
  const amount = (minor) => cohostAmount(currency, minor);
  return {
    subtotal: amount(b.cost),
    fee: amount(b.fee),
    tax: amount(b.tax),
    discount: amount(b.discount),
    delivery: amount(0),
    gross: amount(b.cost + b.fee - b.discount),
    preDiscount: amount(b.cost + b.fee),
    total: amount(b.cost + b.fee - b.discount + b.tax)
  };
}
var trimmed = (value) => value?.trim() || void 0;
function customer(fan) {
  const first = trimmed(fan?.firstName);
  const last = trimmed(fan?.lastName);
  const email = trimmed(fan?.email) ?? null;
  return {
    name: [first, last].filter(Boolean).join(" ") || email || "Guest",
    ...first ? { first, firstName: first } : {},
    ...last ? { last, lastName: last } : {},
    email,
    phone: trimmed(fan?.phoneNumber) ?? null,
    uid: null
  };
}
function returnedTicketIds(dice) {
  const ids = (dice.returns ?? []).map((r) => r?.ticketId ?? r?.ticket?.id);
  return new Set(ids.filter((id) => typeof id === "string" && id !== ""));
}
function diceOrderToCohost(dice, fallbackCurrency = "USD") {
  const currency = (trimmed(dice.event?.currency) ?? fallbackCurrency).toUpperCase();
  const tickets = dice.tickets ?? [];
  const orderFees = dice.fees ?? tickets.flatMap((ticket) => ticket.fees ?? []);
  const returned = returnedTicketIds(dice);
  const id = String(dice.id);
  const items = tickets.map((ticket) => {
    const typeId = ticket.ticketType?.id;
    const name = trimmed(ticket.ticketType?.name);
    const code = trimmed(ticket.code);
    return {
      ...ticket.id ? { id: ticket.id } : {},
      offeringId: typeId != null && String(typeId) !== "" ? String(typeId) : "unknown",
      offeringType: "admission",
      ...name ? { name } : {},
      quantity: 1,
      costs: lineCosts(breakdown(ticket, ticket.fees ?? []), currency),
      // DICE's QR code is the ticket's barcode, with or without Enrich (see CohostOrderItem.meta).
      ...code ? { meta: { barcode: code, attendees: [{ barcodes: [code] }] } } : {}
    };
  });
  const allReturned = tickets.length > 0 && tickets.every((ticket) => ticket.id && returned.has(ticket.id));
  const promoCode = trimmed(dice.promoCode);
  const optIn = dice.fan?.optInPartners;
  return {
    orderNumber: relayInnerId(id, "Order") ?? id,
    status: allReturned ? "refunded" : "placed",
    currency,
    customer: customer(dice.fan),
    items,
    costs: orderCosts(breakdown(dice, orderFees), currency),
    ...promoCode ? { coupons: [{ code: promoCode }] } : {},
    ...typeof optIn === "boolean" ? { agreements: { emailOptIn: optIn } } : {},
    ...trimmed(dice.purchasedAt) ? { created: trimmed(dice.purchasedAt) } : {},
    source: SOURCE,
    sourceId: id
  };
}
function diceOrderSource(dice, urn) {
  return {
    system: "dice",
    externalId: String(dice.id),
    eventId: trimmed(dice.event?.id) ?? null,
    ...urn ? { urn } : {},
    changedAt: null,
    status: null,
    payload: structuredClone(dice)
  };
}
function holderProfile(holder) {
  const first = trimmed(holder?.firstName);
  const last = trimmed(holder?.lastName);
  const email = trimmed(holder?.email);
  if (!first && !last && !email) return null;
  const name = [first, last].filter(Boolean).join(" ") || email || "";
  return {
    name,
    displayName: name,
    ...first ? { first } : {},
    ...last ? { last } : {},
    email: email ?? null,
    phone: trimmed(holder?.phoneNumber) ?? null
  };
}
function diceOrderAttendees(dice, urnFor) {
  const returned = returnedTicketIds(dice);
  return (dice.tickets ?? []).filter((ticket) => typeof ticket.id === "string" && ticket.id !== "").map((ticket) => {
    const code = trimmed(ticket.code);
    return {
      orderItemId: ticket.id,
      index: 0,
      ...urnFor ? { urn: urnFor(ticket.id) } : {},
      profile: holderProfile(ticket.holder),
      barcodes: code ? [code] : [],
      checkedIn: false,
      status: returned.has(ticket.id) ? "refunded" : "attending"
    };
  });
}

// ../../shared/urn.ts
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
  if (typeof resourcePath !== "string" || !resourcePath.startsWith("/") || resourcePath === "/" || /[\s?#]/.test(resourcePath) || resourcePath.split("/").slice(1).some((segment2) => !segment2 || segment2 === "." || segment2 === "..")) {
    throw new TypeError("resourcePath: Expected a canonical absolute resource path without a query or fragment.");
  }
  return `urn:1:${context.companyId}:${context.connectionId}:${resourcePath}`;
}

// lib/resolve.ts
var NOT_YET = "do not convert yet; this app converts orders.";
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function fail(path, message) {
  throw new TypeError(`${path}: ${message}`);
}
function identify(value) {
  if ("purchasedAt" in value || "fan" in value || "salesChannel" in value || Array.isArray(value.tickets) && "event" in value) {
    return "order";
  }
  if ("holder" in value || "ticketType" in value || "code" in value && "fullPrice" in value) return "ticket";
  if ("startDatetime" in value || "endDatetime" in value || "ticketTypes" in value || "state" in value) return "event";
  if ("priceTiers" in value || "faceValue" in value || "totalTicketAllocationQty" in value || "priceTierType" in value) {
    return "ticketType";
  }
  return void 0;
}
function segment(value, path) {
  const id = typeof value === "number" && Number.isInteger(value) ? String(value) : value;
  if (typeof id !== "string" || !id.trim() || id !== id.trim() || id === "." || id === "..") {
    fail(path, "Expected a non-empty DICE id to generate a stable URN.");
  }
  return encodeURIComponent(id);
}
function convertOrder(value, settings, path) {
  const { context } = settings;
  const orderPath = `/orders/${segment(value.id, `${path}.id`)}`;
  if (value.tickets != null) {
    if (!Array.isArray(value.tickets)) fail(`${path}.tickets`, "Expected an array.");
    value.tickets.forEach((ticket, index) => {
      if (!isObject(ticket)) fail(`${path}.tickets[${index}]`, "Expected a DICE ticket.");
    });
  }
  if (value.returns != null && !Array.isArray(value.returns)) fail(`${path}.returns`, "Expected an array.");
  const dice = value;
  const order = diceOrderToCohost(dice, settings.currency);
  if (settings.orderNumberPrefix) order.orderNumber = `${settings.orderNumberPrefix}${order.orderNumber}`;
  order.urn = generateUrn(orderPath, context);
  const eventId = isObject(value.event) ? value.event.id : void 0;
  if (eventId != null) {
    const eventPath = `/events/${segment(eventId, `${path}.event.id`)}`;
    order.event_urn = generateUrn(eventPath, context);
    order.contextId = order.event_urn;
    order.items = order.items.map((item, index) => item.offeringId === "unknown" ? item : {
      ...item,
      offeringId: generateUrn(`${eventPath}/ticket_types/${segment(item.offeringId, `${path}.tickets[${index}].ticketType.id`)}`, context)
    });
  }
  const data = { order, source: diceOrderSource(dice, order.urn) };
  if (settings.enrich) {
    data.attendees = diceOrderAttendees(dice, (ticketId) => generateUrn(`/tickets/${segment(ticketId, `${path}.tickets.id`)}`, context));
  }
  return { type: "order", urn: order.urn, data };
}
function resolveOrder(value, settings, path) {
  if (!isObject(value)) fail(path, "Expected a DICE order.");
  const kind = identify(value);
  switch (kind) {
    case "order":
      return convertOrder(value, settings, path);
    case "ticket":
      return fail(path, "A DICE ticket converts as part of its order; pass the order.");
    case "event":
      return fail(path, `DICE events ${NOT_YET}`);
    case "ticketType":
      return fail(path, `DICE ticket types ${NOT_YET}`);
    default:
      return fail(path, "Unrecognized DICE object; expected an order, an array of orders, or a list of orders.");
  }
}
function pagination(value, path) {
  const out = {};
  if (typeof value.totalCount === "number") out.totalCount = value.totalCount;
  for (const key of ["page", "pageInfo"]) {
    if (value[key] == null) continue;
    if (!isObject(value[key])) fail(`${path}.${key}`, "Expected an object.");
    out[key] = structuredClone(value[key]);
  }
  return out;
}
function resolve(value, settings, path) {
  if (Array.isArray(value)) return value.map((item, index) => resolve(item, settings, `${path}[${index}]`));
  if (!isObject(value)) fail(path, "Expected a DICE order, an array of orders, or a list of orders.");
  if (identify(value)) return resolveOrder(value, settings, path);
  if (Array.isArray(value.rows)) {
    const rows = value.rows;
    return { orders: rows.map((row, index) => resolveOrder(row, settings, `${path}.rows[${index}]`)), ...pagination(value, path) };
  }
  if (Array.isArray(value.edges)) {
    const edges = value.edges;
    return {
      orders: edges.map((edge, index) => resolveOrder(isObject(edge) ? edge.node : edge, settings, `${path}.edges[${index}].node`)),
      ...pagination(value, path)
    };
  }
  return fail(path, "Unrecognized DICE object; expected an order, an array of orders, or a list of orders.");
}
function diceToCohost(object, context, fallbackCurrency = "USD", options = {}) {
  validateConversionContext(context);
  const orderNumberPrefix = typeof options.orderNumberPrefix === "string" ? options.orderNumberPrefix : "";
  return resolve(object, { context, currency: fallbackCurrency, enrich: options.enrich === true, orderNumberPrefix }, "data");
}

// actions/dice-to-cohost.ts
var diceToCohostAction = {
  key: "dice-to-cohost",
  type: "perform",
  resource: "transform",
  title: "DICE \u2192 Cohost",
  description: "Convert DICE orders \u2014 one, an array, or the DICE app's List orders output \u2014 into the body of Cohost's Upsert Order: { order, source, attendees? }. Each ticket becomes an order item of its ticket type.",
  idempotent: true,
  requiresAuth: false,
  params: [
    { key: "data", label: "DICE Data (JSON)", type: "json", required: true, hint: "A DICE order, an array of orders, or the DICE app's List orders output ({ rows, page })." },
    companyIdParam("The Cohost company the converted orders belong to. Part of each source URN. Defaults to this account."),
    { key: "connectionId", label: "Connection ID", type: "string", required: true, hint: "The DICE connection, e.g. conn_\u2026 Part of each source URN, so it must be the connection the events were mapped through." },
    { key: "currency", label: "Fallback Currency", type: "string", hint: "Used when an order's event has no currency. Defaults to USD." },
    { key: "enrich", label: "Enrich for insert", type: "boolean", default: false, hint: "Also return the ticket holders as data.attendees (name, email, phone, refunded when returned), so each attendee is the ticket's holder rather than the buyer. DICE's QR code is each ticket's barcode either way." },
    collapsibleSection("advanced", "Advanced settings", [
      {
        key: "orderNumberPrefix",
        label: "Order Number Prefix",
        type: "string",
        placeholder: "DICE-",
        hint: "Put in front of each converted order's number: DICE- turns 61522805 into DICE-61522805. Only the order number changes; the order's URN and source id keep DICE's id, so Cohost still matches the same order. Leave empty to keep DICE's number as is."
      }
    ])
  ],
  output: [
    { key: "type", type: "string", label: "Type (order)" },
    { key: "urn", type: "string", label: "Order URN" },
    { key: "data", type: "object", label: "Upsert Order data ({ order, source, attendees? })" },
    { key: "orders", type: "array", label: "Converted orders (from a list)" },
    { key: "page", type: "object", label: "Page (from a list: hasMore, nextCursor)" },
    { key: "pageInfo", type: "object", label: "DICE pagination (from a list)" }
  ],
  execute(input) {
    return diceToCohost(input.data, { companyId: input.companyId, connectionId: input.connectionId }, input.currency || "USD", {
      enrich: input.enrich === true,
      orderNumberPrefix: input.orderNumberPrefix
    });
  }
};
var dice_to_cohost_default = diceToCohostAction;

// index.ts
var index_default = {
  actions: [dice_to_cohost_default]
};
export {
  index_default as default
};
