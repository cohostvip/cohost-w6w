import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { ANSWERING, EXPIRES_PARAM, expiresAtOf, formIdParam, requiredTarget, resolveFormFields, type TargetInput, targetParams } from "../lib/forms.ts";
import { FORM_NEW_LINK_OUTPUT } from "../lib/outputs.ts";

interface Input extends TargetInput {
  formId?: string;
  expiresInDays?: number;
}

/**
 * POST /forms/links — for one form, or for every form asked of the target. A repeat makes another
 * link. Anyone who has the link can answer, so it is never logged.
 */
const createFormLink: ActionDefinition<Input> = {
  key: "create-form-link",
  type: "perform",
  resource: "form",
  title: "Create Form Link",
  description: "Create a personal link to answer without signing in. It asks nothing new: use Send Form for that.",
  idempotent: false,
  params: [
    ...targetParams({ types: ANSWERING }),
    formIdParam({ hint: "Blank covers every form asked there." }),
    EXPIRES_PARAM,
  ],
  output: FORM_NEW_LINK_OUTPUT,

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    const subject = requiredTarget(input, ANSWERING);
    const formId = input.formId?.trim() || undefined;
    ctx.log("info", "creating form link", { subject, formId });
    return new CohostClient(ctx).request("/forms/links", {
      method: "POST",
      body: { subject, formId, expiresAt: expiresAtOf(input.expiresInDays) },
    });
  },
};

export default createFormLink;
