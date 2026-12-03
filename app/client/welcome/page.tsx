import { redirect } from "next/navigation";
import { AcceptTerms } from "@/components/client/accept-terms";
import { requireClientPage } from "@/lib/client/guard";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export default async function ClientWelcomePage() {
  const me = await requireClientPage("/client/welcome", { beforeTerms: true });
  if (me.termsCurrent) redirect("/client");
  const { data, error } = await createSupabaseAdminClient().from("client_portal_settings").select("terms_body,terms_version").single();
  if (error) throw error;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">Step 3 of 3</p>
        <h1 className="mt-1 font-serif text-4xl">Portal terms</h1>
      </div>
      <div tabIndex={0} className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-lg border bg-card p-5 text-base leading-7">
        {data.terms_body || "Test account: the portal terms haven't been added yet."}
      </div>
      <AcceptTerms version={data.terms_version} />
    </div>
  );
}
