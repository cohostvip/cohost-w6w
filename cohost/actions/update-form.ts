import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formIdParam, formsPath, resolveFormFields } from "../lib/forms.ts";
import { FORM_OUTPUT } from "../lib/outputs.ts";

interface Input {
  formId: string;
  name?: string;
  archived?: boolean;
}

/** PATCH /forms/{formId} — its name and whether it is archived. Its questions change with save-form-draft. */
const updateForm: ActionDefinition<Input> = {
  key: "update-form",
  type: "perform",
  resource: "form",
  title: "Update Form",
  description: "Rename, archive or restore a form. An archived form stops asking people until it is restored.",
  idempotent: true,
  params: [
    formIdParam({ required: true }),
    { key: "name", label: "Name", type: "string" },
    { key: "archived", label: "Archived", type: "boolean", hint: "Yes archives the form, No restores it." },
  ],
  output: FORM_OUTPUT,

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    const body = { name: input.name?.trim() || undefined, archived: input.archived };
    if (body.name === undefined && body.archived === undefined) throw new Error("Nothing to change: fill in the name or Archived");
    ctx.log("info", "updating form", { formId: input.formId, archived: input.archived });
    return new CohostClient(ctx).request(formsPath(input.formId), { method: "PATCH", body });
  },
};

export default updateForm;
