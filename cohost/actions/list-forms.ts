import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { FORM_OUTPUT } from "../lib/outputs.ts";
import type { OutputField } from "../lib/w6w-triggers.ts";

interface Input {
  q?: string;
  archived?: boolean;
  cursor?: string;
}

/** GET /forms — the company's forms without their content, as `{ results, nextCursor }`. */
const listForms: ActionDefinition<Input> = {
  key: "list-forms",
  type: "read",
  resource: "form",
  title: "List Forms",
  description: "List your forms, newest first, 50 at a time.",
  params: [
    { key: "q", label: "Name contains", type: "string" },
    { key: "archived", label: "Archived forms", type: "boolean", default: false, hint: "List the archived forms instead." },
    { key: "cursor", label: "Cursor", type: "string", hint: "nextCursor of the previous page." },
  ],
  output: [
    { key: "results", type: "array", label: "Forms", items: FORM_OUTPUT } as OutputField,
    { key: "nextCursor", type: "string", label: "Cursor of the next page (null on the last)" },
  ],

  async execute(input, ctx) {
    ctx.log("info", "listing forms", { archived: input.archived === true });
    const page = await new CohostClient(ctx).request<{ forms: unknown[]; nextCursor: string | null }>("/forms", {
      query: { q: input.q, archived: input.archived, cursor: input.cursor },
    });
    return { results: page.forms, nextCursor: page.nextCursor };
  },
};

export default listForms;
