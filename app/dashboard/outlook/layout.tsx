import type { ReactNode } from "react";
import { requireStaffPage } from "@/lib/rbac/guard";

// Any staff member: it's always their own mailbox, through their own Microsoft 365 sign-in.
export default async function OutlookLayout({ children }: { children: ReactNode }) {
  await requireStaffPage("/dashboard/outlook");
  return <>{children}</>;
}
