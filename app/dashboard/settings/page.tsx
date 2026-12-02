import { SectionHeader } from "@/components/dashboard/section-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmailTestForm } from "@/components/settings/email-test-form";
import { DmSettingsCard } from "@/components/direct-messages/dm-settings-card";
import { FabSettingsCard } from "@/components/settings/fab-settings-card";
import { YellowBus } from "@/components/settings/yellow-bus";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROLES } from "@/lib/rbac/roles";
import { getCurrentProfile } from "@/lib/auth/server";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const profile = await getCurrentProfile();
  const { tab } = await searchParams;

  return (
    <div className="space-y-6">
      <SectionHeader title="Settings" description="Manage dashboard preferences, Supabase-backed configuration, and admin defaults." />

      {/* ?tab=yellow-bus links straight to the Yellow Bus tab. */}
      <Tabs defaultValue={tab === "yellow-bus" ? "yellow-bus" : "general"}>
        <TabsList>
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="yellow-bus">Yellow Bus</TabsTrigger>
        </TabsList>

        <TabsContent value="yellow-bus" className="mt-6">
          <YellowBus />
        </TabsContent>

        <TabsContent value="general" className="mt-6 space-y-6">
          <DmSettingsCard />

          {/* The quick-actions button only renders for Super Admins, so the toggle
              for it only appears for them too. */}
          {profile?.role === ROLES.SUPER_ADMIN ? <FabSettingsCard /> : null}

          <div className="grid gap-4 xl:grid-cols-[1fr_0.85fr]">
            <Card>
              <CardHeader>
                <CardTitle>Email diagnostics</CardTitle>
                <CardDescription>
                  Send a Super Admin test email through the configured SMTP mailbox. Results are logged to Supabase notifications.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <EmailTestForm defaultTo={profile?.email ?? "jeremy@strategicincomegroup.com"} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Temporary testing domain</CardTitle>
                <CardDescription>Use these values when deploying the dashboard for live testing.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div>
                  <p className="font-medium">Dashboard URL</p>
                  <p className="text-muted-foreground">https://my.strategicincomegroup.com/dashboard</p>
                </div>
                <div>
                  <p className="font-medium">Participant URL example</p>
                  <p className="text-muted-foreground">https://my.strategicincomegroup.com/dashboard/participants</p>
                </div>
                <div>
                  <p className="font-medium">Production environment value</p>
                  <code className="mt-1 block rounded-md bg-muted p-2 text-xs">NEXT_PUBLIC_SITE_URL=https://my.strategicincomegroup.com</code>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
