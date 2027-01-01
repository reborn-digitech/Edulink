import { CASE_COMMITTEE_SEATS, COMMITTEE_ACCOUNT_SEATS, OTHER_COMMITTEE_ACCOUNT_SEATS, OTHER_COMMITTEE_SEATS } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { ActionForm } from "@/components/ui/action-form";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { changeMemberAction, confirmMemberAction, memberLeftAction, pickMemberAction, removeMemberAction } from "@/app/(app)/iqac/actions";
import type { listCommittees, memberChoices } from "@/lib/iqac";
import { MEMBER_CONFIRM_OPEN } from "@/lib/committee-confirm";
import { ROLE_META, type Role } from "@/lib/constants";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { day, keyed } from "./parts";

const BACK = "/admin/committees";
type Committee = Awaited<ReturnType<typeof listCommittees>>["items"][number];
type Choices = Awaited<ReturnType<typeof memberChoices>>;
export type WorkingCommittee = Committee & { kind: "ICC" | "ANTI_RAGGING" };
/** A seat in the words of the rule that asks for it, where the general word does not say who is meant. */
export const seatWord = (tt: (key: string) => string, c: Pick<Committee, "seatNames">, seat: string) => tt(c.seatNames?.[seat] ? `iqac.ruledSeat.${c.seatNames[seat]}` : `iqac.committeeSeat.${seat}`);
export const isWorking = (c: Committee): c is WorkingCommittee => c.kind in CASE_COMMITTEE_SEATS;

/** The members of a committee, each with the seat and the days (24 Dec 2026): the office adds one and marks one as left. For the internal, the anti-ragging and the grievance committee the principal confirms; in any other than the first two the office may also correct a member or take off one entered by mistake. */
export function CommitteeMembers({ c, role, choices, t, locale }: { c: Committee; role: string; choices: Choices | null; t: Translate; locale: Locale }) {
  const tt = keyed(t);
  const works = isWorking(c);
  // A seat of these opens something, so the principal confirms it; the grievance committee's opens the students' complaints.
  const grievance = c.kind === "GRIEVANCE";
  const confirms = works || grievance;
  const waiting = confirms && c.members.some((m) => m.account && !m.confirmed);
  // Whoever can open the cases now: with the last of them gone the cases go to somebody else, which the question says first.
  const openers = c.members.filter((m) => m.account && m.confirmed && !m.startsOn);
  const leftAsk = (m: Committee["members"][number]) => (works ? [t("iqac.memberHasLeftAsk", { name: m.name }), ...(openers.length === 1 && openers[0] === m ? [t("iqac.memberLastLeft")] : [])].join(" ") : t("iqac.memberSeatEndsAsk", { name: m.name }));
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border">
        {c.members.map((m, i) => (
          <li key={m.memberId ?? i} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
            <span className="min-w-0 flex-1 basis-48 break-words">
              <span className="font-medium">{m.name}</span>
              <span className="block text-fg-muted">
                {[
                  m.seat && m.seat !== "MEMBER" ? seatWord(tt, c, m.seat) : null,
                  m.role || null,
                  m.startsOn || m.since ? t("iqac.memberStarts", { date: day((m.startsOn ?? m.since)!, locale) }) : null,
                  m.termEndsOn ? t("iqac.memberEnds", { date: day(m.termEndsOn, locale) }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || tt("iqac.committeeSeat.MEMBER")}
              </span>
            </span>
            {m.account !== undefined ? <Badge tone={!m.account || m.confirmed === undefined ? "neutral" : m.confirmed ? "ok" : "warn"}>{t(!m.account ? "iqac.memberTyped" : m.confirmed === undefined ? "iqac.memberAccount" : m.confirmed ? "iqac.memberIsConfirmed" : "iqac.memberNotConfirmed")}</Badge> : null}
            {role === "PRINCIPAL" && MEMBER_CONFIRM_OPEN && confirms && m.account && !m.confirmed ? (
              <ActionForm action={confirmMemberAction}>
                <input type="hidden" name="back" value={BACK} />
                <input type="hidden" name="committeeId" value={c.id} />
                <input type="hidden" name="memberId" value={m.memberId} />
                <ConfirmSubmit size="sm" confirm={t(grievance ? "iqac.memberConfirmAskGrievance" : "iqac.memberConfirmAsk", { name: m.name })} aria-label={[t("iqac.memberConfirm"), m.name].join(": ")}>
                  {t("iqac.memberConfirm")}
                </ConfirmSubmit>
              </ActionForm>
            ) : null}
            {role === "ADMIN" && m.memberId ? (
              <ActionForm action={memberLeftAction}>
                <input type="hidden" name="back" value={BACK} />
                <input type="hidden" name="committeeId" value={c.id} />
                <input type="hidden" name="memberId" value={m.memberId} />
                <ConfirmSubmit size="sm" variant="ghost" confirm={leftAsk(m)} aria-label={[t("iqac.memberHasLeft"), m.name].join(": ")}>
                  {t("iqac.memberHasLeft")}
                </ConfirmSubmit>
              </ActionForm>
            ) : null}
            {role === "ADMIN" && !works && m.memberId ? <PutRight c={c} m={m} t={t} /> : null}
          </li>
        ))}
      </ul>
      {waiting ? <p className="text-fg-muted">{[t(grievance ? "iqac.membersWaitGrievance" : "iqac.membersWait"), ...(MEMBER_CONFIRM_OPEN ? [] : [t("iqac.confirmNotOpen")])].join(" ")}</p> : null}
      {c.warnings?.length ? (
        <div role="note" className="space-y-1 rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2">
          <p className="font-medium">{t("iqac.iccWarnTitle")}</p>
          <ul className="list-disc space-y-1 pl-5">
            {c.warnings.map((w) => (
              <li key={`${w.code}:${w.n ?? ""}`}>
                {t(((c.kind === "ICC" ? "iqac.iccWarn." : "iqac.seatWarn.") + w.code) as TranslationKey, {
                  n: w.n ?? 0,
                  date: "on" in w && w.on ? day(w.on, locale) : "",
                  of: "of" in w ? (w.of ?? 0) : 0,
                  names: (w.names ?? []).join(", "),
                  seats: "seats" in w ? (w.seats ?? []).map((s) => t("iqac.seatShort", { seat: "called" in s && s.called ? tt(`iqac.ruledSeat.${s.called}`) : seatWord(tt, c, s.seat), has: s.has, needs: s.needs })).join("; ") : "",
                })}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {c.members.length === 0 ? <p className="text-fg-muted">{t("iqac.nobodyListed")}</p> : null}
      {c.ruled === false ? <p className="text-fg-muted">{t("iqac.seatsNotChecked")}</p> : null}
      {/* Who fills it is not recorded until the owner has said whether it may be. */}
      {c.ruled && c.kind === "GRIEVANCE" ? <p className="text-fg-muted">{t("iqac.reservedSeatOnPaper")}</p> : null}
      {c.past ? (
        <details>
          <summary className="cursor-pointer text-accent-strong">{t("iqac.pastMembers", { n: c.past.length })}</summary>
          <ul className="list-disc space-y-1 pl-5 pt-2">
            {c.past.map((m) => (
              <li key={m.memberId}>
                {[m.name, m.seat !== "MEMBER" ? seatWord(tt, c, m.seat) : null, m.role || null, m.from ? t("iqac.memberStarts", { date: day(m.from, locale) }) : null, m.to ? t("iqac.memberEnds", { date: day(m.to, locale) }) : null].filter(Boolean).join(" · ")}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {choices ? <AddMember c={c} choices={choices} t={t} /> : null}
    </div>
  );
}

/** Correct a member of a committee that works no cases, or take off one entered by mistake. */
function PutRight({ c, m, t }: { c: Committee; m: Committee["members"][number]; t: Translate }) {
  const tt = keyed(t);
  const hidden = (
    <>
      <input type="hidden" name="back" value={BACK} />
      <input type="hidden" name="committeeId" value={c.id} />
      <input type="hidden" name="memberId" value={m.memberId} />
    </>
  );
  return (
    <details className="basis-full">
      <summary className="cursor-pointer text-accent-strong" aria-label={[t("iqac.memberCorrect"), m.name].join(": ")}>
        {t("iqac.memberCorrect")}
      </summary>
      <div className="space-y-3 pt-3">
        <ActionForm key={m.version} action={changeMemberAction} className="grid gap-3 sm:grid-cols-2">
          {hidden}
          <input type="hidden" name="version" value={m.version} />
          {m.account ? null : <TextField name="name" required minLength={2} maxLength={120} label={t("iqac.committeeName")} defaultValue={m.name} className="sm:col-span-2" />}
          <SelectField name="seat" label={t("iqac.memberSeatField")} defaultValue={m.seat ?? "MEMBER"}>
            {(m.account ? OTHER_COMMITTEE_ACCOUNT_SEATS : OTHER_COMMITTEE_SEATS).map((s) => (
              <option key={s} value={s}>
                {seatWord(tt, c, s)}
              </option>
            ))}
          </SelectField>
          <TextField name="role" maxLength={120} label={t("iqac.memberRoleField")} defaultValue={m.role} />
          <DateField name="joinedOn" label={t("iqac.memberFirstDayAny")} defaultValue={m.since ?? ""} />
          <DateField name="termEndsOn" label={t("iqac.memberLastDay")} defaultValue={m.termEndsOn ?? ""} />
          <div className="sm:col-span-2">
            <Button type="submit" size="sm">
              {t("iqac.saveChanges")}
            </Button>
          </div>
        </ActionForm>
        {/* Once confirmed the seat has opened complaints, so it ends and is not taken off. */}
        {m.confirmed ? null : (
          <ActionForm action={removeMemberAction}>
            {hidden}
            <ConfirmSubmit size="sm" variant="ghost" confirm={t("iqac.memberMistakeAsk", { name: m.name })} aria-label={[t("iqac.memberMistake"), m.name].join(": ")}>
              {t("iqac.memberMistake")}
            </ConfirmSubmit>
          </ActionForm>
        )}
      </div>
    </details>
  );
}

function AddMember({ c, choices, t }: { c: Committee; choices: Choices; t: Translate }) {
  const tt = keyed(t);
  const works = isWorking(c);
  const [seats, forAccounts] = isWorking(c) ? [CASE_COMMITTEE_SEATS[c.kind], COMMITTEE_ACCOUNT_SEATS] : [OTHER_COMMITTEE_SEATS, OTHER_COMMITTEE_ACCOUNT_SEATS];
  const people = c.kind === "ICC" ? choices.people.filter((p) => !p.notIcc) : choices.people;
  const fields = (offered: readonly string[], lastDay: boolean) => (
    <>
      <SelectField name="seat" label={t("iqac.memberSeatField")} defaultValue="MEMBER">
        {offered.map((s) => (
          <option key={s} value={s}>
            {seatWord(tt, c, s)}
          </option>
        ))}
      </SelectField>
      <TextField name="role" maxLength={120} label={t("iqac.memberRoleField")} />
      <DateField name="joinedOn" label={t("iqac.memberFirstDay")} />
      <DateField name="termEndsOn" required={lastDay} label={t("iqac.memberLastDay")} hint={works ? undefined : t("iqac.memberLastDayHint")} />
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
          {works ? <p className="text-fg-muted">{t("iqac.twoAccounts")}</p> : null}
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
            {fields(seats.filter((s) => forAccounts.includes(s)), works)}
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
