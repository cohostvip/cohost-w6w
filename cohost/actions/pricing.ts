/** Your company's fee library, and price adjustments: promotions, coupons, calculated and dynamic prices. */
import { endpoint, flag, id, integer, json, longText, out, select, text } from "../lib/endpoint.ts";
import { TARGET_HINT } from "../lib/target.ts";
import { asCostComponent, newCostComponent, costComponentFields, costComponentOutput, optional } from "./event-operations.ts";

const feeId = id("costComponent", "Fee ID");
const adjustmentId = id("adjustment", "Price Adjustment ID");

const TYPES = ["coupon", "promotion", "calculated", "dynamic"];
const APPLICATIONS = [["at-display", "When prices are shown"], ["at-checkout", "At checkout"], ["baked-in", "Built into the price"]] as const;

const adjustmentFields = [
  id("name", "Name"),
  select("type", "Type", TYPES, { required: true, default: "promotion" }),
  select("application", "Applied", APPLICATIONS, { required: true, default: "at-checkout" }),
  json("effect", "Effect", {
    required: true,
    hint: '{ "kind": "percentage_off", "percent": 10 } or { "kind": "fixed_off", "amount": "USD,500" }. Also percentage_add, fixed_add, override_price, tiered, quantity_bundle.',
  }),
  json("targets", "Applies To", { required: true, hint: '[{ "urn": "…" }], with event, ticket or channel URNs.' }),
  longText("description", "Description", { advanced: true }),
  select("status", "Status", ["active", "inactive", "scheduled", "expired"]),
  json("conditions", "Conditions", { hint: 'e.g. { "code": "SUMMER", "effectiveTo": "2027-06-01T00:00:00Z", "minQuantity": 2 }' }),
  json("exclusions", "Except", { advanced: true, hint: '[{ "urn": "…" }]' }),
  select("effectBase", "Calculated On", ["subtotal", "list-price", "running-total"], { advanced: true }),
  select("stacking", "With Others", [["replace-within-category", "Replace others in its category"], ["stack", "Add up"]], {
    advanced: true,
  }),
  integer("priority", "Priority", { advanced: true }),
  text("category", "Category", { advanced: true, hint: "Empty: same as the type." }),
];
const adjustmentOutput = [
  out.s("id", "Price adjustment ID"),
  out.s("name", "Name"),
  out.s("type", "Type"),
  out.s("status", "Status"),
  out.s("application", "Applied"),
  out.o("effect", "Effect"),
  out.o("conditions", "Conditions"),
  out.o("targets", "Applies to"),
];

export default [
  endpoint({
    key: "list-fees",
    resource: "fee",
    title: "List Company Fees",
    description: "List the fees and taxes in your company's library.",
    endpoint: "GET /cost-components",
    params: [flag("enabled", "Only Those Turned On")],
    list: "",
    output: [out.results("Fees", costComponentOutput)],
  }),
  endpoint({
    key: "get-fee",
    resource: "fee",
    title: "Get Company Fee",
    description: "Fetch one fee or tax of your company's library.",
    endpoint: "GET /cost-components/{costComponent}",
    params: [feeId],
    output: costComponentOutput,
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
    output: costComponentOutput,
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
    output: costComponentOutput,
  }),
  endpoint({
    key: "delete-fee",
    resource: "fee",
    title: "Delete Company Fee",
    description: "Delete a fee or tax from your company's library.",
    endpoint: "DELETE /cost-components/{costComponent}",
    params: [feeId],
    output: out.deleted,
  }),

  endpoint({
    key: "list-price-adjustments",
    resource: "price-adjustment",
    title: "List Price Adjustments",
    description: "List promotions, coupons and other rules that change prices.",
    endpoint: "GET /pricing/adjustments",
    params: [
      select("type", "Type", TYPES, { row: "kind" }),
      select("status", "Status", ["active", "inactive", "scheduled", "expired"], { row: "kind" }),
      select("application", "Applied", APPLICATIONS, { advanced: true }),
      text("event", "Event", { as: "eventId", collection: "events" }),
      text("ticket", "Ticket", { as: "offeringId", collection: "tickets" }),
      text("target", "Target", { as: "targetUrn", advanced: true, hint: TARGET_HINT }),
      text("category", "Category", { advanced: true }),
    ],
    list: "",
    output: [out.results("Price adjustments", adjustmentOutput)],
  }),
  endpoint({
    key: "get-price-adjustment",
    resource: "price-adjustment",
    title: "Get Price Adjustment",
    description: "Fetch one price adjustment.",
    endpoint: "GET /pricing/adjustments/{adjustment}",
    params: [adjustmentId],
    output: adjustmentOutput,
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
      ...body,
    }),
    output: adjustmentOutput,
  }),
  endpoint({
    key: "update-price-adjustment",
    resource: "price-adjustment",
    title: "Update Price Adjustment",
    description: "Change a price adjustment, or turn it on or off.",
    endpoint: "PATCH /pricing/adjustments/{adjustment}",
    params: [adjustmentId, ...adjustmentFields.map(optional)],
    otherFields: true,
    output: adjustmentOutput,
  }),
  endpoint({
    key: "delete-price-adjustment",
    resource: "price-adjustment",
    title: "Delete Price Adjustment",
    description: "Delete a price adjustment.",
    endpoint: "DELETE /pricing/adjustments/{adjustment}",
    params: [adjustmentId],
    output: out.deleted,
  }),
  endpoint({
    key: "get-effective-fees",
    resource: "fee",
    title: "Get Effective Fees",
    description: "Fetch the fees that apply to an event after your rules.",
    endpoint: "GET /pricing/adjustments/effective-fees",
    params: [id("event", "Event", { as: "eventId", collection: "events" })],
    output: [out.a("appliedIds", "Rules applied"), out.a("fees", "Fees")],
  }),
];
