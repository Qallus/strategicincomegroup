import "server-only";
import { redtailConfig, redtailGet } from "./client";

// What Redtail's activity replies look like: field names and value types only, never values.
// Development only. Used once, to build activity sync from real replies instead of guesses.
type Shape = string | Shape[] | { [key: string]: Shape };
function shape(v: unknown, depth = 0): Shape {
  if (Array.isArray(v)) return v.length && depth < 4 ? [shape(v[0], depth + 1)] : [];
  if (v && typeof v === "object") return depth < 4 ? Object.fromEntries(Object.entries(v).map(([k, x]) => [/^\d+$/.test(k) ? "#" : k, shape(x, depth + 1)])) : "object";
  return v === null ? "null" : typeof v;
}

export async function redtailActivityShape() {
  const cfg = await redtailConfig();
  if (cfg.environment !== "development") throw new Error("This check only runs in Redtail Development.");
  const out: { path: string; reply: Shape }[] = [];
  const look = async (path: string, label = path, params: Record<string, string> = {}) => {
    try {
      out.push({ path: label, reply: shape(await redtailGet(path, params, cfg, "userkey", { pagesize: "5" })) });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      const code = /Redtail (\d{3})/.exec(msg)?.[0] ?? "No reply";
      // A 422 names what the request was missing: keep only its field names, never its values.
      let why: Shape | undefined;
      if (code === "Redtail 422") try { why = shape(JSON.parse(msg.slice(msg.indexOf(": ") + 2))); } catch { why = undefined; }
      out.push({ path: label, reply: why ? { error: code, fields: why } : code });
    }
  };
  const list = await redtailGet<{ contacts?: { id?: number }[] }>("/contacts", { page: 1 }, cfg, "userkey", { pagesize: "1" });
  const id = Number(list.contacts?.[0]?.id);
  await look("/activities");
  if (Number.isInteger(id)) await look(`/contacts/${id}/activities`, "/contacts/{id}/activities");
  // Redtail's docs aren't public, so try the likely date filters by name.
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const range = { start_date: day(-365), end_date: day(90) };
  await look("/activities", "/activities?start_date&end_date", range);
  await look("/activities", "/activities?search_start_date&search_end_date", { search_start_date: range.start_date, search_end_date: range.end_date });
  await look("/lists/activity_codes");
  await look("/lists/activity_categories");
  return out;
}

/** The firm's own activity types (setup, not client records): the names SIG chooses from for the portal. */
export async function redtailActivityTypes() {
  const cfg = await redtailConfig();
  if (cfg.environment !== "development") throw new Error("This check only runs in Redtail Development.");
  const r = await redtailGet<{ activity_codes?: { id?: number; name?: string; deleted?: boolean }[] }>("/lists/activity_codes", {}, cfg, "userkey", { pagesize: "200" });
  return (r.activity_codes ?? []).filter((c) => !c.deleted && c.name).map((c) => ({ id: Number(c.id), name: String(c.name) }));
}
