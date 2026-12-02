import "server-only";
import { decrypt, encrypt } from "@/lib/credentials/crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { YellowBusInput, YellowBusItem } from "./types";

// Yellow Bus: SIG's tools and services with how to log in. Passwords are encrypted with the
// Credentials master key and bound to the row (provider "yellow_bus", instance = item id), so a
// ciphertext copied onto another row won't decrypt.

const ENC = { provider: "yellow_bus", field: "password" };
const COLUMNS =
  "id, name, category, description, login_url, username, two_factor, mcp_connector, notes, sort_order, archived_at, password_ciphertext, updated_at, updated_by";

const clean = (v: unknown, max = 2000) => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

function checkUrl(v: string | null, label: string) {
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
    return u.toString();
  } catch {
    throw new Error(`${label} must be a web address starting with https://`);
  }
}

export async function listItems({ includeReveals }: { includeReveals: boolean }): Promise<YellowBusItem[]> {
  const db = createSupabaseAdminClient();
  const { data, error } = await db.from("yellow_bus_items").select(COLUMNS).order("sort_order").order("name");
  if (error) throw error;
  const rows = data ?? [];

  const ids = new Set(rows.map((r) => r.updated_by).filter(Boolean) as string[]);
  const reveals = new Map<string, { profile_id: string | null; revealed_at: string }>();
  if (includeReveals && rows.length) {
    const { data: rv } = await db
      .from("yellow_bus_reveals")
      .select("item_id, profile_id, revealed_at")
      .in("item_id", rows.map((r) => r.id))
      .order("revealed_at", { ascending: false })
      .limit(2000);
    for (const r of rv ?? []) {
      if (!reveals.has(r.item_id)) reveals.set(r.item_id, r);
      if (r.profile_id) ids.add(r.profile_id);
    }
  }
  const names = new Map<string, string>();
  if (ids.size) {
    const { data: people } = await db.from("profiles").select("id, full_name, email").in("id", [...ids]);
    for (const p of people ?? []) names.set(p.id, p.full_name || p.email || "Someone");
  }

  return rows.map((r) => {
    const rv = reveals.get(r.id);
    return {
      id: r.id,
      name: r.name,
      category: r.category,
      description: r.description,
      login_url: r.login_url,
      username: r.username,
      two_factor: r.two_factor,
      mcp_connector: r.mcp_connector,
      notes: r.notes,
      sort_order: r.sort_order,
      archived_at: r.archived_at,
      has_password: Boolean(r.password_ciphertext),
      updated_at: r.updated_at,
      updated_by_name: r.updated_by ? names.get(r.updated_by) ?? null : null,
      last_reveal: rv ? { by: rv.profile_id ? names.get(rv.profile_id) ?? null : null, at: rv.revealed_at } : null,
    };
  });
}

export async function saveItem(input: YellowBusInput, actorId: string): Promise<string> {
  const name = clean(input.name, 120);
  if (!name) throw new Error("Give the tool a name.");
  const row: Record<string, unknown> = {
    name,
    category: clean(input.category, 80),
    description: clean(input.description, 4000),
    login_url: checkUrl(clean(input.login_url, 1000), "Login URL"),
    username: clean(input.username, 300),
    two_factor: clean(input.two_factor, 300),
    mcp_connector: clean(input.mcp_connector, 1000),
    notes: clean(input.notes, 4000),
    updated_by: actorId,
    updated_at: new Date().toISOString(),
  };
  if (typeof input.sort_order === "number" && Number.isFinite(input.sort_order)) row.sort_order = Math.round(input.sort_order);

  const db = createSupabaseAdminClient();
  let id = input.id;
  if (id) {
    const { error } = await db.from("yellow_bus_items").update(row).eq("id", id);
    if (error) throw error;
  } else {
    if (row.sort_order === undefined) {
      const { data: last } = await db.from("yellow_bus_items").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      row.sort_order = (last?.sort_order ?? 0) + 10;
    }
    const { data, error } = await db.from("yellow_bus_items").insert({ ...row, created_by: actorId }).select("id").single();
    if (error) throw error;
    id = data.id as string;
  }

  // The password is bound to the row id, so it is written after the row exists.
  const password = typeof input.password === "string" ? input.password : "";
  if (input.clear_password) {
    const { error } = await db
      .from("yellow_bus_items")
      .update({ password_ciphertext: null, password_iv: null, password_auth_tag: null, password_key_version: null })
      .eq("id", id);
    if (error) throw error;
  } else if (password) {
    const enc = encrypt(password, ENC.provider, id!, ENC.field);
    const { error } = await db
      .from("yellow_bus_items")
      .update({ password_ciphertext: enc.ciphertext, password_iv: enc.iv, password_auth_tag: enc.auth_tag, password_key_version: enc.key_version })
      .eq("id", id);
    if (error) throw error;
  }
  return id!;
}

export async function setArchived(ids: string[], archived: boolean, actorId: string) {
  const { error } = await createSupabaseAdminClient()
    .from("yellow_bus_items")
    .update({ archived_at: archived ? new Date().toISOString() : null, updated_by: actorId, updated_at: new Date().toISOString() })
    .in("id", ids);
  if (error) throw error;
}

/** Permanent: the row, its encrypted password and its reveal log. */
export async function deleteItems(ids: string[]) {
  const { error } = await createSupabaseAdminClient().from("yellow_bus_items").delete().in("id", ids);
  if (error) throw error;
}

export async function reorder(ids: string[]) {
  const db = createSupabaseAdminClient();
  await Promise.all(ids.map((id, i) => db.from("yellow_bus_items").update({ sort_order: (i + 1) * 10 }).eq("id", id)));
}

/** Decrypt one password for a Super Admin and log who saw it. */
export async function revealPassword(id: string, actorId: string): Promise<string> {
  const db = createSupabaseAdminClient();
  const { data, error } = await db
    .from("yellow_bus_items")
    .select("password_ciphertext, password_iv, password_auth_tag, password_key_version")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data?.password_ciphertext) throw new Error("No password saved for this tool.");
  const value = decrypt({
    ciphertext: data.password_ciphertext,
    iv: data.password_iv,
    auth_tag: data.password_auth_tag,
    key_version: data.password_key_version ?? 1,
    provider: ENC.provider,
    instance: id,
    field: ENC.field,
  });
  await db.from("yellow_bus_reveals").insert({ item_id: id, profile_id: actorId });
  return value;
}
