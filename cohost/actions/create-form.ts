import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { CONTENT_PARAMS, contentOf, type FormContentInput } from "../lib/forms.ts";
import { FORM_DRAFT_OUTPUT } from "../lib/outputs.ts";

interface Input extends FormContentInput {
  name: string;
}

/** POST /forms — a new form with its first draft; `issues` lists what still stops it from being published. */
const createForm: ActionDefinition<Input> = {
  key: "create-form",
  type: "perform",
  resource: "form",
  title: "Create Form",
  description: "Create a form as a draft. Publish it before asking anyone.",
  idempotent: false,
  params: [
    { key: "name", label: "Name", type: "string", required: true, hint: "Only you see it." },
    ...CONTENT_PARAMS.required,
    ...CONTENT_PARAMS.optional,
  ],
  output: FORM_DRAFT_OUTPUT,

  async execute(input, ctx) {
    ctx.log("info", "creating form");
    return new CohostClient(ctx).request("/forms", { method: "POST", body: { name: input.name.trim(), ...contentOf(input) } });
  },
};

export default createForm;
