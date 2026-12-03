"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BellRing, KeyRound, Mail, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { CONTACT } from "@/lib/public-site/site-data";
import { clientPost } from "./questions";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const PUSH = "/api/client/push";
function keyBytes(base64: string) {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function ClientSettings({ emailOn }: { emailOn: boolean }) {
  const [email, setEmail] = useState(emailOn);
  const [canPush, setCanPush] = useState(false);
  const [push, setPush] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !KEY) return;
    navigator.serviceWorker.ready.then((r) => { setCanPush(true); return r.pushManager.getSubscription(); }).then((s) => setPush(Boolean(s))).catch(() => {});
  }, []);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await fn();
      setSaved("Saved.");
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const togglePush = (on: boolean) => run(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (on) {
      if ((await Notification.requestPermission()) !== "granted") throw new Error("Alerts are blocked in this browser's settings.");
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) });
      await clientPost(PUSH, { subscription: s.toJSON() });
    } else {
      const s = await reg.pushManager.getSubscription();
      if (s) {
        await fetch(`${PUSH}?endpoint=${encodeURIComponent(s.endpoint)}`, { method: "DELETE" });
        await s.unsubscribe();
      }
    }
    setPush(on);
  });
  const row = "flex items-center justify-between gap-4 p-5";
  return (
    <div className="space-y-8">
      <div><h1 className="font-serif text-4xl">Settings</h1><p className="mt-2 text-lg text-muted-foreground">Your alerts and sign-in.</p></div>
      <section className="space-y-3">
        <h2 className="font-serif text-2xl">Alerts</h2>
        <div className="sig-dash-card divide-y">
          <div className={row}><Label htmlFor="al-email" className="flex gap-3 text-lg font-medium"><Mail className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>Email me<span className="block text-base font-normal text-muted-foreground">New messages, files and to-dos. The email never says what they&rsquo;re about.</span></span></Label><Switch id="al-email" checked={email} disabled={busy} onCheckedChange={(on) => void run(async () => { await clientPost("/api/client/notifications", { action: "email", on }); setEmail(on); })} /></div>
          <div className={row}><Label htmlFor="al-push" className="flex gap-3 text-lg font-medium"><BellRing className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>Alerts on this device<span className="block text-base font-normal text-muted-foreground">{canPush ? "Shows a note on this phone or computer." : "Not available in this browser."}</span></span></Label><Switch id="al-push" checked={push} disabled={busy || !canPush} onCheckedChange={(on) => void togglePush(on)} /></div>
        </div>
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <p role="status" className="text-muted-foreground">{saved}</p>
      </section>
      <section className="space-y-3">
        <h2 className="font-serif text-2xl">Profile and sign-in</h2>
        <div className="sig-dash-card divide-y text-lg">
          <div className={`${row} flex-wrap`}><span className="flex gap-3 font-medium"><UserRound className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>Profile<span className="block text-base font-normal text-muted-foreground">Your phone, email and address.</span></span></span><Button asChild variant="outline" className="h-12 text-base"><Link href="/client/profile">Open profile</Link></Button></div>
          <div className={`${row} flex-wrap`}><span className="flex gap-3 font-medium"><KeyRound className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>Password<span className="block text-base font-normal text-muted-foreground">We&rsquo;ll email you a link to change it.</span></span></span><Button asChild variant="outline" className="h-12 text-base"><a href="/forgot-password">Change password</a></Button></div>
          <div className={row}><span className="flex gap-3 font-medium"><ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>Two-step login is on<span className="block text-base font-normal text-muted-foreground">New phone? Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a> and we&rsquo;ll help.</span></span></span></div>
        </div>
      </section>
    </div>
  );
}
