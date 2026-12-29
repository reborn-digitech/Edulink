import Link from "next/link";
import { isoToDisplayDate } from "@/lib/dates";
import { FileTextIcon, NotebookIcon } from "@phosphor-icons/react/ssr";
import { INDUSTRY_GRADES, type InternshipRuleKind, type InternshipView } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SelectField, TextField } from "@/components/ui/field";
import { decideInternshipAction, evaluateInternshipAction } from "@/app/(app)/placement/actions";
import { InternshipCorrections, InternshipFacts, InternshipFollowUp, InternshipItemMarks } from "./internship-parts";
import { LINK, internshipKindKey, internshipStatusKey } from "./parts";
import { ActionForm } from "@/components/ui/action-form";
import { Pager } from "@/components/ui/pager";

/**
 * Internships for the people who supervise them (the placement module, 4 Oct
 * 2026): the cell and the HOD approve a proposal naming the faculty member who
 * supervises, or refuse it with a reason; the supervisor, the HOD or the cell
 * record the industry grade, the visit and the viva; the cell or the HOD
 * decide the credits last. Each shows its diary and its files. `paging` is the
 * library's page of the whole list, what waits for a decision first.
 * `kinds` is what this college's students may propose; where it is given with
 * the supervisors, the desk corrects, extends, hands over and cancels here.
 * `companies` is the cell's list, on the cell's own page alone. `follows`: the reader records visits and marks; the
 * office and the principal only read. On a desk's page, which may hold five hundred, the forms with the lists of
 * teachers and companies are drawn for `open` alone, the one the reader opened: for every row they were a hundred thousand options.
 */
export function InternshipStaffList({ internships, t, back, canDecide, supervisors, rule, ruleKinds, uncapped, paging, locale = "en", kinds, companies, follows = canDecide, open }: { internships: InternshipView[]; t: Translate; back: string; canDecide: boolean; supervisors: { membershipId: string; name: string }[]; rule: { creditsMin: number; creditsMax: number; hoursMin: number; hoursMax: number }; ruleKinds: readonly InternshipRuleKind[]; uncapped?: boolean; paging?: { page: number; pages: number; from: number; to: number; total: number }; locale?: string; kinds?: readonly string[]; companies?: { id: string; name: string }[]; follows?: boolean; open?: string }) {
  // The rule each programme follows (TA-469, TA-495): AICTE's where a programme's regulator is AICTE, the scheme's sentence where another regulator's is.
  const said = [ruleKinds.includes("AICTE") ? t("placement.aicteRule", { creditsMin: rule.creditsMin, creditsMax: rule.creditsMax, hoursMin: rule.hoursMin, hoursMax: rule.hoursMax }) : null, ruleKinds.includes("SCHEME") ? t("placement.internshipRuleGeneral") : null, uncapped ? t("placement.internshipNoCeiling") : null].filter((x): x is string => x !== null);
  return (
    <Card>
      <CardHeader icon={<NotebookIcon weight="duotone" className="size-5" />} title={t("placement.internshipsTitle", { count: paging ? paging.total : internships.length })} description={said.join(" ")} />
      <CardBody className="space-y-4">
        {internships.length === 0 ? <p className="text-sm text-fg-muted">{t("placement.noInternships")}</p> : null}
        {internships.map((i) => (
          <div key={i.id} id={`internship-${i.id}`} className="space-y-3 rounded-[var(--radius-md)] border border-border p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-medium">
                  {i.studentName} · {i.companyName}
                </div>
                <div className="text-xs text-fg-muted">
                  {t(internshipKindKey(i))} · {isoToDisplayDate(i.from)} – {isoToDisplayDate(i.to)} · {t("placement.hoursN", { hours: i.hours })} · {t("placement.windowN", { semester: i.windowSemester })}
                  {i.facultyName ? ` · ${t("placement.supervisedBy", { name: i.facultyName })}` : ""}
                </div>
              </div>
              <Badge tone={i.status === "CREDITED" ? "ok" : i.status === "REFUSED" ? "neutral" : "accent"}>{t(internshipStatusKey(i))}</Badge>
            </div>
            <div className="flex flex-wrap gap-4 text-xs">
              {i.reportFileId ? (
                <a className={LINK} href={`/api/files/${i.reportFileId}`} target="_blank" rel="noreferrer">
                  <FileTextIcon className="mr-1 inline size-4" aria-hidden />
                  {t("placement.report")}
                </a>
              ) : null}
              {i.needsDeclaration ? (i.declarationFileId ? <a className={LINK} href={`/api/files/${i.declarationFileId}`} target="_blank" rel="noreferrer">{t("placement.declaration")}</a> : <span className="text-warn">{t("placement.declarationMissing")}</span>) : null}
              {i.industryGrade ? <span>{t("placement.gradeIs", { grade: i.industryGrade })}</span> : null}
              {i.vivaMarks !== null && !i.itemMarks?.length ? <span>{t("placement.vivaIs", { marks: i.vivaMarks })}</span> : null}
              {i.credits !== null ? <span>{t("placement.creditsIs", { credits: i.credits })}</span> : null}
            </div>
            <InternshipFacts i={i} t={t} locale={locale} />
            {i.companyId && companies ? <p className="text-xs text-fg-muted">{t("placement.internListedAs", { name: companies.find((c) => c.id === i.companyId)?.name ?? "—" })}</p> : null}
            {i.diary.length ? (
              <details>
                <summary className="cursor-pointer text-xs text-fg-muted">{t("placement.diaryN", { count: i.diary.length })}</summary>
                <ul className="mt-2 space-y-1 text-xs">
                  {i.diary.map((d, n) => (
                    <li key={n}>
                      <span className="font-medium">{isoToDisplayDate(d.on)}</span> · {t("placement.hoursN", { hours: d.hours })} · {d.text}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {i.status === "PROPOSED" && canDecide ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <ActionForm action={decideInternshipAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="back" value={back} />
                  <input type="hidden" name="internshipId" value={i.id} />
                  <input type="hidden" name="approve" value="1" />
                  <SelectField label={t("placement.fieldSupervisor")} name="facultyMembershipId" required>
                    {supervisors.map((s) => (
                      <option key={s.membershipId} value={s.membershipId}>
                        {s.name}
                      </option>
                    ))}
                  </SelectField>
                  <Button type="submit" size="sm">
                    {t("placement.approve")}
                  </Button>
                </ActionForm>
                <ActionForm action={decideInternshipAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="back" value={back} />
                  <input type="hidden" name="internshipId" value={i.id} />
                  <input type="hidden" name="approve" value="0" />
                  <TextField label={t("placement.fieldReason")} name="reason" required maxLength={500} />
                  <Button type="submit" size="sm" variant="secondary">
                    {t("placement.refuse")}
                  </Button>
                </ActionForm>
              </div>
            ) : null}
            {follows && ["SUBMITTED", "EVALUATED"].includes(i.status) ? (
              <ActionForm action={evaluateInternshipAction} className="grid gap-3 sm:grid-cols-4 sm:items-end">
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="internshipId" value={i.id} />
                <input type="hidden" name="was" value={JSON.stringify({ industryGrade: i.industryGrade, vivaMarks: i.vivaMarks })} />
                <SelectField label={t("placement.fieldGrade")} name="industryGrade" defaultValue={i.industryGrade ?? ""}>
                  <option value="">—</option>
                  {INDUSTRY_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </SelectField>
                {i.itemMarks?.length ? <p className="text-sm">{t("placement.markIs", { marks: i.vivaMarks ?? "—" })}</p> : <TextField label={t("placement.fieldViva")} name="vivaMarks" type="number" min="0" max="100" defaultValue={i.vivaMarks ?? ""} />}
                {canDecide ? <TextField label={t("placement.fieldCredits")} name="credits" type="number" min="1" max={i.uncapped ? undefined : i.creditsMax} /> : <span />}
                <Button type="submit" size="sm" variant="secondary" className="sm:justify-self-start">
                  {t("placement.saveEvaluation")}
                </Button>
              </ActionForm>
            ) : null}
            {canDecide && kinds && i.status !== "REFUSED" && open !== i.id ? (
              <Link prefetch={false} className={`${LINK} text-sm`} href={`${back}?${paging && paging.page > 1 ? `page=${paging.page}&` : ""}open=${i.id}#internship-${i.id}`} aria-label={t("placement.internOpenOf", { name: i.studentName, company: i.companyName })}>
                {t("placement.internOpen")}
              </Link>
            ) : null}
            {follows && (!kinds || open === i.id) && ["APPROVED", "SUBMITTED", "EVALUATED"].includes(i.status) ? <InternshipFollowUp i={i} t={t} back={back} /> : null}
            {follows && (!kinds || open === i.id) && ["SUBMITTED", "EVALUATED"].includes(i.status) ? <InternshipItemMarks i={i} t={t} back={back} /> : null}
            {canDecide && kinds && supervisors.length && (open === i.id || i.cancelledOn) ? <InternshipCorrections i={i} t={t} back={back} supervisors={supervisors} kinds={kinds} companies={companies} /> : null}
          </div>
        ))}
        {paging ? (
          <Pager
            page={paging.page}
            pages={paging.pages}
            from={paging.from}
            to={paging.to}
            total={paging.total}
            hrefFor={(page) => (page === 1 ? back : `${back}?page=${page}`)}
            labels={{
              previous: t("bankDesk.previousPage"),
              next: t("bankDesk.nextPage"),
              range: t("bankDesk.rangeOf", { from: paging.from, to: paging.to, total: paging.total }),
              pageOf: t("bankDesk.pageOf", { page: paging.page, pages: paging.pages }),
            }}
          />
        ) : null}
      </CardBody>
    </Card>
  );
}
