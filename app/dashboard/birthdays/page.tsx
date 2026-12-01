import { SectionHeader } from "@/components/dashboard/section-header";
import { BirthdaysManager } from "@/components/birthdays/birthdays-manager";

export const metadata = { title: "Birthdays — SIG Dashboard" };

export default function BirthdaysPage() {
  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Clients"
        title="Birthdays"
        description="Every client gets a birthday email by default. Rules add texts and mailed gifts by Redtail category (A, AA, AAA…), status, marital status or tag, and set how many days ahead each goes out."
      />
      <BirthdaysManager />
    </div>
  );
}
