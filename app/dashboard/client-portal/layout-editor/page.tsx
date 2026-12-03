import { redirect } from "next/navigation";
import { LayoutEditor } from "@/components/client/layout-editor";
import { isAdmin } from "@/lib/client/admin";
import { sampleSeed } from "@/lib/client/cards";
import { staffLayout } from "@/lib/client/layouts";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { requirePagePermission } from "@/lib/rbac/guard";

export default async function DefaultLayoutPage() {
  const me = await requirePagePermission(PERMISSIONS.MANAGE_PARTICIPANTS, "/dashboard/client-portal/layout-editor");
  if (!isAdmin(me)) redirect("/dashboard/client-portal");
  const [start, seed] = await Promise.all([staffLayout(me, null), sampleSeed()]);
  return <LayoutEditor id={null} name={null} start={start} hasOwn={false} seed={seed} />;
}
