"use client";

import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { CLIENT_FAB, useFabVisible } from "@/components/layout/fab-visibility";
import { SiteFab } from "@/components/public-site/site-fab";

/** The website's help button in the portal. Hidden, it leaves a small tab at the edge to bring it back.
 *  Left off on Messages: the client is already talking to SIG there, and it would cover the Send button. */
export function ClientFab({ base, pagesOff }: { base: string; pagesOff: string[] }) {
  const { visible, setVisible } = useFabVisible(CLIENT_FAB);
  const pathname = usePathname();
  if (visible === null || pathname?.startsWith(`${base}/messages`)) return null;
  if (visible) return <SiteFab portal={{ base, pagesOff, onHide: () => setVisible(false) }} />;
  return (
    <button
      type="button"
      onClick={() => setVisible(true)}
      aria-label="Show the help button"
      title="Show the help button"
      className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-0 z-[45] flex h-11 w-8 items-center justify-center rounded-l-xl border border-r-0 bg-background/95 text-muted-foreground shadow-md backdrop-blur transition hover:text-foreground lg:bottom-8 print:hidden"
    >
      <MessageCircle className="h-4 w-4" aria-hidden />
    </button>
  );
}
