import type { ReactNode } from "react";
import { requireStaffPage } from "@/lib/rbac/guard";

// Any staff member. What they can open is decided by Microsoft 365, not the dashboard:
// Cloud runs as each person's own Microsoft 365 account.
export default async function CloudLayout({ children }: { children: ReactNode }) {
  await requireStaffPage("/dashboard/cloud");
  return <>{children}</>;
}
