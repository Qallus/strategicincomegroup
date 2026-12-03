"use client";

import { FieldSelect } from "@/components/ui/field-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { IntakeQuestion } from "@/lib/booking/types";

export type Answers = Record<string, string>;
export const unanswered = (qs: IntakeQuestion[], a: Answers) => qs.some((q) => q.required && !a[q.key]?.trim());

/** Questions set on a booking page or event. */
export function Questions({ questions, answers, onChange, prefix }: { questions: IntakeQuestion[]; answers: Answers; onChange: (a: Answers) => void; prefix: string }) {
  return (
    <>
      {questions.map((q) => {
        const id = `${prefix}-${q.key}`;
        const set = (v: string) => onChange({ ...answers, [q.key]: v });
        const value = answers[q.key] ?? "";
        return (
          <div key={q.key} className="space-y-2">
            <Label htmlFor={id} className="text-base">{q.label}{q.required ? " (required)" : ""}</Label>
            {q.type === "textarea" ? <Textarea id={id} rows={3} maxLength={2000} className="text-base" value={value} onChange={(e) => set(e.target.value)} />
              : q.type === "select" ? <FieldSelect id={id} className="h-12 text-base" placeholder="Choose one" value={value} onChange={set} options={(q.options ?? []).filter(Boolean).map((o) => ({ value: o, label: o }))} />
              : <Input id={id} className="h-12 text-base" maxLength={500} type={q.type === "email" ? "email" : q.type === "phone" ? "tel" : "text"} value={value} onChange={(e) => set(e.target.value)} />}
          </div>
        );
      })}
    </>
  );
}

/** POST for the client pages. Throws the server's plain message. */
export async function clientPost<T = unknown>(url: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 401) window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error ?? "That didn't work. Please try again."), { taken: json.taken === true });
  return json as T;
}
