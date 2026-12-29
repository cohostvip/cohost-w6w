import type { ActionDefinition } from "@w6w/types";
import { API_URL, CohostApiError } from "../lib/client.ts";
import { resourceId } from "../lib/resource-id.ts";

interface Input {
  response: string;
  file: string;
}

/** A step's result travels as JSON; past this a base64 file is better fetched by its reader. */
const MAX_BYTES = 10 * 1024 * 1024;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // In slices: spreading a whole file into one call overflows the argument limit.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** GET /forms/submissions/{response}/files/{file} — one uploaded file, as base64. */
const getFormResponseFile: ActionDefinition<Input> = {
  key: "get-form-response-file",
  type: "read",
  resource: "form-response",
  title: "Get Form Response File",
  description: "Download a file uploaded with a form response, such as an ID or a signed document.",
  params: [
    { key: "response", label: "Response ID", type: "string", required: true },
    { key: "file", label: "File ID", type: "string", required: true, hint: "From the response's answers." },
  ],
  output: [
    { key: "id", type: "string", label: "File ID" },
    { key: "contentType", type: "string", label: "Content type" },
    { key: "size", type: "number", label: "Size in bytes" },
    { key: "content", type: "string", label: "Base64 content" },
  ],

  async execute(input, ctx) {
    const response = resourceId(input.response.trim(), "formSubmissions");
    const path = `/forms/submissions/${encodeURIComponent(response)}/files/${encodeURIComponent(input.file.trim())}`;
    ctx.log("info", `GET ${path}`);
    const res = await ctx.fetch(`${API_URL}${path}`, { method: "GET" });
    if (!res.ok) throw new CohostApiError(res.status, res.statusText, "GET", path, await res.text());
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) throw new Error(`The file is ${bytes.length} bytes; this step returns up to ${MAX_BYTES}.`);
    return {
      id: input.file.trim(),
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      size: bytes.length,
      content: toBase64(bytes),
    };
  },
};

export default getFormResponseFile;
