import type { ActionDefinition } from "@w6w/types";
import { assertMappingPair } from "../lib/urn-mapping.ts";
import removeUrnMapping from "./remove-urn-mapping.ts";

interface Input {
  mappings: Array<{ urn: string; mappedUrn: string }>;
}

/** Batch wrapper over `remove-urn-mapping`: one DELETE /rms/urn/mappings per item, in order. */
const removeUrnMappings: ActionDefinition<Input> = {
  key: "remove-urn-mappings",
  type: "perform",
  resource: "urn",
  title: "Remove URN Mappings",
  description: "Remove several URN mappings in order, each exactly as Remove URN Mapping does.",
  idempotent: true,
  params: [
    {
      key: "mappings", label: "Mappings", type: "json", required: true,
      hint: "JSON array of { urn, mappedUrn }: the inputs of Remove URN Mapping.",
    },
  ],
  output: [
    { key: "count", type: "number", label: "Mappings removed" },
    { key: "results", type: "array", label: "Results, one per mapping, in input order" },
  ],
  async execute(input, ctx) {
    if (!Array.isArray(input.mappings)) throw new Error("Mappings must be a JSON array.");
    // Validate every pair first, so a bad item fails the step before any mapping is removed.
    for (const item of input.mappings) assertMappingPair(item?.urn, item?.mappedUrn);
    const results: Array<{ removed: boolean }> = [];
    for (const item of input.mappings) results.push(await removeUrnMapping.execute(item, ctx) as { removed: boolean });
    return { count: results.filter(r => r.removed).length, results };
  },
};

export default removeUrnMappings;
