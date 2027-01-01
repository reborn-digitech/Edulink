import type { Metadata } from "next";
import Link from "next/link";
import { FilePdfIcon, FileTextIcon } from "@phosphor-icons/react/ssr";
import { FEE_CUT_AFTER_MISSED, FEE_PROPOSAL_ADMISSIONS, isCollegeKind, type FeeProposalView } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf } from "@/lib/modules";
import { feeProposal, sessionName } from "@/lib/fee-proposal";
import { getLocale, getT } from "@/lib/i18n/server";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { EmptyState } from "@/components/ui/states";
import { Hidden, NotCollege, QUOTA_KEY, Table, day, money } from "@/components/college-office/parts";
import { ActionForm } from "@/components/ui/action-form";
import { feeProposalAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.navProposal") };
}

/** An amount as the box takes it back: whole rupees, or with its paise. */
const typedAs = (paise: number | null) => (paise === null ? "" : paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));
const lineName = (t: Translate, l: FeeProposalView["lines"][number]) => t(`collegeOffice.${l.side === "APART" ? "proposalLine" : "yearHead"}_${l.code}` as TranslationKey);
const kindName = (t: Translate, kind: string) => (kind === "NOT_RECORDED" ? t("collegeOffice.proposalKindNone") : t(QUOTA_KEY(kind)));
const SIDES = ["INCOME", "SPENDING", "APART"] as const;
const SPARE_ROWS = 2;

/**
 * THE YEARLY FEE PROPOSAL (MONEY-11): one session's proposal to the State's fee authority, prepared by the accounts office
 * and followed to its order. The dates, the cost sheet and the student numbers are Maharashtra's; a college whose State
 * or courses are others notes what it sent and what was ordered. The office and the principal read it.
 */
export default async function FeeProposalPage({ searchParams }: { searchParams: Promise<{ year?: string; students?: string }> }) {
  const ctx = await requireRole("ACCOUNTS", "ADMIN", "PRINCIPAL");
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  const sp = await searchParams;
  const first = await feeProposal(ctx);
  const asked = Number(sp.year);
  const p = asked !== first.year && first.years.some((y) => y.year === asked) ? await feeProposal(ctx, asked) : first;
  const session = sessionName(p.year);
  const studentYears = Array.from({ length: 6 }, (_, i) => p.year - 6 + i);
  const studentsYear = studentYears.includes(Number(sp.students)) ? Number(sp.students) : p.year - 1;
  const back = `/accounts/fee-proposal?year=${p.year}&students=${studentsYear}`;
  const started = p.stage !== "NOT_STARTED";
  const sent = p.sentOn !== null;
  const canWrite = p.canWrite && started;
  /** A card's sentence for who types in it, or for who only reads it: the principal, the college office, and the desk where a part is closed after sending. */
  const intro = (writes: boolean, write: TranslationKey, read: TranslationKey, vars?: Record<string, string>) => t(writes ? write : read, vars);
  const said = (key: string | null) => (key ? day(key, locale) : "—");
  const studyYear = (n: number | null) => (n === null ? t("collegeOffice.proposalEveryYear") : String(n));
  const fields = (part: string, version?: string) => <Hidden fields={{ back, part, year: String(p.year), version }} />;
  const accountsName = t("collegeOffice.yearSheetColumn", { from: p.accountYear, to: p.accountYear + 1 });
  const paper = (fileId: string | null, label: string) => (fileId ? <a className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/api/files/${fileId}`} target="_blank" rel="noreferrer">{label}</a> : null);
  const empty = !sent && !p.applicationNumber && p.courses.length === 0 && p.lines.every((l) => l.paise === null) && p.students.every((s) => s.students === null);
  const missedNames = p.missed.map(sessionName).join(", ");
  const longest = Math.max(1, ...p.programmes.map((x) => x.years));

  // The rows of the amounts: those there, then each open course that has none, then a few to pick freely.
  const rows = [
    ...p.courses.map((c) => ({ ...c, standing: true })),
    ...(sent ? [] : p.programmes.filter((x) => x.open && !p.courses.some((c) => c.programmeId === x.id)).map((x) => ({ programmeId: x.id, programmeName: x.name, yearOfStudy: 1 as number | null, askedPaise: null, interimPaise: null, finalPaise: null, standing: false }))),
    ...Array.from({ length: SPARE_ROWS }, () => ({ programmeId: "", programmeName: "", yearOfStudy: 1 as number | null, askedPaise: null, interimPaise: null, finalPaise: null, standing: false })),
  ];
  const cell = (programmeId: string, admissionKind: string, year = studentsYear) => p.students.find((s) => s.year === year && s.programmeId === programmeId && s.admissionKind === admissionKind);
  const studentProgrammes = p.programmes.filter((x) => x.open || p.students.some((s) => s.year === studentsYear && s.programmeId === x.id));

  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.navProposal")} description={t("collegeOffice.proposalIntro")} />
      <div className="flex flex-wrap items-end gap-3">
        <form className="flex flex-wrap items-end gap-3">
          <SelectField name="year" label={t("collegeOffice.proposalPick")} defaultValue={String(p.year)}>
            {p.years.map((y) => (
              <option key={y.year} value={y.year}>{`${sessionName(y.year)} · ${t(`collegeOffice.proposalStage_${y.stage}`)}`}</option>
            ))}
          </SelectField>
          <Button type="submit" variant="secondary">{t("collegeOffice.filter")}</Button>
        </form>
        {started ? (
          <Button asChild variant="secondary">
            <a href={`/accounts/export/fee-proposal?year=${p.year}`} download><FilePdfIcon weight="duotone" className="size-5" />{t("collegeOffice.proposalPaper")}</a>
          </Button>
        ) : null}
      </div>

      <Card>
        <CardHeader icon={<FileTextIcon weight="duotone" className="size-5" />} title={t("collegeOffice.proposalFor", { session })} description={p.bound ? intro(p.canWrite, "collegeOffice.proposalRule", "collegeOffice.proposalRuleRead", { session, accounts: accountsName }) : p.state ? intro(p.canWrite, "collegeOffice.proposalOnlyFollowed", "collegeOffice.proposalOnlyFollowedRead") : t("collegeOffice.proposalNoState")} />
        <CardBody className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label={t("collegeOffice.proposalStage")} value={t(`collegeOffice.proposalStage_${p.stage}`)} />
            {p.dates ? <StatTile label={t("collegeOffice.proposalDue")} value={said(p.dates.dueOn)} hint={t("collegeOffice.proposalDueLate", { date: said(p.dates.lateOn) })} /> : null}
            {p.dates?.decisionBy && p.stage === "SENT" ? <StatTile label={t("collegeOffice.proposalDecision")} value={said(p.dates.decisionBy)} hint={t("collegeOffice.proposalDecisionHint")} /> : null}
            {p.dates?.reviewBy ? <StatTile label={t("collegeOffice.proposalReviewBy")} value={said(p.dates.reviewBy)} hint={t("collegeOffice.proposalReviewHint")} /> : null}
          </div>
          {p.dates && p.stage === "SENT" && p.sentOn! > p.dates.lateOn ? <p className="text-sm text-warn" data-testid="proposal-too-late">{intro(canWrite, "collegeOffice.proposalSentTooLate", "collegeOffice.proposalSentTooLateRead", { date: said(p.dates.lateOn) })}</p> : null}
          {p.missed.length > 0 ? (
            <div className="space-y-2 text-sm text-danger" data-testid="proposal-missed">
              <p>{t(p.missed.length === 1 ? "collegeOffice.proposalMissedOne" : "collegeOffice.proposalMissedMany", { sessions: missedNames })}</p>
              {p.missed.length === FEE_CUT_AFTER_MISSED - 1 && p.stage !== "MISSED" ? <p>{t("collegeOffice.proposalMissedNext", { session })}</p> : null}
              {p.missed.some((y) => y <= 2026) ? <p className="text-fg-muted">{t("collegeOffice.proposalMissedSince")}</p> : null}
            </div>
          ) : null}
          {p.missed.length >= FEE_CUT_AFTER_MISSED ? (
            p.cut.length > 0 ? (
              <Table head={[t("collegeOffice.colProgramme"), t("collegeOffice.colYear"), t("collegeOffice.proposalLastApproved"), t("collegeOffice.proposalAfterCut")]} testId="proposal-cut">
                {p.cut.map((c, i) => (
                  <tr key={i}>
                    <td className="py-2 pr-3">{c.programmeName}</td>
                    <td className="py-2 pr-3">{studyYear(c.yearOfStudy)}</td>
                    <td className="py-2 pr-3 tabular-nums">{`${money(c.approvedPaise, locale)} (${sessionName(c.session)})`}</td>
                    <td className="py-2 pr-3 tabular-nums">{money(c.afterPaise, locale)}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="text-sm text-fg-muted">{t("collegeOffice.proposalCutUnknown")}</p>
            )
          ) : null}
          {!started && p.canWrite && p.state ? (
            <ActionForm action={feeProposalAction} className="space-y-2">
              {fields("START")}
              <p className="text-sm text-fg-muted">{t("collegeOffice.proposalStartHint")}</p>
              <Button type="submit">{t("collegeOffice.proposalStart", { session })}</Button>
            </ActionForm>
          ) : null}
          {canWrite && empty ? (
            <ActionForm action={feeProposalAction} className="space-y-2">
              {fields("REMOVE")}
              <p className="text-sm text-fg-muted">{t("collegeOffice.proposalRemoveHint")}</p>
              <Button type="submit" variant="secondary">{t("collegeOffice.proposalRemove", { session })}</Button>
            </ActionForm>
          ) : null}
          {!p.canWrite && ctx.role === "ADMIN" ? <p className="text-sm text-fg-muted">{t("collegeOffice.refuseProposalDesk")}</p> : null}
        </CardBody>
      </Card>

      {!started ? null : (
        <>
          <Card>
            <CardHeader title={t("collegeOffice.proposalCourses")} description={t(p.bound && canWrite ? "collegeOffice.proposalCoursesIntro" : "collegeOffice.proposalCoursesPlain")} />
            <CardBody>
              {canWrite ? (
                <ActionForm key={`courses-${p.year}`} action={feeProposalAction} className="space-y-4">
                  {fields("COURSES", p.versions.courses)}
                  <Hidden fields={{ rows: String(rows.length) }} />
                  {sent ? <p className="text-sm text-fg-muted">{t("collegeOffice.proposalAskedClosed")}</p> : null}
                  {rows.map((c, i) => (
                    <div key={`${c.programmeId}-${c.yearOfStudy}-${i}`} className="grid gap-3 border-b border-border pb-3 sm:grid-cols-2 lg:grid-cols-5">
                      {c.standing && sent ? (
                        <>
                          <Hidden fields={{ [`course_${i}`]: c.programmeId, [`study_${i}`]: c.yearOfStudy === null ? "" : String(c.yearOfStudy), [`asked_${i}`]: typedAs(c.askedPaise) }} />
                          <p className="text-sm"><span className="block text-fg-muted">{t("collegeOffice.colProgramme")}</span>{c.programmeName}</p>
                          <p className="text-sm"><span className="block text-fg-muted">{t("collegeOffice.colYear")}</span>{studyYear(c.yearOfStudy)}</p>
                          <p className="text-sm"><span className="block text-fg-muted">{t("collegeOffice.proposalAsked")}</span>{c.askedPaise === null ? t("collegeOffice.yearNotTyped") : money(c.askedPaise, locale)}</p>
                        </>
                      ) : (
                        <>
                          <SelectField className={sent ? "lg:col-span-2" : "sm:col-span-2 lg:col-span-3"} name={`course_${i}`} label={t("collegeOffice.colProgramme")} defaultValue={c.programmeId}>
                            <option value="">{t("collegeOffice.proposalPickCourse")}</option>
                            {p.programmes.filter((x) => x.open || x.id === c.programmeId).map((x) => (
                              <option key={x.id} value={x.id}>{x.name}</option>
                            ))}
                          </SelectField>
                          <SelectField name={`study_${i}`} label={t("collegeOffice.colYear")} defaultValue={c.yearOfStudy === null ? "" : String(c.yearOfStudy)}>
                            {Array.from({ length: longest }, (_, n) => (
                              <option key={n + 1} value={n + 1}>{n + 1}</option>
                            ))}
                            <option value="">{t("collegeOffice.proposalEveryYear")}</option>
                          </SelectField>
                          {sent ? null : <TextField name={`asked_${i}`} inputMode="decimal" label={`${t("collegeOffice.proposalAsked")} (₹)`} defaultValue={typedAs(c.askedPaise)} />}
                        </>
                      )}
                      {sent ? (
                        <>
                          <TextField name={`interim_${i}`} inputMode="decimal" label={`${t("collegeOffice.proposalInterim")} (₹)`} defaultValue={typedAs(c.interimPaise)} />
                          <TextField name={`final_${i}`} inputMode="decimal" label={`${t("collegeOffice.proposalFinal")} (₹)`} defaultValue={typedAs(c.finalPaise)} />
                        </>
                      ) : null}
                    </div>
                  ))}
                  <Button type="submit">{t("collegeOffice.proposalCoursesSave")}</Button>
                </ActionForm>
              ) : p.courses.length === 0 ? (
                <EmptyState title={t("collegeOffice.proposalNoCourses")} description={t("collegeOffice.proposalDeskTypes")} />
              ) : (
                <Table head={[t("collegeOffice.colProgramme"), t("collegeOffice.colYear"), t("collegeOffice.proposalAsked"), t("collegeOffice.proposalInterim"), t("collegeOffice.proposalFinal")]} testId="proposal-courses">
                  {p.courses.map((c) => (
                    <tr key={`${c.programmeId}-${c.yearOfStudy}`}>
                      <td className="py-2 pr-3">{c.programmeName}</td>
                      <td className="py-2 pr-3">{studyYear(c.yearOfStudy)}</td>
                      {[c.askedPaise, c.interimPaise, c.finalPaise].map((x, i) => (
                        <td key={i} className="py-2 pr-3 tabular-nums">{x === null ? t("collegeOffice.yearNotTyped") : money(x, locale)}</td>
                      ))}
                    </tr>
                  ))}
                </Table>
              )}
            </CardBody>
          </Card>

          {p.bound ? (
            <Card>
              <CardHeader title={t("collegeOffice.proposalCosts")} description={intro(canWrite && !sent, "collegeOffice.proposalCostsIntro", "collegeOffice.proposalCostsRead", { accounts: accountsName })} />
              <CardBody className="space-y-4">
                {p.lines.every((l) => l.accountPaise === null) || !p.accountAuditedOn ? (
                  <p className="text-sm text-warn">
                    {t(p.accountAuditedOn ? "collegeOffice.proposalNoAccounts" : "collegeOffice.proposalNotAudited", { accounts: accountsName })}{" "}
                    <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/accounts/year?year=${p.accountYear}`}>{t("collegeOffice.navYear")}</Link>
                  </p>
                ) : null}
                {canWrite && !sent ? (
                  <ActionForm key={`lines-${p.year}`} action={feeProposalAction} className="space-y-6">
                    {fields("LINES", p.versions.lines)}
                    {SIDES.map((side) => (
                      <fieldset key={side} className="space-y-3">
                        <legend className="text-sm font-semibold text-fg">{t(`collegeOffice.proposalSide_${side}`)}</legend>
                        {side === "APART" ? <p className="text-sm text-fg-muted">{t("collegeOffice.proposalApartHint")}</p> : null}
                        <div className="grid gap-3 sm:grid-cols-2">
                          {p.lines.filter((l) => l.side === side).map((l) => (
                            <TextField key={l.code} name={`line_${l.code}`} inputMode="decimal" label={`${lineName(t, l)} (₹)`} hint={l.accountPaise === null ? undefined : t("collegeOffice.proposalInAccounts", { amount: money(l.accountPaise, locale) })} defaultValue={typedAs(l.paise)} />
                          ))}
                        </div>
                      </fieldset>
                    ))}
                    <CheckboxField name="take" value="1" label={t("collegeOffice.proposalTakeAccounts")} description={t("collegeOffice.proposalTakeAccountsHint")} />
                    <Button type="submit">{t("collegeOffice.proposalCostsSave")}</Button>
                  </ActionForm>
                ) : (
                  <Table head={[t("collegeOffice.sheetHead"), t("collegeOffice.proposalAmount"), t("collegeOffice.proposalColAccounts")]} testId="proposal-lines">
                    {p.lines.map((l) => (
                      <tr key={l.code}>
                        <td className="py-2 pr-3">{lineName(t, l)}</td>
                        <td className="py-2 pr-3 tabular-nums">{l.paise === null ? t("collegeOffice.yearNotTyped") : money(l.paise, locale)}</td>
                        <td className="py-2 pr-3 tabular-nums text-fg-muted">{l.accountPaise === null ? "—" : money(l.accountPaise, locale)}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </CardBody>
            </Card>
          ) : null}

          {p.bound ? (
            <Card id="students">
              <CardHeader title={t("collegeOffice.proposalStudents")} description={intro(canWrite && !sent, "collegeOffice.proposalStudentsIntro", "collegeOffice.proposalStudentsRead", { from: sessionName(p.year - 6), to: sessionName(p.year - 1) })} />
              <CardBody className="space-y-4">
                <nav className="flex flex-wrap gap-2" aria-label={t("collegeOffice.proposalStudents")}>
                  {studentYears.map((y) => (
                    <Button key={y} asChild size="sm" variant={y === studentsYear ? "primary" : "secondary"}>
                      <Link href={`/accounts/fee-proposal?year=${p.year}&students=${y}#students`} aria-current={y === studentsYear ? "page" : undefined}>{sessionName(y)}</Link>
                    </Button>
                  ))}
                </nav>
                {studentProgrammes.length === 0 ? (
                  <p className="text-sm text-fg-muted">{t("collegeOffice.proposalNoProgrammes")}</p>
                ) : canWrite && !sent ? (
                  <ActionForm key={`students-${p.year}-${studentsYear}`} action={feeProposalAction} className="space-y-6">
                    {fields("STUDENTS", p.versions.students)}
                    <Hidden fields={{ studentsYear: String(studentsYear), programmes: studentProgrammes.map((x) => x.id).join(",") }} />
                    {studentProgrammes.map((x) => (
                      <fieldset key={x.id} className="space-y-3">
                        <legend className="text-sm font-semibold text-fg">{`${x.name}, ${sessionName(studentsYear)}`}</legend>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {FEE_PROPOSAL_ADMISSIONS.map((k) => {
                            const c = cell(x.id, k);
                            return <TextField key={k} name={`n_${x.id}_${k}`} inputMode="numeric" label={kindName(t, k)} hint={c?.recorded ? t("collegeOffice.proposalRecorded", { n: c.recorded }) : undefined} defaultValue={c?.students ?? ""} />;
                          })}
                        </div>
                      </fieldset>
                    ))}
                    <CheckboxField name="take" value="1" label={t("collegeOffice.proposalTakeRecords")} description={t("collegeOffice.proposalTakeRecordsHint")} />
                    <Button type="submit">{t("collegeOffice.proposalStudentsSave", { session: sessionName(studentsYear) })}</Button>
                  </ActionForm>
                ) : (
                  <Table head={[t("collegeOffice.colProgramme"), ...FEE_PROPOSAL_ADMISSIONS.map((k) => kindName(t, k))]} testId="proposal-students">
                    {studentProgrammes.map((x) => (
                      <tr key={x.id}>
                        <td className="py-2 pr-3">{x.name}</td>
                        {FEE_PROPOSAL_ADMISSIONS.map((k) => (
                          <td key={k} className="py-2 pr-3 tabular-nums">{cell(x.id, k)?.students ?? "—"}</td>
                        ))}
                      </tr>
                    ))}
                  </Table>
                )}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title={t("collegeOffice.proposalSending")} description={intro(canWrite, "collegeOffice.proposalSendingIntro", "collegeOffice.proposalSendingRead")} />
            <CardBody>
              {canWrite ? (
                <ActionForm key={`sent-${p.year}`} action={feeProposalAction} className="space-y-3">
                  {fields("SENT", p.versions.sent)}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <DateField name="sentOn" label={t("collegeOffice.proposalSentOn")} hint={sent ? t("collegeOffice.proposalSentHint") : undefined} defaultValue={p.sentOn ?? ""} />
                    <TextField name="applicationNumber" maxLength={80} label={t("collegeOffice.proposalNumber")} defaultValue={p.applicationNumber ?? ""} />
                  </div>
                  {p.dates ? <TextAreaField name="lateCause" maxLength={600} rows={2} label={t("collegeOffice.proposalCause")} hint={t("collegeOffice.proposalCauseHint", { date: said(p.dates.dueOn) })} defaultValue={p.lateCause ?? ""} /> : null}
                  <Button type="submit">{t("collegeOffice.proposalSentSave")}</Button>
                </ActionForm>
              ) : (
                <dl className="grid gap-2 text-sm sm:grid-cols-3">
                  <div><dt className="text-fg-muted">{t("collegeOffice.proposalSentOn")}</dt><dd>{said(p.sentOn)}</dd></div>
                  <div><dt className="text-fg-muted">{t("collegeOffice.proposalNumber")}</dt><dd>{p.applicationNumber ?? "—"}</dd></div>
                  {p.lateCause ? <div><dt className="text-fg-muted">{t("collegeOffice.proposalCause")}</dt><dd>{p.lateCause}</dd></div> : null}
                </dl>
              )}
            </CardBody>
          </Card>

          {sent ? (
            <Card>
              <CardHeader title={t("collegeOffice.proposalOrders")} description={intro(canWrite, "collegeOffice.proposalOrdersIntro", "collegeOffice.proposalOrdersRead")} />
              <CardBody className="space-y-6">
                {canWrite ? (
                  <ActionForm key={`orders-${p.year}`} action={feeProposalAction} className="space-y-3">
                    {fields("ORDERS", p.versions.orders)}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <DateField name="interimOrderOn" label={t("collegeOffice.proposalInterimOn")} defaultValue={p.interimOrderOn ?? ""} />
                      <div>
                        <FileField name="interimFileId" accept="application/pdf,image/*" label={t("collegeOffice.proposalInterimPaper")} />
                        {p.interimFileId ? <CheckboxField name="no_interimFileId" value="1" label={t("collegeOffice.yearPaperOff")} /> : null}
                      </div>
                      <DateField name="finalOrderOn" label={t("collegeOffice.proposalFinalOn")} defaultValue={p.finalOrderOn ?? ""} />
                      <div>
                        <FileField name="orderFileId" accept="application/pdf,image/*" label={t("collegeOffice.proposalFinalPaper")} />
                        {p.orderFileId ? <CheckboxField name="no_orderFileId" value="1" label={t("collegeOffice.yearPaperOff")} /> : null}
                      </div>
                      <DateField name="reviewAskedOn" label={t("collegeOffice.proposalReviewOn")} hint={p.dates?.reviewBy ? t("collegeOffice.proposalReviewLast", { date: said(p.dates.reviewBy) }) : undefined} defaultValue={p.reviewAskedOn ?? ""} />
                    </div>
                    <Button type="submit">{t("collegeOffice.proposalOrdersSave")}</Button>
                  </ActionForm>
                ) : (
                  <dl className="grid gap-2 text-sm sm:grid-cols-3">
                    <div><dt className="text-fg-muted">{t("collegeOffice.proposalInterimOn")}</dt><dd>{said(p.interimOrderOn)}</dd></div>
                    <div><dt className="text-fg-muted">{t("collegeOffice.proposalFinalOn")}</dt><dd>{said(p.finalOrderOn)}</dd></div>
                    <div><dt className="text-fg-muted">{t("collegeOffice.proposalReviewOn")}</dt><dd>{said(p.reviewAskedOn)}</dd></div>
                  </dl>
                )}
                {p.dates?.reviewBy && p.reviewAskedOn && p.reviewAskedOn > p.dates.reviewBy ? <p className="text-sm text-warn">{t("collegeOffice.proposalReviewLate")}</p> : null}
                <div className="flex flex-wrap gap-4">
                  {paper(p.interimFileId, t("collegeOffice.proposalInterimOpen"))}
                  {paper(p.orderFileId, t("collegeOffice.proposalFinalOpen"))}
                </div>
                {p.finalOrderOn ? (
                  <div className="space-y-3 border-t border-border pt-4">
                    <h3 className="text-sm font-semibold text-fg">{t("collegeOffice.proposalFill")}</h3>
                    <p className="text-sm text-fg-muted">{intro(canWrite, "collegeOffice.proposalFillIntro", "collegeOffice.proposalFillRead", { session })}</p>
                    {p.fill.length === 0 ? (
                      <p className="text-sm">
                        {p.courses.some((c) => c.finalPaise !== null) ? intro(canWrite, "collegeOffice.refuseProposalNoStructure", "collegeOffice.proposalNoStructureRead", { session }) : intro(canWrite, "collegeOffice.proposalFillNoAmount", "collegeOffice.proposalFillNoAmountRead")}{" "}
                        <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href="/accounts/structures">{t("collegeOffice.navStructures")}</Link>
                      </p>
                    ) : (
                      <>
                        <Table head={[t("collegeOffice.proposalStructure"), t("collegeOffice.colYear"), t("collegeOffice.proposalCharged"), t("collegeOffice.proposalNow"), t("collegeOffice.proposalWill")]} testId="proposal-fill">
                          {p.fill.map((s) => (
                            <tr key={s.structureId}>
                              <td className="py-2 pr-3">{s.name}<span className="block text-xs text-fg-muted">{s.programmeName}</span></td>
                              <td className="py-2 pr-3">{s.yearOfStudy ?? "—"}</td>
                              <td className="py-2 pr-3 tabular-nums">{money(s.chargedPaise, locale)}</td>
                              <td className="py-2 pr-3 tabular-nums">{s.nowPaise === null ? t("collegeOffice.yearNotTyped") : money(s.nowPaise, locale)}</td>
                              <td className="py-2 pr-3 tabular-nums">{money(s.willPaise, locale)}{s.chargedPaise > s.willPaise ? <span className="block text-xs text-danger">{t("collegeOffice.proposalAbove", { amount: money(s.chargedPaise - s.willPaise, locale) })}</span> : null}</td>
                            </tr>
                          ))}
                        </Table>
                        {canWrite ? (
                          <ActionForm key={`fill-${p.year}`} action={feeProposalAction} className="space-y-3">
                            {fields("FILL", p.versions.courses)}
                            <Hidden fields={{ ordersVersion: p.versions.orders }} />
                            <TextField name="approvalRef" required minLength={3} maxLength={120} label={t("collegeOffice.proposalOrderNumber")} hint={t("collegeOffice.proposalOrderNumberHint")} />
                            <Button type="submit">{t("collegeOffice.proposalFillButton")}</Button>
                          </ActionForm>
                        ) : null}
                      </>
                    )}
                  </div>
                ) : null}
              </CardBody>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
