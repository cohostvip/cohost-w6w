import type { ActionDefinition } from "@w6w/types";
import { CohostApiError, CohostClient } from "../lib/client.ts";
import { assertMappingPair, isCohostService, parseUrn } from "../lib/urn-mapping.ts";

interface Input {
  urn: string;
  mappedUrn: string;
  labels?: Record<string, unknown>;
  dependencies?: string[];
  replace?: boolean;
}

/** Each dependency must be a URN of the mapped resource's company, and not the mapped URN itself. */
function dependenciesOf(raw: unknown, mappedUrn: string): string[] {
  if (raw === undefined || raw === null || raw === "") return [];
  if (!Array.isArray(raw)) throw new Error("Dependencies must be a JSON array of URNs.");
  const company = parseUrn(mappedUrn).company;
  return raw.map((dep) => {
    if (typeof dep !== "string") throw new Error("Dependencies must be a JSON array of URNs.");
    let depCompany: string;
    try {
      depCompany = parseUrn(dep).company;
    } catch (error) {
      throw new Error(`Dependency "${dep}": ${(error as Error).message}`);
    }
    if (depCompany !== company) throw new Error("Dependencies must belong to the mapped resource's company.");
    if (dep === mappedUrn) throw new Error("A resource cannot depend on itself.");
    return dep;
  });
}

/**
 * The Cohost resources the mapped URN resolves to, other than `urn` under either spelling.
 * A mapped URN with no mapping doc yet (404) has none.
 */
async function otherCohostTargets(client: CohostClient, mappedUrn: string, urn: string): Promise<string[]> {
  let doc: { resources?: unknown[] } | undefined;
  try {
    doc = await client.request("/rms/urn/resolve", { method: "POST", body: { urn: mappedUrn } });
  } catch (error) {
    if (error instanceof CohostApiError && error.status === 404) return [];
    throw error;
  }
  const keep = parseUrn(urn).path;
  const targets = new Set<string>();
  for (const resource of doc?.resources ?? []) {
    const target = typeof resource === "string" ? resource : (resource as { urn?: unknown } | null)?.urn;
    if (typeof target !== "string" || target === mappedUrn) continue;
    let parsed;
    try {
      parsed = parseUrn(target);
    } catch {
      continue;
    }
    if (isCohostService(parsed.service) && parsed.path !== keep) targets.add(target);
  }
  return [...targets];
}

/** The external URN owns the mapping document, matching RMS's inbound mapping convention. */
const registerUrnMapping: ActionDefinition<Input> = {
  key: "register-urn-mapping",
  type: "perform",
  resource: "urn",
  title: "Register URN Mapping",
  description: "Map a Cohost resource to another resource, such as an Eventbrite event, with searchable labels.",
  idempotent: true,
  params: [
    {
      key: "urn", label: "Cohost URN", type: "string", required: true,
      hint: "The existing Cohost resource, e.g. urn:1:<company>:cohost-falcon:/events/<id>.",
    },
    {
      key: "mappedUrn", label: "Mapped Resource URN", type: "string", required: true,
      hint: "The resource you created, e.g. urn:1:<company>:conn_…:/events/<eventbrite-id>.",
    },
    {
      key: "labels", label: "Labels", type: "json", required: false,
      hint: "Optional JSON object saved on the mapped resource. Find Mapped Resources can filter by these labels. Existing labels are merged; no labels are added by default.",
    },
    {
      key: "dependencies", label: "Depends On", type: "json", required: false,
      hint: "Optional JSON array of URNs the mapped resource belongs to, e.g. an Eventbrite ticket class's event (urn:1:<company>:conn_…:/events/<id>). Cohost lists a mapped event's tickets through these. Added to any it already has.",
    },
    {
      key: "replace", label: "Replace Other Cohost Mappings", type: "boolean", required: false, default: false,
      hint: "On: first unmap the mapped resource from every other Cohost resource, so it points only at this one (moving a link). Off: its other mappings stay.",
    },
  ],
  output: [
    { key: "urn", type: "string", label: "Mapped Resource URN" },
    { key: "labels", type: "object", label: "Labels" },
    { key: "resourceUrns", type: "array", label: "Resource URNs" },
    { key: "resources", type: "object", label: "Mapped Resources" },
    { key: "replacedUrns", type: "array", label: "Cohost resources unmapped first (Replace only)" },
  ],
  async execute(input, ctx) {
    assertMappingPair(input.urn, input.mappedUrn);
    if (input.labels !== undefined &&
        (input.labels === null || typeof input.labels !== "object" || Array.isArray(input.labels))) {
      throw new Error("Labels must be a JSON object.");
    }
    const dependencies = dependenciesOf(input.dependencies, input.mappedUrn);
    const labels = input.labels ?? {};
    const client = new CohostClient(ctx);

    const replacedUrns: string[] = [];
    if (input.replace === true) {
      for (const target of await otherCohostTargets(client, input.mappedUrn, input.urn)) {
        ctx.log("info", "unmapping replaced cohost resource", { mappedUrn: input.mappedUrn, target });
        // The mapped URN owns the mapping record; `bi` clears both sides (as Remove URN Mapping).
        await client.request("/rms/urn/mappings", {
          method: "DELETE",
          query: { urn: input.mappedUrn, target, direction: "bi" },
        });
        replacedUrns.push(target);
      }
    }

    ctx.log("info", "registering urn mapping", { urn: input.urn, mappedUrn: input.mappedUrn });
    const result = await client.request<Record<string, unknown> | undefined>("/rms/urn/mappings", {
      method: "POST",
      body: {
        urn: input.mappedUrn,
        labels,
        resources: [{ ...labels, urn: input.mappedUrn }, { urn: input.urn }],
        ...(dependencies.length ? { dependencies } : {}),
      },
    });
    return input.replace === true ? { ...(result ?? {}), replacedUrns } : result;
  },
};

export default registerUrnMapping;
