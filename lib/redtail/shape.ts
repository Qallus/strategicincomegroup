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
  const look = async (path: string, label = path) => {
    try {
      out.push({ path: label, reply: shape(await redtailGet(path, {}, cfg, "userkey", { pagesize: "5" })) });
    } catch (e) {
      out.push({ path: label, reply: /Redtail (\d{3})/.exec(e instanceof Error ? e.message : "")?.[0] ?? "No reply" });
    }
  };
  const list = await redtailGet<{ contacts?: { id?: number }[] }>("/contacts", { page: 1 }, cfg, "userkey", { pagesize: "1" });
  const id = Number(list.contacts?.[0]?.id);
  await look("/activities");
  if (Number.isInteger(id)) await look(`/contacts/${id}/activities`, "/contacts/{id}/activities");
  await look("/lists/activity_codes");
  await look("/lists/activity_categories");
  return out;
}
