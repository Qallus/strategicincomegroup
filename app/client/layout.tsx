import type { Metadata } from "next";
import { ClientShell } from "@/components/client/client-shell";
import { IdleSignOut } from "@/components/client/idle-sign-out";
import { IDLE_MINUTES } from "@/lib/client/access";
import { clientFirstName } from "@/lib/client/data";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { ownPhoto } from "@/lib/client/photos";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Client Portal", robots: { index: false } };

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const me = await requireClientPage("/client", { beforeTerms: true });
  const [name, off, photo] = await Promise.all([clientFirstName(me.contactId), pagesOff(), ownPhoto(me.contactId)]);
  return (
    <>
      <IdleSignOut minutes={IDLE_MINUTES} />
      <ClientShell name={name} pagesOff={off} menu={me.termsCurrent} photo={photo.src}>{children}</ClientShell>
    </>
  );
}
