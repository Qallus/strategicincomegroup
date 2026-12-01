import { SectionHeader } from "@/components/dashboard/section-header";
import { CloudBrowser } from "@/components/cloud/cloud-browser";

export const metadata = { title: "Cloud — SIG Dashboard" };

export default function CloudPage() {
  return (
    <div className="space-y-6">
      <SectionHeader
        title="Cloud"
        description="SIG's files in SharePoint and your OneDrive. One copy everywhere: changes here show up in OneDrive, Teams and Office, and the other way round."
      />
      <CloudBrowser />
    </div>
  );
}
