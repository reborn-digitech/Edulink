import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Badge } from "@/components/ui/badge";
import { SelectField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import type { ListPaging } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { checkResearchAction, removeActivityAction, removeResearchAction } from "@/app/(app)/iqac/actions";
import { ChangeLink, EditBox } from "@/components/academics/entry-edit";
import { TableScroll } from "@/components/ui/table-scroll";
import { ResearchForm, type ResearchEntry } from "./research-form";
import { day, keyed } from "./parts";
import { ListPager, addressOf } from "@/components/list-pager";
import { ActionForm } from "@/components/ui/action-form";
import { ActivityForm, ActivityMore, closedWords, daysLine, type RegisterActivity } from "./activity-form";

/**
 * The research and activity registers as the desk, a faculty member and an
 * HOD each draw them (module IQAC, 4 Oct 2026): the list, the per-teacher
 * ratio, and the add form. Who may add for whom is lib/iqac.ts's.
 */

type ResearchRow = ResearchEntry & { facultyName: string | null; fileId: string | null; mine: boolean; activities?: number; checkedOn?: string | null; canEdit?: boolean; canRemove?: boolean };
/** Where the two registers of one page stand: the research page, the activities' page and their year. */
export type RegisterPlace = { page?: number; list?: number; year?: number };
type ResearchList = { items: ResearchRow[]; paging: ListPaging; perTeacher: { teachers: number; publications: number; books: number; fromYear: number | null; toYear: number | null }; scope: string; /** Agreements with no activity under them, which NAAC does not count. */ agreementsNotCounted?: number; canCheck?: boolean; notChecked?: number; retracted?: number; patentYears?: { year: number; filed: number; published: number; granted: number }[]; citations?: { source: string; papers: number; count: number; hIndex: number }[] };

export function ResearchRegister({ t, back: path, place, register, teachers, me, edit, canAdd = true, locale, today }: { t: Translate; back: string; place: RegisterPlace; register: ResearchList; /** Everybody an entry may name. */ teachers: { id: string; name: string }[]; /** The caller's own membership, which a teacher's entry begins with. */ me: string; /** The entry being corrected, `?edit=`. */ edit?: string; canAdd?: boolean; locale: string; /** The college's own day, by which an agreement is in force or has ended. */ today: string }) {
  const tt = keyed(t);
  const back = addressOf(path, place);
  const { items, perTeacher, scope, agreementsNotCounted = 0, canCheck = false } = register;
  const who = { teachers, me, desk: canCheck };
  const editing = canAdd ? items.find((i) => i.id === edit && i.canEdit) : undefined;
  return (
    <Card>
      <CardHeader title={t("iqac.researchTitle")} description={[tt("iqac.scope." + scope), " · ", t("iqac.perTeacherLine", { teachers: perTeacher.teachers, publications: perTeacher.publications, books: perTeacher.books }), ...(perTeacher.fromYear === null ? [] : [" · ", t("iqac.perTeacherYears", { years: perTeacher.fromYear === perTeacher.toYear ? String(perTeacher.fromYear) : `${perTeacher.fromYear}–${perTeacher.toYear}` })])].join("")} />
      <CardBody className="space-y-4">
        {editing ? (
          <EditBox t={t} name={editing.title} back={back}>
            <ResearchForm back={back} item={editing} today={today} {...who} />
          </EditBox>
        ) : canAdd ? (
          <ResearchForm back={back} today={today} {...who} />
        ) : null}
        {agreementsNotCounted ? <p className="text-sm text-fg-muted">{t(agreementsNotCounted === 1 ? "iqac.agreementsNotCountedOne" : "iqac.agreementsNotCounted", { n: agreementsNotCounted })}</p> : null}
        {register.notChecked ? <p className="text-sm text-fg-muted">{t("papers.notCheckedLine", { n: register.notChecked })}</p> : null}
        {register.retracted ? <p className="text-sm text-fg-muted">{t("papers.retractedLine", { n: register.retracted })}</p> : null}
        {register.citations?.length ? (
          <div className="text-sm text-fg-muted">
            {register.citations.map((c) => <p key={c.source}>{t("papers.citationTotal", { source: tt("papers.source." + c.source), count: c.count, papers: c.papers, h: c.hIndex })}</p>)}
            <p>{t("papers.citationTotalNote")}</p>
          </div>
        ) : null}
        {register.patentYears?.length ? (
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-fg">{t("papers.patentYearsTitle")}</h3>
            <p className="text-xs text-fg-muted">{t("papers.patentYearsHint")}</p>
            <TableScroll label={t("papers.patentYearsTitle")}>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    {[t("iqac.yearField"), t("papers.status.FILED"), t("papers.status.PUBLISHED"), t("papers.status.GRANTED")].map((h) => <th key={h} scope="col" className="py-1 pr-4 text-left font-medium text-fg-muted">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {register.patentYears.map((y) => (
                    <tr key={y.year} className="border-t border-border tabular-nums">
                      <th scope="row" className="py-1 pr-4 text-left font-medium">{y.year}</th>
                      <td className="py-1 pr-4">{y.filed}</td>
                      <td className="py-1 pr-4">{y.published}</td>
                      <td className="py-1 pr-4">{y.granted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </div>
        ) : null}
        {items.length === 0 ? (
          <EmptyState title={t("iqac.noResearch")} />
        ) : (
          <ul id="research-list" className="scroll-mt-24 divide-y divide-border text-sm">
            {items.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <Badge>{tt("iqac.researchKind." + (r.detailKind ?? r.kind))}</Badge> {r.title} · {r.year}
                  {r.indexing !== "NONE" ? ` · ${tt("iqac.indexing." + r.indexing)}` : ""}
                  {r.amountLakhs ? ` · ₹${r.amountLakhs} L` : ""}
                  {r.faculty?.length ? ` · ${r.faculty.map((f) => f.name).join(", ")}` : r.facultyName ? ` · ${r.facultyName}` : ""}
                  {r.endsOn ? ` · ${t(r.endsOn < today ? "iqac.agreementEnded" : "iqac.agreementUntil", { date: day(r.endsOn, locale) })}` : ""}
                  {r.activities === 0 ? ` · ${t("iqac.agreementIdle")}` : ""}
                  {r.fileId ? (
                    <>
                      {" · "}
                      <a className="text-accent-strong underline" href={`/api/files/${r.fileId}`} target="_blank" rel="noreferrer">
                        {t("iqac.view")}
                      </a>
                    </>
                  ) : null}
                  <ResearchParticulars t={t} r={r} locale={locale} />
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  {canAdd && canCheck ? (
                    <ActionForm action={checkResearchAction}>
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="itemId" value={r.id} />
                      <input type="hidden" name="seen" value={r.updatedAt} />
                      <input type="hidden" name="checked" value={r.checkedOn ? "0" : "1"} />
                      <Button type="submit" size="sm" variant="ghost" aria-label={`${t(r.checkedOn ? "papers.uncheck" : "papers.check")}: ${r.title}`}>
                        {t(r.checkedOn ? "papers.uncheck" : "papers.check")}
                      </Button>
                    </ActionForm>
                  ) : null}
                  {canAdd && r.canEdit ? <ChangeLink t={t} href={addressOf(path, { ...place, edit: r.id })} name={r.title} /> : null}
                  {canAdd && r.canRemove ? (
                    <ActionForm action={removeResearchAction}>
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="itemId" value={r.id} />
                      <ConfirmSubmit size="sm" variant="ghost" confirm={t("deskParity.researchRemoveConfirm", { title: r.title })}>
                        {t("iqac.removeResearch")}
                      </ConfirmSubmit>
                    </ActionForm>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        <ListPager t={t} paging={register.paging} href={(page) => `${addressOf(path, { ...place, page })}#research-list`} />
      </CardBody>
    </Card>
  );
}

/** The second line of an entry: where it was printed and by whom, a patent's step, its citations, and how it stands. */
function ResearchParticulars({ t, r, locale }: { t: Translate; r: ResearchRow; locale: string }) {
  const tt = keyed(t);
  const d = r.detail ?? {};
  const latest = [...new Map((d.citations ?? []).map((c) => [c.source, c])).values()];
  const said = [
    d.authors?.join(", "),
    d.journal,
    d.publisher,
    d.volume ? (d.issue ? `${d.volume}(${d.issue})` : d.volume) : null,
    d.pages,
    d.publishedOn ? day(d.publishedOn, locale) : null,
    d.issn ? `ISSN ${d.issn}` : null,
    d.isbn ? `ISBN ${d.isbn}` : null,
    d.affiliation,
    d.agency,
    d.level ? tt("papers.level." + d.level) : null,
    d.usedPaise === undefined ? null : `${t("papers.usedField")}: ${(d.usedPaise / 100).toLocaleString("en-IN")}`,
    d.patent?.status ? tt("papers.status." + d.patent.status) : null,
    d.patent?.grantNo ?? d.patent?.applicationNo,
    d.patent?.prototype ? t("papers.prototypeField") : null,
    ...latest.map((c) => t("papers.citedLine", { source: tt("papers.source." + c.source), n: c.count, date: day(c.on, locale) })),
  ].filter(Boolean);
  return (
    <span className="mt-0.5 block break-words text-xs text-fg-muted">
      {said.length ? <>{said.join(" · ")} · </> : null}
      {d.doi ? (
        <>
          <a className="text-accent-strong underline" href={`https://doi.org/${encodeURI(d.doi)}`} target="_blank" rel="noreferrer">{`DOI ${d.doi}`}</a>
          {" · "}
        </>
      ) : null}
      {r.retractedOn ? (
        <>
          <span className="font-medium text-danger">{t("papers.retractedOn", { date: day(r.retractedOn, locale) })}</span>
          {d.retractedReason ? ` (${d.retractedReason})` : ""}
          {" · "}
        </>
      ) : null}
      {r.checkedOn ? t("papers.checkedOn", { date: day(r.checkedOn, locale) }) : t("papers.notChecked")}
    </span>
  );
}

/** The activity register: the list by year, and one form, which takes a new activity or puts right the one `editing` names. */
export function ActivityRegister({ t, back, items, canEdit, staff, agreements = [], coursesNotCounted = 0, trainingsNotCounted = 0, years = [], year, place = {}, paging, editing, locale }: { t: Translate; back: string; items: RegisterActivity[]; canEdit: boolean; staff: { id: string; name: string }[]; agreements?: { id: string; title: string; year: number }[]; /** Courses NAAC does not count, as no run of 30 hours is on record. */ coursesNotCounted?: number; /** Faculty programmes said to have lasted fewer than five days. */ trainingsNotCounted?: number; years?: number[]; year?: number; place?: RegisterPlace; paging?: ListPaging; editing?: string; locale: Locale }) {
  const tt = keyed(t);
  const here = addressOf(back, place);
  /** An activity of the NSS or NCC unit holds its students' hours: it is corrected and removed on the unit's page. */
  const ofUnit = (a: RegisterActivity) => (a.kind === "NSS" || a.kind === "NCC") && typeof a.hours === "number";
  const mine = canEdit ? items.find((a) => a.id === editing && !ofUnit(a) && !a.closedBy) : undefined;
  return (
    <Card>
      <CardHeader title={t("iqac.activitiesTitle")} />
      <CardBody className="space-y-4">
        {editing && !mine ? <p role="status" className="text-sm text-fg">{closedWords(t, items.find((a) => a.id === editing)) ?? t("iqac.activityDetail.notHere")}</p> : null}
        {canEdit ? <ActivityForm t={t} back={here} a={mine} staff={staff} agreements={agreements} /> : null}
        {years.length > 1 ? (
          <form method="get" action={back} className="flex flex-wrap items-end gap-2">
            <SelectField name="year" label={t("iqac.activityDetail.yearField")} defaultValue={year === undefined ? "" : String(year)}>
              <option value="">{t("iqac.activityDetail.allYears")}</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {`${y}-${String((y + 1) % 100).padStart(2, "0")}`}
                </option>
              ))}
            </SelectField>
            <Button type="submit" variant="secondary">{t("iqac.activityDetail.show")}</Button>
          </form>
        ) : null}
        {coursesNotCounted ? <p className="text-sm text-fg-muted">{t(coursesNotCounted === 1 ? "iqac.coursesNotCountedOne" : "iqac.coursesNotCounted", { n: coursesNotCounted })}</p> : null}
        {trainingsNotCounted ? <p className="text-sm text-fg-muted">{t("iqac.activityDetail.trainingsNotCounted", { n: trainingsNotCounted })}</p> : null}
        {items.length === 0 ? (
          <EmptyState title={t("iqac.noActivities")} />
        ) : (
          <ul id="activity-list" className="scroll-mt-24 divide-y divide-border text-sm">
            {items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <Badge>{tt("iqac.activityKind." + a.kind)}</Badge> {a.title}
                  {a.mark ? ` · ${tt("iqac.mark." + a.mark)}` : ""}
                  {a.awareness ? ` · ${tt("casePapers.awareness." + a.awareness)}` : ""}
                  {a.kind === "VALUE_ADDED_COURSE" && a.hours ? ` · ${t(a.hours === 1 ? "iqac.courseHoursOne" : "iqac.courseHours", { n: a.hours })}` : ""}
                  {a.fileId ? (
                    <>
                      {" · "}
                      <a className="text-accent-strong underline" href={`/api/files/${a.fileId}`} target="_blank" rel="noreferrer">
                        {t("iqac.view")}
                      </a>
                    </>
                  ) : null}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-fg-muted">
                  {t("iqac.activityLine", { date: daysLine(t, a, locale), n: Math.max(a.participants, a.staffParticipants) })}
                  {canEdit && a.closedBy ? <span>{closedWords(t, a)}</span> : canEdit && ofUnit(a) ? <span>{t("iqac.activityDetail.onUnitPage", { unit: tt("iqac.activityKind." + a.kind) })}</span> : null}
                  {canEdit && !a.closedBy && !ofUnit(a) ? (
                    <>
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`${addressOf(back, { ...place, activity: a.id })}#activity-form`} aria-label={t("iqac.activityDetail.changeTitle", { title: a.title })}>
                          {t("iqac.activityDetail.change")}
                        </Link>
                      </Button>
                      <ActionForm action={removeActivityAction}>
                        <input type="hidden" name="back" value={here} />
                        <input type="hidden" name="activityId" value={a.id} />
                        <ConfirmSubmit size="sm" variant="ghost" confirm={t("iqac.removeActivityAsk", { title: a.title, date: day(a.at, locale) })}>
                          {t("iqac.removeResearch")}
                        </ConfirmSubmit>
                      </ActionForm>
                    </>
                  ) : null}
                </span>
                <ActivityMore t={t} a={a} locale={locale} />
              </li>
            ))}
          </ul>
        )}
        <ListPager t={t} paging={paging} href={(list) => `${addressOf(back, { ...place, list })}#activity-list`} />
      </CardBody>
    </Card>
  );
}
