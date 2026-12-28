// login-form.tsx: the email and password form on /login. It signs in through Better Auth's browser client and then
// opens the app.
"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import * as z from "zod";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import {
  SIGNING_IN,
  clearOfflineCache,
  keepCacheOnSignIn,
  readCacheOwner,
  setCacheOwner,
} from "@/lib/offline-cache";
import { signInAs, type Failure } from "./sign-in";

/** Email, password, and a submit button; shows one message for a failed attempt and disables itself while waiting. */
export function LoginForm() {
  const t = useTranslations("login");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState(false);

  async function submit() {
    setFailure(null);
    // Better Auth answers a malformed email with a 400 the form read as "unavailable" (#1352); it's checked here.
    if (!z.email().safeParse(email.trim()).success || password === "") {
      setFailure("invalid");
      return;
    }
    setPending(true);
    // SECURITY: the new session's cookie arrives with the answer, before this page knows whose it is. Until then the
    // cache names no one, so a write another tab queued for the last person waits instead of going out under the new
    // session (docs/decisions/219-offline-retries.md).
    const previous = readCacheOwner();
    setCacheOwner(SIGNING_IN);
    const outcome = await signInAs(email.trim(), password);
    if (outcome.kind === "failed") {
      // Restored whatever went wrong, the network too: left as SIGNING_IN, every queued write was held, and the same
      // person's next sign-in threw their cache and its writes away (#1352).
      setCacheOwner(previous);
      setFailure(outcome.failure);
      setPending(false);
      return;
    }
    // The session cookie is set; /app reads it, and refresh() re-renders this page's server part if it is still shown.
    // Whoever used this browser before, their offline cache, and the writes queued in it, aren't this person's
    // (DSP-8). The same person's stay: their session ran out, and what they queued is still to be sent.
    if (!keepCacheOnSignIn(previous, outcome.userId)) await clearOfflineCache();
    setCacheOwner(`user:${outcome.userId}`);
    router.push("/app");
    router.refresh();
  }

  return (
    <form
      noValidate
      className="flex w-full flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextField
        label={t("email")}
        name="email"
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
      />
      <TextField
        label={t("password")}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      {failure !== null && (
        <p role="alert" className="text-destructive text-body">
          {t(`errors.${failure}`)}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
