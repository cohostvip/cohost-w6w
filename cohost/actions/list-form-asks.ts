import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formIdParam, resolveFormFields, type TargetInput, targetOf, targetParams } from "../lib/forms.ts";
import { FORM_ASK_OUTPUT } from "../lib/outputs.ts";
import type { OutputField } from "../lib/w6w-triggers.ts";

interface Input extends TargetInput {
  formId?: string;
  under?: boolean;
}

const ITEMS: OutputField[] = [
  ...FORM_ASK_OUTPUT,
  { key: "formName", type: "string", label: "Form" },
  { key: "targetName", type: "string", label: "Target name" },
  { key: "inherited", type: "boolean", label: "Comes from above the target (its event or order)" },
];

/** GET /forms/attachments — by form, or by target (with what it inherits from its event). */
const listFormAsks: ActionDefinition<Input> = {
  key: "list-form-asks",
  type: "read",
  resource: "form",
  title: "List Form Asks",
  description: "List where a form is asked, or which forms are asked of a target.",
  params: [
    formIdParam({ hint: "Where this form is asked. Fill in the form or the target, not both." }),
    ...targetParams({ required: false, hint: "What is asked there." }),
    { key: "under", label: "Include its ticket types and orders", type: "boolean", default: false, hint: "Only for an event." },
  ],
  output: [{ key: "results", type: "array", label: "Asks", items: ITEMS } as OutputField],

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    const target = targetOf(input);
    const formId = input.formId?.trim() || undefined;
    if (Boolean(formId) === Boolean(target)) throw new Error("Fill in either the form or the target");
    ctx.log("info", "listing form asks", { formId, target });
    const results = await new CohostClient(ctx).request<unknown[]>("/forms/attachments", {
      query: { formId, target, under: target && input.under ? true : undefined },
    });
    return { results };
  },
};

export default listFormAsks;
