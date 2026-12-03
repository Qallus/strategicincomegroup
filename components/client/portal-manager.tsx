"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Compass, Eye, FolderLock, LayoutGrid, Mail, MessagesSquare, Pause, Play, ShieldAlert, UserCheck, Users, UserX } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataView, type DataAction, type DataColumn } from "@/components/dashboard/collection";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { Advisors, ClientDialog, Err, InviteDialog, PortalPages, PortalSettings, ResetDialog, msg, statusText, type Post } from "@/components/client/portal-dialogs";
import { ClientPhoto, staffPhotoSrc } from "@/components/client/photo";
import { RedtailCheck } from "@/components/client/redtail-check";
import type { PortalClient, PortalData } from "@/lib/client/types";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—");
const names = (list: (string | undefined)[]) => [...new Set(list.filter(Boolean) as string[])].sort().map((n) => ({ value: n, label: n }));

export function ClientPortalManager() {
  const router = useRouter();
  const token = useDashboardActionToken();
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [resetting, setResetting] = useState<PortalClient | null>(null);

  const get = useCallback(async <T,>(q = ""): Promise<T> => {
    const res = await fetch(`/api/admin/client-portal${q}`, { headers: { "x-sig-action-token": token }, cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "Couldn't load.");
    return json as T;
  }, [token]);
  const load = useCallback(async () => {
    try {
      setData(await get<PortalData>());
      setError("");
    } catch (e) {
      setError(msg(e));
    }
  }, [get]);
  useEffect(() => { void load(); }, [load]);

  const post: Post = useCallback(async (action, body = {}) => {
    const res = await fetch("/api/admin/client-portal", {
      method: "POST",
      headers: { "content-type": "application/json", "x-sig-action-token": token },
      body: JSON.stringify({ action, actionToken: token, ...body }),
    });
    const json = await res.json().catch(() => ({}));
    await load();
    if (!res.ok) throw new Error(json.error ?? "That didn't work.");
  }, [token, load]);

  if (!data) return error ? <Err>{error}</Err> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const { clients, canInvite } = data;
  const each = async (sel: PortalClient[], action: string, done: string) => {
    for (const c of sel) await post(action, { id: c.id });
    return done;
  };
  const columns: DataColumn<PortalClient>[] = [
    { id: "name", label: "Client", required: true, width: 220, sort: (c) => c.name.toLowerCase(), exportValue: (c) => c.name, cell: (c) => <span className="flex min-w-0 items-center gap-2 font-medium"><ClientPhoto src={staffPhotoSrc(c.id, c.photo)} name={c.name} className="h-7 w-7 text-xs" /><span className="truncate">{c.name}</span></span> },
    { id: "status", label: "Status", width: 140, sort: statusText, exportValue: statusText, cell: (c) => <Status c={c} /> },
    { id: "email", label: "Email", width: 230, sort: (c) => c.email, cell: (c) => c.email ?? "—" },
    { id: "planner", label: "Planner", width: 160, sort: (c) => c.planner?.name, exportValue: (c) => c.planner?.name ?? "", cell: (c) => c.planner?.name ?? "—" },
    { id: "csa", label: "CSA", width: 160, sort: (c) => c.csa?.name, exportValue: (c) => c.csa?.name ?? "", cell: (c) => c.csa?.name ?? "—" },
    { id: "household", label: "Household", width: 160, sort: (c) => c.household?.name, exportValue: (c) => c.household?.name ?? "", cell: (c) => c.household?.name ?? "—" },
    { id: "waiting", label: "Messages", width: 140, sort: (c) => c.waitingSince, exportValue: (c) => (c.waitingSince ? "Needs a reply" : ""), cell: (c) => (c.waitingSince ? "Needs a reply" : "—") },
    { id: "seen", label: "Last seen", width: 130, sort: (c) => c.lastSeenAt, exportValue: (c) => c.lastSeenAt ?? "", cell: (c) => day(c.lastSeenAt) },
  ];

  const pageActions: DataAction<PortalClient>[] = [
    { label: "Messages", icon: MessagesSquare, single: true, run: (s) => { router.push(`/dashboard/client-portal/${s[0].id}/files?tab=messages`); } },
    { label: "Documents and to-dos", icon: FolderLock, single: true, run: (s) => { router.push(`/dashboard/client-portal/${s[0].id}/files`); } },
    { label: "Plan and requests", icon: Compass, single: true, run: (s) => { router.push(`/dashboard/client-portal/${s[0].id}/files?tab=plan`); } },
    { label: "Edit their page", icon: LayoutGrid, single: true, run: (s) => { router.push(`/dashboard/client-portal/${s[0].id}/layout-editor`); } },
  ];
  if (canInvite) pageActions.push({ label: "Preview as client", icon: Eye, single: true, run: (s) => { router.push(`/dashboard/client-portal/${s[0].id}/preview`); } });

  return (
    <div className="space-y-4">
      {error ? <Err>{error}</Err> : null}
      {!data.settings.enabled ? (
        <p className="rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-100">
          <strong>The portal is off.</strong> Only test clients can be invited or sign in.
        </p>
      ) : null}
      <Tabs defaultValue="clients">
        {canInvite ? (
          <TabsList>
            <TabsTrigger value="clients">Clients</TabsTrigger>
            <TabsTrigger value="pages">Pages</TabsTrigger>
            <TabsTrigger value="advisors">Advisor names</TabsTrigger>
            {data.canConfigure ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
          </TabsList>
        ) : null}
        <TabsContent value="clients" className="mt-4">
          <DataView<PortalClient>
            storageKey="client-portal"
            exportName="sig-client-portal"
            noun={["client", "clients"]}
            defaultView="list"
            views={["list", "table", "cards"]}
            items={clients}
            getId={(c) => c.id}
            media={(c) => <ClientPhoto src={staffPhotoSrc(c.id, c.photo)} name={c.name} className="h-9 w-9 text-sm" />}
            title={(c) => c.name}
            subtitle={(c) => [c.email, c.planner?.name].filter(Boolean).join(" · ")}
            badge={(c) => <Status c={c} />}
            meta={(c) => (c.lastSeenAt ? `Seen ${day(c.lastSeenAt)}` : "Never signed in")}
            columns={columns}
            searchText={(c) => [c.name, c.email, c.planner?.name, c.csa?.name, c.household?.name].join(" ")}
            stats={[
              { label: "Clients", value: clients.length, icon: Users },
              { label: "Active", value: clients.filter((c) => c.status === "active").length, icon: UserCheck },
              { label: "Invited", value: clients.filter((c) => c.status === "invited").length, icon: Mail },
              { label: "Paused", value: clients.filter((c) => c.status === "paused").length, icon: UserX },
            ]}
            filters={[
              { id: "all", label: "All", test: () => true },
              { id: "active", label: "Active", test: (c) => c.status === "active" },
              { id: "invited", label: "Invited", test: (c) => c.status === "invited" },
              { id: "waiting", label: "Needs a reply", test: (c) => Boolean(c.waitingSince) },
              { id: "change", label: "Change requests", test: (c) => c.wantsChange },
              { id: "paused", label: "Paused", test: (c) => c.status === "paused" },
            ]}
            selectFilters={[
              { id: "planner", label: "Planner", options: names(clients.map((c) => c.planner?.name)), get: (c) => c.planner?.name ?? null },
              { id: "csa", label: "CSA", options: names(clients.map((c) => c.csa?.name)), get: (c) => c.csa?.name ?? null },
            ]}
            onOpen={(c) => setOpenId(c.id)}
            add={canInvite ? { label: "Invite client", onClick: () => setInviting(true) } : undefined}
            actions={[...pageActions, ...(canInvite ? [
              { label: "Resend invite", icon: Mail, show: (s) => s.every((c) => c.status === "invited"), run: (s) => each(s, "resend", "Invitation sent.") },
              { label: "Cancel invite", icon: Ban, show: (s) => s.every((c) => c.status === "invited"), run: (s) => each(s, "revoke", "Invitation canceled.") },
              { label: "Pause", icon: Pause, show: (s) => s.every((c) => c.status === "active"), run: (s) => each(s, "pause", "Paused.") },
              { label: "Resume", icon: Play, show: (s) => s.every((c) => c.status === "paused"), run: (s) => each(s, "resume", "Resumed.") },
              { label: "Reset two-step login", icon: ShieldAlert, single: true, show: (s) => s[0]?.status === "active", run: (s) => { setResetting(s[0]); } },
            ] satisfies DataAction<PortalClient>[] : [])]}
            empty={canInvite ? "No clients yet. Invite a test client to try the portal." : "No clients are assigned to you yet."}
          />
        </TabsContent>
        <TabsContent value="pages" className="mt-4"><PortalPages data={data} post={post} /></TabsContent>
        <TabsContent value="advisors" className="mt-4"><Advisors data={data} post={post} /></TabsContent>
        {data.canConfigure ? <TabsContent value="settings" className="mt-4"><PortalSettings data={data} post={post} /><RedtailCheck /></TabsContent> : null}
      </Tabs>

      <InviteDialog open={inviting} portalOn={data.settings.enabled} onClose={() => setInviting(false)} get={get} post={post} />
      <ClientDialog key={openId ?? "none"} client={clients.find((c) => c.id === openId) ?? null} employees={data.employees} canEdit={canInvite} onClose={() => setOpenId(null)} get={get} post={post} reload={load} />
      <ResetDialog key={resetting?.id ?? "reset"} client={resetting} onClose={() => setResetting(null)} post={post} />
    </div>
  );
}

function Status({ c }: { c: PortalClient }) {
  const tone = c.status === "active" ? "bg-brand-sage/15 text-foreground" : c.status === "paused" || c.invite === "failed" || c.invite === "expired" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground";
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span className={`rounded-full px-2 py-0.5 text-[11px] ${tone}`}>{statusText(c)}</span>
      {c.waitingSince ? <span className="rounded-full bg-brand-gold/20 px-2 py-0.5 text-[11px] font-medium">Needs a reply</span> : null}
      {c.wantsChange ? <span className="rounded-full bg-brand-gold/20 px-2 py-0.5 text-[11px] font-medium">Change request</span> : null}
      {c.isTest ? <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">Test</span> : null}
    </span>
  );
}
