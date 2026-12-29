import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formIdParam, formsPath, resolveFormFields } from "../lib/forms.ts";
import { FORM_DRAFT_OUTPUT } from "../lib/outputs.ts";

interface Input {
  formId: string;
  which?: string;
  version?: number;
}

const versionOf = (version: unknown): string => {
  const n = Number(version);
  if (!Number.isInteger(n) || n < 1) throw new Error("Version number: required, a whole number from 1");
  return String(n);
};

/** GET /forms/{formId}, its /draft, or /versions/{number}. */
const getForm: ActionDefinition<Input> = {
  key: "get-form",
  type: "read",
  resource: "form",
  title: "Get Form",
  description: "Get a form with its questions: the published version, its draft, or an earlier version.",
  params: [
    formIdParam({ required: true }),
    {
      key: "which",
      label: "Version",
      type: "select",
      default: "current",
      options: [
        { value: "current", label: "Published (the draft while nothing is published)" },
        { value: "draft", label: "Draft" },
        { value: "number", label: "A version number" },
      ],
    },
    { key: "version", label: "Version number", type: "number", hint: "Only for a version number.", validation: { integer: true, min: 1 } },
  ],
  output: FORM_DRAFT_OUTPUT,

  resolveFields: resolveFormFields,

  async execute(input, ctx) {
    ctx.log("info", "getting form", { formId: input.formId, which: input.which });
    const rest = input.which === "draft" ? ["draft"] : input.which === "number" ? ["versions", versionOf(input.version)] : [];
    return new CohostClient(ctx).request(formsPath(input.formId, ...rest));
  },
};

export default getForm;
