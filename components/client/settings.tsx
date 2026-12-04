"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, BellRing, Cake, FileText, KeyRound, ListChecks, Mail, MessageCircle, MessageSquareText, MessagesSquare, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CLIENT_FAB, useFabVisible } from "@/components/layout/fab-visibility";
import { ALERT_TOPICS, choiceOn, type AlertChannel, type AlertSettings, type AlertTopic, type ChoiceTopic } from "@/lib/client/alert-topics";
import { CONTACT } from "@/lib/public-site/site-data";
import { SMS_OPT_IN_DISCLOSURE } from "@/lib/sms/constants";
import { clientPost } from "./questions";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const PUSH = "/api/client/push";
const API = "/api/client/notifications";
function keyBytes(base64: string) {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
const TOPIC_ICONS: Record<AlertTopic, LucideIcon> = { message: MessagesSquare, document: FileText, task: ListChecks, profile: UserRound };
const TABS = [["notifications", "Notifications"], ["email", "Email"], ["sms", "SMS"], ["messages", "Direct Messages"], ["account", "Account"]] as const;
const ROW = "flex items-center justify-between gap-4 p-5";

type RowProps = { id: string; icon: LucideIcon; label: string; about: React.ReactNode; on: boolean; disabled?: boolean; set: (on: boolean) => void };
function Choice({ id, icon: Icon, label, about, on, disabled, set }: RowProps) {
  return (
    <div className={ROW}>
      <Label htmlFor={id} className="flex gap-3 text-lg font-medium"><Icon className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>{label}<span className="block text-base font-normal text-muted-foreground">{about}</span></span></Label>
      <Switch id={id} checked={on} disabled={disabled} onCheckedChange={set} />
    </div>
  );
}
const Head = ({ title, children }: { title: string; children: React.ReactNode }) => <div><h2 className="font-serif text-2xl">{title}</h2><p className="mt-1 text-base text-muted-foreground">{children}</p></div>;
const Always = ({ children }: { children: React.ReactNode }) => <p className="text-base text-muted-foreground">{children}</p>;

export function ClientSettings({ start, tab }: { start: AlertSettings; tab?: string }) {
  const fab = useFabVisible(CLIENT_FAB);
  const [s, setS] = useState(start);
  const [canPush, setCanPush] = useState(false);
  const [push, setPush] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [agreeing, setAgreeing] = useState(false);
  const [agreed, setAgreed] = useState(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !KEY) return;
    navigator.serviceWorker.ready.then((r) => { setCanPush(true); return r.pushManager.getSubscription(); }).then((x) => setPush(Boolean(x))).catch(() => {});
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
      const x = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) });
      await clientPost(PUSH, { subscription: x.toJSON() });
    } else {
      const x = await reg.pushManager.getSubscription();
      if (x) {
        await fetch(`${PUSH}?endpoint=${encodeURIComponent(x.endpoint)}`, { method: "DELETE" });
        await x.unsubscribe();
      }
    }
    setPush(on);
  });
  const setEmail = (on: boolean) => run(async () => { await clientPost(API, { action: "email", on }); setS((x) => ({ ...x, email: on })); });
  const setTexts = (on: boolean) => run(async () => { await clientPost(API, { action: "texts", on, agree: on }); setS((x) => ({ ...x, texts: { ...x.texts, on } })); });
  const pick = (channel: AlertChannel, topic: ChoiceTopic) => ({
    on: choiceOn(s.choices, channel, topic),
    set: (on: boolean) => void run(async () => { await clientPost(API, { action: "choice", channel, topic, on }); setS((x) => ({ ...x, choices: { ...x.choices, [`${channel}:${topic}`]: on } })); }),
  });
  const lock = busy || !s.ready;
  const t = s.texts;
  const textLock = lock || !t.on || !t.alerts;
  const topics = (channel: AlertChannel, disabled: boolean) => ALERT_TOPICS.map((x) => <Choice key={x.id} id={`${channel}-${x.id}`} icon={TOPIC_ICONS[x.id]} label={x.label} about={x.about} disabled={disabled} {...pick(channel, x.id)} />);
  const soon = <p className="rounded-xl border bg-muted/50 p-4 text-base">Text alerts for messages, files and to-dos aren&rsquo;t available yet.</p>;
  const device = canPush ? "Shows a note on this phone or computer." : "Not available in this browser.";
  return (
    <div className="space-y-6">
      <div><h1 className="font-serif text-4xl">Settings</h1><p className="mt-2 text-lg text-muted-foreground">Choose what SIG sends you, and how.</p></div>
      <Tabs defaultValue={TABS.some(([id]) => id === tab) ? tab : "notifications"} onValueChange={() => { setError(""); setSaved(""); }}>
        <TabsList className="h-14 p-1.5" aria-label="Settings">{TABS.map(([id, label]) => <TabsTrigger key={id} value={id} className="h-11 px-4 text-base">{label}</TabsTrigger>)}</TabsList>
        {s.ready ? null : <p className="mt-4 rounded-xl border bg-muted/50 p-4 text-base">More choices are coming soon.</p>}
        <TabsContent value="notifications" className="mt-6 space-y-6">
          <section className="space-y-3">
            <Head title="In the portal">What shows under the bell at the top of the page.</Head>
            <div className="sig-dash-card divide-y">{topics("bell", lock)}</div>
          </section>
          <section className="space-y-3">
            <Head title="On your devices">Short notes on your phone or computer. They never say what a message or file is about.</Head>
            <div className="sig-dash-card divide-y">
              <Choice id="al-push" icon={BellRing} label="Alerts on this device" about={device} on={push} disabled={busy || !canPush} set={(on) => void togglePush(on)} />
              {topics("push", lock)}
            </div>
            <Always>These choices cover every device where alerts are on.</Always>
          </section>
        </TabsContent>
        <TabsContent value="email" className="mt-6 space-y-3">
          <Head title="Email">Emails never say what a message or file is about.</Head>
          <div className="sig-dash-card divide-y">
            <Choice id="al-email" icon={Mail} label="Email alerts" about="Turn all the alerts below on or off." on={s.email} disabled={busy} set={(on) => void setEmail(on)} />
            {topics("email", lock || !s.email)}
          </div>
          <div className="sig-dash-card"><Choice id="email-greetings" icon={Cake} label="Birthday greetings" about="A birthday note by email." disabled={lock} {...pick("email", "greetings")} /></div>
          <Always>You always get emails about your sign-in, and about meetings and events you book.</Always>
        </TabsContent>
        <TabsContent value="sms" className="mt-6 space-y-3">
          <Head title="SMS">Text messages from SIG.</Head>
          <div className="sig-dash-card divide-y">
            <Choice
              id="al-sms" icon={MessageSquareText} label="Texts from SIG"
              about={!t.phone ? "We don't have a mobile number for you. Please add one in Profile." : t.stopped ? <>You replied STOP. To get texts again, reply START to one of our texts.</> : <>Sent to {t.phone}. Turning this off stops all texts from SIG to this number.</>}
              on={t.on} disabled={busy || !t.phone || t.stopped}
              set={(on) => { if (on) { setAgreed(false); setAgreeing(true); } else void setTexts(false); }}
            />
            <Choice id="sms-greetings" icon={Cake} label="Birthday greetings" about="A birthday note by text." disabled={lock || !t.on} {...pick("sms", "greetings")} on={t.on && pick("sms", "greetings").on} />
          </div>
          <Head title="Text alerts">Only sent 8 am to 8 pm, Arizona time.</Head>
          {t.alerts ? null : soon}
          <div className="sig-dash-card divide-y">{topics("sms", textLock)}</div>
          <Always>You choose meeting texts when you book. Message and data rates may apply. Reply STOP to any text to opt out, or HELP for help.</Always>
        </TabsContent>
        <TabsContent value="messages" className="mt-6 space-y-3">
          <Head title="Direct Messages">How we tell you when your SIG team writes to you.</Head>
          <div className="sig-dash-card divide-y">
            <Choice id="dm-bell" icon={Bell} label="Bell" about="Shows under the bell in the portal." disabled={lock} {...pick("bell", "message")} />
            <Choice id="dm-push" icon={BellRing} label="Device alerts" about={push ? "Shows on devices where alerts are on." : "Turn on alerts for this device in Notifications first."} disabled={lock} {...pick("push", "message")} />
            <Choice id="dm-email" icon={Mail} label="Email" about={s.email ? "Sent to the email in your profile." : "Email alerts are off. Turn them on in Email first."} disabled={lock || !s.email} {...pick("email", "message")} />
            <Choice id="dm-sms" icon={MessageSquareText} label="SMS" about={!t.alerts ? "Not available yet." : t.on ? `Sent to ${t.phone}.` : "Texts are off. Turn them on in SMS first."} disabled={textLock} {...pick("sms", "message")} />
          </div>
          <Always>Your messages stay in the portal either way, and the Messages page still shows how many are new.</Always>
        </TabsContent>
        <TabsContent value="account" className="mt-6 space-y-3">
          <Head title="Account">Your profile, sign-in and help button.</Head>
          <div className="sig-dash-card"><Choice id="help-button" icon={MessageCircle} label="Help button" about="The round button at the bottom of each page. Saved on this device." on={fab.visible === true} disabled={!fab.ready} set={fab.setVisible} /></div>
          <div className="sig-dash-card divide-y text-lg">
            <div className={`${ROW} flex-wrap`}><span className="flex gap-3 font-medium"><UserRound className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>Profile<span className="block text-base font-normal text-muted-foreground">Your photo, phone, email and address.</span></span></span><Button asChild variant="outline" className="h-12 text-base"><Link href="/client/profile">Open profile</Link></Button></div>
            <div className={`${ROW} flex-wrap`}><span className="flex gap-3 font-medium"><KeyRound className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>Password<span className="block text-base font-normal text-muted-foreground">We&rsquo;ll email you a link to change it.</span></span></span><Button asChild variant="outline" className="h-12 text-base"><a href="/forgot-password">Change password</a></Button></div>
            <div className={ROW}><span className="flex gap-3 font-medium"><ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /><span>Two-step login is on<span className="block text-base font-normal text-muted-foreground">New phone? Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a> and we&rsquo;ll help.</span></span></span></div>
          </div>
        </TabsContent>
      </Tabs>
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      <p role="status" className="text-muted-foreground">{saved}</p>
      <Dialog open={agreeing} onOpenChange={setAgreeing}>
        <DialogContent className="w-[calc(100%-1.5rem)] max-w-md">
          <DialogHeader className="text-left"><DialogTitle>Turn on texts?</DialogTitle><DialogDescription className="text-base">We&rsquo;ll text {t.phone}.</DialogDescription></DialogHeader>
          <Label htmlFor="sms-agree" className="flex items-start gap-3 text-base font-normal"><Checkbox id="sms-agree" className="mt-1" checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} /><span>{SMS_OPT_IN_DISCLOSURE}</span></Label>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-11" onClick={() => setAgreeing(false)}>Close</Button>
            <Button className="h-11" disabled={!agreed} onClick={() => { setAgreeing(false); void setTexts(true); }}>Turn on texts</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
