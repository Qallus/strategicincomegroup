import { SectionHeader } from "@/components/dashboard/section-header";
import { OutlookMail } from "@/components/microsoft/outlook-mail";

export const metadata = { title: "Outlook — SIG Dashboard" };

export default function OutlookPage() {
  return (
    <div className="space-y-6">
      <SectionHeader
        title="Outlook"
        description="Your own Outlook mailbox. Mail you send here goes from your address and is saved in your Sent Items, like any email from Outlook."
      />
      <OutlookMail />
    </div>
  );
}
