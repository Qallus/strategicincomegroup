import { notFound, redirect } from "next/navigation";
import { PreviewFrame } from "@/components/client/preview-frame";
import { DashboardCanvas } from "@/components/dashboard/dashboard-canvas";
import { logClientEvent } from "@/lib/client/access";
import { isAdmin, loadAccount } from "@/lib/client/admin";
import { seedFor } from "@/lib/client/cards";
import { clientFirstName } from "@/lib/client/data";
import { clientViewer } from "@/lib/client/layout-rules";
import { clientLayout } from "@/lib/client/layouts";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { requirePagePermission } from "@/lib/rbac/guard";

// Admins and Super Admins only. Logged before anything is loaded: if it can't be logged, it isn't shown.
export default async function ClientPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requirePagePermission(PERMISSIONS.MANAGE_PARTICIPANTS, "/dashboard/client-portal");
  if (!isAdmin(me)) redirect("/dashboard/client-portal");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const account = await loadAccount(id).catch(() => null);
  if (!account) notFound();
  await logClientEvent({ contactId: account.contact_id, actorId: me.id, actorType: "staff", action: "previewed" });
  const [l, name] = await Promise.all([clientLayout(id), clientFirstName(account.contact_id)]);
  return (
    <PreviewFrame name={name || "this client"}>
      <DashboardCanvas
        viewer={clientViewer(name)}
        initialPrefs={{ layout: l.layout, whatsNewDismissed: [], getStartedDismissed: true, customized: false }}
        seed={await seedFor({ contactId: account.contact_id }, l.layout)}
        client={{ mode: "preview", layoutUrl: "", dataUrl: null, version: 0, locked: l.locked, resetLabel: "", resetText: "" }}
      />
    </PreviewFrame>
  );
}
