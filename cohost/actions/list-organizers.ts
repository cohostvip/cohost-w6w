import { endpoint, limitOffset, out, select } from "../lib/endpoint.ts";

/** GET /organizers — the company's organizers (`{ organizers, total }`, re-keyed to `results`). */
export default endpoint({
  key: "list-organizers",
  resource: "organizer",
  title: "List Organizers",
  description: "List the Cohost organizers of the authenticated company.",
  endpoint: "GET /organizers",
  params: [
    select("scope", "Scope", [["own", "Your company's"], ["partners", "Partners'"]]),
    ...limitOffset(100).map((p) => ({ ...p, hint: `${p.hint} Partners only.` })),
  ],
  list: "organizers",
  output: [out.results("Organizers"), out.n("total", "Total")],
});
