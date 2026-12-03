// Pure rules for client layouts, shared by the server and tests.
import { makeWidget } from "@/lib/dashboard/presets";
import { WIDGET_MAP } from "@/lib/dashboard/registry";
import { sanitizeLayout } from "@/lib/dashboard/sanitize";
import type { DashboardLayout, DashboardViewer, WidgetSize } from "@/lib/dashboard/types";
import { ROLES } from "@/lib/rbac/roles";
import { CLIENT_KINDS } from "./widgets";

export const clientViewer = (firstName = "", id = ""): DashboardViewer => ({
  id, email: "", firstName, name: firstName, role: ROLES.CLIENT, permissions: [], isAdmin: false, isSuperAdmin: false, isStaff: false, isClient: true,
});

// Wider than usual, so every row is full.
const SIZES: Record<string, WidgetSize> = { clock: "m", c_actions: "l" };
const row = (id: string, title: string, kinds: string[]) => ({ id, kind: "cards" as const, title, hidden: false, collapsed: false, widgets: kinds.map((k) => makeWidget(k, SIZES[k], `${id}_${k}`)) });

/** Used until SIG saves a default of its own. */
export function fallbackLayout(): DashboardLayout {
  return {
    version: 1, mode: "standard", view: "grid",
    rows: [
      { ...row("c_tools", "Toolbar", ["c_features", "clock", "c_weather"]), kind: "toolbar" },
      row("c_start", "Start here", ["c_planner", "c_meeting", "c_review"]),
      row("c_todo", "Messages, to-dos and documents", ["c_messages", "c_tasks", "c_documents"]),
      row("c_next", "Events and articles", ["c_events", "c_articles", "c_contact"]),
      row("c_plan", "More from SIG", ["c_phases", "c_actions"]),
    ],
  };
}
export const FALLBACK_LOCKED = ["c_planner"];

export const cleanLocked = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((k): k is string => typeof k === "string" && CLIENT_KINDS.includes(k)))] : [];

/** Client cards only, and every locked card present and visible. */
export function cleanLayout(raw: unknown, locked: string[]): DashboardLayout {
  const l = sanitizeLayout(raw, clientViewer(), fallbackLayout);
  for (const r of l.rows) if (r.widgets.some((w) => locked.includes(w.kind))) Object.assign(r, { hidden: false });
  const have = new Set(l.rows.flatMap((r) => r.widgets.map((w) => w.kind)));
  const missing = locked.filter((k) => !have.has(k) && WIDGET_MAP[k]).map((k) => makeWidget(k, undefined, `locked_${k}`));
  if (missing.length) {
    const first = l.rows.find((r) => r.kind === "cards" && !r.hidden);
    if (first) first.widgets.unshift(...missing);
    else l.rows.unshift({ id: "locked_row", kind: "cards", title: "From SIG", hidden: false, collapsed: false, widgets: missing });
  }
  return l;
}
