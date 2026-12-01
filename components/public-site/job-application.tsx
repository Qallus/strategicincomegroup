"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, Minus, Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { FileDrop } from "@/components/public-site/file-drop";
import { SignaturePad, type SignaturePadHandle } from "@/components/public-site/signature-pad";
import { getAttribution } from "@/lib/analytics/attribution";
import { cn } from "@/lib/utils";

// Full job application for a specific role, opened in a modal from the job page.
// Any link to "#apply" opens it (hero, sidebar and "Apply Now" buttons), so the
// page stays a server component and the modal is deep-linkable. Mirrors SIG's
// original three-step WordPress application. Posts to /api/public/forms as a
// career_interest submission with `application: true`, so it lands in
// Dashboard → Form Submissions → Careers with the résumé, cover letter and signature.

const ROLES = [
  "Certified Financial Planner (CFP®)", "Wealth Manager", "Investment Officer", "Private Fund Associate", "Private Fund Manager",
  "Trading Associate", "Client Service Associate", "New Client Onboarding Specialist", "Compliance Officer", "Compliance Associate",
  "Operations Officer", "Billing Associate", "Executive Assistant", "Administrative Associate", "Para Planner", "IT Specialist", "Other",
];
const START_DATES = ["Immediately", "Within 2 weeks", "Within 30 days", "In 1 – 3 months", "In 3+ months", "Flexible"];
const HEARD = ["Personal Referral", "Online Job Posting", "Social Media", "Google Search", "SIG Website", "Other"];
const STEPS = [
  { title: "About you", sub: "Contact & employment" },
  { title: "Experience", sub: "Roles, background & files" },
  { title: "Culture & fit", sub: "Values, final thoughts & signature" },
];
const HASH = "#apply";

export function JobApplication({ jobTitle }: { jobTitle: string }) {
  const [open, setOpen] = useState(false);

  // Open whenever the URL hash is #apply (link clicks, back/forward, deep links).
  useEffect(() => {
    const sync = () => setOpen(window.location.hash === HASH);
    // Next's <Link> changes the hash with pushState, which fires no hashchange — catch the click too.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (a.getAttribute("href") !== HASH) return;
      e.preventDefault();
      history.pushState(null, "", HASH);
      setOpen(true);
    };
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  const onOpenChange = useCallback((next: boolean) => {
    setOpen(next);
    if (!next && window.location.hash === HASH) history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-2xl p-0"
        onInteractOutside={(e) => e.preventDefault()} // don't lose a half-written application to a stray click
      >
        <ApplicationForm jobTitle={jobTitle} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ApplicationForm({ jobTitle, onClose }: { jobTitle: string; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [socials, setSocials] = useState<string[]>([""]);
  const [roles, setRoles] = useState<string[]>(() => (ROLES.includes(jobTitle) ? [jobTitle] : []));
  const [resume, setResume] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [signed, setSigned] = useState(false);
  const [signError, setSignError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const sig = useRef<SignaturePadHandle>(null);
  const sigLabel = useId();

  const roleOptions = ROLES.includes(jobTitle) ? ROLES : [jobTitle, ...ROLES];
  const allRoles = roles.length === roleOptions.length;

  function goTo(n: number) {
    setStep(n);
    setError("");
    body.current?.scrollTo({ top: 0 });
  }

  // Native validation, but only for the fields on the current step.
  function stepValid(): boolean {
    const panel = form.current?.querySelector<HTMLElement>(`[data-step="${step}"]`);
    const fields = Array.from(panel?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea") ?? []);
    const bad = fields.find((f) => !f.checkValidity());
    if (bad) {
      bad.reportValidity();
      return false;
    }
    if (step === 1 && !resume) {
      setFileError("Please attach your résumé.");
      return false;
    }
    return true;
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget; // currentTarget is null once we've awaited
    if (step < STEPS.length - 1) {
      if (stepValid()) goTo(step + 1);
      return;
    }
    if (!stepValid()) return;
    const signature = await sig.current?.toBlob();
    if (!signature) return setSignError("Please sign the application.");

    setBusy(true);
    setError("");
    const fd = new FormData(formEl);
    const val = (k: string) => String(fd.get(k) ?? "").trim();
    const details: Record<string, string> = {
      application: `Full application — ${jobTitle}`,
      position: jobTitle,
      socialProfiles: socials.map((s) => s.trim()).filter(Boolean).join("\n"),
      futureOpportunities: val("futureOpportunities"),
      employmentStatus: val("employmentStatus"),
      rolesInterested: roles.join(", "),
      valuesAlignment: val("valuesAlignment"),
      openToFuture: val("openToFuture"),
      financialExperience: val("financialExperience"),
      relevantExperience: val("relevantExperience"),
      setsApart: val("setsApart"),
      startDate: val("startDate"),
      coreValue: val("coreValue"),
      successDefinition: val("successDefinition"),
      motivation: val("motivation"),
      growthExample: val("growthExample"),
      christianValues: val("christianValues"),
      anythingElse: val("anythingElse"),
      heardAbout: fd.getAll("heardAbout").map(String).join(", "),
      agreePrivacy: fd.get("agreePrivacy") ? "Yes" : "No",
      agreeTerms: fd.get("agreeTerms") ? "Yes" : "No",
    };
    const data = {
      formType: "career_interest",
      application: true,
      source: "job_application",
      firstName: val("firstName"),
      lastName: val("lastName"),
      email: val("email"),
      phone: val("phone"),
      topic: `Job application — ${jobTitle}`,
      message: val("whyJoin"),
      company_website: val("company_website"),
      details: Object.fromEntries(Object.entries(details).filter(([, v]) => v)),
      attribution: getAttribution(),
    };
    const out = new FormData();
    out.set("data", JSON.stringify(data));
    if (resume) out.set("resume", resume);
    if (cover) out.set("coverLetter", cover);
    out.set("signature", new File([signature], "signature.png", { type: "image/png" }));

    const res = await fetch("/api/public/forms", { method: "POST", body: out }).catch(() => null);
    const json = await res?.json().catch(() => ({}));
    setBusy(false);
    if (!res?.ok) return setError(json?.error ?? "Something went wrong. Please call (480) 466-7070.");
    setSent(true);
  }

  if (sent) {
    return (
      <div className="flex flex-col items-center px-6 py-16 text-center">
        <CheckCircle2 className="h-12 w-12 text-brand-sage" />
        <DialogTitle className="mt-5 font-serif text-3xl font-normal">Application received</DialogTitle>
        <DialogDescription className="mt-3 max-w-md text-base">
          Thank you for applying for {jobTitle}. Our team reviews every application personally and will be in touch.
        </DialogDescription>
        <button type="button" onClick={onClose} className="mt-8 inline-flex h-11 items-center rounded-md bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-90">
          Close
        </button>
      </div>
    );
  }

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      {/* Header + stepper */}
      <div className="border-b px-5 pb-5 pt-6 sm:px-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">Career application</p>
        <DialogTitle className="mt-1 pr-8 font-serif text-2xl font-normal sm:text-3xl">{jobTitle}</DialogTitle>
        <DialogDescription className="sr-only">Three-step job application. Starred fields are required.</DialogDescription>
        <ol className="mt-5 grid grid-cols-3 gap-2" aria-label="Application progress">
          {STEPS.map((s, i) => {
            const done = i < step;
            const current = i === step;
            return (
              <li key={s.title} aria-current={current ? "step" : undefined}>
                <div className={cn("h-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />
                <div className="mt-2.5 flex items-center gap-2">
                  <span
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                      done ? "bg-primary text-primary-foreground" : current ? "bg-primary/15 text-primary ring-1 ring-primary" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className={cn("block truncate text-sm font-medium", !current && !done && "text-muted-foreground")}>{s.title}</span>
                    <span className="hidden truncate text-xs text-muted-foreground sm:block">{s.sub}</span>
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Steps (all mounted so answers survive Back/Next; only the current one shows) */}
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        <div data-step="0" hidden={step !== 0} className="space-y-8">
          <Group title="Contact information">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" required><Input name="firstName" required autoComplete="given-name" className="h-10" /></Field>
              <Field label="Last name" required><Input name="lastName" required autoComplete="family-name" className="h-10" /></Field>
              <Field label="Email" required><Input name="email" type="email" required autoComplete="email" className="h-10" /></Field>
              <Field label="Phone" required><Input name="phone" type="tel" required autoComplete="tel" className="h-10" /></Field>
            </div>
          </Group>

          <Group title="Social profiles" hint="LinkedIn or any other professional profile.">
            <div className="space-y-2">
              {socials.map((s, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    type="url"
                    value={s}
                    onChange={(e) => setSocials((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
                    placeholder="https://linkedin.com/in/your-name"
                    aria-label={`Social profile URL ${i + 1}`}
                    className="h-10"
                  />
                  {socials.length > 1 ? (
                    <IconButton label="Remove profile" onClick={() => setSocials((all) => all.filter((_, j) => j !== i))}><Minus className="h-4 w-4" /></IconButton>
                  ) : null}
                </div>
              ))}
              {socials.length < 4 ? (
                <button type="button" onClick={() => setSocials((all) => [...all, ""])} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                  <Plus className="h-4 w-4" /> Add another profile
                </button>
              ) : null}
            </div>
          </Group>

          <Group title="Employment status">
            <div className="space-y-6">
              <Choice name="futureOpportunities" label="Current or future job opportunities" required
                options={["Yes, I would love to be considered for future opportunities.", "No, I am only interested in current openings."]} columns={2} />
              <Choice name="employmentStatus" label="What is your current employment status?" required
                options={["Employed", "Self-Employed", "Unemployed", "Student"]} columns={4} />
            </div>
          </Group>
        </div>

        <div data-step="1" hidden={step !== 1} className="space-y-8">
          <Group title="Roles" hint="What role(s) are you most interested in? Check all that apply.">
            <label className="mb-3 flex items-center gap-2.5 text-sm font-medium">
              <Checkbox
                checked={allRoles}
                indeterminate={roles.length > 0 && !allRoles}
                onCheckedChange={(on) => setRoles(on ? roleOptions : [])}
              />
              Select all
            </label>
            <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {roleOptions.map((r) => (
                <label key={r} className="flex items-start gap-2.5 text-sm">
                  <Checkbox
                    wrapperClassName="mt-0.5"
                    checked={roles.includes(r)}
                    onCheckedChange={(on) => setRoles((all) => (on ? [...all, r] : all.filter((x) => x !== r)))}
                  />
                  {r}
                </label>
              ))}
            </div>
          </Group>

          <Group title="Why Strategic Income Group?">
            <div className="space-y-5">
              <LongAnswer name="whyJoin" label="Why do you want to join SIG?" required />
              <LongAnswer name="valuesAlignment" label="How do your skills, experience and character align with SIG’s values?" />
              <Choice name="openToFuture" label="Would you be open to joining SIG in the future if no current positions are available?" options={["Yes", "No"]} columns={4} />
              <Choice name="financialExperience" label="Do you have experience working in financial services, wealth management or a related field?" options={["Yes", "No"]} columns={4} />
              <LongAnswer name="relevantExperience" label="Describe your most relevant work experience and how it has prepared you for SIG." />
              <LongAnswer name="setsApart" label="What sets you apart from other candidates?" />
            </div>
          </Group>

          <Group title="Start date">
            <Field label="What is your ideal start date?" className="sm:max-w-xs">
              <FormSelect name="startDate" options={START_DATES} placeholder="Select…" className="h-10" />
            </Field>
          </Group>

          <Group title="Résumé & cover letter">
            <div className="grid gap-4 sm:grid-cols-2">
              <FileDrop label="Résumé" required file={resume} onChange={(f) => { setResume(f); setFileError(""); }} error={fileError} />
              <FileDrop label="Cover letter" file={cover} onChange={setCover} />
            </div>
          </Group>
        </div>

        <div data-step="2" hidden={step !== 2} className="space-y-8">
          <Group title="Culture & fit">
            <div className="space-y-5">
              <LongAnswer name="coreValue" label="Which of SIG’s Core Values resonates with you the most, and why?" rows={3} />
              <LongAnswer name="successDefinition" label="How do you define success in your career?" rows={3} />
              <LongAnswer name="motivation" label="What motivates you to perform at your best?" rows={3} />
              <LongAnswer name="growthExample" label="At SIG, we value a growth mindset. Share an example of a time you embraced personal or professional growth." rows={3} />
              <Choice name="christianValues" label="Are you comfortable working in an environment that integrates Christian values into our approach to financial stewardship?" options={["Yes", "No"]} columns={4} />
            </div>
          </Group>

          <Group title="Final thoughts">
            <LongAnswer name="anythingElse" label="Is there anything else you’d like us to know about you?" rows={3} />
          </Group>

          <Group title="How did you hear about us?">
            <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-3">
              {HEARD.map((h) => (
                <label key={h} className="flex items-center gap-2.5 text-sm">
                  <Checkbox name="heardAbout" value={h} /> {h}
                </label>
              ))}
            </div>
          </Group>

          <Group title="Next steps">
            <div className="space-y-2.5">
              <label className="flex items-start gap-2.5 text-sm">
                <Checkbox name="agreePrivacy" required wrapperClassName="mt-0.5" />
                <span>I agree to the SIG <a href="/privacy-policy" target="_blank" className="font-medium underline">Privacy Policy</a> <span className="text-destructive">*</span></span>
              </label>
              <label className="flex items-start gap-2.5 text-sm">
                <Checkbox name="agreeTerms" required wrapperClassName="mt-0.5" />
                <span>I agree to the SIG <a href="/terms-of-service" target="_blank" className="font-medium underline">Terms of Service</a> <span className="text-destructive">*</span></span>
              </label>
            </div>
            <div className="mt-6 space-y-1.5">
              <div className="flex items-center justify-between">
                <p id={sigLabel} className="text-sm font-medium">Signature <span className="text-destructive">*</span></p>
                <button type="button" onClick={() => sig.current?.clear()} disabled={!signed} className="text-xs font-medium text-primary hover:underline disabled:opacity-40 disabled:no-underline">
                  Clear
                </button>
              </div>
              <SignaturePad ref={sig} labelledBy={sigLabel} invalid={Boolean(signError)} onChange={(s) => { setSigned(s); if (s) setSignError(""); }} />
              {signError ? <p className="text-xs text-destructive">{signError}</p> : null}
              <p className="text-xs text-muted-foreground">
                Sign with your mouse, finger or stylus. By signing, I confirm the information in this application is accurate and truthful to the best of my ability.
              </p>
            </div>
          </Group>
        </div>
        <input type="text" name="company_website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      </div>

      {/* Footer */}
      <div className="border-t bg-card px-5 py-4 sm:px-8">
        {error ? <p className="mb-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
        <div className="flex items-center gap-3">
          {step > 0 ? (
            <button type="button" onClick={() => goTo(step - 1)} className="inline-flex h-11 items-center gap-2 rounded-md border px-5 text-sm font-semibold hover:bg-muted">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
          ) : null}
          <span className="hidden text-xs text-muted-foreground sm:block">Step {step + 1} of {STEPS.length}</span>
          <button
            type="submit"
            disabled={busy}
            className="ml-auto inline-flex h-11 items-center gap-2 rounded-md bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {step < STEPS.length - 1 ? (
              <>Next <ArrowRight className="h-4 w-4" /></>
            ) : (
              "Submit application"
            )}
          </button>
        </div>
      </div>
    </form>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="font-serif text-xl">{title}</h3>
      {hint ? <p className="mt-1 text-sm text-muted-foreground">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Field({ label, required, className, children }: { label: string; required?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("block space-y-1.5 text-sm font-medium", className)}>
      <span>
        {label} {required ? <span className="text-destructive">*</span> : null}
      </span>
      {children}
    </label>
  );
}

function Choice({ name, label, options, required, columns }: { name: string; label: string; options: string[]; required?: boolean; columns: 2 | 4 }) {
  const id = useId();
  return (
    <div className="space-y-2.5">
      <p id={id} className="text-sm font-medium">
        {label} {required ? <span className="text-destructive">*</span> : null}
      </p>
      <RadioGroup name={name} required={required} aria-label={label} className={cn("grid gap-x-4 gap-y-2.5", columns === 2 ? "sm:grid-cols-2" : "grid-cols-2 sm:grid-cols-4")}>
        {options.map((o) => (
          <label key={o} className="flex items-start gap-2.5 text-sm">
            <RadioGroupItem value={o} wrapperClassName="mt-0.5" /> {o}
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}

function LongAnswer({ name, label, required, rows = 4 }: { name: string; label: string; required?: boolean; rows?: number }) {
  const [text, setText] = useState("");
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return (
    <label className="block space-y-1.5 text-sm font-medium">
      <span>
        {label} {required ? <span className="text-destructive">*</span> : null}
      </span>
      <Textarea name={name} required={required} rows={rows} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} className="font-normal" />
      <span className="block text-right text-xs font-normal text-muted-foreground">
        {text.length.toLocaleString()} characters · {words.toLocaleString()} words
      </span>
    </label>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted hover:text-foreground">
      {children}
    </button>
  );
}
