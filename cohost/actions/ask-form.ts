import type { ActionDefinition } from "@w6w/types";
import { CohostApiError, CohostClient } from "../lib/client.ts";
import { formIdParam, formsPath, instantOf, requiredTarget, resolveFormFields, type TargetInput, targetParams } from "../lib/forms.ts";
import { FORM_ASK_OUTPUT } from "../lib/outputs.ts";

interface Input extends TargetInput {
  formId: string;
  ask?: string;
  required?: boolean;
  review?: boolean;
  holdCheckIn?: boolean;
  holdTickets?: boolean;
  appliesFrom?: string;
}

interface AskRow extends Record<string, unknown> {
  formId: string;
  ask: string;
  inherited: boolean;
}

/**
 * POST /forms/{formId}/attachments — from then on Cohost works out who owes the form.
 *
 * Asking the same twice is not an error: the existing ask comes back with `alreadyAsked: true`
 * and its settings as they are (change them with update-form-ask).
 */
const askForm: ActionDefinition<Input> = {
  key: "ask-form",
  type: "perform",
  resource: "form",
  title: "Ask Form",
  description: "Attach a form to an event, ticket type, order, attendee, organizer, channel or person, so that they are asked.",
  idempotent: true,
  params: [
    formIdParam({ required: true }),
    ...targetParams({ types: ["event", "ticket", "order", "attendee", "user", "organizer", "channel"] }),
    {
      key: "ask",
      label: "Who answers",
      type: "select",
      hint: "Blank asks every ticket holder of an event or ticket type, and any other target itself.",
      options: [
        { value: "attendee", label: "Every ticket holder (event, ticket type or order)" },
        { value: "order", label: "Every order, once (event or ticket type)" },
        { value: "self", label: "The target itself, once" },
        { value: "manual", label: "No one until Send Form (event only)" },
      ],
    },
    { key: "required", label: "Required", type: "boolean", default: true },
    { key: "review", label: "I accept each answer", type: "boolean", default: false, hint: "An answer counts only once you accept it." },
    {
      key: "holdCheckIn",
      label: "No check-in until it is complete",
      type: "boolean",
      default: false,
      hint: "Needs a required form asked of ticket holders or orders.",
    },
    {
      key: "holdTickets",
      label: "No tickets until it is complete",
      type: "boolean",
      default: false,
      hint: "Same conditions. Tickets sent before this step runs are not called back.",
    },
    { key: "appliesFrom", label: "Only orders from", type: "datetime", hint: "Blank includes the orders you already have." },
  ],
  output: [...FORM_ASK_OUTPUT, { key: "alreadyAsked", type: "boolean", label: "Was asked before this step" }],

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    const target = requiredTarget(input);
    const ask = input.ask || (/^(evt|off)_/.test(target) ? "attendee" : "self");
    ctx.log("info", "asking form", { formId: input.formId, target, ask });
    const client = new CohostClient(ctx);
    try {
      const created = await client.request<Record<string, unknown>>(formsPath(input.formId, "attachments"), {
        method: "POST",
        body: {
          target,
          ask,
          required: input.required,
          review: input.review,
          holdCheckIn: input.holdCheckIn,
          holdTickets: input.holdTickets,
          appliesFrom: instantOf("Only orders from", input.appliesFrom),
        },
      });
      return { ...created, alreadyAsked: false };
    } catch (error) {
      if (!(error instanceof CohostApiError && error.code === "FORM_ALREADY_ATTACHED")) throw error;
      // By target, not by form: a channel listing resolves to the organizer's own event.
      const rows = await client.request<AskRow[]>("/forms/attachments", { query: { target } });
      const existing = rows.find((row) => row.formId === input.formId.trim() && row.ask === ask && !row.inherited);
      if (!existing) throw error;
      const { formName: _form, targetName: _target, inherited: _inherited, ...rest } = existing;
      return { ...rest, alreadyAsked: true };
    }
  },
};

export default askForm;
