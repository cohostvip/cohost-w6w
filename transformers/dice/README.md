# DICE ⇄ Cohost Transformer (w6w)

A [w6w](https://github.com/w6w-io/w6w-core) **transformer** App: it maps
[DICE](https://dice.fm) partner API objects to [Cohost](https://cohost.vip) objects. Every
action is a **pure, offline shape conversion**: no auth, no network egress
(`w6w.network.allow` is empty).

A workflow reads with the DICE app (`io.w6w.dice`), converts here, and writes with the Cohost
app's **Upsert Order**. Orders convert today; events and ticket types follow.

## What's inside

```
dice/
├── index.ts                  # AppDefinition: { actions } (no auth, no triggers)
├── actions/
│   └── dice-to-cohost.ts     # DICE orders, arrays and lists → Cohost
└── lib/
    ├── types.ts              # partial shapes for both sides
    ├── currency.ts           # cents → "USD,1000"
    ├── relay.ts              # Relay global id → inner id (the order number)
    ├── resolve.ts            # structural detection, lists, URNs
    └── orders.ts             # order mapper
```

## DICE → Cohost

Call `dice-to-cohost` with `{ data, connectionId, currency?: "USD", enrich?: false, orderNumberPrefix?: "" }`.
The company is hidden and defaults to this account (`{{ const.account_id }}`).

| Input | Result |
| --- | --- |
| Order (`purchasedAt`, `fan`, `salesChannel`, or `tickets` with `event`) | `{ type: "order", urn, data }`, where `data` is the body of `POST /v1/orders`: `{ order, source, attendees? }` |
| Array of orders | Array of results, in the same order |
| The DICE app's **List orders** output `{ rows, page, pageInfo }` | `{ orders: [...], page, pageInfo, totalCount? }` |
| A raw GraphQL connection `{ edges: [{ node }], pageInfo }` | `{ orders: [...], pageInfo }` |

A sold ticket on its own is refused (pass its order). Events and ticket types are named and
refused until they convert. Errors name the place in the input (`data.rows[1]: …`).

### URNs

`urn:1:<companyId>:<connectionId>:<path>`, each DICE id one URI-encoded segment, exactly as
the Cohost app's **Create URN** builds them:

| Resource | Path |
| --- | --- |
| Order | `/orders/<order id>`, e.g. `/orders/T3JkZXI6NjE1MjI4MDU%3D` |
| Event (`order.event_urn`, `order.contextId`) | `/events/<event id>` |
| Offering (`items[].offeringId`) | `/events/<event id>/ticket_types/<ticket type id>`, the URN DICE ticket types are mapped by |
| Ticket holder (`attendees[].urn`) | `/tickets/<ticket id>` |

The connection must be the one the DICE events were mapped through, or the event and its
tickets will not resolve.

### Orders: `{ order, source, attendees? }`

- `order.orderNumber`: the number inside DICE's Relay id (`T3JkZXI6NjE1MjI4MDU=` is
  `Order:61522805` → `61522805`). **Order Number Prefix** (Advanced settings) puts text in front
  (`DICE-61522805`); the URN and source id keep DICE's id, so a re-sync matches the same order.
- `order.customer`: the fan (names trimmed, email, phone). `agreements.emailOptIn` is the
  fan's `optInPartners`. `created` is `purchasedAt`.
- `order.items`: one per ticket, quantity 1, id = the DICE ticket id, named by its ticket type.
  The ticket's QR `code` is the item's barcode, with or without Enrich: `meta.barcode`, plus a
  one-slot `meta.attendees: [{ barcodes: [code] }]`. Cohost merges free items of one ticket type
  into a single item and keeps only the first item's `meta.barcode`, but it concatenates the
  `meta.attendees` slots, so every ticket's attendee keeps its own code.
- `order.coupons`: `[{ code: promoCode }]` when the order used a promo.
- `order.status`: `placed`; `refunded` once every ticket is in the order's `returns`.
- `source`: `system: "dice"`, `externalId` (DICE's order id, raw), `eventId`, `urn`, and the
  raw order as `payload`. DICE orders have no status or last-modified time (`null`).
- `attendees`: only with **Enrich for insert**. One per ticket, bound by the ticket id: the
  holder (or `null`, and Cohost uses the buyer), the QR `code` as its barcode, `attending`
  or `refunded` (returned). DICE does no check-in. They replace the items' barcode-only slots.

### Money

DICE reports integer cents of the event's currency, per order and per ticket:

| DICE | Cohost |
| --- | --- |
| `fullPrice` (face value) | `cost` / `subtotal` |
| `SALES_TAX` lines of `fees` (promoter + DICE) | `tax` |
| `commission` + `diceCommission`, less the tax | `fee` |
| `total` below face value + commissions (a promo) | the gap is `discount` |
| `total` above face value + commissions | the excess is `fee` |

`gross = cost + fee - discount` and `total = gross + tax`, so Cohost's total always equals
DICE's `total`. Without `total` (restricted access), the total is face value plus commissions.

## Development

```bash
npm install && npm run check && npm test && npm run build
```
