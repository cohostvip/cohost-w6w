/** Waitlists: one per target (an event, a ticket, …), with the people waiting on it. */
import { cursor, endpoint, flag, id, integer, json, out, select, text } from "../lib/endpoint.ts";
import { TARGET_HINT } from "../lib/target.ts";

const waitlistId = id("waitlist", "Waitlist ID");
const entryId = id("entry", "Entry ID");
const target = id("target", "Target", { format: "target", hint: TARGET_HINT });

const waitlistOutput = [
  out.s("id", "Waitlist ID"),
  out.s("target", "Target"),
  out.b("open", "Open"),
  out.n("maxPeople", "Most people (null = unlimited)"),
  out.n("maxTickets", "Most tickets (null = unlimited)"),
  out.a("questions", "Questions"),
];
const entryOutput = [
  out.s("id", "Entry ID"),
  out.s("name", "Name"),
  out.s("email", "Email"),
  out.s("phone", "Phone"),
  out.n("quantity", "Tickets wanted"),
  out.s("status", "Status"),
];
const entryStatus: ReadonlyArray<string> = ["waiting", "contacted"];

export default [
  endpoint({
    key: "list-waitlists",
    resource: "waitlist",
    title: "List Waitlists",
    description: "List the waitlists of a target. For an event, its tickets' waitlists too.",
    endpoint: "GET /waitlists",
    params: [target],
    list: "",
    output: [out.results("Waitlists", waitlistOutput)],
  }),
  endpoint({
    key: "create-waitlist",
    resource: "waitlist",
    title: "Create Waitlist",
    description: "Open a waitlist for an event, a ticket or another target.",
    endpoint: "POST /waitlists",
    params: [target],
    output: waitlistOutput,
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
        hint: 'The full list: [{ "kind": "text", "label": "…", "required": true }]. Kinds: text, long_text, choice, multi_choice (with options).',
      }),
    ],
    otherFields: true,
    output: waitlistOutput,
  }),
  endpoint({
    key: "list-waitlist-entries",
    resource: "waitlist",
    title: "List Waitlist Entries",
    description: "List the people on a waitlist, in the order they joined.",
    endpoint: "GET /waitlists/{waitlist}/entries",
    params: [waitlistId, select("status", "Status", entryStatus), cursor],
    list: "entries",
    output: [out.results("Entries", entryOutput), out.nextCursor],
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
      json("answers", "Answers", { hint: "By question ID." }),
    ],
    output: entryOutput,
  }),
  endpoint({
    key: "update-waitlist-entry",
    resource: "waitlist",
    title: "Update Waitlist Entry",
    description: "Mark a person as contacted, or back to waiting.",
    endpoint: "PATCH /waitlists/{waitlist}/entries/{entry}",
    params: [waitlistId, entryId, select("status", "Status", entryStatus, { required: true, default: "contacted" })],
    output: entryOutput,
  }),
  endpoint({
    key: "delete-waitlist-entry",
    resource: "waitlist",
    title: "Delete Waitlist Entry",
    description: "Remove a person from a waitlist, with their details and answers.",
    endpoint: "DELETE /waitlists/{waitlist}/entries/{entry}",
    params: [waitlistId, entryId],
    output: out.deleted,
  }),
];
