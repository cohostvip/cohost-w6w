/** A Cohost-style URN, split: `urn:1:<company>:<service>:/<resource-path>`. */
export interface ParsedUrn {
  company: string;
  service: string;
  path: string;
}

/** Parse `urn:1:<company>:<service>:/<resource-path>`, or throw a message naming that shape. */
export function parseUrn(urn: string): ParsedUrn {
  const match = /^urn:1:([^:\s/]+):([^:\s/]+):(\/[^\s?#]+)$/.exec(typeof urn === "string" ? urn : "");
  if (!match || match[3].slice(1).split("/").some(part => !part || part === "." || part === "..")) {
    throw new Error("Expected urn:1:<company>:<service>:/<resource-path>.");
  }
  return { company: match[1], service: match[2], path: match[3] };
}

/** Cohost's own resources: `cohost-falcon` and `cohost-puma` are two spellings of one resource. */
export const isCohostService = (service: string): boolean =>
  service === "cohost-falcon" || service === "cohost-puma";

/**
 * Check a Cohost URN ↔ mapped resource URN pair, as Register/Remove URN Mapping take it: the
 * first must be a Cohost resource, both in one company, and not one resource under two spellings.
 */
export function assertMappingPair(urn: string, mappedUrn: string): void {
  const local = parseUrn(urn);
  const mapped = parseUrn(mappedUrn);
  if (!isCohostService(local.service)) throw new Error("Cohost URN must use cohost-falcon or cohost-puma.");
  if (local.company !== mapped.company) throw new Error("Both URNs must belong to the same company.");
  if (isCohostService(mapped.service) && local.path === mapped.path) throw new Error("Cannot map a resource to itself.");
}

/** What `DELETE /rms/urn/mappings` and `DELETE /rms/urn` report. */
export interface UrnRemoval {
  /** Owner URNs of the mapping records deleted. */
  deletedUrns: string[];
  /** Owner URNs of the mapping records rewritten without the removed URN. */
  updatedUrns: string[];
}

/** Normalize a removal response (an older Cohost answers `null`) to both lists. */
export function removalOf(body: unknown): UrnRemoval {
  const r = (body && typeof body === "object" ? body : {}) as Partial<UrnRemoval>;
  return {
    deletedUrns: Array.isArray(r.deletedUrns) ? r.deletedUrns : [],
    updatedUrns: Array.isArray(r.updatedUrns) ? r.updatedUrns : [],
  };
}
