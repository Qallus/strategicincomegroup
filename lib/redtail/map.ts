import { createHash } from "node:crypto";

// Redtail contact → SIG contact fields. Pure (no server-only imports) so it can be tested
// on its own. Used by lib/redtail/sync.ts.
//
// Deliberately NOT mapped: tax_id (SSN/EIN). Date of birth, gender, marital status and date of
// death ARE mapped: they drive client automations (birthday cards; one vs two emails per household).

type Json = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown) => (Array.isArray(v) ? (v as Json[]) : []);
const live = (rows: Json[]) => rows.filter((r) => r.deleted !== true);
/** Primary, else preferred, else first. */
const pick = (rows: Json[]) => rows.find((r) => r.is_primary === true) ?? rows.find((r) => r.is_preferred === true) ?? rows[0];

/** Redtail dates are "YYYY-MM-DD" (or a full timestamp); keep just the date. */
function isoDate(v: unknown) {
  const m = typeof v === "string" ? /^(\d{4}-\d{2}-\d{2})/.exec(v.trim()) : null;
  return m ? m[1] : null;
}

function phoneOf(c: Json) {
  const p = pick(live(list(c.phones)));
  if (!p) return null;
  const digits = String(p.number ?? "").replace(/\D/g, "");
  if (!digits) return null;
  const cc = String(p.country_code ?? "").replace(/\D/g, "");
  const ext = str(p.extension);
  // E.164 when Redtail gives a country code (the dialer and SMS expect it).
  const base = cc ? `+${cc}${digits}` : digits;
  return ext ? `${base} x${ext}` : base;
}

function familyOf(c: Json) {
  // `family` comes back as an object (or a one-item list) with `members`.
  const raw = Array.isArray(c.family) ? (c.family as Json[])[0] : (c.family as Json | undefined);
  if (!raw || raw.deleted === true) return null;
  const me = list(raw.members).find((m) => Number(m.contact_id) === Number(c.id));
  return {
    id: raw.id ?? null,
    name: str(raw.name),
    relationship: me ? str(me.relationship_name) : null,
    head_of_household: me ? me.hoh === true : null,
  };
}

/** Redtail contact → the SIG columns Redtail owns. */
export function mapContact(c: Json) {
  const business = /business|trust|association|union/i.test(String(c.type ?? ""));
  const email = pick(live(list(c.emails)));
  const address = pick(live(list(c.addresses)));
  const statusName = str(c.status);
  const fields = {
    first_name: business ? str(c.company_name) ?? str(c.full_name) : str(c.first_name),
    last_name: business ? null : str(c.last_name),
    email: str(email?.address)?.toLowerCase() ?? null,
    phone: phoneOf(c),
    company: business ? str(c.company_name) : str(c.employer),
    address_line_1: str(address?.street_address),
    address_line_2: str(address?.secondary_address),
    city: str(address?.city),
    state: str(address?.state),
    zip_code: str(address?.zip),
    date_of_birth: isoDate(c.dob),
    gender: str(c.gender),
    marital_status: str(c.marital_status),
    date_of_death: isoDate(c.death_date),
  };
  const redtail = {
    id: c.id,
    type: str(c.type),
    status: statusName,
    category: str(c.category),
    source: str(c.source),
    nickname: str(c.nickname),
    job_title: str(c.job_title),
    servicing_advisor: str(c.servicing_advisor),
    writing_advisor: str(c.writing_advisor),
    client_since: str(c.client_since),
    family: familyOf(c),
  };
  const status: "active" | "inactive" | "archived" =
    c.deleted === true ? "archived" : statusName && /inactive|deceased|terminat|former|closed/i.test(statusName) ? "inactive" : "active";
  const hash = createHash("sha1").update(JSON.stringify({ fields, redtail, status })).digest("hex");
  return { fields, redtail, status, hash, updatedAt: str(c.updated_at) };
}

