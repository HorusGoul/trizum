import { z } from "zod";
import { defaultParseSearch, defaultStringifySearch } from "@trizum/router";

export type AppSearchValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | AppSearchValue[]
  | AppSearch;

/** The router's JSON-decoded query values, before individual routes validate their fields. */
export interface AppSearch {
  [key: string]: AppSearchValue;
}

/** Codes are opaque text: JSON coercion loses exponent spelling and integer precision. */
export function parseAppSearch(search: string): AppSearch {
  const parsed: AppSearch = defaultParseSearch(search);
  const codes = new URLSearchParams(search).getAll("code");

  if (codes.length === 1) parsed.code = codes[0];

  return parsed;
}

export function stringifyAppSearch(search: AppSearch): string {
  const serialized = defaultStringifySearch(search);

  const code = optionalSearchTextSchema.parse(search.code);

  if (code === undefined) return serialized;
  const params = new URLSearchParams(serialized);
  params.set("code", code);

  return `?${params}`;
}

export const optionalSearchTextSchema = z.string().optional().catch(undefined);
export const optionalNonemptySearchTextSchema = z.string().min(1).optional().catch(undefined);
export const optionalSearchNumberSchema = z.number().optional().catch(undefined);
export const optionalMediaIndexSchema = z.number().min(0).optional().catch(undefined);

/**
 * A link to follow inside the app. Search values come from shared URLs, so anything
 * a browser would resolve to another site ("//evil", "/\\evil") is dropped.
 */
export const optionalAppPathSchema = z.string().refine(isAppPath).optional().catch(undefined);

function isAppPath(path: string): boolean {
  // Browsers ignore tabs and line breaks in a URL and read "\\" as "/".
  if (!/^\/(?![/\\])/.test(path.replace(/[\t\n\r]/g, ""))) return false;
  const base = "https://app.invalid";

  // Dot segments can still leave a path that starts with "//".
  return URL.canParse(path, base) && !new URL(path, base).pathname.startsWith("//");
}

export const expenseEditorSearchSchema = z.object({
  calculator: optionalNonemptySearchTextSchema,
  media: optionalMediaIndexSchema,
});
