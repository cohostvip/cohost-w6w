import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { ANSWERING, requiredTarget, type TargetInput, targetParams } from "../lib/forms.ts";
import { FORM_LINK_OUTPUT } from "../lib/outputs.ts";
import type { OutputField } from "../lib/w6w-triggers.ts";

interface Input extends TargetInput {}

/** GET /forms/links — never includes `url` or `token`; only the step that made a link returned them. */
const listFormLinks: ActionDefinition<Input> = {
  key: "list-form-links",
  type: "read",
  resource: "form",
  title: "List Form Links",
  description: "List the personal links of an order, attendee or person. The links themselves are not shown again.",
  params: [
    ...targetParams({ types: ANSWERING }),
  ],
  output: [{ key: "results", type: "array", label: "Links", items: FORM_LINK_OUTPUT } as OutputField],

  async execute(input, ctx) {
    const subject = requiredTarget(input, ANSWERING);
    ctx.log("info", "listing form links", { subject });
    return { results: await new CohostClient(ctx).request<unknown[]>("/forms/links", { query: { subject } }) };
  },
};

export default listFormLinks;
