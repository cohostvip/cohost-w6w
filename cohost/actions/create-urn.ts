import type { ActionDefinition } from "@w6w/types";
import { generateUrn } from "../../shared/urn.ts";
import { companyIdParam } from "../lib/params.ts";
import { connectionIdOf, resourcePathOf } from "../lib/source-urn.ts";

interface Input {
  resourceUri: string;
  connection: unknown;
  companyId: string;
}

interface Output {
  urn: string;
  resourcePath: string;
  companyId: string;
  connectionId: string;
}

/**
 * The source URN of a connected service's resource — `urn:1:<company>:<connection>:<path>`, the
 * URN the transformers stamp and Sync Object / Register URN Mapping key on. The company is the
 * calling account (a hidden const, never a workflow var); the connection id is read from the
 * connection the workflow hands over. Pure: no API call, no Cohost token needed.
 */
const createUrn: ActionDefinition<Input, Output> = {
  key: "create-urn",
  type: "perform",
  resource: "urn",
  title: "Create URN",
  description:
    "Build the source URN for a connected service's resource from its URI and connection, e.g. /events/1234 → urn:1:<company>:conn_…:/events/1234. The company is this account.",
  idempotent: true,
  requiresAuth: false,
  params: [
    {
      key: "resourceUri",
      label: "Resource URI",
      type: "string",
      required: true,
      hint: "The resource's path, e.g. /events/1234, or its API URL (only the path is used).",
    },
    {
      key: "connection",
      label: "Connection",
      type: "string",
      required: true,
      hint: "The connection the resource comes from: {{ connections.<name> }}, a step's {{ steps.<id>.meta }}, or its id (conn_…).",
    },
    companyIdParam("The Cohost company the URN belongs to. Always this account."),
  ],
  output: [
    { key: "urn", type: "string", label: "URN" },
    { key: "resourcePath", type: "string", label: "Resource Path" },
    { key: "companyId", type: "string", label: "Company ID" },
    { key: "connectionId", type: "string", label: "Connection ID" },
  ],

  execute(input) {
    const resourcePath = resourcePathOf(input.resourceUri);
    const connectionId = connectionIdOf(input.connection);
    const { companyId } = input;
    return { urn: generateUrn(resourcePath, { companyId, connectionId }), resourcePath, companyId, connectionId };
  },
};

export default createUrn;
