"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowUpRight, CalendarClock, CheckCircle2, CircleDot, CirclePause, Eye, Flag, FolderPlus, Layers, ListTodo,
  RotateCcw, Timer, Trash2, TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataView, type DataColumn } from "@/components/dashboard/collection";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { TaskDetailDrawer, type TaskDraft } from "./tasks/task-detail-drawer";
import { MemberAvatarStack } from "./shared/member-avatar-stack";
import { DueDate, LabelChip, PriorityBadge, ProgressIndicator, StatusBadge } from "./shared/badges";
import { planColor, planIcon, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/plans/constants";
import { cn } from "@/lib/utils";
import type { PlanGroup, PlanTaskDetail, PlanView, PlanWorkspaceData, TaskPriority, TaskStatus } from "@/lib/plans/types";

// A plan's tasks in the same DataView every SIG list uses: stats (hide/show), search,
// multi-select filters, List · Table · Cards · Board · Calendar, sortable table,
// checkboxes and the quick-action bar. Board lanes are the plan's groups; dragging a
// card moves the task to that group. Status and priority edit inline in the table.

const NO_GROUP = "__none__";
const UNASSIGNED = "__unassigned__";
const STATUS_ORDER = TASK_STATUSES.map((s) => s.value);
const PRIORITY_ORDER = TASK_PRIORITIES.map((p) => p.value);

// The plan's saved default view → the matching DataView view.
const VIEW_MAP: Record<PlanView, "list" | "table" | "board" | "calendar"> = { list: "list", grid: "table", board: "board", calendar: "calendar" };

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDay = (iso: string | null) =>
  iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "—";

export function PlanWorkspace({ data, initialView, currentUserId }: { data: PlanWorkspaceData; initialView: PlanView; currentUserId?: string }) {
  const router = useRouter();
  const token = useDashboardActionToken();
  const { plan, groups, labels, people, access } = data;
  const canEdit = access.canEdit;

  const [tasks, setTasks] = useState<PlanTaskDetail[]>(data.tasks);
  const [selected, setSelected] = useState<PlanTaskDetail | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [newTask, setNewTask] = useState({ title: "", groupId: "" });
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [deletingGroup, setDeletingGroup] = useState<PlanGroup | null>(null);
  const [deletingTasks, setDeletingTasks] = useState<PlanTaskDetail[]>([]);
  const [confirmDeletePlan, setConfirmDeletePlan] = useState(false);
  const [deletingPlan, setDeletingPlan] = useState(false);

  // Re-seed when the server component re-renders (e.g. after router.refresh()).
  useEffect(() => setTasks(data.tasks), [data.tasks]);

  // Keep the open drawer in sync with the record it's showing.
  useEffect(() => {
    if (!selected) return;
    const fresh = tasks.find((t) => t.id === selected.id);
    if (fresh && fresh !== selected) setSelected(fresh);
    if (!fresh) setSelected(null);
  }, [tasks, selected]);

  const groupById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const groupLabel = (t: PlanTaskDetail) => (t.group_id ? groupById.get(t.group_id)?.name ?? "No group" : "No group");
  const assigneesOf = (t: PlanTaskDetail) => people.filter((p) => t.assignee_ids.includes(p.id));
  const labelsOf = (t: PlanTaskDetail) => labels.filter((l) => t.label_ids.includes(l.id));

  // "Manual" order: by group position, then the task's position inside its group.
  const ordered = useMemo(() => {
    const gPos = (t: PlanTaskDetail) => (t.group_id ? groupById.get(t.group_id)?.position ?? 9999 : 10000);
    return [...tasks].sort((a, b) => gPos(a) - gPos(b) || a.position - b.position);
  }, [tasks, groupById]);

  const today = todayIso();
  const weekAhead = (() => {
    const d = new Date(Date.now() + 7 * 864e5);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  const isOpen = (t: PlanTaskDetail) => t.status !== "complete";
  const overdue = (t: PlanTaskDetail) => isOpen(t) && Boolean(t.due_date) && t.due_date! < today;
  const mine = (t: PlanTaskDetail) => Boolean(currentUserId && t.assignee_ids.includes(currentUserId));

  async function send(url: string, method: string, body: Record<string, unknown>) {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json", "x-sig-action-token": token },
      body: JSON.stringify({ ...body, actionToken: token }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message ?? "Something went wrong.");
    return json;
  }

  const merge = (t: PlanTaskDetail, server: PlanTaskDetail) => ({ ...t, ...server, assignee_ids: t.assignee_ids, label_ids: t.label_ids, checklist: t.checklist });

  // Optimistic update for one or many tasks; rolls back if any call fails so the
  // page never shows a change that didn't land.
  async function patchTasks(list: PlanTaskDetail[], patch: { status?: TaskStatus; priority?: TaskPriority }) {
    const ids = new Set(list.map((t) => t.id));
    const rollback = tasks;
    setTasks((cur) => cur.map((t) => (ids.has(t.id) ? { ...t, ...patch } : t)));
    setError(null);
    try {
      const results = (await Promise.all(list.map((t) => send(`/api/plans/${plan.id}/tasks/${t.id}`, "PATCH", patch)))) as { task: PlanTaskDetail }[];
      const byId = new Map(results.map((r) => [r.task.id, r.task]));
      // The server derives completed_at/progress from status, so reconcile.
      setTasks((cur) => cur.map((t) => (byId.has(t.id) ? merge(t, byId.get(t.id)!) : t)));
    } catch (e) {
      setTasks(rollback);
      throw e;
    }
  }

  async function moveToGroup(task: PlanTaskDetail, laneId: string) {
    const groupId = laneId === NO_GROUP ? null : laneId;
    if (task.group_id === groupId) return;
    const index = tasks.filter((t) => t.group_id === groupId).length; // append to the end of the lane
    const rollback = tasks;
    setTasks((cur) => cur.map((t) => (t.id === task.id ? { ...t, group_id: groupId, position: index } : t)));
    try {
      await send(`/api/plans/${plan.id}/tasks/${task.id}/move`, "POST", { groupId, index });
    } catch (e) {
      setTasks(rollback);
      throw e;
    }
  }

  async function saveTask(draft: TaskDraft) {
    if (!selected) return;
    setError(null);
    setSaving(true);
    try {
      const result = (await send(`/api/plans/${plan.id}/tasks/${selected.id}`, "PATCH", {
        title: draft.title,
        description: draft.description,
        notes: draft.notes,
        status: draft.status,
        priority: draft.priority,
        progress: draft.progress,
        group_id: draft.group_id,
        start_date: draft.start_date || null,
        due_date: draft.due_date || null,
        is_milestone: draft.is_milestone,
        assignee_ids: draft.assignee_ids,
        label_ids: draft.label_ids,
        checklist: draft.checklist,
      })) as { task: PlanTaskDetail };
      setTasks((cur) =>
        cur.map((t) =>
          t.id === selected.id
            ? {
                ...t,
                ...result.task,
                assignee_ids: draft.assignee_ids,
                label_ids: draft.label_ids,
                checklist: draft.checklist.map((c, i) => ({ id: `${selected.id}-${i}`, task_id: selected.id, position: i, ...c })),
              }
            : t,
        ),
      );
      setSelected(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Task update failed.");
    } finally {
      setSaving(false);
    }
  }

  async function removeTask() {
    if (!selected) return;
    const id = selected.id;
    setError(null);
    setSaving(true);
    try {
      await send(`/api/plans/${plan.id}/tasks/${id}`, "DELETE", {});
      setTasks((cur) => cur.filter((t) => t.id !== id));
      setSelected(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Task delete failed.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteTasks() {
    const list = deletingTasks;
    setSaving(true);
    setError(null);
    const done = new Set<string>();
    try {
      for (const t of list) {
        await send(`/api/plans/${plan.id}/tasks/${t.id}`, "DELETE", {});
        done.add(t.id);
      }
      setDeletingTasks([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Task delete failed.");
    } finally {
      setTasks((cur) => cur.filter((t) => !done.has(t.id)));
      setSaving(false);
    }
  }

  async function addTask() {
    const title = newTask.title.trim();
    if (!title) return;
    setError(null);
    setSaving(true);
    try {
      const groupId = newTask.groupId || groups[0]?.id || null;
      const result = (await send(`/api/plans/${plan.id}/tasks`, "POST", { title, group_id: groupId })) as { task: PlanTaskDetail };
      const created = { ...result.task, assignee_ids: [], label_ids: [], checklist: [] };
      setTasks((cur) => [...cur, created]);
      setNewTask({ title: "", groupId: newTask.groupId });
      setAddOpen(false);
      // Open it straight away so dates, assignees and steps are one click on.
      setSelected(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Task create failed.");
    } finally {
      setSaving(false);
    }
  }

  async function addGroup() {
    const name = groupName.trim();
    if (!name) return;
    setError(null);
    setSaving(true);
    try {
      await send(`/api/plans/${plan.id}/groups`, "POST", { name });
      setGroupName("");
      setGroupOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Group create failed.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteGroup() {
    const group = deletingGroup;
    if (!group) return;
    setError(null);
    setSaving(true);
    try {
      await send(`/api/plans/${plan.id}/groups/${group.id}`, "DELETE", {});
      // plan_tasks.group_id is ON DELETE SET NULL, so its tasks survive as ungrouped.
      setTasks((cur) => cur.map((t) => (t.group_id === group.id ? { ...t, group_id: null } : t)));
      setDeletingGroup(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Group delete failed.");
    } finally {
      setSaving(false);
    }
  }

  async function deletePlan() {
    setDeletingPlan(true);
    setError(null);
    try {
      await send(`/api/plans/${plan.id}`, "DELETE", {});
      router.push("/dashboard/plans");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Plan delete failed.");
      setDeletingPlan(false);
      setConfirmDeletePlan(false);
    }
  }

  function openAddTask(groupId?: string | null) {
    setNewTask({ title: "", groupId: groupId ?? groups[0]?.id ?? "" });
    setAddOpen(true);
  }

  // Inline editors in a clickable row: stop the click (and the portalled menu's
  // clicks, which bubble through React) from opening the drawer.
  const stop = { onClick: (e: React.MouseEvent) => e.stopPropagation(), onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation() };

  const columns: DataColumn<PlanTaskDetail>[] = [
    {
      id: "title",
      label: "Task",
      required: true,
      width: 300,
      sort: (t) => t.title.toLowerCase(),
      cell: (t) => (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {t.is_milestone ? <Flag className="h-3.5 w-3.5 shrink-0 text-primary" aria-label="Milestone" /> : null}
          <span className={cn("truncate font-medium", t.status === "complete" && "text-muted-foreground line-through")}>{t.title}</span>
        </span>
      ),
    },
    {
      id: "status",
      label: "Status",
      width: 170,
      sort: (t) => STATUS_ORDER.indexOf(t.status),
      exportValue: (t) => TASK_STATUSES.find((s) => s.value === t.status)?.label ?? t.status,
      cell: (t) =>
        canEdit ? (
          <div {...stop}>
            <Select value={t.status} onValueChange={(v) => void patchTasks([t], { status: v as TaskStatus }).catch((e) => setError(e.message))}>
              <SelectTrigger className="h-8 w-36 text-xs" aria-label={`Status of ${t.title}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {TASK_STATUSES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <StatusBadge status={t.status} />
        ),
    },
    {
      id: "priority",
      label: "Priority",
      width: 140,
      sort: (t) => PRIORITY_ORDER.indexOf(t.priority),
      exportValue: (t) => TASK_PRIORITIES.find((p) => p.value === t.priority)?.label ?? t.priority,
      cell: (t) =>
        canEdit ? (
          <div {...stop}>
            <Select value={t.priority} onValueChange={(v) => void patchTasks([t], { priority: v as TaskPriority }).catch((e) => setError(e.message))}>
              <SelectTrigger className="h-8 w-28 text-xs" aria-label={`Priority of ${t.title}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {TASK_PRIORITIES.map((p) => (
                  <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <PriorityBadge priority={t.priority} />
        ),
    },
    {
      id: "assignee",
      label: "Assignee",
      width: 130,
      sort: (t) => assigneesOf(t).map((p) => p.name).join(", ") || null,
      exportValue: (t) => assigneesOf(t).map((p) => p.name).join(", "),
      cell: (t) => (assigneesOf(t).length ? <MemberAvatarStack people={assigneesOf(t)} max={3} /> : <span className="text-muted-foreground">Unassigned</span>),
    },
    { id: "group", label: "Group", width: 170, sort: groupLabel, cell: (t) => <span className="text-muted-foreground">{groupLabel(t)}</span> },
    { id: "start", label: "Start", width: 100, sort: (t) => t.start_date, exportValue: (t) => t.start_date, cell: (t) => <span className="text-xs tabular-nums text-muted-foreground">{fmtDay(t.start_date)}</span> },
    { id: "due", label: "Due", width: 110, sort: (t) => t.due_date, exportValue: (t) => t.due_date, cell: (t) => <DueDate date={t.due_date} complete={t.status === "complete"} /> },
    { id: "progress", label: "Progress", width: 150, sort: (t) => t.progress, cell: (t) => <ProgressIndicator value={t.progress} /> },
    {
      id: "labels",
      label: "Labels",
      width: 200,
      sort: (t) => labelsOf(t).map((l) => l.name).join(", ") || null,
      exportValue: (t) => labelsOf(t).map((l) => l.name).join(", "),
      cell: (t) =>
        labelsOf(t).length ? (
          <span className="flex gap-1 overflow-hidden">
            {labelsOf(t).map((l) => (
              <LabelChip key={l.id} label={l} />
            ))}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { id: "updated", label: "Updated", width: 110, sort: (t) => t.updated_at, exportValue: (t) => t.updated_at, cell: (t) => <span className="text-xs tabular-nums text-muted-foreground">{fmtDay(t.updated_at)}</span> },
    { id: "description", label: "Description", width: 280, defaultHidden: true, sort: (t) => t.description, cell: (t) => <span className="text-muted-foreground">{t.description || "—"}</span> },
  ];

  const lanes = [
    ...groups.map((g) => ({ id: g.id, label: g.name })),
    ...(tasks.some((t) => !t.group_id || !groupById.has(t.group_id)) ? [{ id: NO_GROUP, label: "No group" }] : []),
  ];
  const done = tasks.filter((t) => t.status === "complete").length;

  const Icon = planIcon(plan.icon);
  const color = planColor(plan.color);
  const memberPeople = data.members.map((m) => m.person).filter(Boolean) as typeof people;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <Link href="/dashboard/plans" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3 w-3" aria-hidden /> All plans
          </Link>
          <div className="flex items-start gap-2.5">
            <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border", color.chip)}>
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-normal">
                {plan.name}
                {plan.plan_type === "premium" ? (
                  <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary-foreground">Premium</span>
                ) : null}
                {!canEdit ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <Eye className="h-3 w-3" aria-hidden /> Read only
                  </span>
                ) : null}
              </h1>
              {plan.description ? <p className="mt-1 text-sm leading-6 text-muted-foreground">{plan.description}</p> : null}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <MemberAvatarStack people={memberPeople} max={4} />
          {access.canManage ? (
            <Button variant="outline" size="sm" onClick={() => setConfirmDeletePlan(true)} className="gap-1.5 text-destructive hover:text-destructive">
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete plan
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <DataView<PlanTaskDetail>
        storageKey={`plan-${plan.id}`}
        exportName={`sig-plan-${plan.slug || plan.id}`}
        noun={["task", "tasks"]}
        defaultView={VIEW_MAP[initialView] ?? "table"}
        items={ordered}
        getId={(t) => t.id}
        title={(t) => t.title}
        subtitle={(t) => [groupLabel(t), assigneesOf(t).map((p) => p.name).join(", ")].filter(Boolean).join(" · ")}
        badge={(t) => <StatusBadge status={t.status} />}
        meta={(t) => (
          <span className="flex flex-wrap items-center gap-2">
            <DueDate date={t.due_date} complete={t.status === "complete"} />
            <PriorityBadge priority={t.priority} />
            {labelsOf(t).slice(0, 2).map((l) => (
              <LabelChip key={l.id} label={l} />
            ))}
          </span>
        )}
        columns={columns}
        searchText={(t) =>
          [t.title, t.description, t.notes, groupLabel(t), ...assigneesOf(t).map((p) => p.name), ...labelsOf(t).map((l) => l.name)].join(" ")
        }
        stats={[
          { label: "Open tasks", value: tasks.filter(isOpen).length, icon: ListTodo, hint: `${tasks.length} total` },
          { label: "In progress", value: tasks.filter((t) => t.status === "in_progress").length, icon: Timer },
          { label: "Due this week", value: tasks.filter((t) => isOpen(t) && t.due_date && t.due_date >= today && t.due_date <= weekAhead).length, icon: CalendarClock },
          { label: "Overdue", value: tasks.filter(overdue).length, icon: TriangleAlert },
          { label: "Complete", value: done, icon: CheckCircle2, hint: tasks.length ? `${Math.round((done / tasks.length) * 100)}% of the plan` : undefined },
        ]}
        filters={[
          { id: "all", label: "All", test: () => true },
          { id: "open", label: "Open", test: isOpen },
          ...(currentUserId ? [{ id: "mine", label: "My tasks", test: mine }] : []),
          { id: "overdue", label: "Overdue", test: overdue },
          { id: "milestones", label: "Milestones", test: (t: PlanTaskDetail) => t.is_milestone },
        ]}
        selectFilters={[
          { id: "status", label: "Status", options: TASK_STATUSES.map((s) => ({ value: s.value, label: s.label })), get: (t) => t.status },
          { id: "priority", label: "Priority", options: TASK_PRIORITIES.map((p) => ({ value: p.value, label: p.label })), get: (t) => t.priority },
          {
            id: "assignee",
            label: "Assignee",
            options: [...people.map((p) => ({ value: p.id, label: p.name })), { value: UNASSIGNED, label: "Unassigned" }],
            get: (t) => (t.assignee_ids.length ? t.assignee_ids : UNASSIGNED),
          },
          ...(labels.length ? [{ id: "label", label: "Label", options: labels.map((l) => ({ value: l.id, label: l.name })), get: (t: PlanTaskDetail) => t.label_ids }] : []),
          {
            id: "group",
            label: "Group",
            options: [...groups.map((g) => ({ value: g.id, label: g.name })), { value: NO_GROUP, label: "No group" }],
            get: (t) => (t.group_id && groupById.has(t.group_id) ? t.group_id : NO_GROUP),
          },
        ]}
        board={{
          lanes,
          get: (t) => (t.group_id && groupById.has(t.group_id) ? t.group_id : NO_GROUP),
          onMove: canEdit ? (t, lane) => moveToGroup(t, lane) : undefined,
        }}
        date={(t) => (t.due_date ? `${t.due_date}T12:00:00` : null)}
        onOpen={setSelected}
        add={canEdit ? { label: "Add task", onClick: () => openAddTask() } : undefined}
        toolbar={
          canEdit ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9">
                  <Layers className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Groups</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onSelect={() => setGroupOpen(true)}>
                  <FolderPlus className="h-4 w-4" /> New group
                </DropdownMenuItem>
                {groups.length ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Delete a group</DropdownMenuLabel>
                    {groups.map((g) => (
                      <DropdownMenuItem key={g.id} onSelect={() => setDeletingGroup(g)} className="text-destructive focus:text-destructive">
                        <Trash2 className="h-4 w-4" /> {g.name}
                      </DropdownMenuItem>
                    ))}
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
        actions={[
          { label: "Open", icon: ArrowUpRight, single: true, run: (sel) => setSelected(sel[0]) },
          ...(canEdit
            ? [
                { label: "In progress", icon: CircleDot, run: async (sel: PlanTaskDetail[]) => { await patchTasks(sel, { status: "in_progress" }); return `${sel.length} marked in progress.`; } },
                { label: "Waiting", icon: CirclePause, run: async (sel: PlanTaskDetail[]) => { await patchTasks(sel, { status: "waiting" }); return `${sel.length} marked waiting.`; } },
                { label: "Complete", icon: CheckCircle2, run: async (sel: PlanTaskDetail[]) => { await patchTasks(sel, { status: "complete" }); return `${sel.length} completed.`; } },
                { label: "Reopen", icon: RotateCcw, show: (sel: PlanTaskDetail[]) => sel.some((t) => t.status === "complete"), run: async (sel: PlanTaskDetail[]) => { await patchTasks(sel, { status: "not_started" }); return `${sel.length} reopened.`; } },
                { label: "Delete", icon: Trash2, destructive: true, run: (sel: PlanTaskDetail[]) => { setDeletingTasks(sel); } },
              ]
            : []),
        ]}
        empty={
          <div>
            <p className="text-sm font-medium text-foreground">This plan has no tasks yet.</p>
            {canEdit ? (
              <>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Add your first one; you can set dates, assignees, labels and steps once it exists.</p>
                <Button size="sm" onClick={() => openAddTask()} className="mt-3">Add task</Button>
              </>
            ) : null}
          </div>
        }
      />

      <Dialog open={addOpen} onOpenChange={(open) => !open && !saving && setAddOpen(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add a task</DialogTitle>
            <DialogDescription>It opens straight after, so you can add dates, assignees and steps.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Task</Label>
              <Input
                autoFocus
                value={newTask.title}
                onChange={(e) => setNewTask((t) => ({ ...t, title: e.target.value }))}
                onKeyDown={(e) => { if (e.key === "Enter" && newTask.title.trim()) void addTask(); }}
                placeholder="What needs doing?"
                maxLength={300}
              />
            </div>
            {groups.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Group</Label>
                <Select value={newTask.groupId || groups[0].id} onValueChange={(v) => setNewTask((t) => ({ ...t, groupId: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {groups.map((g) => (
                      <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button variant="ghost" onClick={() => setAddOpen(false)} disabled={saving}>Cancel</Button>
            <Button onClick={() => void addTask()} disabled={saving || !newTask.title.trim()}>{saving ? "Adding…" : "Add task"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={groupOpen} onOpenChange={(open) => !open && !saving && setGroupOpen(false)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>New group</DialogTitle>
            <DialogDescription>Groups are the columns on the Board view and a filter everywhere else.</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void addGroup(); }}
            placeholder="Group name"
            aria-label="Group name"
            maxLength={120}
          />
          <DialogFooter className="gap-2 sm:justify-start">
            <Button variant="ghost" onClick={() => setGroupOpen(false)} disabled={saving}>Cancel</Button>
            <Button onClick={() => void addGroup()} disabled={saving || !groupName.trim()}>{saving ? "Adding…" : "Add group"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deletingGroup)} onOpenChange={(open) => !open && !saving && setDeletingGroup(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete “{deletingGroup?.name}”?</DialogTitle>
            <DialogDescription>
              {(() => {
                const n = deletingGroup ? tasks.filter((t) => t.group_id === deletingGroup.id).length : 0;
                return n
                  ? `The group is removed. Its ${n} task${n === 1 ? "" : "s"} are kept and moved to “No group”, so nothing is lost.`
                  : "The group is empty, so nothing else changes.";
              })()}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button variant="ghost" onClick={() => setDeletingGroup(null)} disabled={saving}>Cancel</Button>
            <Button variant="destructive" onClick={() => void deleteGroup()} disabled={saving}>{saving ? "Deleting…" : "Delete group"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deletingTasks.length > 0} onOpenChange={(open) => !open && !saving && setDeletingTasks([])}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{deletingTasks.length > 1 ? `Delete ${deletingTasks.length} tasks?` : "Delete this task?"}</DialogTitle>
            <DialogDescription>
              {deletingTasks.length === 1 ? <span className="font-medium text-foreground">{deletingTasks[0].title}</span> : `${deletingTasks.length} tasks`} and
              their checklists will be permanently deleted. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setDeletingTasks([])} disabled={saving}>Cancel</Button>
            <Button variant="destructive" onClick={() => void deleteTasks()} disabled={saving}>{saving ? "Deleting…" : "Delete"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDeletePlan} onOpenChange={(open) => !open && !deletingPlan && setConfirmDeletePlan(false)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this plan?</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{plan.name}</span> and its {tasks.length} task{tasks.length === 1 ? "" : "s"}, groups, labels and
              activity history will be permanently deleted. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setConfirmDeletePlan(false)} disabled={deletingPlan}>Cancel</Button>
            <Button variant="destructive" onClick={() => void deletePlan()} disabled={deletingPlan}>{deletingPlan ? "Deleting…" : "Delete plan"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TaskDetailDrawer
        task={selected}
        groups={groups}
        labels={labels}
        people={people}
        canEdit={canEdit}
        saving={saving}
        error={error}
        onSave={(draft) => void saveTask(draft)}
        onDelete={() => void removeTask()}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
