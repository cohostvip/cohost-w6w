import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { ANSWERING, formIdParam, formsPath, requiredTarget, resolveFormFields, type TargetInput, targetParams } from "../lib/forms.ts";

interface Input extends TargetInput {
  formId: string;
  reason: string;
}

/** PUT /forms/{formId}/exemptions — fails with FORM_NOT_OWED when the form is not asked there. */
const exemptFromForm: ActionDefinition<Input> = {
  key: "exempt-from-form",
  type: "perform",
  resource: "form",
  title: "Exempt From Form",
  description: "Let an order, attendee or person off a form they are asked to answer.",
  idempotent: true,
  params: [
    formIdParam({ required: true }),
    ...targetParams({ types: ANSWERING }),
    { key: "reason", label: "Reason", type: "string", required: true },
  ],
  output: [{ key: "id", type: "string", label: "Exemption ID" }],

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    const subject = requiredTarget(input, ANSWERING);
    ctx.log("info", "exempting from form", { formId: input.formId, subject });
    return new CohostClient(ctx).request(formsPath(input.formId, "exemptions"), {
      method: "PUT",
      body: { subject, reason: input.reason },
    });
  },
};

export default exemptFromForm;
