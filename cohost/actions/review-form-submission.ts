import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formsPath } from "../lib/forms.ts";

interface Input {
  submissionId: string;
  decision: string;
  note?: string;
}

/** POST /forms/submissions/{submissionId}/review. Recording the same decision twice fails with FORM_ALREADY_REVIEWED. */
const reviewFormSubmission: ActionDefinition<Input> = {
  key: "review-form-submission",
  type: "perform",
  resource: "form",
  title: "Review Form Submission",
  description: "Accept what someone answered, or ask them for changes.",
  idempotent: false,
  params: [
    { key: "submissionId", label: "Submission ID", type: "string", required: true },
    {
      key: "decision",
      label: "Decision",
      type: "select",
      required: true,
      default: "accept",
      options: [
        { value: "accept", label: "Accept" },
        { value: "request_changes", label: "Ask for changes" },
      ],
    },
    { key: "note", label: "Note", type: "text", hint: "The respondent sees it. Needed when asking for changes." },
  ],
  output: [
    { key: "id", type: "string", label: "Submission ID" },
    { key: "status", type: "string", label: "Status (complete, changes_requested)" },
    { key: "reviewedAt", type: "string", label: "Reviewed (UTC)" },
    { key: "reviewNote", type: "string", label: "Note" },
  ],

  async execute(input, ctx) {
    const note = input.note?.trim() || undefined;
    if (input.decision === "request_changes" && !note) throw new Error("Note: say what needs to change");
    ctx.log("info", "reviewing form submission", { submissionId: input.submissionId, decision: input.decision });
    return new CohostClient(ctx).request(formsPath("submissions", input.submissionId, "review"), {
      method: "POST",
      body: { decision: input.decision, note },
    });
  },
};

export default reviewFormSubmission;
