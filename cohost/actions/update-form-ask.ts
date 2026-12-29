import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { formsPath, instantOf } from "../lib/forms.ts";
import { FORM_ASK_OUTPUT } from "../lib/outputs.ts";

interface Input {
  askId: string;
  required?: boolean;
  review?: boolean;
  holdCheckIn?: boolean;
  holdTickets?: boolean;
  appliesFrom?: string;
  clearAppliesFrom?: boolean;
}

/** PATCH /forms/attachments/{attachmentId}. */
const updateFormAsk: ActionDefinition<Input> = {
  key: "update-form-ask",
  type: "perform",
  resource: "form",
  title: "Update Form Ask",
  description: "Change how a form is asked somewhere; only the fields you fill in change.",
  idempotent: true,
  params: [
    { key: "askId", label: "Ask ID", type: "string", required: true, hint: "From Ask Form or List Form Asks." },
    { key: "required", label: "Required", type: "boolean" },
    { key: "review", label: "I accept each answer", type: "boolean", hint: "An answer counts only once you accept it." },
    {
      key: "holdCheckIn",
      label: "No check-in until it is complete",
      type: "boolean",
      hint: "Needs a required form asked of ticket holders or orders.",
    },
    {
      key: "holdTickets",
      label: "No tickets until it is complete",
      type: "boolean",
      hint: "Same conditions. Tickets sent before this step runs are not called back.",
    },
    { key: "appliesFrom", label: "Only orders from", type: "datetime" },
    { key: "clearAppliesFrom", label: "Include all orders", type: "boolean", hint: "Drops the date above." },
  ],
  output: FORM_ASK_OUTPUT,

  async execute(input, ctx) {
    const body = {
      required: input.required,
      review: input.review,
      holdCheckIn: input.holdCheckIn,
      holdTickets: input.holdTickets,
      appliesFrom: input.clearAppliesFrom ? null : instantOf("Only orders from", input.appliesFrom),
    };
    if (Object.values(body).every((value) => value === undefined)) throw new Error("Nothing to change: fill in at least one field");
    ctx.log("info", "updating form ask", { askId: input.askId });
    return new CohostClient(ctx).request(formsPath("attachments", input.askId), { method: "PATCH", body });
  },
};

export default updateFormAsk;
