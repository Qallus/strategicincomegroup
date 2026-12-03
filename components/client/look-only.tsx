"use client";

import { useRouter } from "next/navigation";

const stop = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); };

/** Nothing inside can be pressed. */
export function LookOnly({ children }: { children: React.ReactNode }) {
  return <div onClickCapture={stop} onSubmitCapture={stop}>{children}</div>;
}

/** For the sample Overview: cards can be moved and hidden, and links stay inside the preview. */
export function PreviewLinks({ pages, children }: { pages: string[]; children: React.ReactNode }) {
  const router = useRouter();
  const onLink = (e: React.MouseEvent) => {
    const href = (e.target as Element).closest("a")?.getAttribute("href");
    if (href == null) return;
    const path = href.split("?")[0];
    // Already a preview link (the All features list): let it through.
    if (path === "/client-preview" || path.startsWith("/client-preview/")) return;
    stop(e);
    if (pages.includes(path)) router.push(path.replace("/client", "/client-preview"));
  };
  return <div onClickCapture={onLink} onAuxClickCapture={onLink} onSubmitCapture={stop}>{children}</div>;
}
