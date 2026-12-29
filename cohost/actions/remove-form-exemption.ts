import type { ActionDefinition } from "@w6w/types";
import { formIdParam, formsPath, removeOnce, resolveFormFields } from "../lib/forms.ts";

interface Input {
  formId: string;
  exemptionId: string;
}

/** DELETE /forms/{formId}/exemptions/{exemptionId}. */
const removeFormExemption: ActionDefinition<Input> = {
  key: "remove-form-exemption",
  type: "perform",
  resource: "form",
  title: "Remove Form Exemption",
  description: "Ask someone again after they were let off a form.",
  idempotent: true,
  params: [
    formIdParam({ required: true }),
    { key: "exemptionId", label: "Exemption ID", type: "string", required: true, hint: "From Exempt From Form or List Form Requirements." },
  ],
  output: [
    { key: "removed", type: "boolean", label: "Removed now (false when it was gone already)" },
    { key: "id", type: "string", label: "Exemption ID" },
  ],

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    ctx.log("info", "removing form exemption", { formId: input.formId, exemptionId: input.exemptionId });
    const path = formsPath(input.formId, "exemptions", input.exemptionId);
    return { ...(await removeOnce(ctx, path, "FORM_EXEMPTION_NOT_FOUND")), id: input.exemptionId };
  },
};

export default removeFormExemption;
