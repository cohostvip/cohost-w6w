/**
 * Forms: the documents, waivers and questionnaires an organizer asks people to complete, and the
 * responses they send back. A form is edited as a draft and published as numbered versions; it is
 * attached to a target (an event, a ticket, an order, …) to say who must complete it.
 *
 * The respondent's own routes (opening a link, sending answers) are not here: they take the
 * respondent's link, not an app's sign-in.
 */
import {
  cursor,
  datetime,
  endpoint,
  flag,
  id,
  json,
  longText,
  multi,
  out,
  pages,
  select,
  text,
} from "../lib/endpoint.ts";
import { FORM_RESPONSE_OUTPUT } from "../lib/outputs.ts";
import { EVENT_STATUS_OPTIONS, paginatedOutput } from "../lib/params.ts";
import { TARGET_HINT } from "../lib/target.ts";

const formId = id("form", "Form ID");
const responseId = id("response", "Response ID", { collection: "formSubmissions" });
const target = id("target", "Target", { format: "target", hint: TARGET_HINT });
const subject = id("subject", "Person or Order", {
  format: "target",
  hint: "ord_ order, att_ attendee or usr_ person: prefixed ID or URN.",
});
const optionalForm = text("form", "Form ID", { as: "formId", row: "scope" });
const optionalTarget = text("target", "Target", { format: "target", row: "scope", hint: TARGET_HINT });

const formOutput = [
  out.s("id", "Form ID"),
  out.s("name", "Name"),
  out.n("publishedVersion", "Published version (null while a draft)"),
  out.n("draftVersion", "Draft version (null without one)"),
  out.b("allowMultipleSubmissions", "Can be answered more than once"),
  out.n("attachmentCount", "Places it is attached to"),
  out.s("createdAt", "Created"),
  out.s("updatedAt", "Updated"),
  out.s("archivedAt", "Archived (null while active)"),
];
/** A form with the content of one of its versions. */
const contentOutput = [
  ...formOutput,
  out.n("version", "Version"),
  out.s("status", "Status"),
  out.s("title", "Title"),
  out.o("form", "Fields"),
  out.o("ui", "Layout"),
  out.o("documents", "Documents"),
];
const draftOutput = [...contentOutput, out.a("issues", "What stops it from being published")];
const attachmentOutput = [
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
  out.s("appliesFrom", "Applies from"),
];
const ASK_OPTIONS = [
  ["attendee", "Every attendee"],
  ["order", "Each order, once"],
  ["self", "The target itself"],
  ["manual", "Only those you send it to (events only)"],
] as const;
const definition = (required: boolean) => [
  json("definition", "Fields", { as: "form", required, hint: "JSON Schema of the questions: { type: \"object\", properties: { … }, additionalProperties: false }." }),
  json("ui", "Layout", { required, hint: "JSON Forms UI schema: { type: \"VerticalLayout\", elements: [ … ] }." }),
];
const definitionExtras = [
  text("title", "Title", { hint: "What the person sees at the top." }),
  json("documents", "Documents", { advanced: true, hint: "Documents to read or sign, by key." }),
  json("translations", "Translations", { advanced: true, hint: "Texts by language code." }),
];
const attachmentRules = [
  flag("required", "Required"),
  flag("review", "Needs Review", { hint: "You accept each response before it counts." }),
  flag("holdTickets", "Hold Tickets", { hint: "Tickets are not sent until the form is complete." }),
  flag("holdCheckIn", "Hold Check-in", { hint: "Check-in is refused until the form is complete." }),
  datetime("appliesFrom", "Applies From", { advanced: true, hint: "Only orders created from this time on." }),
];

export default [
  // definitions
  endpoint({
    key: "list-forms",
    resource: "form",
    title: "List Forms",
    description: "List your company's forms.",
    endpoint: "GET /forms",
    params: [text("search", "Search", { as: "q", hint: "Part of the name." }), flag("archived", "Archived"), cursor],
    list: "forms",
    output: [out.results("Forms", formOutput), out.nextCursor],
  }),
  endpoint({
    key: "get-form",
    resource: "form",
    title: "Get Form",
    description: "Fetch a form with its published questions, or its draft while nothing is published.",
    endpoint: "GET /forms/{form}",
    params: [formId],
    output: contentOutput,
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
      flag("allowMultipleSubmissions", "Allow Several Responses", { hint: "The same person can answer more than once." }),
    ],
    output: draftOutput,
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
      flag("allowMultipleSubmissions", "Allow Several Responses"),
    ],
    output: formOutput,
  }),
  endpoint({
    key: "get-form-draft",
    resource: "form",
    title: "Get Form Draft",
    description: "Fetch the unpublished version of a form's questions.",
    endpoint: "GET /forms/{form}/draft",
    params: [formId],
    output: draftOutput,
  }),
  endpoint({
    key: "update-form-draft",
    resource: "form",
    title: "Update Form Draft",
    description: "Replace a form's draft questions. Nothing changes for respondents until you publish.",
    endpoint: "PUT /forms/{form}/draft",
    params: [formId, ...definition(true), ...definitionExtras],
    output: draftOutput,
  }),
  endpoint({
    key: "publish-form",
    resource: "form",
    title: "Publish Form",
    description: "Publish a form's draft as its next version.",
    endpoint: "POST /forms/{form}/publish",
    params: [
      formId,
      flag("requireResubmission", "Ask Everyone Again", { hint: "People who already answered must answer the new version." }),
    ],
    output: contentOutput,
  }),
  endpoint({
    key: "get-form-version",
    resource: "form",
    title: "Get Form Version",
    description: "Fetch one published version of a form.",
    endpoint: "GET /forms/{form}/versions/{version}",
    params: [formId, id("version", "Version", { hint: "The version number, e.g. 2." })],
    output: contentOutput,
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
      ...attachmentRules,
    ],
    output: attachmentOutput,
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
      ...pages.map((p) => (p.key === "size" ? { ...p, hint: "Results per page, up to 100. 100 when empty." } : p)),
      select("ask", "Who Completes It", ASK_OPTIONS, { advanced: true }),
      select("required", "Required", [["true", "Required only"], ["false", "Optional only"]], { advanced: true }),
    ],
    // The API returns every attachment at once when no size is sent.
    query: { size: "100" },
    list: "results",
    output: [out.results("Attachments", attachmentOutput), ...out.pagination, out.b("pagination.hasMore", "Has more pages")],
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
      ...pages,
    ],
    // Drafts too: without it the API lists only live and ended events.
    query: { mode: "edit" },
    list: "results",
    output: paginatedOutput("Events"),
  }),
  endpoint({
    key: "update-form-attachment",
    resource: "form",
    title: "Update Form Attachment",
    description: "Change the rules of a form attached to a target.",
    endpoint: "PATCH /forms/attachments/{attachment}",
    params: [id("attachment", "Attachment ID"), ...attachmentRules],
    otherFields: true,
    output: attachmentOutput,
  }),
  endpoint({
    key: "delete-form-attachment",
    resource: "form",
    title: "Detach Form",
    description: "Stop asking for a form on a target. Responses already sent are kept.",
    endpoint: "DELETE /forms/attachments/{attachment}",
    params: [id("attachment", "Attachment ID")],
    output: out.deleted,
  }),
  endpoint({
    key: "ask-for-form",
    resource: "form",
    title: "Ask for Form",
    description: "Require a form from particular orders, attendees or people.",
    endpoint: "POST /forms/{form}/ask",
    params: [
      formId,
      id("targets", "People or Orders", { format: "targets", hint: "Up to 100, comma-separated: ord_, att_ or usr_ IDs, or URNs." }),
    ],
    output: [
      out.s("formId", "Form ID"),
      out.a("asked", "Asked (target, alreadyAsked, status)"),
      out.a("failed", "Failed (target, code, message)"),
    ],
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
      datetime("expiresAt", "Link Expires", { hint: "30 days from now when empty, at most 365." }),
    ],
    output: [
      out.s("formId", "Form ID"),
      out.s("target", "Person or order"),
      out.b("alreadyAsked", "Was already asked"),
      out.s("status", "Status"),
      out.o("link", "Link"),
      out.s("link.id", "Link ID"),
      out.s("link.url", "Link address"),
      out.s("link.expiresAt", "Link expires"),
    ],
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
      datetime("expiresAt", "Expires", { hint: "30 days from now when empty, at most 365." }),
    ],
    output: [
      out.s("id", "Link ID"),
      out.s("url", "Link (shown only now)"),
      out.s("token", "Token (shown only now)"),
      out.s("expiresAt", "Expires"),
    ],
  }),
  endpoint({
    key: "list-form-links",
    resource: "form",
    title: "List Form Links",
    description: "List the form links created for a person or order.",
    endpoint: "GET /forms/links",
    params: [subject],
    list: "",
    output: [out.results("Links")],
  }),
  endpoint({
    key: "delete-form-link",
    resource: "form",
    title: "Revoke Form Link",
    description: "Revoke a form link so it stops working.",
    endpoint: "DELETE /forms/links/{link}",
    params: [id("link", "Link ID")],
    output: out.deleted,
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
      cursor,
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
        out.s("exemptionId", "Exemption ID"),
      ]),
      out.o("totals", "Totals by status"),
      out.nextCursor,
    ],
  }),
  endpoint({
    key: "exempt-from-form",
    resource: "form",
    title: "Exempt from Form",
    description: "Excuse a person or order from completing a form.",
    endpoint: "PUT /forms/{form}/exemptions",
    params: [formId, subject, id("reason", "Reason")],
    output: [out.s("id", "Exemption ID")],
  }),
  endpoint({
    key: "delete-form-exemption",
    resource: "form",
    title: "Remove Form Exemption",
    description: "Ask for a form again from someone who was excused.",
    endpoint: "DELETE /forms/{form}/exemptions/{exemption}",
    params: [formId, id("exemption", "Exemption ID")],
    output: out.deleted,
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
      cursor,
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
        out.s("createdAt", "Sent at"),
      ]),
      out.nextCursor,
    ],
  }),
  endpoint({
    key: "get-form-response",
    resource: "form-response",
    title: "Get Form Response",
    description: "Fetch a response with its answers, files and signatures.",
    endpoint: "GET /forms/submissions/{response}",
    params: [responseId],
    output: FORM_RESPONSE_OUTPUT,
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
        default: "accept",
      }),
      longText("note", "Note", { hint: "What to change. Required when requesting changes; the person sees it." }),
    ],
    output: [out.s("status", "Status")],
  }),
  endpoint({
    key: "delete-form-response-files",
    resource: "form-response",
    title: "Delete Form Response Files",
    description: "Permanently delete the files uploaded with a response. The answers stay.",
    endpoint: "DELETE /forms/submissions/{response}/files",
    params: [responseId, id("reason", "Reason")],
    output: [out.n("deleted", "Files deleted")],
  }),
];
