"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { AuthField, AuthMessage } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function InviteForm({ token, email, min }: { token: string; email: string; min: number }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (a.length < min) return setError(`Use at least ${min} characters. A few random words works well.`);
    if (a !== b) return setError("The passwords don't match.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/client-invite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, password: a }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      window.location.replace(json.next);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Please try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <AuthField label="Your email" htmlFor="email"><Input id="email" value={email} readOnly autoComplete="username" className="h-12 bg-muted text-base" /></AuthField>
      <AuthField label="Password" htmlFor="pw"><Input id="pw" type="password" value={a} onChange={(e) => setA(e.target.value)} autoComplete="new-password" className="h-12 text-base" required /></AuthField>
      <p className="text-sm text-muted-foreground">At least {min} characters.</p>
      <AuthField label="Type it again" htmlFor="pw2"><Input id="pw2" type="password" value={b} onChange={(e) => setB(e.target.value)} autoComplete="new-password" className="h-12 text-base" required /></AuthField>
      {error ? <AuthMessage tone="error">{error}</AuthMessage> : null}
      <Button type="submit" disabled={busy} className="h-12 w-full text-base">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Continue</Button>
    </form>
  );
}
