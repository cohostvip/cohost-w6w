import { dateRange, direction, endpoint, multi, number, pages, select, text } from "../lib/endpoint.ts";
import { EVENT_STATUS_OPTIONS, paginatedOutput } from "../lib/params.ts";

const [startFrom, startTo] = dateRange("startFrom", "startTo", { format: "eventTime" });

/** GET /events — paginated list of events visible to the token. */
export default endpoint({
  key: "list-events",
  resource: "event",
  title: "List Events",
  description: "List Cohost events, filtered by status, start date, form, tag, organizer, channel or place.",
  endpoint: "GET /events",
  params: [
    multi("status", "Status", [], { options: EVENT_STATUS_OPTIONS, hint: "Leave empty for live and ended events." }),
    { ...startFrom, label: "Starts After", hint: "On or after this time, in the event's own timezone." },
    { ...startTo, label: "Starts Before", hint: "Before this time." },
    text("tags", "Tags", { hint: "Comma-separated." }),
    ...pages,
    text("form", "Has Form", { as: "formId", advanced: true, hint: "Only events asking for this form, on the event or one of its tickets." }),
    text("activeAt", "Runs On Date", { advanced: true, hint: "YYYY-MM-DD. Only events running that day." }),
    text("organizerId", "Organizer ID", { advanced: true, row: "owner", collection: "organizers" }),
    text("salesChannelId", "Sales Channel ID", { advanced: true, row: "owner", hint: "Only events listed on this channel." }),
    select("managedBy", "Managed By", [["own", "Your company"], ["partners", "Partners"], ["all", "Everyone"]], { advanced: true }),
    select("orderBy", "Order By", ["start", "end", "name", ["distance", "Distance (needs Near)"]], { advanced: true, row: "sort" }),
    direction("sort"),
    text("near", "Near", { advanced: true, hint: "Latitude and longitude, e.g. 40.7128,-74.0060." }),
    number("minDistance", "Minimum Distance", { advanced: true, row: "distance", hint: "Needs Near." }),
    number("maxDistance", "Maximum Distance", { advanced: true, row: "distance", hint: "Needs Near." }),
    select("unit", "Unit", [["mi", "Miles"], ["km", "Kilometers"], ["m", "Meters"]], { advanced: true, row: "distance" }),
    multi("expand", "Expand", ["description", "organizer"], { advanced: true, hint: "Extra parts to include on each event." }),
    select("mode", "View", [["profile", "Public profile"], ["edit", "Full, as in the editor"]], { advanced: true }),
  ],
  list: "results",
  output: paginatedOutput("Events"),
});
