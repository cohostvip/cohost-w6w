import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { CONTENT_PARAMS, contentOf, type FormContentInput, formIdParam, formsPath, resolveFormFields } from "../lib/forms.ts";
import { FORM_DRAFT_OUTPUT } from "../lib/outputs.ts";

interface Input extends FormContentInput {
  formId: string;
}

/** PUT /forms/{formId}/draft — replaces the whole draft, or starts one after the published version. */
const saveFormDraft: ActionDefinition<Input> = {
  key: "save-form-draft",
  type: "perform",
  resource: "form",
  title: "Save Form Draft",
  description: "Replace a form's draft. People keep answering the published version until you publish.",
  idempotent: true,
  params: [
    formIdParam({ required: true }),
    ...CONTENT_PARAMS.required,
    ...CONTENT_PARAMS.optional,
  ],
  output: FORM_DRAFT_OUTPUT,

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    ctx.log("info", "saving form draft", { formId: input.formId });
    return new CohostClient(ctx).request(formsPath(input.formId, "draft"), { method: "PUT", body: contentOf(input) });
  },
};

export default saveFormDraft;
