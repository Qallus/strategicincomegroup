import { NextRequest, NextResponse } from "next/server";
import { assertCanManageType, requireBookingManager } from "@/lib/booking/access";
import { loadAvailability, loadDateOverrides, replaceAvailability } from "@/lib/booking/data";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { loadEffectiveAvailability } from "@/lib/booking/schedule";
import type { BookingType } from "@/lib/booking/types";

function errStatus(msg: string) {
  return /authentication/i.test(msg) ? 401 : /permission|required/i.test(msg) ? 403 : 500;
}

export async function GET(request: NextRequest) {
  try {
    const m = await requireBookingManager(request);
    const typeId = request.nextUrl.searchParams.get("booking_type_id");
    if (!typeId) throw new Error("booking_type_id is required.");
    await assertCanManageType(m, typeId);
    const [rules, overrides, typeRow] = await Promise.all([
      loadAvailability(typeId), loadDateOverrides(typeId),
      createSupabaseAdminClient().from("booking_types").select("*").eq("id", typeId).maybeSingle(),
    ]);
    // "work_schedule" = the planner books from My Profile → Schedule, so these page hours aren't used.
    const effective = typeRow.data ? await loadEffectiveAvailability(typeRow.data as BookingType).catch(() => null) : null;
    return NextResponse.json({ rules, overrides, source: effective?.source ?? "page" });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to load availability";
    return NextResponse.json({ message: msg }, { status: errStatus(msg) });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const m = await requireBookingManager(request, body?.actionToken);
    const typeId = String(body?.booking_type_id || "");
    if (!typeId) throw new Error("booking_type_id is required.");
    await assertCanManageType(m, typeId);
    const rules = Array.isArray(body?.rules) ? body.rules : [];
    return NextResponse.json({ rules: await replaceAvailability(typeId, rules) });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to save availability";
    return NextResponse.json({ message: msg }, { status: errStatus(msg) });
  }
}
