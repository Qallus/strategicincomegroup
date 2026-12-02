/**
 * A readable message for anything thrown. Supabase throws plain objects (not Error instances),
 * so `String(e)` on one shows "[object Object]".
 */
export function errorMessage(e: unknown): string {
  if (e && typeof e === "object") {
    const { code, message } = e as { code?: unknown; message?: unknown };
    // PostgREST / Postgres: the table doesn't exist.
    if (code === "PGRST205" || code === "42P01") {
      return "The database isn't set up for this feature yet. Its migration still needs to be run in Supabase.";
    }
    if (typeof message === "string" && message) return message;
  }
  return typeof e === "string" && e ? e : "Something went wrong.";
}
