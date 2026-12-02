import type { ActionDefinition } from "@w6w/types";
import { CohostClient } from "../lib/client.ts";
import { assertMappingPair, removalOf } from "../lib/urn-mapping.ts";

interface Input {
  urn: string;
  mappedUrn: string;
}

/**
 * DELETE /rms/urn/mappings — undo one Register URN Mapping: the Cohost resource and the mapped
 * resource stop resolving to each other. Every other mapping of either one stays (an Eventbrite
 * event mapped to two Cohost events keeps the other). Neither object is deleted. Removing a pair
 * that is not mapped is a no-op (`removed: false`).
 */
const removeUrnMapping: ActionDefinition<Input> = {
  key: "remove-urn-mapping",
  type: "perform",
  resource: "urn",
  title: "Remove URN Mapping",
  description:
    "Unmap a Cohost resource from one mapped resource, such as an Eventbrite event. Their other mappings stay, and neither object is deleted.",
  idempotent: true,
  params: [
    {
      key: "urn", label: "Cohost URN", type: "string", required: true,
      hint: "The Cohost resource, e.g. urn:1:<company>:cohost-falcon:/events/<id>.",
    },
    {
      key: "mappedUrn", label: "Mapped Resource URN", type: "string", required: true,
      hint: "The resource to unmap from it, e.g. urn:1:<company>:conn_…:/events/<eventbrite-id>. The next Sync Object of it creates a new Cohost object.",
    },
  ],
  output: [
    { key: "removed", type: "boolean", label: "Removed" },
    { key: "urn", type: "string", label: "Cohost URN" },
    { key: "mappedUrn", type: "string", label: "Mapped Resource URN" },
    { key: "deletedUrns", type: "array", label: "Mapping records deleted" },
    { key: "updatedUrns", type: "array", label: "Mapping records updated" },
  ],
  async execute(input, ctx) {
    assertMappingPair(input.urn, input.mappedUrn);
    ctx.log("info", "removing urn mapping", { urn: input.urn, mappedUrn: input.mappedUrn });
    // The mapped URN owns the mapping record (see Register URN Mapping); `bi` clears both sides.
    const removal = removalOf(await new CohostClient(ctx).request("/rms/urn/mappings", {
      method: "DELETE",
      query: { urn: input.mappedUrn, target: input.urn, direction: "bi" },
    }));
    return {
      removed: removal.deletedUrns.length + removal.updatedUrns.length > 0,
      urn: input.urn,
      mappedUrn: input.mappedUrn,
      ...removal,
    };
  },
};

export default removeUrnMapping;
