import { CASE_COMMITTEE_SEATS, COMMITTEE_ACCOUNT_SEATS } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { ActionForm } from "@/components/ui/action-form";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { confirmMemberAction, memberLeftAction, pickMemberAction } from "@/app/(app)/iqac/actions";
import type { listCommittees, memberChoices } from "@/lib/iqac";
import { MEMBER_CONFIRM_OPEN } from "@/lib/committee-confirm";
import { ROLE_META, type Role } from "@/lib/constants";
import type { Translate } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { day, keyed } from "./parts";

const BACK = "/admin/committees";
type Committee = Awaited<ReturnType<typeof listCommittees>>["items"][number];
type Choices = Awaited<ReturnType<typeof memberChoices>>;
export type WorkingCommittee = Committee & { kind: "ICC" | "ANTI_RAGGING" };
export const isWorking = (c: Committee): c is WorkingCommittee => c.kind in CASE_COMMITTEE_SEATS;

/** The members of the internal or the anti-ragging committee, each with the seat (24 Dec 2026): the office adds one and marks one as left, the principal confirms. */
export function CommitteeMembers({ c, role, choices, t, locale }: { c: WorkingCommittee; role: string; choices: Choices | null; t: Translate; locale: Locale }) {
  const tt = keyed(t);
  const waiting = c.members.some((m) => m.account && !m.confirmed);
  // Whoever can open the cases now: with the last of them gone the cases go to somebody else, which the question says first.
  const openers = c.members.filter((m) => m.account && m.confirmed && !m.startsOn);
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border">
        {c.members.map((m, i) => (
          <li key={m.memberId ?? i} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
            <span className="min-w-0 flex-1 basis-48 break-words">
              <span className="font-medium">{m.name}</span>
              <span className="block text-fg-muted">
                {[
                  m.seat && m.seat !== "MEMBER" ? tt("iqac.committeeSeat." + m.seat) : null,
                  m.role || null,
                  m.startsOn ? t("iqac.memberStarts", { date: day(m.startsOn, locale) }) : null,
                  m.termEndsOn ? t("iqac.memberEnds", { date: day(m.termEndsOn, locale) }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || tt("iqac.committeeSeat.MEMBER")}
              </span>
            </span>
            {m.account !== undefined ? <Badge tone={!m.account ? "neutral" : m.confirmed ? "ok" : "warn"}>{t(!m.account ? "iqac.memberTyped" : m.confirmed ? "iqac.memberIsConfirmed" : "iqac.memberNotConfirmed")}</Badge> : null}
            {role === "PRINCIPAL" && MEMBER_CONFIRM_OPEN && m.account && !m.confirmed ? (
              <ActionForm action={confirmMemberAction}>
                <input type="hidden" name="back" value={BACK} />
                <input type="hidden" name="committeeId" value={c.id} />
                <input type="hidden" name="memberId" value={m.memberId} />
                <ConfirmSubmit size="sm" confirm={t("iqac.memberConfirmAsk", { name: m.name })} aria-label={[t("iqac.memberConfirm"), m.name].join(": ")}>
                  {t("iqac.memberConfirm")}
                </ConfirmSubmit>
              </ActionForm>
            ) : null}
            {role === "ADMIN" && m.memberId ? (
              <ActionForm action={memberLeftAction}>
                <input type="hidden" name="back" value={BACK} />
                <input type="hidden" name="committeeId" value={c.id} />
                <input type="hidden" name="memberId" value={m.memberId} />
                <ConfirmSubmit size="sm" variant="ghost" confirm={[t("iqac.memberHasLeftAsk", { name: m.name }), ...(openers.length === 1 && openers[0] === m ? [t("iqac.memberLastLeft")] : [])].join(" ")} aria-label={[t("iqac.memberHasLeft"), m.name].join(": ")}>
                  {t("iqac.memberHasLeft")}
                </ConfirmSubmit>
              </ActionForm>
            ) : null}
          </li>
        ))}
      </ul>
      {waiting ? <p className="text-fg-muted">{[t("iqac.membersWait"), ...(MEMBER_CONFIRM_OPEN ? [] : [t("iqac.confirmNotOpen")])].join(" ")}</p> : null}
      {c.warnings?.length ? (
        <div role="note" className="space-y-1 rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2">
          <p className="font-medium">{t("iqac.iccWarnTitle")}</p>
          <ul className="list-disc space-y-1 pl-5">
            {c.warnings.map((w) => (
              <li key={w.code}>{t(`iqac.iccWarn.${w.code}`, { n: w.n ?? 0, of: w.of ?? 0, names: (w.names ?? []).join(", ") })}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {choices ? <AddMember c={c} choices={choices} t={t} /> : null}
    </div>
  );
}

function AddMember({ c, choices, t }: { c: WorkingCommittee; choices: Choices; t: Translate }) {
  const tt = keyed(t);
  const seats = CASE_COMMITTEE_SEATS[c.kind];
  const people = c.kind === "ICC" ? choices.people.filter((p) => !p.notIcc) : choices.people;
  const fields = (offered: readonly string[], lastDay: boolean) => (
    <>
      <SelectField name="seat" label={t("iqac.memberSeatField")} defaultValue="MEMBER">
        {offered.map((s) => (
          <option key={s} value={s}>
            {tt("iqac.committeeSeat." + s)}
          </option>
        ))}
      </SelectField>
      <TextField name="role" maxLength={120} label={t("iqac.memberRoleField")} />
      <DateField name="joinedOn" label={t("iqac.memberFirstDay")} />
      <DateField name="termEndsOn" required={lastDay} label={t("iqac.memberLastDay")} />
      <div className="sm:col-span-2">
        <Button type="submit" size="sm">
          {t("iqac.memberAdd")}
        </Button>
      </div>
    </>
  );
  return (
    <div className="space-y-3 border-t border-border pt-3">
      <details>
        <summary className="cursor-pointer text-accent-strong">{t("iqac.memberAddStaff")}</summary>
        <div className="space-y-3 pt-3">
          <p className="text-fg-muted">{t("iqac.twoAccounts")}</p>
          <ActionForm action={pickMemberAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="back" value={BACK} />
            <input type="hidden" name="committeeId" value={c.id} />
            <SelectField name="membershipId" required label={t("iqac.memberStaffField")} defaultValue="" className="sm:col-span-2" hint={choices.of > choices.people.length ? t("iqac.memberStaffCut", { n: choices.people.length, of: choices.of }) : undefined}>
              <option value="">{t("iqac.memberStaffChoose")}</option>
              {people.map((p) => (
                <option key={p.membershipId} value={p.membershipId}>
                  {`${p.name} (${t(ROLE_META[p.role as Role].labelKey)})`}
                </option>
              ))}
            </SelectField>
            {fields(seats.filter((s) => COMMITTEE_ACCOUNT_SEATS.includes(s)), true)}
          </ActionForm>
        </div>
      </details>
      <details>
        <summary className="cursor-pointer text-accent-strong">{t("iqac.memberAddName")}</summary>
        <div className="space-y-3 pt-3">
          <p className="text-fg-muted">{t("iqac.memberAddNameHint")}</p>
          <ActionForm action={pickMemberAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="back" value={BACK} />
            <input type="hidden" name="committeeId" value={c.id} />
            <TextField name="name" required minLength={2} maxLength={120} label={t("iqac.committeeName")} className="sm:col-span-2" />
            {fields(seats, false)}
          </ActionForm>
        </div>
      </details>
    </div>
  );
}
