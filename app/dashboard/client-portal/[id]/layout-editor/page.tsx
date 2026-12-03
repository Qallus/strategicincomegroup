import { notFound } from "next/navigation";
import { LayoutEditor } from "@/components/client/layout-editor";
import { loadAccount, needVisible } from "@/lib/client/admin";
import { sampleSeed } from "@/lib/client/cards";
import { clientFirstName } from "@/lib/client/data";
import { staffLayout } from "@/lib/client/layouts";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { requirePagePermission } from "@/lib/rbac/guard";

export default async function ClientLayoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requirePagePermission(PERMISSIONS.MANAGE_PARTICIPANTS, "/dashboard/client-portal");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const account = await loadAccount(id).then(async (a) => { await needVisible(me, a.contact_id); return a; }).catch(() => null);
  if (!account) notFound();
  const [start, seed, name] = await Promise.all([staffLayout(me, id), sampleSeed(), clientFirstName(account.contact_id)]);
  return <LayoutEditor id={id} name={name || "This client"} start={start} hasOwn={start.clientHasOwn} seed={seed} />;
}
