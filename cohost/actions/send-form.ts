import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { ANSWERING, EXPIRES_PARAM, expiresAtOf, formIdParam, formsPath, requiredTarget, resolveFormFields, type TargetInput, targetParams } from "../lib/forms.ts";
import { FORM_NEW_LINK_OUTPUT } from "../lib/outputs.ts";

interface Input extends TargetInput {
  formId: string;
  expiresInDays?: number;
}

/**
 * POST /forms/{formId}/send — asks the target, unless it is asked already, and makes a personal link.
 *
 * When the form was added to the target's event as "I will send it myself" (`manual`), the settings
 * chosen there apply; otherwise it is required and holds nothing. A repeat makes another link and
 * the earlier ones keep working, so it is a reminder, not an error. The link lets anyone who has it
 * answer, so it is never logged.
 */
const sendForm: ActionDefinition<Input> = {
  key: "send-form",
  type: "perform",
  resource: "form",
  title: "Send Form",
  description: "Ask one order, attendee or person to answer a form, and get the link to send them. Cohost does not email it.",
  idempotent: false,
  params: [
    formIdParam({ required: true }),
    ...targetParams({ types: ANSWERING }),
    EXPIRES_PARAM,
  ],
  output: [
    { key: "formId", type: "string", label: "Form ID" },
    { key: "target", type: "string", label: "Who it was sent to (json_id)" },
    { key: "alreadyAsked", type: "boolean", label: "Was asked before this step" },
    {
      key: "status",
      type: "string",
      label: "Status (missing, in_review, changes_requested, complete, exempt; null while the order is not active)",
    },
    { key: "link", type: "object", label: "Link" },
    ...FORM_NEW_LINK_OUTPUT.map((field) => ({ ...field, key: `link.${field.key}` })),
  ],

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    const target = requiredTarget(input, ANSWERING);
    ctx.log("info", "sending form", { formId: input.formId, target });
    return new CohostClient(ctx).request(formsPath(input.formId, "send"), {
      method: "POST",
      body: { target, expiresAt: expiresAtOf(input.expiresInDays) },
    });
  },
};

export default sendForm;
