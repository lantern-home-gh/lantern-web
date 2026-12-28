// password.tsx: More → Password: the signed-in person changes their own password, with the current one. This browser
// stays signed in; every other one is signed out. Online only.

// It's also the whole app for someone who signed in with a password the operator's CLI generated (`required`), until
// they choose their own.
"use client";

import { ApiError, PASSWORD_LENGTH, apiFetch, type Household, type OwnPassword } from "@app/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import * as z from "zod";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { useApiMutation } from "@/lib/api-mutation";
import { currentPushEndpoint } from "@/lib/push";
import { queryKeys } from "@/lib/query-keys";
import { appPath, navigate } from "../router";
import { failureKey } from "./password-failure";
import { ScreenTitle } from "./screen-title";
import { DemoOff } from "./demo-off";

/**
 * Changes the signed-in person's password (`PUT /me/password`), naming this browser's push subscription so it keeps
 * its notifications while the person's other browsers lose theirs.
 *
 * @returns The mutation; its input is the current password and the new one.
 */
function useChangeOwnPassword() {
  return useApiMutation(
    async (body: OwnPassword, headers) =>
      apiFetch(z.undefined(), "/me/password", {
        method: "PUT",
        body: { ...body, pushEndpoint: await currentPushEndpoint() },
        headers,
      }),
    [],
  );
}

/**
 * The page: the current password, the new one twice, and Change password.
 *
 * @param props - How it's shown.
 * @param props.required - The person signed in with a generated password and must choose their own first: no way
 *   back, and the app opens once it's changed.
 */
export function PasswordScreen({ required = false }: { readonly required?: boolean }) {
  const t = useTranslations("app.password");
  const client = useQueryClient();
  const change = useChangeOwnPassword();
  const [form, setForm] = useState({ current: "", next: "", again: "" });
  const [errors, setErrors] = useState<{ current?: string; next?: string; again?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);

  const submit = () => {
    const found: { current?: string; next?: string; again?: string } = {};
    if (form.current === "") found.current = t("errors.current");
    if (form.next.length < PASSWORD_LENGTH.min || form.next.length > PASSWORD_LENGTH.max) {
      found.next = t("errors.length");
    }
    if (form.again !== form.next) found.again = t("errors.again");
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    change.mutate(
      { currentPassword: form.current, newPassword: form.next },
      {
        onSuccess: () => {
          if (required) {
            // A full load, so the app starts again with the person's own member and data.
            window.location.assign("/app");
            return;
          }
          toast.success(t("changed"));
          navigate(appPath("more"));
        },
        onError: (error) => {
          const code = error instanceof ApiError ? error.problem.code : undefined;
          // Read from the cache, never fetched: someone choosing their own password (`required`) can't read the
          // household, and everyone else's shell has it already.
          const plan = client.getQueryData<Household>(queryKeys.household)?.plan;
          setFailure(t(`failures.${failureKey(code, plan)}`));
        },
      },
    );
  };

  return (
    <section className="flex max-w-md flex-col gap-4">
      {required ? (
        <h1 className="text-title">{t("requiredTitle")}</h1>
      ) : (
        <ScreenTitle title={t("title")} backTo={appPath("more")} backLabel={t("back")} />
      )}
      <DemoOff />
      <p className="text-body text-text-muted">{required ? t("requiredIntro") : t("intro")}</p>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <TextField
          label={t("current")}
          name="current-password"
          type="password"
          autoComplete="current-password"
          value={form.current}
          error={errors.current}
          onChange={(event) => {
            setForm({ ...form, current: event.target.value });
          }}
        />
        <TextField
          label={t("new")}
          description={t("newHelp")}
          name="new-password"
          type="password"
          autoComplete="new-password"
          value={form.next}
          error={errors.next}
          onChange={(event) => {
            setForm({ ...form, next: event.target.value });
          }}
        />
        <TextField
          label={t("again")}
          name="new-password-again"
          type="password"
          autoComplete="new-password"
          value={form.again}
          error={errors.again}
          onChange={(event) => {
            setForm({ ...form, again: event.target.value });
          }}
        />
        {failure !== null && (
          <p role="alert" className="text-body text-destructive">
            {failure}
          </p>
        )}
        <Button type="submit" className="self-start" disabled={change.isPending}>
          {change.isPending ? t("changing") : t("submit")}
        </Button>
      </form>
    </section>
  );
}
