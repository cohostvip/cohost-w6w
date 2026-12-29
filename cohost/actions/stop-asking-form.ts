import type { ActionDefinition } from "@w6w/types";
import { formsPath, removeOnce } from "../lib/forms.ts";

interface Input {
  askId: string;
}

/** DELETE /forms/attachments/{attachmentId}. */
const stopAskingForm: ActionDefinition<Input> = {
  key: "stop-asking-form",
  type: "perform",
  resource: "form",
  title: "Stop Asking Form",
  description: "Stop asking a form somewhere. Answers already given are kept.",
  idempotent: true,
  params: [
    { key: "askId", label: "Ask ID", type: "string", required: true, hint: "From Ask Form or List Form Asks." },
  ],
  output: [
    { key: "removed", type: "boolean", label: "Removed now (false when it was gone already)" },
    { key: "id", type: "string", label: "Ask ID" },
  ],

  async execute(input, ctx) {
    ctx.log("info", "stopping form ask", { askId: input.askId });
    return { ...(await removeOnce(ctx, formsPath("attachments", input.askId), "FORM_ATTACHMENT_NOT_FOUND")), id: input.askId };
  },
};

export default stopAskingForm;
