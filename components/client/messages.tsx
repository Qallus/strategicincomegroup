"use client";

import { useCallback } from "react";
import type { MessagePage } from "@/lib/client/types";
import { CONTACT } from "@/lib/public-site/site-data";
import { COUNTS_CHANGED } from "./counts";
import { clientPost } from "./questions";
import { Thread } from "./thread";
import { postForm } from "./upload-dialog";

const API = "/api/client/messages";

export function ClientMessages({ first, live = true }: { first: MessagePage | null; live?: boolean }) {
  const load = useCallback(async (before?: string): Promise<MessagePage> => {
    const res = await fetch(`${API}${before ? `?before=${encodeURIComponent(before)}` : ""}`, { cache: "no-store" });
    if (res.status === 401) window.location.assign("/login?next=/client/messages");
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "We couldn't load your messages.");
    return json as MessagePage;
  }, []);
  return (
    <div className="space-y-4">
      <div><h1 className="font-serif text-4xl">Messages</h1><p className="mt-2 text-lg text-muted-foreground">A private chat with your SIG team.</p></div>
      {first ? (
        <Thread
          side="client" first={first} load={load} live={live}
          send={(body, file) => postForm(API, { body, ...(file ? { file } : {}) })}
          onSeen={(id) => void clientPost(API, { action: "read", id }).then(() => window.dispatchEvent(new Event(COUNTS_CHANGED))).catch(() => {})}
          openFile={(id) => { window.open(`/api/client/documents/${id}`, "_blank", "noopener"); }}
          empty="No messages yet. Say hello to your team."
          note={`Not for emergencies, or to buy, sell or move money. Call ${CONTACT.phone} for those.`}
        />
      ) : <p className="sig-dash-card p-6 text-lg text-muted-foreground">Messages are coming soon. Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a> any time.</p>}
    </div>
  );
}
