import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Appointments } from "@/components/client/appointments";
import { ClientShell } from "@/components/client/client-shell";
import { ClientNotices } from "@/components/client/notices";
import { ClientDocuments } from "@/components/client/documents";
import { ClientEvents } from "@/components/client/events";
import { LookOnly, PreviewLinks } from "@/components/client/look-only";
import { ClientMessages } from "@/components/client/messages";
import { ClientPlanView } from "@/components/client/plan";
import { ClientProfileView } from "@/components/client/profile";
import { ClientResources } from "@/components/client/resources";
import { ClientSettings } from "@/components/client/settings";
import { ClientTasks } from "@/components/client/tasks";
import { ClientTeam } from "@/components/client/team";
import { DashboardCanvas } from "@/components/dashboard/dashboard-canvas";
import { RealClientLink, ViewAsBanner, ViewAsMenu } from "@/components/layout/view-as";
import { getRealProfile } from "@/lib/auth/server";
import { clientArticles } from "@/lib/client/cards";
import { clientEventList } from "@/lib/client/events";
import { clientViewer } from "@/lib/client/layout-rules";
import { pagesOff, resolveLayout } from "@/lib/client/layouts";
import { NOBODY, SAMPLE_NAME, sampleCounts, sampleDocs, sampleMeeting, sampleNotices, sampleMessages, samplePlan, samplePortalSeed, sampleProfile, sampleSettings, sampleTasks, sampleTeam } from "@/lib/client/sample";
import { CLIENT_PAGES } from "@/lib/client/widgets";
import { ROLES } from "@/lib/rbac/roles";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Client preview", robots: { index: false } };

async function overview(off: string[]) {
  const [l, seed] = await Promise.all([resolveLayout(null), samplePortalSeed()]);
  return (
    <DashboardCanvas
      viewer={clientViewer(SAMPLE_NAME)}
      initialPrefs={{ layout: l.layout, whatsNewDismissed: [], getStartedDismissed: true, customized: false }}
      seed={seed}
      client={{ mode: "try", base: "/client-preview", pagesOff: off, layoutUrl: "", dataUrl: "/api/client-preview/data", version: 0, locked: l.locked, resetLabel: "Reset my page", resetText: "Your changes are removed and you see the page SIG set up for you." }}
    />
  );
}

const PAGES: Record<(typeof CLIENT_PAGES)[number]["id"], () => Promise<React.ReactNode>> = {
  appointments: async () => <Appointments meetings={[sampleMeeting()]} options={[]} email={null} phone={null} startBooking={false} />,
  messages: async () => <ClientMessages first={{ messages: sampleMessages(), more: false }} live={false} />,
  documents: async () => <ClientDocuments docs={sampleDocs()} missing={false} />,
  tasks: async () => <ClientTasks tasks={sampleTasks()} />,
  events: async () => <ClientEvents events={await clientEventList(NOBODY)} />,
  team: async () => <ClientTeam team={sampleTeam} />,
  plan: async () => <ClientPlanView plan={samplePlan()} base="/client-preview" />,
  resources: async () => <ClientResources articles={await clientArticles(12)} />,
};

// "View as Client": the client portal with a made-up client. Super Admins only.
export default async function ClientPreviewPage({ params }: { params: Promise<{ page?: string[] }> }) {
  const me = await getRealProfile();
  if (!me) redirect("/login?next=/client-preview");
  if (me.status !== "active" || me.role !== ROLES.SUPER_ADMIN) redirect("/access-restricted");
  const [{ page }, off] = await Promise.all([params, pagesOff()]);
  const own = page?.[0] === "profile" ? <ClientProfileView profile={sampleProfile()} /> : page?.[0] === "settings" ? <ClientSettings start={sampleSettings} /> : page?.[0] === "notifications" ? <ClientNotices notices={sampleNotices()} live={false} /> : null;
  const found = CLIENT_PAGES.find((p) => p.id === page?.[0]);
  if (page && (page.length > 1 || (!own && (!found || off.includes(found.id))))) notFound();
  return (
    <ClientShell
      name={SAMPLE_NAME} pagesOff={off} menu base="/client-preview" sampleCounts={sampleCounts}
      tools={<ViewAsMenu role={ROLES.CLIENT} />}
      banner={<ViewAsBanner role={ROLES.CLIENT}>{found || own ? "Sample client. Buttons are off." : "Sample client. Try adding, moving and hiding cards. Nothing is saved."} <RealClientLink /></ViewAsBanner>}
    >
      {own ? <LookOnly>{own}</LookOnly> : found ? <LookOnly>{await PAGES[found.id]()}</LookOnly> : <PreviewLinks pages={[...CLIENT_PAGES.filter((p) => !off.includes(p.id)).map((p) => p.href), "/client/profile", "/client/settings", "/client/notifications"]}>{await overview(off)}</PreviewLinks>}
    </ClientShell>
  );
}
