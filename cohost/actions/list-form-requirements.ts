import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formIdParam, resolveFormFields, type TargetInput, targetOf, targetParams, withSubjectId } from "../lib/forms.ts";
import { FORM_REQUIREMENT_OUTPUT } from "../lib/outputs.ts";
import type { OutputField } from "../lib/w6w-triggers.ts";

interface Input extends TargetInput {
  formId?: string;
  status?: string;
  cursor?: string;
}

/** GET /forms/requirements — one row per person, ticket or order and form, with the totals of the whole selection. */
const listFormRequirements: ActionDefinition<Input> = {
  key: "list-form-requirements",
  type: "read",
  resource: "form",
  title: "List Form Requirements",
  description: "List who has to answer a form and where each stands, 50 at a time.",
  params: [
    formIdParam({ hint: "Fill in the form, the target, or both." }),
    ...targetParams({ required: false }),
    {
      key: "status",
      label: "Status",
      type: "select",
      options: [
        { value: "missing", label: "Not answered" },
        { value: "in_review", label: "Waiting for your review" },
        { value: "changes_requested", label: "Changes requested" },
        { value: "complete", label: "Complete" },
        { value: "exempt", label: "Exempt" },
      ],
    },
    { key: "cursor", label: "Cursor", type: "string", hint: "nextCursor of the previous page." },
  ],
  output: [
    { key: "results", type: "array", label: "Requirements", items: FORM_REQUIREMENT_OUTPUT } as OutputField,
    { key: "totals", type: "object", label: "How many have each status" },
    { key: "nextCursor", type: "string", label: "Cursor of the next page (null on the last)" },
  ],

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    const target = targetOf(input);
    const formId = input.formId?.trim() || undefined;
    if (!formId && !target) throw new Error("Fill in the form, the target, or both");
    ctx.log("info", "listing form requirements", { formId, target, status: input.status });
    const page = await new CohostClient(ctx).request<{
      requirements: Array<{ subject?: unknown }>;
      totals: unknown;
      nextCursor: string | null;
    }>("/forms/requirements", { query: { formId, target, status: input.status, cursor: input.cursor } });
    return { results: page.requirements.map(withSubjectId), totals: page.totals, nextCursor: page.nextCursor };
  },
};

export default listFormRequirements;
