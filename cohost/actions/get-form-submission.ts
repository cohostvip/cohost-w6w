import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formsPath, withSubjectId } from "../lib/forms.ts";
import { FORM_SUBMISSION_OUTPUT } from "../lib/outputs.ts";

interface Input {
  submissionId: string;
}

/** GET /forms/submissions/{submissionId}. The files are listed, not downloaded. */
const getFormSubmission: ActionDefinition<Input> = {
  key: "get-form-submission",
  type: "read",
  resource: "form",
  title: "Get Form Submission",
  description: "Get what someone answered, with the questions they were asked, the record of signing and the list of files.",
  params: [
    { key: "submissionId", label: "Submission ID", type: "string", required: true },
  ],
  output: FORM_SUBMISSION_OUTPUT,

  async execute(input, ctx) {
    ctx.log("info", "getting form submission", { submissionId: input.submissionId });
    return withSubjectId(
      await new CohostClient(ctx).request<{ subject?: unknown }>(formsPath("submissions", input.submissionId)),
    );
  },
};

export default getFormSubmission;
