import {
  pickValues,
  type SubscriptionState,
  subscribeWebhook,
  unsubscribeWebhook,
} from "../lib/notification.ts";
import { FORM_SUBMITTED_OUTPUT, FORM_SUBMITTED_SAMPLE } from "../lib/outputs.ts";
import { type TriggerPayload, fetchOnDispatch } from "../lib/payload.ts";
import type { TriggerDefinition } from "../lib/w6w-triggers.ts";

const ACTIONS = ["submitted", "accepted", "changes_requested"] as const;
const DEFAULT_ACTIONS = ["submitted"] as const;

interface Params {
  actions?: string[];
}

/**
 * Form Submitted — fires when someone answers one of the company's forms, and optionally when the
 * organizer accepts the answers or asks for changes (the platform's `form.*` webhook events).
 *
 * Sends the unified trigger payload (`lib/payload.ts`): `data` is the submission with its answers
 * (`GET /forms/submissions/{id}`), so the connection needs permission to read them.
 */
const formSubmitted: TriggerDefinition<Params, TriggerPayload, SubscriptionState> = {
  key: "form-submitted",
  title: "Form Submitted",
  description: "Fires when someone answers a Cohost form, and optionally when the answers are reviewed.",
  params: [
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for submitted.",
      default: [...DEFAULT_ACTIONS],
      options: [
        { value: "submitted", label: "Submitted" },
        { value: "accepted", label: "Accepted" },
        { value: "changes_requested", label: "Changes requested" },
      ],
    },
  ],
  output: FORM_SUBMITTED_OUTPUT,
  sample: FORM_SUBMITTED_SAMPLE,

  async onSubscribe({ params, callbackUrl }, ctx) {
    const events = pickValues("actions", params.actions, ACTIONS, DEFAULT_ACTIONS).map((a) => `form.${a}`);
    return subscribeWebhook(ctx, "w6w: form submitted", callbackUrl, events);
  },

  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },

  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput,
};

export default formSubmitted;
