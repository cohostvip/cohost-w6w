import {
  pickValues,
  type SubscriptionState,
  subscribeWebhook,
  unsubscribeWebhook,
} from "../lib/notification.ts";
import { FORM_RESPONSE_CHANGED_OUTPUT, FORM_RESPONSE_CHANGED_SAMPLE } from "../lib/outputs.ts";
import { type TriggerPayload, fetchOnDispatch } from "../lib/payload.ts";
import type { TriggerDefinition } from "../lib/w6w-triggers.ts";

/** The `form.*` webhook events Cohost emits. */
const ACTIONS = ["submitted", "accepted", "changes_requested"] as const;
const DEFAULT_ACTIONS = ["submitted"] as const;

interface Params {
  actions?: string[];
}

/**
 * Form Response Changed — fires when someone submits a form, and when your team accepts the
 * response or asks for changes.
 *
 * Sends the unified trigger payload (`lib/payload.ts`): `data` is the response with its answers
 * (`GET /forms/submissions/{id}`). `data.formId` tells which form, `data.subject` who it is about.
 */
const formResponseChanged: TriggerDefinition<Params, TriggerPayload, SubscriptionState> = {
  key: "form-response-changed",
  title: "Form Response Changed",
  description: "Fires when a form is submitted, or its response is accepted or sent back for changes.",
  params: [
    {
      key: "actions",
      label: "Actions",
      type: "multiselect",
      hint: "Leave empty for Submitted only.",
      default: [...DEFAULT_ACTIONS],
      options: [
        { value: "submitted", label: "Submitted" },
        { value: "accepted", label: "Accepted" },
        { value: "changes_requested", label: "Changes requested" },
      ],
    },
  ],
  output: FORM_RESPONSE_CHANGED_OUTPUT,
  sample: FORM_RESPONSE_CHANGED_SAMPLE,

  async onSubscribe({ params, callbackUrl }, ctx) {
    const events = pickValues("actions", params.actions, ACTIONS, DEFAULT_ACTIONS).map((a) => `form.${a}`);
    return subscribeWebhook(ctx, "w6w: form response changed", callbackUrl, events);
  },

  onUnsubscribe({ state }, ctx) {
    return unsubscribeWebhook(ctx, state);
  },

  // Acknowledge at once; fetch the object at dispatch (see `fetchOnDispatch`).
  handleIngest: fetchOnDispatch.handleIngest,
  parseOutput: fetchOnDispatch.parseOutput,
};

export default formResponseChanged;
