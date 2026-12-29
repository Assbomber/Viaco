/**
 * Typed URL query state.
 *
 * A page declares its shareable state once as a schema: one entry per field,
 * naming the query key, how to read it and its default. Reading and writing
 * the URL then go through that schema, so adding a filter is one new entry.
 *
 * Conventions (shared by every page that uses this):
 * - Values equal to their default are left out, so a plain page has a clean URL.
 * - A missing or unknown value reads as the default; a bad link never breaks a page.
 * - Ids, not labels, identify things; a label may ride along for display.
 */

/** One query parameter: its key and how it maps to a typed value. */
export interface UrlParam<T> {
  key: string;
  /** The value for a raw query string value (null when the key is absent). */
  parse(raw: string | null): T;
  /** The query string value, or null to leave the key out (the default). */
  serialize(value: T): string | null;
}

export type UrlSchema = Record<string, UrlParam<unknown>>;

/** The typed values a schema describes. */
export type UrlState<S extends UrlSchema> = { [K in keyof S]: S[K] extends UrlParam<infer T> ? T : never };

/** Values to write: fields left out (or undefined) are not written. */
export type UrlStateInput<S extends UrlSchema> = { [K in keyof S]?: UrlState<S>[K] | undefined };

interface ReadableParams {
  get(key: string): string | null;
}

/** Reads every field of `schema` from the query string. */
export function readUrlState<S extends UrlSchema>(schema: S, params: ReadableParams): UrlState<S> {
  const state: Record<string, unknown> = {};
  for (const [field, param] of Object.entries(schema)) state[field] = param.parse(params.get(param.key));
  return state as UrlState<S>;
}

/** The query string for `values` ("?a=1&b=2"), or "" when every value is a default. */
export function toQueryString<S extends UrlSchema>(schema: S, values: UrlStateInput<S>): string {
  const query = new URLSearchParams();
  for (const [field, param] of Object.entries(schema)) {
    const value = values[field as keyof S];
    if (value === undefined) continue;
    const raw = param.serialize(value);
    if (raw !== null && raw !== "") query.set(param.key, raw);
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** Free text (an id, a name, a date); blank reads as null. */
export function textParam(key: string): UrlParam<string | null> {
  return {
    key,
    parse: (raw) => raw?.trim() || null,
    serialize: (value) => value?.trim() || null,
  };
}

/** One of a fixed set of strings; anything else reads as `fallback`, which is never written. */
export function enumParam<const T extends string>(key: string, values: readonly T[], fallback: T): UrlParam<T> {
  return {
    key,
    parse: (raw) => values.find((v) => v === raw) ?? fallback,
    serialize: (value) => (value === fallback ? null : value),
  };
}

/** One of a fixed set of numbers; anything else reads as `fallback`, which is never written. */
export function numberEnumParam<const T extends number>(key: string, values: readonly T[], fallback: T): UrlParam<T> {
  return {
    key,
    parse: (raw) => values.find((v) => String(v) === raw) ?? fallback,
    serialize: (value) => (value === fallback ? null : String(value)),
  };
}
