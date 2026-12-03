// Details a client may ask SIG to change. Shared by the form and the server.
export const CHANGE_FIELDS = [
  { key: "email", label: "Email", max: 200 },
  { key: "phone", label: "Phone", max: 40 },
  { key: "address_line_1", label: "Street address", max: 200 },
  { key: "address_line_2", label: "Apartment or unit", max: 200 },
  { key: "city", label: "City", max: 100 },
  { key: "state", label: "State", max: 60 },
  { key: "zip_code", label: "ZIP code", max: 20 },
] as const;

/** Only the fields above, as short plain text. */
export function cleanChanges(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const f of CHANGE_FIELDS) {
    const v = (raw as Record<string, unknown>)[f.key];
    if (typeof v === "string" && v.trim()) out[f.key] = f.key === "email" ? v.trim().toLowerCase().slice(0, f.max) : v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, f.max);
  }
  return out;
}
