import type { HookContext, Option, Param } from "@w6w/types";
import { CohostApiError, CohostClient } from "./client.ts";
import { resourceId } from "./resource-id.ts";
import type { ResolveFieldsHook, ResolveFieldsOutput } from "./w6w-fields.ts";

/** The most options the host accepts for one dynamic field. */
const MAX_FORM_OPTIONS = 1000;

/** `/forms/...` with every part encoded. */
export const formsPath = (...parts: string[]): string =>
  ["/forms", ...parts.map((part) => encodeURIComponent(part.trim()))].join("/");

// ---- the form picker ------------------------------------------------------------------------

/**
 * The form param every form step shares: a picker of the company's forms, filled by
 * {@link resolveFormFields} (set it as the step's `resolveFields`). `allowCustom` keeps a typed id
 * or an expression legal.
 */
export const formIdParam = (extra: Partial<Param> = {}): Param => ({
  key: "formId",
  label: "Form",
  type: "string",
  options: { source: "resolveFields" },
  config: { allowCustom: true },
  ...extra,
});

interface FormRow {
  id: string;
  name?: string;
  publishedVersion?: number | null;
}

/** Forms as picker options: published ones first, then by name. */
export const formOptions = (forms: readonly FormRow[]): Option[] =>
  forms
    .map((form) => ({
      published: Boolean(form.publishedVersion),
      option: {
        value: form.id,
        label: form.name?.trim() || form.id,
        description: form.publishedVersion ? form.id : `not published · ${form.id}`,
      },
    }))
    .sort((a, b) => Number(b.published) - Number(a.published) || a.option.label.localeCompare(b.option.label))
    .slice(0, MAX_FORM_OPTIONS)
    .map(({ option }) => option);

/** `resolveFields` for a step with a {@link formIdParam}. A failed request is the field's error, never the step's. */
export const resolveFormFields: ResolveFieldsHook = async (input, ctx): Promise<ResolveFieldsOutput> => {
  if (!input.fields.includes("formId")) return { fields: {} };
  try {
    const client = new CohostClient(ctx);
    const forms: FormRow[] = [];
    let cursor: string | null | undefined;
    do {
      const page = await client.request<{ forms: FormRow[]; nextCursor: string | null }>("/forms", { query: { cursor } });
      forms.push(...page.forms);
      cursor = page.nextCursor;
    } while (cursor && forms.length < MAX_FORM_OPTIONS);
    return { fields: { formId: { options: formOptions(forms) } } };
  } catch (error) {
    return { fields: { formId: { error: error instanceof Error ? error.message : String(error) } } };
  }
};

// ---- who or what a form is asked of ---------------------------------------------------------

/** How each kind of target is written: its json_id prefix and its collection in a URN. */
const TARGETS = {
  order: { label: "Order", prefix: "ord", collection: "orders" },
  attendee: { label: "Attendee", prefix: "att", collection: "attendees" },
  user: { label: "Person", prefix: "usr", collection: "users" },
  event: { label: "Event", prefix: "evt", collection: "events" },
  ticket: { label: "Ticket type", prefix: "off", collection: "tickets" },
  organizer: { label: "Organizer", prefix: "org", collection: "organizers" },
  channel: { label: "Sales channel", prefix: "chn", collection: "salesChannels" },
} as const;

export type TargetType = keyof typeof TARGETS;
const ALL_TARGETS = Object.keys(TARGETS) as TargetType[];
/** The targets that answer for themselves, so a form can be sent to them. */
export const ANSWERING: TargetType[] = ["order", "attendee", "user"];

export interface TargetInput {
  targetType?: string;
  target?: string;
}

/** The pair of params that names a target. Spread required ones before the step's optional params. */
export const targetParams = (
  { types = ALL_TARGETS, required = true, hint = "" }: { types?: TargetType[]; required?: boolean; hint?: string } = {},
): Param[] => [
  {
    key: "targetType",
    label: "Kind of target",
    type: "select",
    ...(required ? { required: true } : {}),
    default: types[0],
    options: types.map((value) => ({ value, label: TARGETS[value].label })),
  },
  {
    key: "target",
    label: "Target ID",
    type: "string",
    ...(required ? { required: true } : {}),
    hint: [
      hint,
      "The ID from an earlier step, such as an order's id. A Cohost URN or an ID that already names its kind (ord_…, att_…) works too, and then the kind above is not used.",
    ].filter(Boolean).join(" "),
  },
];

const PREFIXED = /^(evt|off|ord|att|org|chn|usr)_./;

/** The target as the API names it (`ord_abc`); `undefined` when none was given. */
export function targetOf(input: TargetInput, types: readonly TargetType[] = ALL_TARGETS): string | undefined {
  const value = input.target?.trim();
  if (!value) return undefined;
  const allowed = (type: TargetType) => {
    if (!types.includes(type)) {
      throw new Error(`Target: must be one of ${types.map((t) => TARGETS[t].label.toLowerCase()).join(", ")}`);
    }
    return TARGETS[type];
  };
  if (PREFIXED.test(value)) {
    allowed(ALL_TARGETS.find((type) => TARGETS[type].prefix === value.slice(0, 3))!);
    return value;
  }
  if (value.startsWith("urn:")) {
    const collection = value.split("/").at(-2);
    const type = ALL_TARGETS.find((t) => TARGETS[t].collection === collection);
    if (!type) throw new Error(`Target: a form cannot be asked of ${value}`);
    return `${allowed(type).prefix}_${resourceId(value, TARGETS[type].collection)}`;
  }
  const type = (input.targetType || types[0]) as TargetType;
  if (!(type in TARGETS)) throw new Error(`Kind of target: unknown value ${type}`);
  return `${allowed(type).prefix}_${value}`;
}

/** {@link targetOf} for a step that cannot run without one. */
export function requiredTarget(input: TargetInput, types?: readonly TargetType[]): string {
  const target = targetOf(input, types);
  if (!target) throw new Error("Target ID: required");
  return target;
}

/** Splits `subject` (`ord_abc`) so a later step can use the plain id: `subjectType` + `subjectId`. */
export function withSubjectId<T extends { subject?: unknown }>(row: T): T & { subjectType: string | null; subjectId: string | null } {
  const subject = typeof row.subject === "string" ? row.subject : "";
  const type = PREFIXED.test(subject) ? ALL_TARGETS.find((t) => TARGETS[t].prefix === subject.slice(0, 3)) : undefined;
  return { ...row, subjectType: type ?? null, subjectId: type ? subject.slice(4) : null };
}

// ---- values ---------------------------------------------------------------------------------

/** A date param as the UTC instant the API takes; `undefined` when blank. */
export function instantOf(label: string, value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) throw new Error(`${label}: not a date: ${JSON.stringify(value)}`);
  return date.toISOString();
}

export const EXPIRES_PARAM: Param = {
  key: "expiresInDays",
  label: "Link works for (days)",
  type: "number",
  default: 30,
  hint: "1 to 365.",
  validation: { integer: true, min: 1, max: 365 },
};

/** When a link made now stops working; `undefined` leaves Cohost's 30 days. */
export function expiresAtOf(days: unknown): string | undefined {
  if (days === undefined || days === null || days === "") return undefined;
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 365) throw new Error("Link works for (days): must be a whole number from 1 to 365");
  // A minute short, so that 365 days still counts as within a year when it reaches Cohost.
  return new Date(Date.now() + n * 86_400_000 - 60_000).toISOString();
}

/** A `json` param that has to be an object, also when it arrives as text. */
export function objectOf(label: string, value: unknown): Record<string, unknown> | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error(`${label}: not valid JSON`);
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error(`${label}: must be a JSON object`);
  return parsed as Record<string, unknown>;
}

export interface FormContentInput {
  title?: string;
  form?: unknown;
  ui?: unknown;
  translations?: unknown;
  documents?: unknown;
}

/** What a form asks, shared by create-form and save-form-draft. */
export const CONTENT_PARAMS: { required: Param[]; optional: Param[] } = {
  required: [
    { key: "form", label: "Questions", type: "json", required: true, hint: "JSON Schema of the answers, the `form` that Get Form returns. Needs \"additionalProperties\": false." },
    { key: "ui", label: "Layout", type: "json", required: true, hint: "JSON Forms UI schema, the `ui` that Get Form returns." },
  ],
  optional: [
    { key: "title", label: "Title", type: "string", hint: "Shown to the people who answer." },
    { key: "translations", label: "Translations", type: "json" },
    { key: "documents", label: "Documents to sign", type: "json" },
  ],
};

export function contentOf(input: FormContentInput): Record<string, unknown> {
  const form = objectOf("Questions", input.form);
  const ui = objectOf("Layout", input.ui);
  if (!form || !ui) throw new Error("Questions and Layout are both required");
  return {
    form,
    ui,
    title: input.title?.trim() || undefined,
    translations: objectOf("Translations", input.translations),
    documents: objectOf("Documents to sign", input.documents),
  };
}

/** DELETE something that may be gone already: a repeated step then succeeds, with `removed: false`. */
export async function removeOnce(ctx: HookContext, path: string, notFound: string): Promise<{ removed: boolean }> {
  try {
    await new CohostClient(ctx).request(path, { method: "DELETE" });
    return { removed: true };
  } catch (error) {
    if (error instanceof CohostApiError && error.code === notFound) return { removed: false };
    throw error;
  }
}
