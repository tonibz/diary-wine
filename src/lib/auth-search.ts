export type AuthMode = "signin" | "signup";
export type AuthSearch = { next?: string; mode?: AuthMode };

/**
 * Search params accepted by /auth. `next` preserves where the user was heading
 * (same-origin paths only); `mode` picks the form shown first.
 */
export function validateAuthSearch(s: Record<string, unknown>): AuthSearch {
  const out: AuthSearch = {};
  const next = s["next"];
  if (typeof next === "string" && next.startsWith("/") && !next.startsWith("//")) out.next = next;
  const mode = s["mode"];
  if (mode === "signup" || mode === "signin") out.mode = mode;
  return out;
}
