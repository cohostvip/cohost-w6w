import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formIdParam, resolveFormFields, type TargetInput, targetOf, targetParams, withSubjectId } from "../lib/forms.ts";
import { FORM_SUBMISSION_SUMMARY_OUTPUT } from "../lib/outputs.ts";
import type { OutputField } from "../lib/w6w-triggers.ts";

interface Input extends TargetInput {
  formId?: string;
  status?: string;
  includeReplaced?: boolean;
  cursor?: string;
}

/** GET /forms/submissions. */
const listFormSubmissions: ActionDefinition<Input> = {
  key: "list-form-submissions",
  type: "read",
  resource: "form",
  title: "List Form Submissions",
  description: "List the answers people sent, newest first, 50 at a time, without the answers themselves.",
  params: [
    formIdParam(),
    ...targetParams({ required: false }),
    {
      key: "status",
      label: "Status",
      type: "select",
      options: [
        { value: "in_review", label: "Waiting for your review" },
        { value: "changes_requested", label: "Changes requested" },
        { value: "complete", label: "Complete" },
      ],
    },
    { key: "includeReplaced", label: "Include replaced answers", type: "boolean", default: false },
    { key: "cursor", label: "Cursor", type: "string", hint: "nextCursor of the previous page." },
  ],
  output: [
    { key: "results", type: "array", label: "Submissions", items: FORM_SUBMISSION_SUMMARY_OUTPUT } as OutputField,
    { key: "nextCursor", type: "string", label: "Cursor of the next page (null on the last)" },
  ],

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    const target = targetOf(input);
    ctx.log("info", "listing form submissions", { formId: input.formId, target, status: input.status });
    const page = await new CohostClient(ctx).request<{ submissions: Array<{ subject?: unknown }>; nextCursor: string | null }>(
      "/forms/submissions",
      {
        query: {
          formId: input.formId?.trim(),
          target,
          status: input.status,
          includeReplaced: input.includeReplaced,
          cursor: input.cursor,
        },
      },
    );
    return { results: page.submissions.map(withSubjectId), nextCursor: page.nextCursor };
  },
};

export default listFormSubmissions;
