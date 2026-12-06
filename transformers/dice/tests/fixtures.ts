/**
 * DICE orders in the shape the DICE app's `orders-list` returns them. Ids, amounts and fee
 * lines follow real orders; every person (names, emails, phones, fan ids) and every ticket
 * code is made up.
 */
import type { ConversionContext } from "../../../shared/context.ts";
import type { DiceOrder } from "../lib/types.ts";

export const context: ConversionContext = { companyId: "co_test_dice", connectionId: "conn_test_dice" };

export const URN = `urn:1:${context.companyId}:${context.connectionId}:`;

const buyer = {
  id: "000000000000000000000001",
  email: "fan@example.test",
  lastName: "Rivera ",
  firstName: "Alex",
  phoneNumber: "+15550100001",
  optInPartners: false,
};

/** A free RSVP: one ticket, no money, the buyer holds it (`salesChannel: FREE`). */
export const freeRsvp = (): DiceOrder => ({
  id: "T3JkZXI6NjE1MjI4MDU=",
  fan: { ...buyer },
  fees: [],
  event: { id: "RXZlbnQ6NjY5MTk0", name: " Partner Presents: Guest DJ 12/05", currency: "USD" },
  total: 0,
  tickets: [
    {
      id: "VGlja2V0OjM0NDYyODcyNw==",
      code: "R0000000000000a1",
      fees: [],
      total: 0,
      holder: { ...buyer },
      claimedAt: null,
      fullPrice: 0,
      commission: 0,
      ticketType: { id: "1459653", name: "Free RSVP before 11:30 PM" },
      diceCommission: 0,
    },
  ],
  quantity: 1,
  fullPrice: 0,
  promoCode: null,
  promoName: null,
  promoType: null,
  commission: 0,
  purchasedAt: "2026-12-05T23:58:37Z",
  salesChannel: "FREE",
  promoDiscount: null,
  diceCommission: 0,
});

/**
 * A paid order of two tickets of different types, one held by a friend: $10 face value each,
 * DICE's booking and processing fees on top (`total = fullPrice + commission + diceCommission`).
 */
export const paidPair = (): DiceOrder => ({
  id: "T3JkZXI6NDI0NTEyNTA=",
  purchasedAt: "2025-10-25T03:48:10Z",
  quantity: 2,
  salesChannel: "INTERNET",
  fullPrice: 2000,
  commission: 0,
  diceCommission: 266,
  total: 2266,
  event: { id: "RXZlbnQ6NTA2Njky", name: "Late Show", currency: "USD" },
  fan: { ...buyer, optInPartners: true },
  fees: [
    { category: "BOOKING", promoter: 0, dice: 200 },
    { category: "PROCESSING", promoter: 0, dice: 66 },
  ],
  promoCode: null,
  promoName: null,
  promoDiscount: null,
  promoType: null,
  tickets: [
    {
      id: "VGlja2V0OjMwOTM2OTUwNg==",
      code: "R0000000000000b1",
      fullPrice: 1000,
      commission: 0,
      diceCommission: 133,
      total: 1133,
      claimedAt: null,
      fees: [
        { category: "BOOKING", promoter: 0, dice: 100 },
        { category: "PROCESSING", promoter: 0, dice: 33 },
      ],
      ticketType: { id: "1056461", name: "General Admission" },
      holder: { ...buyer },
    },
    {
      id: "VGlja2V0OjMwOTM2OTUwNw==",
      code: "R0000000000000b2",
      fullPrice: 1000,
      commission: 0,
      diceCommission: 133,
      total: 1133,
      claimedAt: "2025-10-26T10:00:00Z",
      fees: [
        { category: "BOOKING", promoter: 0, dice: 100 },
        { category: "PROCESSING", promoter: 0, dice: 33 },
      ],
      ticketType: { id: "1097162", name: "Early Entry" },
      holder: {
        id: "000000000000000000000002",
        firstName: "Sam",
        lastName: "Lee",
        email: "friend@example.test",
        phoneNumber: null,
        optInPartners: false,
      },
    },
  ],
});

/**
 * A promo order with sales tax: the promoter's booking fee and the sales tax both ride in
 * `commission`, and DICE charged less than face value plus commissions — the gap is the discount.
 */
export const taxedPromo = (): DiceOrder => ({
  id: "T3JkZXI6NzAwMDAwMDE=",
  purchasedAt: "2026-11-01T18:00:00Z",
  quantity: 1,
  salesChannel: "INTERNET",
  fullPrice: 2500,
  commission: 400,
  diceCommission: 150,
  total: 2550,
  event: { id: "RXZlbnQ6NjY5Mjcy", name: "Rooftop", currency: "usd" },
  fan: { ...buyer },
  fees: [
    { category: "BOOKING", promoter: 250, dice: 150 },
    { category: "SALES_TAX", promoter: 150, dice: 0 },
  ],
  promoCode: "SAVE5",
  promoName: "Five off",
  promoDiscount: 500,
  promoType: "discount",
  tickets: [
    {
      id: "VGlja2V0OjQwMDAwMDAwMQ==",
      code: "R0000000000000c1",
      fullPrice: 2500,
      commission: 400,
      diceCommission: 150,
      total: 2550,
      claimedAt: null,
      fees: [
        { category: "BOOKING", promoter: 250, dice: 150 },
        { category: "SALES_TAX", promoter: 150, dice: 0 },
      ],
      ticketType: { id: "1075947", name: "GA" },
      holder: null,
    },
  ],
});
