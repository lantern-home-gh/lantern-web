// member-editor.tsx: Settings → Family → one member: the fields, the role, and, for an existing member, their PIN,
// their login, and deactivation. Saving goes back to the list.

"use client";

import type { Buddy, Member } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PersonFields } from "@/app/setup/person-fields";
import { BuddyPicker } from "@/components/buddy-picker";
import { PicturePicker, type PictureValue } from "@/components/photos/picture-picker";
import { usePlanOffers } from "@/lib/plan";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { appPath, navigate } from "../../router";
import { ConfirmDialog, LoginDialog, PinDialog, failureOf, type Failure } from "./dialogs";
import {
  emptyMemberForm,
  memberFormFrom,
  nextColor,
  toMemberUpdateBody,
  toNewMemberBody,
  validateMemberForm,
  type MemberFormErrors,
} from "./form";
import {
  useCreateMember,
  useRemoveLogin,
  useSetLogin,
  useSetPin,
  useUpdateMember,
} from "./mutations";

export interface MemberEditorProps {
  /** The member to edit, or `undefined` for a new one. */
  readonly member: Member | undefined;
  /** Every member, for the next free colour. */
  readonly members: readonly Member[];
  /** Today in the household's zone, the latest birthday allowed. */
  readonly today: string;
}

const LIST = appPath("more", "settings", "family");

/** The editor. */
export function MemberEditor({ member, members, today }: MemberEditorProps) {
  const t = useTranslations("app.family");
  const roles = useTranslations("app.roles");
  const [form, setForm] = useState(() =>
    member === undefined ? emptyMemberForm(nextColor(members)) : memberFormFrom(member),
  );
  const [errors, setErrors] = useState<MemberFormErrors>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  // A photo avatar (PHO-1): uploaded, or chosen from the library where the plan has photos, once the member exists;
  // the server makes a picture of it, set with Save.
  const photosOffered = usePlanOffers("photos");
  const [picture, setPicture] = useState<PictureValue>({
    id: member?.avatarPhotoId ?? null,
    url: member?.avatarUrl ?? null,
  });
  // A buddy avatar (THM-3), shown after a photo; also chosen once the member exists, sent only when changed.
  const [buddy, setBuddy] = useState<Buddy | null>(member?.buddyId ?? null);
  const [dialog, setDialog] = useState<"pin" | "login" | "removeLogin" | "deactivate" | null>(null);
  const create = useCreateMember();
  const update = useUpdateMember();
  const setPin = useSetPin();
  const setLogin = useSetLogin();
  const removeLogin = useRemoveLogin();
  const pending = create.isPending || update.isPending;

  async function save() {
    const found = validateMemberForm(form, today);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setFailure(null);
    try {
      if (member === undefined) await create.mutateAsync(toNewMemberBody(form));
      else {
        await update.mutateAsync({
          id: member.id,
          body: {
            ...toMemberUpdateBody(form, member),
            ...(picture.id === (member.avatarPhotoId ?? null) ? {} : { avatarPhotoId: picture.id }),
            ...(buddy === (member.buddyId ?? null) ? {} : { buddyId: buddy }),
          },
        });
      }
      navigate(LIST);
    } catch (error) {
      setFailure(failureOf(error));
    }
  }

  async function setActive(active: boolean) {
    if (member === undefined) return;
    setFailure(null);
    try {
      await update.mutateAsync({ id: member.id, body: { active } });
      navigate(LIST);
    } catch (error) {
      setFailure(failureOf(error));
      throw error;
    }
  }

  const hasPinRole = form.role === "admin" || form.role === "adult";
  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <PersonFields
          value={form}
          errors={errors}
          maxBirthday={today}
          onChange={(person) => {
            setForm({ ...form, ...person });
          }}
        />
        {member !== undefined && (
          <div className="flex flex-col gap-2">
            <span aria-hidden className="text-sm font-medium">
              {t("editor.photo")}
            </span>
            <PicturePicker
              label={t("editor.photo")}
              value={picture}
              onChange={setPicture}
              round
              upload
              library={photosOffered}
            />
          </div>
        )}
        {member !== undefined && (
          <div className="flex flex-col gap-2">
            <span aria-hidden className="text-sm font-medium">
              {t("editor.buddy")}
            </span>
            <BuddyPicker
              label={t("editor.buddy")}
              value={buddy}
              color={form.color}
              onChange={setBuddy}
            />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <span aria-hidden className="text-sm font-medium">
            {t("editor.role")}
          </span>
          <SegmentedControl
            label={t("editor.role")}
            value={form.role}
            options={(["admin", "adult", "child", "contributor"] as const).map((role) => ({
              value: role,
              label: roles(role),
            }))}
            onValueChange={(role) => {
              setForm({ ...form, role });
            }}
          />
        </div>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <Button type="submit" pending={pending} className="self-start">
          {pending
            ? t("editor.saving")
            : member === undefined
              ? t("editor.create")
              : t("editor.save")}
        </Button>
      </form>

      {member !== undefined && (
        <>
          <section aria-labelledby="family-pin">
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2 id="family-pin">{t("editor.pinTitle")}</h2>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <p className="text-caption text-text-muted">
                  {hasPinRole
                    ? member.hasPin
                      ? t("editor.pinSet")
                      : t("editor.pinNone")
                    : t("failures.pinNotAllowed")}
                </p>
                {hasPinRole && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="self-start"
                    onClick={() => {
                      setDialog("pin");
                    }}
                  >
                    {member.hasPin ? t("editor.changePin") : t("editor.setPin")}
                  </Button>
                )}
              </CardContent>
            </Card>
          </section>

          <section aria-labelledby="family-login">
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2 id="family-login">{t("editor.loginTitle")}</h2>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <p className="text-caption text-text-muted">
                  {member.email ?? t("editor.noLogin")}
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setDialog("login");
                    }}
                  >
                    {member.email === null ? t("editor.giveLogin") : t("editor.resetLogin")}
                  </Button>
                  {member.email !== null && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setDialog("removeLogin");
                      }}
                    >
                      {t("editor.removeLogin")}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </section>

          <section aria-labelledby="family-active">
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2 id="family-active">{t("editor.activeTitle")}</h2>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {member.active ? (
                  <Button
                    type="button"
                    variant="destructive"
                    className="self-start"
                    onClick={() => {
                      setDialog("deactivate");
                    }}
                  >
                    {t("editor.deactivate")}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    className="self-start"
                    onClick={() => {
                      void setActive(true).catch(() => undefined);
                    }}
                  >
                    {t("editor.reactivate")}
                  </Button>
                )}
              </CardContent>
            </Card>
          </section>

          <PinDialog
            open={dialog === "pin"}
            onOpenChange={(open) => {
              setDialog(open ? "pin" : null);
            }}
            memberName={member.name}
            onSubmit={(pin) => setPin.mutateAsync({ id: member.id, pin }).then(() => undefined)}
          />
          <LoginDialog
            open={dialog === "login"}
            onOpenChange={(open) => {
              setDialog(open ? "login" : null);
            }}
            memberName={member.name}
            email={member.email ?? ""}
            onSubmit={(email, password) =>
              setLogin.mutateAsync({ id: member.id, email, password }).then(() => undefined)
            }
          />
          <ConfirmDialog
            open={dialog === "removeLogin"}
            onOpenChange={(open) => {
              setDialog(open ? "removeLogin" : null);
            }}
            title={t("editor.removeLogin")}
            description={t("editor.removeLoginConfirm", { name: member.name })}
            confirmLabel={t("editor.removeLogin")}
            onConfirm={() => removeLogin.mutateAsync({ id: member.id }).then(() => undefined)}
          />
          <ConfirmDialog
            open={dialog === "deactivate"}
            onOpenChange={(open) => {
              setDialog(open ? "deactivate" : null);
            }}
            title={t("editor.deactivate")}
            description={t("editor.deactivateConfirm", { name: member.name })}
            confirmLabel={t("editor.deactivate")}
            onConfirm={() => setActive(false)}
          />
        </>
      )}
    </div>
  );
}
