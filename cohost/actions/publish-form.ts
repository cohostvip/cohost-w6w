import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formIdParam, formsPath, resolveFormFields } from "../lib/forms.ts";
import { FORM_DETAIL_OUTPUT } from "../lib/outputs.ts";

interface Input {
  formId: string;
  requireResubmission?: boolean;
}

/** POST /forms/{formId}/publish. A repeat fails with FORM_NO_DRAFT: the draft is the published version by then. */
const publishForm: ActionDefinition<Input> = {
  key: "publish-form",
  type: "perform",
  resource: "form",
  title: "Publish Form",
  description: "Publish a form's draft. Fails with the list of issues when the draft is not complete.",
  idempotent: false,
  params: [
    formIdParam({ required: true }),
    {
      key: "requireResubmission",
      label: "Ask everyone again",
      type: "boolean",
      default: false,
      hint: "Also ask the people who answered an older version.",
    },
  ],
  output: FORM_DETAIL_OUTPUT,

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    ctx.log("info", "publishing form", { formId: input.formId });
    return new CohostClient(ctx).request(formsPath(input.formId, "publish"), {
      method: "POST",
      body: { requireResubmission: input.requireResubmission === true },
    });
  },
};

export default publishForm;
