// Booking outreach for Claude: the planner's "clients to meet" list, sending booking requests
// (next 30 days or a named month) with automatic follow-ups, and deciding what happens after three
// tries. Same rules as Dashboard → Bookings → Outreach (lib/booking/outreach.ts): planners act for
// their own clients, Admins for any planner. Sending reaches clients, so it waits for sig_confirm.
import { decideOutreach, outreachOverview, startOutreach, type OutreachActor } from "@/lib/booking/outreach";
import { STATUS_LABEL, monthLabel, type OutreachClient, type OutreachOverview } from "@/lib/booking/outreach-shared";
import { isTeamAdmin } from "@/lib/team/manage";
import type { McpCaller } from "./auth";
import { need, obj, opt, s, str, strArr, strEnum, type Json, type McpTool } from "./types";

const FILTERS = ["to_meet", "needs_you", "reaching_out", "booked", "all"] as const;
const YEAR_MS = 365 * 86_400_000;

const actorOf = (c: McpCaller): OutreachActor => ({ id: c.profile.id, admin: isTeamAdmin(c.profile.role) });
const open = (c: OutreachClient) => c.outreach?.status === "active" || c.outreach?.status === "needs_planner";

/** A planner by id or (part of) their name; default the caller's own. */
async function overviewFor(caller: McpCaller, planner?: string) {
  const actor = actorOf(caller);
  let ov = await outreachOverview(actor, null);
  if (ov.setupNeeded) throw new Error(ov.setupNeeded);
  if (planner) {
    const term = planner.toLowerCase();
    const p = ov.planners.find((x) => x.id === planner) ?? ov.planners.find((x) => x.name.toLowerCase().includes(term));
    if (!p) throw new Error(`No planner matching "${planner}" that you can send for. Planners: ${ov.planners.map((x) => x.name).join(", ") || "none"}.`);
    if (p.id !== ov.plannerId) ov = await outreachOverview(actor, p.id);
  }
  if (!ov.plannerId) throw new Error("No planner with an active booking page that you can send for.");
  return ov;
}

function present(c: OutreachClient) {
  return {
    client_id: c.id, name: c.name, email: c.email, phone: c.phone, can_email: c.canEmail, can_text: c.canText,
    planner: c.plannerName, csa: c.csaName, last_meeting: c.lastMeeting, next_meeting: c.nextMeeting,
    outreach: c.outreach ? {
      id: c.outreach.id, status: STATUS_LABEL[c.outreach.status], timeframe: c.outreach.timeframe === "month" ? monthLabel(c.outreach.target_month) : "next 30 days",
      tries_sent: c.outreach.attempts, next_try_at: c.outreach.next_attempt_at, booked_at: c.outreach.booked_at,
    } : null,
  };
}

function pickPage(ov: OutreachOverview, page?: string) {
  const planner = ov.planners.find((p) => p.id === ov.plannerId)!;
  if (!page) return { planner, page: planner.pages[0] };
  const term = page.toLowerCase();
  const found = planner.pages.find((p) => p.id === page || p.slug === page || p.name.toLowerCase().includes(term));
  if (!found) throw new Error(`${planner.name} has no booking page matching "${page}". Pages: ${planner.pages.map((p) => p.name).join(", ")}.`);
  return { planner, page: found };
}

function monthArg(a: Json) {
  const m = opt(a.month);
  if (!m) return null;
  if (/^\d{4}-\d{2}/.test(m)) return m.slice(0, 7);
  // "March" or "March 2027": the next time that month comes round.
  const d = new Date(`${m} 1 ${/\d{4}/.test(m) ? "" : new Date().getFullYear()}`);
  if (Number.isNaN(d.getTime())) throw new Error("month must look like 2027-03 or March.");
  const now = new Date();
  if (!/\d{4}/.test(m) && (d.getFullYear() < now.getFullYear() || (d.getFullYear() === now.getFullYear() && d.getMonth() < now.getMonth()))) d.setFullYear(d.getFullYear() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function outreachTools(): McpTool[] {
  return [
    {
      name: "sig_outreach_clients",
      title: "Clients to meet (booking outreach)",
      description:
        "A planner's clients with their last and next meeting and booking-outreach status. filter: to_meet (no meeting in 12 months and none booked, default), " +
        "needs_you (3 tries, no booking), reaching_out, booked, all. Planners see their own clients; Admins pass `planner` (name or id).",
      risk: "read",
      area: "bookings",
      inputSchema: obj({ planner: str("Planner name or employee id (Admins; default yourself)"), filter: strEnum(FILTERS, "Which clients (default to_meet)") }),
      run: async (a, caller) => {
        const ov = await overviewFor(caller, opt(a.planner));
        const f = (opt(a.filter) ?? "to_meet") as (typeof FILTERS)[number];
        const test: Record<(typeof FILTERS)[number], (c: OutreachClient) => boolean> = {
          to_meet: (c) => !open(c) && !c.nextMeeting && (!c.lastMeeting || Date.parse(c.lastMeeting) < Date.now() - YEAR_MS),
          needs_you: (c) => c.outreach?.status === "needs_planner",
          reaching_out: (c) => c.outreach?.status === "active",
          booked: (c) => c.outreach?.status === "booked",
          all: () => true,
        };
        const rows = ov.clients.filter(test[f]);
        const planner = ov.planners.find((p) => p.id === ov.plannerId)!;
        return {
          result: { planner: planner.name, booking_pages: planner.pages.map((p) => ({ id: p.id, name: p.name, slug: p.slug })), filter: f, count: rows.length, clients: rows.slice(0, 200).map(present) },
          summary: `${rows.length} ${f.replace("_", " ")} client${rows.length === 1 ? "" : "s"} for ${planner.name}`,
        };
      },
    },
    {
      name: "sig_outreach_send",
      title: "Send booking requests",
      description:
        "Ask clients to book a meeting with their planner. Each gets an email and text (by the channels they opted into) with the planner's booking link " +
        "and a how-to video; a follow-up email after 7 days, then email and text 7 days later; it stops when they book, and after three tries the client goes " +
        "back to the planner. timeframe soon = next 30 days; month = a named month (e.g. \"March\"), sent once that month opens on the booking page. " +
        "Client ids come from sig_outreach_clients.",
      risk: "high",
      area: "bookings",
      openWorld: true,
      inputSchema: obj({
        client_ids: strArr("Client (contact) ids"),
        timeframe: strEnum(["soon", "month"], "soon = next 30 days, month = a specific month"),
        month: str("For timeframe month: 2027-03 or March"),
        planner: str("Planner name or employee id (Admins; default yourself)"),
        booking_page: str("Booking page id, slug or name (default the planner's first)"),
      }, ["client_ids", "timeframe"]),
      preview: async (a, caller) => {
        const ov = await overviewFor(caller, opt(a.planner));
        const { planner, page } = pickPage(ov, opt(a.booking_page));
        const ids = new Set((Array.isArray(a.client_ids) ? a.client_ids : []).map((x) => s(x)));
        const chosen = ov.clients.filter((c) => ids.has(c.id));
        if (!chosen.length) throw new Error("None of those client ids are this planner's clients. Use sig_outreach_clients first.");
        const timeframe = s(a.timeframe) === "month" ? "month" : "soon";
        const month = timeframe === "month" ? monthArg(a) : null;
        if (timeframe === "month" && !month) throw new Error("Give a month for timeframe month.");
        const sendable = chosen.filter((c) => !open(c) && (c.canEmail || c.canText));
        return {
          summary: `Send booking requests from ${planner.name} (${page.name}) to ${sendable.length} client${sendable.length === 1 ? "" : "s"} for ${month ? monthLabel(`${month}-01`) : "the next 30 days"}, with follow-ups on day 7 and day 14.`,
          details: {
            clients: sendable.map((c) => ({ name: c.name, by: [c.canEmail && "email", c.canText && "text"].filter(Boolean).join(" + ") })),
            skipped: chosen.filter((c) => !sendable.includes(c)).map((c) => ({ name: c.name, reason: open(c) ? "already in outreach" : "no email or textable phone" })),
            not_found: [...ids].filter((id) => !chosen.some((c) => c.id === id)).length,
          },
          entity: "booking_outreach",
        };
      },
      execute: async (a, caller) => {
        const ov = await overviewFor(caller, opt(a.planner));
        const { planner, page } = pickPage(ov, opt(a.booking_page));
        const timeframe = s(a.timeframe) === "month" ? "month" : "soon";
        const r = await startOutreach(actorOf(caller), {
          plannerId: planner.id, bookingTypeId: page.id, timeframe, month: timeframe === "month" ? monthArg(a) : null,
          contactIds: (Array.isArray(a.client_ids) ? a.client_ids : []).map((x) => s(x)),
        });
        return {
          result: r,
          summary: `Started outreach for ${r.created} client${r.created === 1 ? "" : "s"} from ${planner.name}${r.run ? ` (${r.run.sent.email} emails, ${r.run.sent.sms} texts sent now)` : ""}`,
          entity: "booking_outreach",
        };
      },
    },
    {
      name: "sig_outreach_decide",
      title: "Decide on a client's outreach",
      description: "After outreach (usually when a client comes back after three tries): restart = three more tries starting now; booked = mark booked (set up another way); stop = no more messages.",
      risk: "write",
      area: "bookings",
      inputSchema: obj({ outreach_id: str("Outreach id (from sig_outreach_clients)"), decision: strEnum(["restart", "booked", "stop"], "What to do"), note: str("Optional note") }, ["outreach_id", "decision"]),
      run: async (a, caller) => {
        const decision = need(a, "decision");
        await decideOutreach(actorOf(caller), need(a, "outreach_id"), decision, opt(a.note) ?? null);
        return { result: { ok: true }, summary: `Outreach ${decision === "restart" ? "restarted" : decision === "booked" ? "marked booked" : "stopped"}`, entity: "booking_outreach", recordId: need(a, "outreach_id") };
      },
    },
  ];
}
