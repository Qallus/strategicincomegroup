import { Bell, BookOpen, CalendarCheck, CalendarDays, Compass, FileText, Home, ListChecks, MessagesSquare, Settings, UserRound, Users, type LucideIcon } from "lucide-react";
import { CLIENT_PAGES } from "@/lib/client/widgets";
import type { Feature } from "@/lib/dashboard/features";

type PageId = (typeof CLIENT_PAGES)[number]["id"];
export const PAGE_ICONS: Record<PageId, LucideIcon> = { messages: MessagesSquare, appointments: CalendarCheck, documents: FileText, tasks: ListChecks, events: CalendarDays, team: Users, plan: Compass, resources: BookOpen };

const ABOUT: Record<PageId, string> = {
  messages: "Chat privately with your SIG team.",
  appointments: "Book, move or cancel a meeting.",
  documents: "Open your files, or send one to SIG.",
  tasks: "See what SIG needs from you.",
  events: "Find SIG events and sign up.",
  team: "See who looks after you.",
  plan: "Your next review and the services you use.",
  resources: "Articles, services and forms.",
};

/** Every page a client can open. Notifications is left out of the sample preview. */
export function clientFeatures(base: string, off: string[]): Feature[] {
  const pages: Feature[] = CLIENT_PAGES.filter((p) => !off.includes(p.id)).map((p) => ({ href: p.href.replace("/client", base), label: p.label, description: ABOUT[p.id], icon: PAGE_ICONS[p.id], group: "Your pages" }));
  const list: Feature[] = [{ href: base, label: "Overview", description: "Your home page.", icon: Home, group: "Your pages" }, ...pages];
  const profile: Feature = { href: `${base}/profile`, label: "Profile", description: "Your photo, phone, email and address.", icon: UserRound, group: "Your account" };
  const settings: Feature = { href: `${base}/settings`, label: "Settings", description: "Texts, emails, alerts and sign-in.", icon: Settings, group: "Your account" };
  if (base !== "/client") return [...list, profile, settings];
  return [
    ...list,
    profile,
    { href: "/client/notifications", label: "Notifications", description: "Everything new for you.", icon: Bell, group: "Your account" },
    settings,
  ];
}
