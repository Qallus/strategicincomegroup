import { BookOpen, CalendarCheck, CalendarClock, CalendarDays, Compass, FileText, Handshake, Layers, ListChecks, MapPin, MessagesSquare, Sparkles, Users } from "lucide-react";
import type { WidgetDef } from "@/lib/dashboard/registry";

// Cards for the client portal.
const card = (d: Omit<WidgetDef, "category" | "access" | "singleton">): WidgetDef => ({ ...d, category: "client", access: "client", singleton: true });

export const CLIENT_WIDGETS: WidgetDef[] = [
  card({ kind: "c_welcome", title: "Welcome", description: "A short hello from SIG.", icon: Sparkles, sizes: ["m", "l"], defaultSize: "l" }),
  card({ kind: "c_planner", title: "My planner", description: "Your planner, with a button to book a meeting.", icon: Handshake, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_team" }),
  card({ kind: "c_team", title: "My team", description: "Everyone at SIG who looks after you.", icon: Users, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_team" }),
  card({ kind: "c_meeting", title: "Next meeting", description: "When and where they meet you next.", icon: CalendarClock, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_meeting" }),
  card({ kind: "c_review", title: "Next review", description: "When SIG plans to review their plan.", icon: Compass, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_review" }),
  card({ kind: "c_tasks", title: "To-dos", description: "What SIG needs from you, and when.", icon: ListChecks, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_tasks" }),
  card({ kind: "c_documents", title: "Documents", description: "The newest files shared with you.", icon: FileText, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_documents" }),
  card({ kind: "c_messages", title: "Messages", description: "The latest from your SIG team.", icon: MessagesSquare, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_messages" }),
  card({ kind: "c_actions", title: "Quick actions", description: "Book, call or email in one tap.", icon: CalendarCheck, sizes: ["m", "l"], defaultSize: "m" }),
  card({ kind: "c_events", title: "Upcoming events", description: "SIG events you can join, and the ones you joined.", icon: CalendarDays, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_events" }),
  card({ kind: "c_articles", title: "Helpful articles", description: "The newest from SIG.", icon: BookOpen, sizes: ["m", "l"], defaultSize: "m", dataKey: "c_articles" }),
  card({ kind: "c_phases", title: "Three Phases of Wealth", description: "How SIG plans for each stage.", icon: Layers, sizes: ["m", "l"], defaultSize: "l" }),
  card({ kind: "c_contact", title: "Contact SIG", description: "Phone, hours and offices.", icon: MapPin, sizes: ["m", "l"], defaultSize: "m" }),
];
export const CLIENT_KINDS = CLIENT_WIDGETS.map((w) => w.kind);

/** Menu pages. Overview is always on. */
export const CLIENT_PAGES = [
  { id: "messages", href: "/client/messages", label: "Messages" },
  { id: "appointments", href: "/client/appointments", label: "Appointments" },
  { id: "documents", href: "/client/documents", label: "Documents" },
  { id: "tasks", href: "/client/tasks", label: "To-dos" },
  { id: "events", href: "/client/events", label: "Events" },
  { id: "team", href: "/client/team", label: "My Team" },
  { id: "plan", href: "/client/plan", label: "My Plan" },
  { id: "resources", href: "/client/resources", label: "Resources" },
] as const;
