import { formatPaise, type Locale } from "@edulink/i18n";
import { INTERNSHIP_ITEMS_MAX, INTERNSHIP_MODES, INTERNSHIP_VISIT_MODES, PLACEMENT_SECTORS, type InternshipView } from "@edulink/contracts";
import { cancelInternshipAction, changeInternshipTeacherAction, editInternshipAction, evaluateInternshipAction, extendInternshipAction, removeDiaryAction } from "@/app/(app)/placement/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { isoToDisplayDate } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { INTERNSHIP_KIND_KEY, LINK, SECTOR_KEY } from "./parts";

/**
 * What the pages of an internship share (24 December 2026): where and how it
 * is done and what it pays, in words and as fields; its visits, days and
 * marks by item; and the forms that correct it. The student's page and the
 * staff's list draw the same pieces, each reader the facts the library sent.
 */
export const INTERNSHIP_MODE_KEY: Record<string, TranslationKey> = { ON_SITE: "placement.internModeON_SITE", ONLINE: "placement.internModeONLINE", MIXED: "placement.internModeMIXED" };
const VISIT_MODE_KEY: Record<string, TranslationKey> = { ON_SITE: "placement.visitModeON_SITE", ONLINE: "placement.visitModeONLINE", PHONE: "placement.visitModePHONE" };
const SUMMARY = "cursor-pointer text-sm font-medium text-fg";

/** City, mode, sector and stipend in one line; empty where nothing was said. */
export function internshipPlace(i: InternshipView, t: Translate, locale: string): string {
  return [
    i.city,
    i.mode ? t(INTERNSHIP_MODE_KEY[i.mode]!) : null,
    i.sector ? t(SECTOR_KEY[i.sector]!) : null,
    i.stipendPaise === 0 ? t("placement.stipendNone") : i.stipendPaise ? t("placement.stipendIs", { amount: formatPaise(i.stipendPaise, locale as Locale) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The facts under an internship's first line: the place and the pay, whom to ask there, the certificate, the days, the visits, the marks by item, and why it was cancelled. */
export function InternshipFacts({ i, t, locale }: { i: InternshipView; t: Translate; locale: string }) {
  const place = internshipPlace(i, t, locale);
  const visits = i.visits ?? [];
  const items = i.itemMarks ?? [];
  return (
    <div className="space-y-1 text-xs">
      {i.cancelledOn ? <p className="text-warn">{i.cancelledReason ? t("placement.internCancelledWhy", { date: isoToDisplayDate(i.cancelledOn), reason: i.cancelledReason }) : t("placement.internCancelledOn", { date: isoToDisplayDate(i.cancelledOn) })}</p> : null}
      {place ? <p className="text-fg-muted">{place}</p> : null}
      {i.host ? (
        <p className="text-fg-muted">
          {t("placement.hostIs", { contact: [i.host.name, i.host.role, i.host.phone, i.host.email].filter(Boolean).join(", ") })} {t("placement.hostPrivate")}
        </p>
      ) : null}
      {i.certificateFileId ? (
        <a className={LINK} href={`/api/files/${i.certificateFileId}`} target="_blank" rel="noreferrer">
          {t("placement.certificate")}
        </a>
      ) : null}
      {i.daysConfirmed !== null && i.daysConfirmed !== undefined ? <p>{t("placement.daysConfirmedIs", { days: i.daysConfirmed })}</p> : null}
      {visits.length ? <p>{t("placement.visitsAre", { visits: visits.map((v) => `${isoToDisplayDate(v.on)} (${t(VISIT_MODE_KEY[v.mode]!)})`).join(", ") })}</p> : null}
      {items.length ? <p>{t("placement.itemsAre", { items: items.map((x) => `${x.item} ${x.marks}/${x.outOf}`).join(", "), marks: i.vivaMarks ?? "—" })}</p> : null}
    </div>
  );
}

/** Where and how it is done and what it pays; the contact at the host only for whoever reads it. */
export function InternshipDetailFields({ i, t, contact }: { i?: InternshipView; t: Translate; contact: boolean }) {
  return (
    <>
      <TextField label={t("placement.internFieldCity")} name="city" maxLength={80} defaultValue={i?.city ?? ""} />
      <SelectField label={t("placement.internFieldMode")} name="mode" defaultValue={i?.mode ?? ""}>
        <option value="">{t("placement.internNotSaid")}</option>
        {INTERNSHIP_MODES.map((m) => (
          <option key={m} value={m}>
            {t(INTERNSHIP_MODE_KEY[m]!)}
          </option>
        ))}
      </SelectField>
      <SelectField label={t("placement.internFieldSector")} name="sector" defaultValue={i?.sector ?? ""}>
        <option value="">{t("placement.internNotSaid")}</option>
        {PLACEMENT_SECTORS.map((x) => (
          <option key={x} value={x}>
            {t(SECTOR_KEY[x]!)}
          </option>
        ))}
      </SelectField>
      <TextField label={t("placement.internFieldStipend")} name="stipend" type="number" min="0" max="1000000" step="0.01" defaultValue={i?.stipendPaise === null || i?.stipendPaise === undefined ? "" : i.stipendPaise / 100} hint={t("placement.internStipendHint")} />
      {contact ? (
        <>
          <input type="hidden" name="contactAsked" value="1" />
          <TextField label={t("placement.internFieldHostName")} name="hostName" maxLength={120} defaultValue={i?.host?.name ?? ""} hint={t("placement.internHostNameHint")} />
          <TextField label={t("placement.internFieldHostRole")} name="hostRole" maxLength={80} defaultValue={i?.host?.role ?? ""} />
          <TextField label={t("placement.internFieldHostPhone")} name="hostPhone" type="tel" maxLength={20} defaultValue={i?.host?.phone ?? ""} />
          <TextField label={t("placement.internFieldHostEmail")} name="hostEmail" type="email" maxLength={200} defaultValue={i?.host?.email ?? ""} hint={t("placement.hostPrivate")} />
        </>
      ) : null}
    </>
  );
}

function Ids({ back, id }: { back: string; id: string }) {
  return (
    <>
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="internshipId" value={id} />
    </>
  );
}

/** The form that corrects an internship. Once the credits are given only the details are still asked: the rest is what they were given on. */
export function CorrectInternship({ i, t, back, kinds, windows, contact, companies }: { i: InternshipView; t: Translate; back: string; kinds: readonly string[]; windows: readonly number[]; contact: boolean; companies?: { id: string; name: string }[] }) {
  const kind = i.kindNow ?? i.kind;
  const all = i.status !== "CREDITED";
  return (
    <details>
      <summary className={SUMMARY}>{t(all ? "placement.internCorrect" : "placement.internCorrectDetails")}</summary>
      <ActionForm action={editInternshipAction} className="mt-3 grid gap-3 sm:grid-cols-3 sm:items-start">
        <Ids back={back} id={i.id} />
        <input type="hidden" name="seen" value={i.updatedAt ?? ""} />
        {all ? (
          <>
            <TextField label={t("placement.fieldInternCompany")} name="companyName" required maxLength={160} defaultValue={i.companyName} />
            <SelectField label={t("placement.fieldInternKind")} name="kind" defaultValue={kind}>
              {[...new Set([...kinds, kind])].map((k) => (
                <option key={k} value={k}>
                  {t(INTERNSHIP_KIND_KEY[k]!)}
                </option>
              ))}
            </SelectField>
            <SelectField label={t("placement.fieldWindow")} name="windowSemester" defaultValue={String(i.windowSemester)}>
              {[...new Set([...windows, i.windowSemester])].sort((a, b) => a - b).map((w) => (
                <option key={w} value={w}>
                  {t("placement.windowN", { semester: w })}
                </option>
              ))}
            </SelectField>
            <DateField label={t("placement.fieldFrom")} name="from" required defaultValue={i.from} />
            <DateField label={t("placement.fieldTo")} name="to" required defaultValue={i.to} />
            <TextField label={t("placement.fieldHoursTotal")} name="hours" type="number" min="1" max="2000" required defaultValue={i.hours} />
            <TextField label={t("placement.fieldIndustrySupervisor")} name="supervisorName" required maxLength={120} defaultValue={i.supervisorName} />
          </>
        ) : null}
        <InternshipDetailFields i={i} t={t} contact={contact} />
        {companies ? (
          <SelectField label={t("placement.internFieldCompany")} name="companyId" defaultValue={i.companyId ?? ""} hint={t("placement.internCompanyHint")}>
            <option value="">{t("placement.internNoCompany")}</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        <Button type="submit" size="sm" variant="secondary" className="sm:col-span-3 sm:justify-self-start">
          {t("placement.internSaveCorrection")}
        </Button>
      </ActionForm>
    </details>
  );
}

/** The student's own diary: what each day says, and a day written by mistake taken off until the internship is evaluated. */
export function OwnDiary({ i, t, back }: { i: InternshipView; t: Translate; back: string }) {
  if (i.diary.length === 0) return null;
  const open = i.status === "APPROVED" || i.status === "SUBMITTED";
  return (
    <details>
      <summary className={SUMMARY}>{t("placement.diaryN", { count: i.diary.length })}</summary>
      <ul className="mt-2 space-y-2 text-xs">
        {i.diary.map((d, n) => (
          <li key={n} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {isoToDisplayDate(d.on)} · {t("placement.hoursN", { hours: d.hours })} · {d.text}
            </span>
            {open ? (
              <ActionForm action={removeDiaryAction}>
                <Ids back={back} id={i.id} />
                <input type="hidden" name="on" value={d.on} />
                <input type="hidden" name="hours" value={d.hours} />
                <input type="hidden" name="text" value={d.text} />
                <Button type="submit" size="sm" variant="ghost" aria-label={t("placement.removeDiaryOf", { date: isoToDisplayDate(d.on) })}>
                  {t("placement.removeVisit")}
                </Button>
              </ActionForm>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Withdrawn by the student, or cancelled by the desk: the same form, with its reason. */
export function CancelInternship({ i, t, back, withdraw }: { i: InternshipView; t: Translate; back: string; withdraw?: boolean }) {
  return (
    <details>
      <summary className={SUMMARY}>{t(withdraw ? "placement.internWithdraw" : "placement.internCancel")}</summary>
      <ActionForm action={cancelInternshipAction} className="mt-3 flex flex-wrap items-end gap-2">
        <Ids back={back} id={i.id} />
        <TextField label={t("placement.fieldReason")} name="reason" required maxLength={500} />
        <Button type="submit" size="sm" variant="secondary">
          {t(withdraw ? "placement.internWithdraw" : "placement.internCancel")}
        </Button>
      </ActionForm>
    </details>
  );
}

/** The desk's corrections: the facts, a later last day, another teacher, the end of it, and one cancelled by mistake put back. */
export function InternshipCorrections({ i, t, back, supervisors, kinds, companies }: { i: InternshipView; t: Translate; back: string; supervisors: { membershipId: string; name: string }[]; kinds: readonly string[]; companies?: { id: string; name: string }[] }) {
  if (i.cancelledOn) {
    return i.cancelledByStudent ? null : (
      <ActionForm action={cancelInternshipAction}>
        <Ids back={back} id={i.id} />
        <input type="hidden" name="undo" value="1" />
        <Button type="submit" size="sm" variant="secondary">
          {t("placement.internUndoCancel")}
        </Button>
      </ActionForm>
    );
  }
  if (i.status === "REFUSED") return null;
  const running = i.status === "APPROVED" || i.status === "SUBMITTED";
  return (
    <div className="space-y-2">
      <CorrectInternship i={i} t={t} back={back} kinds={kinds} windows={Array.from({ length: 12 }, (_, n) => n + 1)} contact={companies !== undefined} companies={companies} />
      {running ? (
        <details>
          <summary className={SUMMARY}>{t("placement.internExtend")}</summary>
          <ActionForm action={extendInternshipAction} className="mt-3 flex flex-wrap items-end gap-2">
            <Ids back={back} id={i.id} />
            <DateField label={t("placement.internFieldNewTo")} name="to" required min={i.to} />
            <TextField label={t("placement.fieldHoursTotal")} name="hours" type="number" min="1" max="2000" required defaultValue={i.hours} />
            <Button type="submit" size="sm" variant="secondary">
              {t("placement.internExtend")}
            </Button>
          </ActionForm>
        </details>
      ) : null}
      {running || i.status === "EVALUATED" ? (
        <details>
          <summary className={SUMMARY}>{t("placement.internTeacher")}</summary>
          <ActionForm action={changeInternshipTeacherAction} className="mt-3 flex flex-wrap items-end gap-2">
            <Ids back={back} id={i.id} />
            <SelectField label={t("placement.fieldSupervisor")} name="facultyMembershipId" required defaultValue={i.facultyMembershipId ?? ""}>
              {i.facultyMembershipId && !supervisors.some((s) => s.membershipId === i.facultyMembershipId) ? <option value={i.facultyMembershipId}>{i.facultyName ?? "—"}</option> : null}
              {supervisors.map((s) => (
                <option key={s.membershipId} value={s.membershipId}>
                  {s.name}
                </option>
              ))}
            </SelectField>
            <Button type="submit" size="sm" variant="secondary">
              {t("placement.internTeacher")}
            </Button>
          </ActionForm>
        </details>
      ) : null}
      {running || i.status === "PROPOSED" ? <CancelInternship i={i} t={t} back={back} /> : null}
    </div>
  );
}

/** The supervising teacher's record while the work is done: each visit with what was seen, and the days of attendance confirmed. */
export function InternshipFollowUp({ i, t, back }: { i: InternshipView; t: Translate; back: string }) {
  const visits = i.visits ?? [];
  return (
    <details>
      <summary className={SUMMARY}>{t("placement.visitsTitle")}</summary>
      <div className="mt-3 space-y-3">
        {visits.length === 0 ? <p className="text-xs text-fg-muted">{t("placement.visitsNone")}</p> : null}
        {visits.map((v, at) => (
          <div key={`${v.on}-${at}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              {isoToDisplayDate(v.on)} · {t(VISIT_MODE_KEY[v.mode]!)}
              {v.note ? ` · ${v.note}` : ""}
            </span>
            <ActionForm action={evaluateInternshipAction}>
              <Ids back={back} id={i.id} />
              <input type="hidden" name="removeVisitAt" value={at} />
              <input type="hidden" name="removeVisitOn" value={v.on} />
              <input type="hidden" name="removeVisitMode" value={v.mode} />
              <Button type="submit" size="sm" variant="ghost" aria-label={t("placement.removeVisitOf", { date: isoToDisplayDate(v.on) })}>
                {t("placement.removeVisit")}
              </Button>
            </ActionForm>
          </div>
        ))}
        <ActionForm action={evaluateInternshipAction} className="grid gap-3 md:grid-cols-[13rem_12rem_1fr_auto] md:items-start">
          <Ids back={back} id={i.id} />
          <DateField label={t("placement.fieldVisitOn")} name="visitOn" min={i.from} required />
          <SelectField label={t("placement.fieldVisitMode")} name="visitMode" defaultValue="ON_SITE">
            {INTERNSHIP_VISIT_MODES.map((m) => (
              <option key={m} value={m}>
                {t(VISIT_MODE_KEY[m]!)}
              </option>
            ))}
          </SelectField>
          <TextField label={t("placement.fieldVisitNote")} name="visitNote" maxLength={1000} />
          <Button type="submit" size="sm" variant="secondary" className="md:mt-7">
            {t("placement.addVisit")}
          </Button>
        </ActionForm>
        <ActionForm action={evaluateInternshipAction} className="flex flex-wrap items-start gap-2">
          <Ids back={back} id={i.id} />
          <input type="hidden" name="was" value={JSON.stringify({ daysConfirmed: i.daysConfirmed ?? null })} />
          <TextField label={t("placement.fieldDaysConfirmed")} name="daysConfirmed" type="number" min="0" defaultValue={i.daysConfirmed ?? ""} hint={t("placement.daysInDiary", { days: new Set(i.diary.map((d) => d.on)).size })} />
          <Button type="submit" size="sm" variant="secondary" className="mt-7">
            {t("placement.saveDays")}
          </Button>
        </ActionForm>
      </div>
    </details>
  );
}

/** Marks for each thing marked; the mark of 100 is worked out from them, so the two never differ. */
export function InternshipItemMarks({ i, t, back }: { i: InternshipView; t: Translate; back: string }) {
  const items = i.itemMarks ?? [];
  const rows = Array.from({ length: Math.min(INTERNSHIP_ITEMS_MAX, Math.max(5, items.length + 2)) }, (_, n) => items[n]);
  return (
    <details>
      <summary className={SUMMARY}>{t("placement.itemsTitle")}</summary>
      <ActionForm action={evaluateInternshipAction} className="mt-3 space-y-3">
        <Ids back={back} id={i.id} />
        <p className="text-xs text-fg-muted">{t("placement.itemsHint")}</p>
        {rows.map((x, n) => (
          <div key={n} className="grid grid-cols-[1fr_5rem_5rem] items-start gap-2 sm:grid-cols-[1fr_9rem_9rem]">
            <TextField label={t("placement.fieldItem", { n: n + 1 })} name={`itemName${n}`} maxLength={80} defaultValue={x?.item ?? ""} />
            <TextField label={t("placement.fieldItemMarks")} name={`itemMarks${n}`} type="number" min="0" max="100" defaultValue={x?.marks ?? ""} />
            <TextField label={t("placement.fieldItemOutOf")} name={`itemOutOf${n}`} type="number" min="1" max="100" defaultValue={x?.outOf ?? ""} />
          </div>
        ))}
        <input type="hidden" name="itemRows" value={rows.length} />
        <input type="hidden" name="was" value={JSON.stringify({ itemMarks: items, vivaMarks: i.vivaMarks })} />
        <Button type="submit" size="sm" variant="secondary">
          {t("placement.saveItems")}
        </Button>
      </ActionForm>
    </details>
  );
}
