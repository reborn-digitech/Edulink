import Link from "next/link";
import { AUDIT_KINDS, QUALITY_REVIEW_KIND, type AnnualPart, type GoalTargets, type QualityActionView, type QualityPlan, type Reviewed } from "@edulink/contracts";
import { finishQualityActionAction, removeAuditAction, removeQualityActionAction, saveAnnualPartAction, saveAuditAction, saveQualityActionAction } from "@/app/(app)/iqac/plan/actions";
import { FileLink } from "@/components/approval-points/point-card";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { TableScroll } from "@/components/ui/table-scroll";
import type { Translate } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { yearLabel } from "@/lib/iqac-filings";
import { closedWords } from "./activity-form";
import { LeftBadge } from "./college-dates";
import { day, keyed } from "./parts";

const FOLD = "min-h-11 cursor-pointer py-2.5 text-accent-strong";
const CELL = "px-2 py-1.5 text-left";
type Lists = Pick<QualityPlan, "departments" | "people" | "thisYear">;

export function PlanTabs({ t, here }: { t: Translate; here: string }) {
  const tabs = [
    { href: "/iqac/plan", label: t("qualityPlan.tabPlan") },
    { href: "/iqac/plan/committee", label: t("qualityPlan.tabCommittee") },
    { href: "/iqac/plan/annual", label: t("qualityPlan.tabAnnual") },
  ];
  return (
    <nav aria-label={t("qualityPlan.nav")} className="flex flex-wrap gap-2">
      {tabs.map((x) => (
        <Button key={x.href} asChild size="sm" variant={x.href === here ? "soft" : "ghost"}>
          <Link href={x.href} aria-current={x.href === here ? "page" : undefined}>{x.label}</Link>
        </Button>
      ))}
    </nav>
  );
}

const number = (n: number, locale: Locale) => new Intl.NumberFormat(locale === "en" ? "en-IN" : `${locale}-IN-u-nu-latn`, { maximumFractionDigits: 2 }).format(n);

/** A goal's figures, a row a year, so that the change from year to year is read down the column. */
export function TargetsTable({ t, locale, targets, title }: { t: Translate; locale: Locale; targets: GoalTargets; title: string }) {
  return (
    <TableScroll>
      <table className="text-sm">
        <caption className="sr-only">{title}</caption>
        <thead className="text-fg-muted">
          <tr>{[t("qualityPlan.colYear"), t("qualityPlan.colTarget"), t("qualityPlan.colReached")].map((h) => <th key={h} scope="col" className={`${CELL} font-medium`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {targets.start ? <tr><th scope="row" className={`${CELL} font-normal`}>{t("qualityPlan.startIn", { year: yearLabel(targets.start.year) })}</th><td className={CELL} /><td className={CELL}>{`${number(targets.start.value, locale)} ${targets.unit}`}</td></tr> : null}
          {targets.years.map((y) => (
            <tr key={y.year}><th scope="row" className={`${CELL} font-normal`}>{yearLabel(y.year)}</th><td className={CELL}>{`${number(y.target, locale)} ${targets.unit}`}</td><td className={CELL}>{y.reached === null ? t("qualityPlan.notRecorded") : `${number(y.reached, locale)} ${targets.unit}`}</td></tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

/** What a goal or a finding says, for the desk, the principal, a head and the person named. */
export function ActionFacts({ t, locale, a, named = true, of = false }: { t: Translate; locale: Locale; a: Omit<QualityActionView, "ownerMembershipId" | "ownerName" | "ownerGone" | "version" | "departmentId" | "departmentName" | "activityId" | "year"> & Partial<Pick<QualityActionView, "ownerName" | "ownerGone" | "departmentName">>; named?: boolean; of?: boolean }) {
  return (
    <div className="min-w-0 space-y-2 break-words">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{a.title}</span>
        {a.closedOn ? <Badge tone="ok">{t("qualityPlan.closedOn", { date: day(a.closedOn, locale) })}</Badge> : a.daysLeft === null ? null : <LeftBadge t={t} left={a.daysLeft} />}
      </p>
      <p className="text-fg-muted">
        {[of ? (a.source === "GOAL" ? t("qualityPlan.aGoal") : a.of ? t("qualityPlan.findingOf", { audit: a.of }) : t("qualityPlan.findingLoose")) : "", a.departmentName ?? "", a.dueOn ? t("qualityPlan.dueLine", { date: day(a.dueOn, locale) }) : t("qualityPlan.noDue")].filter(Boolean).join(" · ")}
      </p>
      {named ? <p className={a.closedOn || (a.ownerName && !a.ownerGone) ? "text-fg-muted" : "text-warn"}>{!a.ownerName ? t("qualityPlan.nobody") : a.ownerGone ? t("collegeDates.ownerGone", { name: a.ownerName }) : t("collegeDates.ownerLine", { name: a.ownerName })}</p> : null}
      {a.targets ? <TargetsTable t={t} locale={locale} targets={a.targets} title={a.title} /> : null}
      {a.action ? <p className="whitespace-pre-line"><span className="font-medium">{t("qualityPlan.doneLabel")}</span> {a.action}</p> : null}
      {a.fileId ? <FileLink fileId={a.fileId} label={t("qualityPlan.openProof")} /> : null}
    </div>
  );
}

export function ActionList({ t, locale, items, lists, canWrite, planYears, today }: { t: Translate; locale: Locale; items: readonly QualityActionView[]; lists: Lists; canWrite: boolean; planYears?: { year: number; toYear: number }; today: string }) {
  return (
    <ul className="divide-y divide-border text-sm">
      {items.map((a) => (
        <li key={a.id} className="space-y-2 py-3 first:pt-0" data-testid="quality-action">
          <ActionFacts t={t} locale={locale} a={a} />
          {canWrite ? (
            <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
              <details className="w-full">
                <summary className={FOLD}>{t(a.closedOn ? "qualityPlan.reopen" : "qualityPlan.doneAndClose")}<span className="sr-only">{`: ${a.title}`}</span></summary>
                <DoneForm key={a.version} t={t} a={a} today={today} />
              </details>
              {a.closedOn ? null : (
                <details className="w-full">
                  <summary className={FOLD}>{t("collegeDates.change")}<span className="sr-only">{`: ${a.title}`}</span></summary>
                  <QualityActionForm key={a.version} t={t} lists={lists} row={a} plan={planYears} activityId={a.activityId} goal={a.source === "GOAL"} />
                </details>
              )}
              <ActionForm action={removeQualityActionAction}>
                <input type="hidden" name="actionId" value={a.id} />
                <ConfirmSubmit size="sm" variant="ghost" confirm={t("qualityPlan.removeConfirm", { title: a.title })} aria-label={`${t("common.remove")}: ${a.title}`}>{t("common.remove")}</ConfirmSubmit>
              </ActionForm>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function DoneForm({ t, a, today }: { t: Translate; a: QualityActionView; today: string }) {
  return (
    <ActionForm action={finishQualityActionAction} className="grid items-start gap-4 sm:grid-cols-2">
      <input type="hidden" name="actionId" value={a.id} />
      <input type="hidden" name="version" value={a.version} />
      <TextAreaField name="action" label={t("qualityPlan.fieldAction")} hint={t("qualityPlan.fieldActionHint")} rows={3} maxLength={4000} defaultValue={a.action} className="sm:col-span-2" />
      {a.closedOn ? null : <DateField name="closedOn" label={t("qualityPlan.fieldClosedOn")} defaultValue={today} />}
      <FileField label={t("qualityPlan.fieldProof")} name="paper" accept="application/pdf,image/*" hint={a.fileId ? t("iqac.activityDetail.keepFile") : undefined} />
      {a.fileId ? <CheckboxField name="dropPaper" label={t("qualityPlan.dropProof")} className="sm:col-span-2" /> : null}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        {a.closedOn ? (
          <Button type="submit" size="sm" name="step" value="open">{t("qualityPlan.reopen")}</Button>
        ) : (
          <>
            <Button type="submit" size="sm" name="step" value="close">{t("qualityPlan.close")}</Button>
            <Button type="submit" size="sm" variant="secondary" name="step" value="save">{t("qualityPlan.saveOpen")}</Button>
          </>
        )}
      </div>
    </ActionForm>
  );
}

/** One form for a goal (with its figures by year) and for a finding. */
export function QualityActionForm({ t, lists, row, plan, activityId, goal }: { t: Translate; lists: Lists; row?: QualityActionView; plan?: { year: number; toYear: number }; activityId?: string | null; goal: boolean }) {
  // Somebody who has left stays named until another is chosen.
  const gone = row?.ownerMembershipId && !lists.people.some((p) => p.membershipId === row.ownerMembershipId) ? row : null;
  const span = plan ?? { year: lists.thisYear, toYear: lists.thisYear + 4 };
  const own = row?.targets?.years ?? [];
  const years = [...new Set([...Array.from({ length: span.toYear - span.year + 1 }, (_, i) => span.year + i), ...own.map((y) => y.year)])].sort((a, b) => a - b);
  const of = (y: number) => own.find((x) => x.year === y);
  const startYear = row?.targets?.start?.year ?? span.year - 1;
  // One that stands in no plan is a target of the quality cell's own, and its form calls it so.
  const target = goal && (row ? row.year === null : !plan);
  return (
    <ActionForm action={saveQualityActionAction} className="grid items-start gap-4 sm:grid-cols-2">
      {row ? <><input type="hidden" name="actionId" value={row.id} /><input type="hidden" name="version" value={row.version} /></> : null}
      {activityId ? <input type="hidden" name="activityId" value={activityId} /> : null}
      {goal ? <input type="hidden" name="goal" value="1" /> : null}
      {goal && (row ? row.year !== null : plan) ? <input type="hidden" name="year" value={row?.year ?? plan!.year} /> : null}
      <TextField name="title" label={t(target ? "qualityPlan.fieldTarget" : goal ? "qualityPlan.fieldGoal" : "qualityPlan.fieldFinding")} hint={goal ? undefined : t("qualityPlan.fieldFindingHint")} minLength={3} maxLength={500} required defaultValue={row?.title} className="sm:col-span-2" />
      <SelectField name="departmentId" label={t("qualityPlan.fieldDepartment")} defaultValue={row?.departmentId ?? ""}>
        <option value="">{t("qualityPlan.wholeCollege")}</option>
        {lists.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </SelectField>
      <SelectField name="ownerMembershipId" label={t("collegeDates.fieldOwner")} hint={t("qualityPlan.fieldOwnerHint")} defaultValue={row?.ownerMembershipId ?? ""}>
        <option value="">{t("approvalPoints.nobodyYet")}</option>
        {gone ? <option value={gone.ownerMembershipId!}>{t("collegeDates.ownerGone", { name: gone.ownerName ?? "" })}</option> : null}
        {lists.people.map((p) => <option key={p.membershipId} value={p.membershipId}>{`${p.name} (${p.role})`}</option>)}
      </SelectField>
      <DateField name="dueOn" label={t("collegeDates.fieldDueOn")} defaultValue={row?.dueOn ?? ""} />
      {goal ? (
        <>
          <TextField name="unit" label={t("qualityPlan.fieldUnit")} hint={t("qualityPlan.fieldUnitHint")} maxLength={60} defaultValue={row?.targets?.unit} />
          <SelectField name="startYear" label={t("qualityPlan.fieldStartYear")} defaultValue={String(startYear)}>
            {[...new Set([startYear, ...Array.from({ length: 6 }, (_, i) => span.year - i)])].sort((a, b) => b - a).map((y) => <option key={y} value={y}>{yearLabel(y)}</option>)}
          </SelectField>
          <TextField name="startValue" type="number" step="any" label={t("qualityPlan.fieldStartValue")} hint={t("qualityPlan.fieldStartHint")} defaultValue={row?.targets?.start?.value} />
          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="text-sm font-medium text-fg">{t("qualityPlan.fieldYears")}</legend>
            {years.map((y) => (
              <div key={y} className="grid grid-cols-2 gap-3">
                <TextField name={`target.${y}`} type="number" step="any" label={t("qualityPlan.targetOf", { year: yearLabel(y) })} defaultValue={of(y)?.target} />
                {y <= lists.thisYear ? <TextField name={`reached.${y}`} type="number" step="any" label={t("qualityPlan.reachedOf", { year: yearLabel(y) })} defaultValue={of(y)?.reached ?? undefined} /> : null}
              </div>
            ))}
          </fieldset>
        </>
      ) : null}
      <div className="sm:col-span-2"><Button type="submit" size="sm">{t(row ? "qualityPlan.save" : target ? "qualityPlan.addTarget" : goal ? "qualityPlan.addGoal" : "qualityPlan.addFinding")}</Button></div>
    </ActionForm>
  );
}

/* An audit or a review --------------------------------------------------------- */

const kindWords = (t: Translate, kind: string) => (kind === QUALITY_REVIEW_KIND ? t("qualityPlan.review") : keyed(t)("iqac.activityKind." + kind));

export function ReviewedCard({ t, locale, r, lists, canWrite, today }: { t: Translate; locale: Locale; r: Reviewed; lists: Lists; canWrite: boolean; today: string }) {
  const facts = [
    r.audit.from || r.audit.to ? [t("qualityPlan.period"), [r.audit.from, r.audit.to].map((d) => (d ? day(d, locale) : "…")).join(" – ")] : null,
    r.audit.auditors?.length ? [t("qualityPlan.auditors"), r.audit.auditors.join("; ")] : null,
    r.audit.grade ? [t("qualityPlan.grade"), r.audit.grade] : null,
    r.audit.covers ? [t("qualityPlan.covers"), r.audit.covers] : null,
  ].filter((x): x is [string, string] => x !== null);
  const closed = closedWords(t, r);
  const open = r.findings.filter((f) => !f.closedOn).length;
  return (
    <article className="space-y-3 rounded-[var(--radius-md)] border border-border p-4 text-sm" data-testid="reviewed">
      <header className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-2 break-words text-base font-semibold text-fg"><Badge>{kindWords(t, r.kind)}</Badge>{r.title}</h3>
        <p className="text-fg-muted">{[day(r.at, locale), r.departmentName ?? "", r.findings.length ? t("qualityPlan.findingsCount", { open, all: r.findings.length }) : ""].filter(Boolean).join(" · ")}</p>
      </header>
      {facts.length ? <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">{facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-fg-muted">{k}</dt><dd className="whitespace-pre-line break-words">{v}</dd></div>)}</dl> : null}
      {r.fileId ? <FileLink fileId={r.fileId} label={t("qualityPlan.openReport")} /> : null}
      {r.findings.length ? <ActionList t={t} locale={locale} items={r.findings} lists={lists} canWrite={canWrite} today={today} /> : <p className="text-fg-muted">{t("qualityPlan.findingsNone")}</p>}
      {canWrite ? (
        <div className="space-y-1">
          <details>
            <summary className={FOLD}>{t("qualityPlan.addFinding")}<span className="sr-only">{`: ${r.title}`}</span></summary>
            <QualityActionForm t={t} lists={lists} activityId={r.id} goal={false} />
          </details>
          {closed ? <p className="text-fg-muted">{closed}</p> : (
            <>
              <details>
                <summary className={FOLD}>{t("qualityPlan.changeAudit")}<span className="sr-only">{`: ${r.title}`}</span></summary>
                <AuditForm key={r.version} t={t} lists={lists} r={r} />
              </details>
              <ActionForm action={removeAuditAction}>
                <input type="hidden" name="auditId" value={r.id} />
                <ConfirmSubmit size="sm" variant="ghost" confirm={t("qualityPlan.removeConfirm", { title: r.title })} aria-label={`${t("common.remove")}: ${r.title}`}>{t("common.remove")}</ConfirmSubmit>
              </ActionForm>
            </>
          )}
        </div>
      ) : null}
    </article>
  );
}

export function AuditForm({ t, lists, r }: { t: Translate; lists: Lists; r?: Reviewed }) {
  return (
    <ActionForm action={saveAuditAction} className="grid items-start gap-4 sm:grid-cols-2">
      {r ? (
        <><input type="hidden" name="auditId" value={r.id} /><input type="hidden" name="version" value={r.version} /><input type="hidden" name="kind" value={r.kind} /></>
      ) : (
        <SelectField name="kind" label={t("iqac.activityKindField")} hint={t("qualityPlan.fieldKindHint")} defaultValue="AUDIT_ACADEMIC">
          {[...AUDIT_KINDS, QUALITY_REVIEW_KIND].map((k) => <option key={k} value={k}>{kindWords(t, k)}</option>)}
        </SelectField>
      )}
      <TextField name="title" label={t("iqac.titleField")} minLength={3} maxLength={300} required defaultValue={r?.title} />
      <DateField name="at" label={t("qualityPlan.fieldAt")} required defaultValue={r?.at ?? ""} />
      <SelectField name="departmentId" label={t("qualityPlan.fieldDepartment")} defaultValue={r?.departmentId ?? ""}>
        <option value="">{t("qualityPlan.wholeCollege")}</option>
        {lists.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </SelectField>
      <DateField name="from" label={t("qualityPlan.fieldFrom")} defaultValue={r?.audit.from ?? ""} />
      <DateField name="to" label={t("qualityPlan.fieldTo")} defaultValue={r?.audit.to ?? ""} />
      <TextAreaField name="auditors" label={t("qualityPlan.fieldAuditors")} hint={t("qualityPlan.fieldAuditorsHint")} rows={3} maxLength={3000} defaultValue={r?.audit.auditors?.join("\n")} />
      <TextField name="grade" label={t("qualityPlan.fieldGrade")} maxLength={60} defaultValue={r?.audit.grade} />
      <TextAreaField name="covers" label={t("qualityPlan.fieldCovers")} hint={t("qualityPlan.fieldCoversHint")} rows={2} maxLength={2000} defaultValue={r?.audit.covers} className="sm:col-span-2" />
      <FileField label={t("qualityPlan.fieldReport")} name="paper" accept="application/pdf,image/*" hint={r?.fileId ? t("iqac.activityDetail.keepFile") : undefined} />
      {r?.fileId ? <CheckboxField name="dropPaper" label={t("qualityPlan.dropReport")} className="self-end" /> : null}
      <div className="sm:col-span-2"><Button type="submit" size="sm">{t(r ? "qualityPlan.save" : "qualityPlan.addAudit")}</Button></div>
    </ActionForm>
  );
}

/* The annual report -------------------------------------------------------------- */

/** A department's part, for its writer: a draft is the writer's own, and what is sent is read by the desk and the principal. */
export function PartForm({ t, p, year }: { t: Translate; p: AnnualPart; year: number }) {
  return (
    <ActionForm action={saveAnnualPartAction} className="space-y-3">
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="departmentId" value={p.departmentId} />
      <input type="hidden" name="version" value={p.version} />
      <TextAreaField name="text" label={t("qualityPlan.fieldPart")} hint={t("qualityPlan.fieldPartHint")} rows={14} maxLength={12000} defaultValue={p.text} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" name="send" value="1">{t(p.sentOn ? "qualityPlan.sendAgain" : "qualityPlan.send")}</Button>
        <Button type="submit" size="sm" variant="secondary" name="send" value="">{t(p.sentOn ? "qualityPlan.takeBack" : "qualityPlan.keepDraft")}</Button>
      </div>
    </ActionForm>
  );
}

/** Another academic year of a report. */
export function YearForm({ t, action, year, years, label }: { t: Translate; action: string; year: number; years: readonly { value: number; label: string }[]; label: string }) {
  return (
    <form method="get" action={action} className="flex flex-wrap items-end gap-3">
      <SelectField name="year" label={label} defaultValue={String(year)}>
        {years.map((y) => <option key={y.value} value={y.value}>{y.label}</option>)}
      </SelectField>
      <Button type="submit" size="sm" variant="secondary">{t("iqac.activityDetail.show")}</Button>
    </form>
  );
}
