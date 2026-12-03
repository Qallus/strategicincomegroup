import { redirect } from "next/navigation";

// Accounts are by invitation only, so there is no public sign-up.
export default function RegisterPage() {
  redirect(`/login?message=${encodeURIComponent("Accounts are by invitation. Call (480) 466-7070 if you need access.")}`);
}
