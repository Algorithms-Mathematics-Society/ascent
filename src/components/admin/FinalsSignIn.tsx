"use client";

import { useId, useState, type FormEvent } from "react";
import { Button, FormField, Input, Notice } from "@/components/ui";
import { FINALS_API, finalsRequest } from "@/lib/finalistCheckinClient";

export const FINALS_SESSION_API = `${FINALS_API}/session`;

/** A plain email and password form, so phones offer to save it. */
export default function FinalsSignIn({ onSignedIn }: { onSignedIn: () => Promise<void> | void }) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (!email.trim() || !password) {
      setError("Enter the email and password.");
      return;
    }
    setSubmitting(true);
    setError(undefined);
    const reply = await finalsRequest("POST", { email, password }, FINALS_SESSION_API);
    if (reply?.status === 200) await onSignedIn();
    else setError(reply ? String(reply.body.error) : "No connection. Try again.");
    setSubmitting(false);
  }

  return (
    <form className="space-y-5" method="post" noValidate onSubmit={submit}>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <FormField label="Email" id={`${id}-email`} required>
        <Input
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className="min-h-12 text-base"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </FormField>
      <FormField label="Password" id={`${id}-password`} required>
        <Input
          name="password"
          type="password"
          autoComplete="current-password"
          className="min-h-12 text-base"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </FormField>
      <Button type="submit" size="lg" className="min-h-12 w-full" disabled={submitting}>
        {submitting ? "Signing in…" : "Open check-in"}
      </Button>
    </form>
  );
}
