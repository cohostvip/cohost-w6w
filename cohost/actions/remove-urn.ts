import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { parseUrn, removalOf } from "../lib/urn-mapping.ts";

interface Input {
  urn: string;
}

/**
 * DELETE /rms/urn — remove a URN and ALL of its mappings: the mapping record it owns is deleted,
 * and it is dropped from every other record that maps it. Works for a Cohost URN (unmaps it from
 * every connected resource) or a mapped one (unmaps it from every Cohost resource). The Cohost or
 * remote object itself is never deleted. An unknown URN is a no-op (`removed: false`).
 */
const removeUrn: ActionDefinition<Input> = {
  key: "remove-urn",
  type: "perform",
  resource: "urn",
  title: "Remove URN",
  description:
    "Remove a URN and all of its mappings, from a Cohost URN or a mapped one. The Cohost or remote object itself is not deleted.",
  idempotent: true,
  params: [
    {
      key: "urn", label: "URN", type: "string", required: true,
      hint: "A Cohost URN (urn:1:<company>:cohost-falcon:/events/<id>) or a mapped one (urn:1:<company>:conn_…:/events/<id>). Every mapping it has is removed; the next Sync Object of a mapped resource creates a new Cohost object.",
    },
  ],
  output: [
    { key: "removed", type: "boolean", label: "Removed" },
    { key: "urn", type: "string", label: "URN" },
    { key: "deletedUrns", type: "array", label: "Mapping records deleted" },
    { key: "updatedUrns", type: "array", label: "Mapping records updated" },
  ],
  async execute(input, ctx) {
    parseUrn(input.urn);
    ctx.log("info", "removing urn and all of its mappings", { urn: input.urn });
    const removal = removalOf(await new CohostClient(ctx).request("/rms/urn", {
      method: "DELETE",
      query: { urn: input.urn },
    }));
    return { removed: removal.deletedUrns.length + removal.updatedUrns.length > 0, urn: input.urn, ...removal };
  },
};

export default removeUrn;
