import { DashboardCanvas } from "@/components/dashboard/dashboard-canvas";
import { seedFor } from "@/lib/client/cards";
import { clientFirstName } from "@/lib/client/data";
import { requireClientPage } from "@/lib/client/guard";
import { clientViewer } from "@/lib/client/layout-rules";
import { clientLayout, pagesOff } from "@/lib/client/layouts";

export default async function ClientHomePage() {
  const me = await requireClientPage("/client");
  const [l, firstName, off] = await Promise.all([clientLayout(me.accountId), clientFirstName(me.contactId), pagesOff()]);
  return (
    <DashboardCanvas
      viewer={clientViewer(firstName, me.profileId)}
      initialPrefs={{ layout: l.layout, whatsNewDismissed: [], getStartedDismissed: true, customized: l.level === "client" }}
      seed={await seedFor(me, l.layout, { skipWeather: true })}
      client={{ mode: "client", pagesOff: off, layoutUrl: "/api/client/layout", dataUrl: "/api/client/data", version: l.version, locked: l.locked, resetLabel: "Reset my page", resetText: "Your changes are removed and you see the page SIG set up for you." }}
    />
  );
}
