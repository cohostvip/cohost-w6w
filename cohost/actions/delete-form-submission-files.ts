import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formsPath } from "../lib/forms.ts";

interface Input {
  submissionId: string;
  reason: string;
}

/** DELETE /forms/submissions/{submissionId}/files — the answers and the record of signing stay. */
const deleteFormSubmissionFiles: ActionDefinition<Input> = {
  key: "delete-form-submission-files",
  type: "perform",
  resource: "form",
  title: "Delete Form Submission Files",
  description: "Delete the files someone uploaded, such as an ID photo you no longer need. The answers stay. This cannot be undone.",
  idempotent: true,
  params: [
    { key: "submissionId", label: "Submission ID", type: "string", required: true },
    { key: "reason", label: "Reason", type: "string", required: true, hint: "Kept with the submission." },
  ],
  output: [
    { key: "deleted", type: "number", label: "Files deleted" },
    { key: "id", type: "string", label: "Submission ID" },
  ],

  async execute(input, ctx) {
    ctx.log("info", "deleting form submission files", { submissionId: input.submissionId });
    const { deleted } = await new CohostClient(ctx).request<{ deleted: number }>(
      formsPath("submissions", input.submissionId, "files"),
      { method: "DELETE", body: { reason: input.reason } },
    );
    return { deleted, id: input.submissionId };
  },
};

export default deleteFormSubmissionFiles;
