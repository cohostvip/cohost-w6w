import type { ActionDefinition } from "@w6w/types";
import { formsPath, removeOnce } from "../lib/forms.ts";

interface Input {
  linkId: string;
}

/** DELETE /forms/links/{linkId}. */
const revokeFormLink: ActionDefinition<Input> = {
  key: "revoke-form-link",
  type: "perform",
  resource: "form",
  title: "Revoke Form Link",
  description: "Stop a personal link from working.",
  idempotent: true,
  params: [
    { key: "linkId", label: "Link ID", type: "string", required: true },
  ],
  output: [
    { key: "removed", type: "boolean", label: "Removed now (false when it was gone already)" },
    { key: "id", type: "string", label: "Link ID" },
  ],

  async execute(input, ctx) {
    ctx.log("info", "revoking form link", { linkId: input.linkId });
    return { ...(await removeOnce(ctx, formsPath("links", input.linkId), "FORM_LINK_NOT_FOUND")), id: input.linkId };
  },
};

export default revokeFormLink;
