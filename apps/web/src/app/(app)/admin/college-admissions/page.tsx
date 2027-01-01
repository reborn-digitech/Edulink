import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ClipboardTextIcon, DownloadSimpleIcon } from "@phosphor-icons/react/ssr";
import { ADMISSION_ROUND_KINDS, type CAP_SHEET_COLUMNS, councilRefundRule, isCollegeKind } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { lettersBesideRound, listApplications, listRounds, refundsRecorded, repeatedAdmissionNumbers, vacancyReport } from "@/lib/college-admissions";
import { categoriesOffered, categoryWords, isSeatKind, recordedCategory, seatWords, shareWords } from "@/lib/category-seat";
import { getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { APP_STATUS_KEY, CATEGORY_KEY, Flash, Hidden, NotCollege, QUOTA_KEY, ROUND_KIND_KEY, Table } from "@/components/college-office/parts";
import { CategorySeatFields, SeatPlanFields, StateFirst } from "@/components/college-office/seat-fields";
import { LetterSeatLines } from "@/components/college-office/letter-seats";
import { BY_COUNCIL, RefundDayFields, RefundRuleLines, RefundRuleOptions, refundDaysMissing, refundSuggestionWords } from "@/components/college-office/refund-rule";
import { RoundProgrammeRefundFields } from "@/components/college-office/round-refund-fields";
import { createApplicationAction, importAllotmentsAction, saveRoundAction, saveRoundDatesAction, saveRoundRefundAction } from "../../accounts/actions";
import { ActionForm } from "@/components/ui/action-form";
import { formatDateKey } from "@/lib/dates";
import type { TranslationKey } from "@/lib/i18n/dictionary";

/** A round's opening or closing day as the office typed it (stored at 00:00 or 23:59:59 UTC of that day, TA-572), never an hour. */
const dayOf = (iso: string) => formatDateKey(iso.slice(0, 10), { day: "2-digit", month: "2-digit", year: "numeric" });

/** The allotment list's columns as the CET Cell's sheet heads them, in the reader's words. */
const SHEET_COLUMN_KEY = {
  srNo: "collegeOffice.registerSerial",
  applicationId: "collegeOffice.colCetId",
  name: "collegeOffice.registerName",
  gender: "collegeOffice.registerGender",
  category: "collegeOffice.colCategory",
  seatType: "collegeOffice.importColSeatType",
  choiceCode: "collegeOffice.importColChoiceCode",
  meritNo: "collegeOffice.colMerit",
} as const satisfies Record<(typeof CAP_SHEET_COLUMNS)[number], TranslationKey>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.admissionsTitle") };
}

/**
 * COLLEGE ADMISSIONS (module ADMISSIONS; 4 Oct 2026): the rounds of an
 * intake with their seats by kind and their refund rule, the CET Cell's allotment list pasted into a
 * round, the vacancy report after it, the applications made from the list
 * (or, in a merit round, typed in), and the admission register as the
 * university inspects it. The school's own admissions pages are untouched.
 */
export default async function CollegeAdmissionsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; round?: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL", "ACCOUNTS");
  // The accounts desk reads one application and the refunds, never the list (its doors, A3-inventory-3): its way in is the refunds page.
  if (ctx.role === "ACCOUNTS") redirect("/admin/college-admissions/refunds");
  const [t, kind] = await Promise.all([getT(), institutionKindOf(ctx.schoolId)]);
  const sp = await searchParams;
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  if (!(await isModuleOn(ctx.schoolId, "ADMISSIONS"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("collegeOffice.admissionsTitle")} />
        <ModuleOff module="ADMISSIONS" t={t} college />
      </div>
    );
  }
  const [{ rounds }, everyProgramme] = await Promise.all([listRounds(ctx), db.programme.findMany({ where: { schoolId: ctx.schoolId }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, regulator: true, archivedAt: true } })]);
  // A closed programme keeps its name on the applications it had; only the open ones are offered.
  const programmes = everyProgramme.filter((p) => !p.archivedAt);
  const round = rounds.find((r) => r.id === sp.round) ?? rounds[0] ?? null;
  const [vacancy, apps, allotments, letters] = round
    ? await Promise.all([vacancyReport(ctx, round.id), listApplications(ctx, { roundId: round.id }), db.capAllotment.findMany({ where: { roundId: round.id, schoolId: ctx.schoolId, applications: { none: {} } }, orderBy: { meritNumber: "asc" }, take: 300 }), lettersBesideRound(ctx, round.id)])
    : [null, { items: [] }, [], []];
  // The round's refund rule: confirmed, or suggested from the council of its programme.
  const refund = round?.refundRules ?? null;
  const refundConfirmed = Boolean(refund?.rule || refund?.byCouncil);
  const ofRound = round?.programmeId ? await db.programme.findFirst({ where: { id: round.programmeId, schoolId: ctx.schoolId }, select: { regulator: true } }) : null;
  const regulators = round?.programmeId ? [ofRound?.regulator ?? "OTHER"] : programmes.map((p) => p.regulator);
  const refundChosen = refund?.rule ?? (round?.programmeId ? councilRefundRule(regulators[0]) : BY_COUNCIL);
  const refundDaysLeft = refund && refundConfirmed ? refundDaysMissing(t, refund, regulators) : "";
  const recorded = round ? await refundsRecorded(ctx.schoolId, round.id) : 0;
  const repeated = await repeatedAdmissionNumbers(ctx);
  const { region } = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { region: true } });
  /** The gender comes filled in where the allotment list said it; the phone and the email are the student's own, beside the parent's phone. */
  const contactFields = (gender?: string | null) => (
    <>
      <SelectField name="gender" required defaultValue={gender ?? ""} label={t("pupilRecord.gender")}>
        <option value="">{t("collegeOffice.choose")}</option>
        <option value="M">{t("pupilRecord.genderM")}</option>
        <option value="F">{t("pupilRecord.genderF")}</option>
        <option value="T">{t("pupilRecord.genderT")}</option>
      </SelectField>
      <TextField name="phone" type="tel" label={t("collegeOffice.guardianPhone")} />
      <TextField name="studentPhone" type="tel" label={t("collegeOffice.studentPhone")} />
      <TextField name="email" type="email" maxLength={200} label={t("collegeOffice.studentEmail")} />
    </>
  );
  const pname = new Map(everyProgramme.map((p) => [p.id, p.code]));
  const write = ctx.role === "ADMIN";
  const vacancyLines = vacancy?.seatRows
    ? vacancy.seatRows.map((v) => ({ ...v, key: v.kind as string, label: seatWords(t, v.kind) }))
    : (vacancy?.rows ?? []).map((v) => ({ ...v, key: v.category as string, label: t(CATEGORY_KEY(v.category)), shares: [] as { share: string; seats: number; admitted: number }[] }));
  const totals = vacancyLines.reduce((n, v) => ({ seats: n.seats + v.seats, admitted: n.admitted + v.admitted, extra: n.extra + v.extra, vacant: n.vacant + v.vacant }), { seats: 0, admitted: 0, extra: 0, vacant: 0 });
  /** The student's own category where it is known, else the fee group an older application was made with. */
  const categoryCell = (a: { socialCategory?: string | null; category: string }) => (recordedCategory(a.socialCategory) ? categoryWords(t, a.socialCategory) : t(CATEGORY_KEY(a.category)));
  const back = `/admin/college-admissions${round ? `?round=${round.id}` : ""}`;
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.admissionsTitle")} description={t("collegeOffice.admissionsIntro")} />
      <Flash ok={sp.ok} error={sp.error} />
      <Card>
        <CardHeader icon={<ClipboardTextIcon weight="duotone" className="size-5" />} title={t("collegeOffice.roundsTitle")} />
        <CardBody>
          {rounds.length === 0 ? (
            <EmptyState title={t("collegeOffice.roundsEmpty")} description={t("collegeOffice.roundsEmptyBody")} action={write ? <Button asChild size="sm"><a href="#new-round">{t("collegeOffice.roundNew")}</a></Button> : <Button asChild size="sm" variant="secondary"><Link href="/admin">{t("collegeOffice.goHome")}</Link></Button>} />
          ) : (
            <Table head={[t("collegeOffice.colRound"), t("collegeOffice.colIntake"), t("collegeOffice.opensOn"), t("collegeOffice.closesOn"), t("collegeOffice.colStatus"), t("collegeOffice.colAllotments"), t("collegeOffice.colApplications"), t("collegeOffice.colAdmitted"), { srOnly: t("qaInterface.colActions") }]} testId="admission-rounds">
              {rounds.map((r) => (
                <tr key={r.id} className={r.id === round?.id ? "bg-accent-soft/40" : undefined}>
                  <td className="py-2 pr-3">
                    <Link className="text-accent-strong hover:underline" href={`/admin/college-admissions?round=${r.id}`}>
                      {r.name}
                    </Link>{" "}
                    <span className="text-xs text-fg-muted">{t(ROUND_KIND_KEY(r.kind))}</span>
                  </td>
                  <td className="py-2 pr-3">{r.intakeYear}</td>
                  <td className="py-2 pr-3 tabular-nums">{dayOf(r.opensAt)}</td>
                  <td className="py-2 pr-3 tabular-nums">{dayOf(r.closesAt)}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={r.status === "OPEN" ? "ok" : "neutral"}>{t(r.status === "OPEN" ? "deskParity.roundOpen" : "deskParity.roundClosed")}</Badge>
                    {r.status === "OPEN" && !r.refundRules?.rule && !r.refundRules?.byCouncil ? (
                      <Link className="mt-1 block text-xs text-warn hover:underline" href={`/admin/college-admissions?round=${r.id}#refund-rule`} data-testid="round-refund-open">
                        {t("collegeOffice.roundRefundOpen")}
                      </Link>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{r.allotments}</td>
                  <td className="py-2 pr-3 tabular-nums">{r.applications}</td>
                  <td className="py-2 pr-3 tabular-nums">{r.admitted}</td>
                  <td className="py-2">
                    <a className="inline-flex items-center gap-1 text-sm text-accent-strong hover:underline" href={`/admin/college-admissions/register?intakeYear=${r.intakeYear}`} download>
                      <DownloadSimpleIcon className="size-4" aria-hidden />
                      {t("collegeOffice.registerDownload")}
                    </a>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </CardBody>
      </Card>
      {repeated.length > 0 ? (
        <Card>
          <CardHeader title={t("collegeOffice.repeatedTitle")} description={t("collegeOffice.repeatedIntro")} />
          <CardBody>
            <Table head={[t("collegeOffice.registerNumber"), t("collegeOffice.colName"), t("collegeOffice.colIntake")]} testId="repeated-admission-numbers">
              {repeated.flatMap((g) =>
                g.students.map((s) => (
                  <tr key={s.studentMembershipId}>
                    <td className="py-2 pr-3 tabular-nums">{g.admissionNumber}</td>
                    <td className="py-2 pr-3">
                      <Link className="text-accent-strong hover:underline" href={`/admin/records/${s.studentMembershipId}`}>
                        {s.name}
                      </Link>
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{s.yearOfEntry ?? "—"}</td>
                  </tr>
                )),
              )}
            </Table>
          </CardBody>
        </Card>
      ) : null}
      {round && vacancy ? (
        <Card>
          <CardHeader title={t("collegeOffice.vacancyTitle", { round: round.name })} />
          <CardBody className="space-y-3">
            {/* A first year filled just to its letters is only worth saying while the round shows seats still to give. */}
            <LetterSeatLines t={t} letters={letters.filter((x) => x.admitted > x.seats || (x.offered ?? 0) > x.seats || totals.vacant > 0)} />
            {!vacancy.seatRows ? <p className="text-sm text-fg-muted">{t("collegeOffice.vacancyByGroup")}</p> : null}
            {vacancy.unplaced ? <p className="text-sm text-warn" data-testid="vacancy-unplaced">{t("collegeOffice.vacancyUnplaced", { n: vacancy.unplaced })}</p> : null}
            <Table head={[t(vacancy.seatRows ? "collegeOffice.seatKind" : "collegeOffice.feeGroup"), t("collegeOffice.colSeats"), t("collegeOffice.colAdmitted"), t("collegeOffice.colExtra"), t("collegeOffice.colVacant")]} testId="vacancy">
              {vacancyLines.map((v) => (
                <tr key={v.key}>
                  <td className="py-2 pr-3">
                    {v.label}
                    {v.shares.map((s) => (
                      <span key={s.share} className="block text-xs text-fg-muted">
                        {shareWords(t, s.share)}: {s.admitted} / {s.seats}
                      </span>
                    ))}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{v.seats}</td>
                  <td className="py-2 pr-3 tabular-nums">{v.admitted}</td>
                  <td className="py-2 pr-3 tabular-nums">{v.extra}</td>
                  <td className="py-2 pr-3 tabular-nums">{v.vacant}</td>
                </tr>
              ))}
              <tr className="font-medium">
                <td className="py-2 pr-3">{t("collegeOffice.total")}</td>
                <td className="py-2 pr-3 tabular-nums">{totals.seats}</td>
                <td className="py-2 pr-3 tabular-nums">{totals.admitted}</td>
                <td className="py-2 pr-3 tabular-nums">{totals.extra}</td>
                <td className="py-2 pr-3 tabular-nums">{totals.vacant}</td>
              </tr>
            </Table>
          </CardBody>
        </Card>
      ) : null}
      {round ? (
        <Card>
          <CardHeader title={t("collegeOffice.applicationsTitle", { round: round.name })} />
          <CardBody className="space-y-5">
            {apps.items.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("collegeOffice.applicationsEmpty")}</p>
            ) : (
              <Table head={["#", t("collegeOffice.colName"), t("collegeOffice.colProgramme"), t("collegeOffice.colCategory"), t("collegeOffice.seatKind"), t("collegeOffice.colStatus")]} testId="college-applications">
                {apps.items.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-3 tabular-nums">{a.number}</td>
                    <td className="py-2 pr-3">
                      <Link className="text-accent-strong hover:underline" href={`/admin/college-admissions/${a.id}`}>
                        {a.applicantName}
                      </Link>
                    </td>
                    <td className="py-2 pr-3">{pname.get(a.programmeId) ?? "—"}</td>
                    <td className="py-2 pr-3">{categoryCell(a)}</td>
                    <td className="py-2 pr-3">{isSeatKind(a.seatKind) ? seatWords(t, a.seatKind) : t(QUOTA_KEY(a.quota))}</td>
                    <td className="py-2 pr-3">
                      <Badge tone={a.status === "ADMITTED" ? "ok" : a.status === "CANCELLED" || a.status === "REFUNDED" ? "danger" : "warn"}>{t(APP_STATUS_KEY(a.status))}</Badge>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
            {write && allotments.length > 0 ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold">{t("collegeOffice.allotmentsWaiting")}</h3>
                {/* The form stands under its student: in a table's last column it is out of sight on a phone. */}
                <ul className="divide-y divide-border text-sm">
                  {allotments.map((r) => (
                    <li key={r.id} className="py-3">
                      <p className="break-words font-medium">{r.applicantName}</p>
                      <p className="break-words text-fg-muted">
                        {[`${t("collegeOffice.colCetId")}: ${r.cetApplicationId}`, categoryCell(r), seatWords(t, r.seatKind), r.meritNumber ? `${t("collegeOffice.colMerit")}: ${r.meritNumber}` : null].filter(Boolean).join(" · ")}
                      </p>
                      <details className="mt-1">
                        <summary className="cursor-pointer py-2.5 text-accent-strong">
                          {t("collegeOffice.makeApplication")}
                          <span className="sr-only">: {r.applicantName}</span>
                        </summary>
                        <ActionForm action={createApplicationAction} className="mt-2 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          <Hidden fields={{ back, roundId: round.id, capAllotmentId: r.id }} />
                          {!r.programmeId ? (
                            <SelectField name="programmeId" required label={t("collegeOffice.colProgramme")}>
                              {programmes.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.code}
                                </option>
                              ))}
                            </SelectField>
                          ) : null}
                          <DateField name="birthdateKey" label={t("collegeOffice.dob")} />
                          {contactFields(r.gender)}
                          <div>
                            <Button type="submit" size="sm">{t("collegeOffice.makeApplication")}</Button>
                          </div>
                        </ActionForm>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {write && round.status === "OPEN" ? (
              <div className="space-y-5">
                <ActionForm action={importAllotmentsAction} className="space-y-3">
                  <Hidden fields={{ back, roundId: round.id }} />
                  <TextAreaField name="text" required rows={6} label={t("collegeOffice.importLabel")} hint={t("collegeOffice.importHint", { columns: Object.values(SHEET_COLUMN_KEY).map((k) => t(k)).join(", ") })} />
                  <Button type="submit" variant="secondary">{t("collegeOffice.importButton")}</Button>
                </ActionForm>
                {round.kind !== "MERIT" && round.kind !== "INSTITUTE" ? null : !categoriesOffered(region) ? (
                  <StateFirst t={t} link />
                ) : (
                  <ActionForm action={createApplicationAction} className="grid gap-3 sm:grid-cols-2">
                    <Hidden fields={{ back, roundId: round.id }} />
                    <TextField name="applicantName" required minLength={2} label={t("collegeOffice.colName")} />
                    <SelectField name="programmeId" required label={t("collegeOffice.colProgramme")}>
                      {programmes.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.name}
                        </option>
                      ))}
                    </SelectField>
                    <CategorySeatFields t={t} state={region} />
                    <TextField name="meritRank" type="number" min={1} label={t("collegeOffice.colMerit")} />
                    <DateField name="birthdateKey" label={t("collegeOffice.dob")} />
                    {contactFields()}
                    <div className="sm:col-span-2">
                      <Button type="submit">{t("collegeOffice.makeApplication")}</Button>
                    </div>
                  </ActionForm>
                )}
              </div>
            ) : null}
            {write && round.status === "CLOSED" ? (
              <p className="text-sm text-fg-muted" data-testid="round-closed">
                {t("collegeOffice.roundClosedNote", { date: dayOf(round.closesAt) })}
              </p>
            ) : null}
            {write ? (
              <ActionForm action={saveRoundDatesAction} className="grid gap-3 sm:grid-cols-3">
                <Hidden fields={{ back, roundId: round.id }} />
                <h3 className="text-sm font-semibold sm:col-span-3">{t("collegeOffice.roundDatesTitle")}</h3>
                <DateField name="opensOn" required defaultValue={round.opensAt.slice(0, 10)} label={t("collegeOffice.opensOn")} />
                <DateField name="closesOn" required defaultValue={round.closesAt.slice(0, 10)} label={t("collegeOffice.closesOn")} hint={t("collegeOffice.roundDatesHint")} />
                <div className={BESIDE_BOX}>
                  <Button type="submit" variant="secondary">{t("collegeOffice.roundDatesSave")}</Button>
                </div>
              </ActionForm>
            ) : null}
            <div id="refund-rule" className="space-y-2">
              <h3 className="text-sm font-semibold">{t("collegeOffice.roundRefundTitle")}</h3>
              <p className="text-sm text-fg-muted">{t("collegeOffice.roundRefundHint")}</p>
              <p className={`text-sm ${refundConfirmed ? "text-ok" : "text-warn"}`} data-testid="round-refund-state">
                {t(refundConfirmed ? "collegeOffice.roundRefundConfirmed" : write ? "collegeOffice.roundRefundNotConfirmed" : "collegeOffice.roundRefundOpen")}
                {refundDaysLeft ? ` ${t("collegeOffice.roundRefundDaysLeft", { days: refundDaysLeft })}` : null}
              </p>
              {recorded ? <p className="text-sm text-fg-muted" data-testid="round-refund-recorded">{t("collegeOffice.roundRefundRecorded", { n: recorded })}</p> : null}
              {write ? (
                <ActionForm action={saveRoundRefundAction} className="grid gap-3 sm:grid-cols-3" data-testid="round-refund-rules">
                  <Hidden fields={{ back, roundId: round.id }} />
                  <SelectField name="rule" className="sm:col-span-3" required defaultValue={refundChosen} label={t("collegeOffice.refundRule")} hint={refundSuggestionWords(t, ofRound, programmes)}>
                    <RefundRuleOptions t={t} byCouncil={!round.programmeId} />
                  </SelectField>
                  <RefundDayFields t={t} now={refund} />
                  <div className={BESIDE_BOX}>
                    <Button type="submit" variant="secondary">{t(refundConfirmed ? "collegeOffice.roundRefundSave" : "collegeOffice.roundRefundConfirm")}</Button>
                  </div>
                </ActionForm>
              ) : refund && refundConfirmed ? (
                <RefundRuleLines t={t} rules={refund} regulators={regulators} />
              ) : null}
            </div>
          </CardBody>
        </Card>
      ) : null}
      {write ? (
        <Card id="new-round">
          <CardHeader title={t("collegeOffice.roundNew")} />
          <CardBody>
            <ActionForm action={saveRoundAction} className="grid gap-4 sm:grid-cols-3">
              <Hidden fields={{ back }} />
              <TextField name="name" required minLength={2} label={t("collegeOffice.roundName")} />
              <SelectField name="kind" required label={t("collegeOffice.roundKind")}>
                {ADMISSION_ROUND_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(ROUND_KIND_KEY(k))}
                  </option>
                ))}
              </SelectField>
              <TextField name="intakeYear" type="number" min={2000} max={2100} required defaultValue={new Date().getUTCFullYear()} label={t("collegeOffice.colIntake")} />
              <RoundProgrammeRefundFields programmes={programmes}>
                <DateField name="opensOn" required label={t("collegeOffice.opensOn")} />
                <DateField name="closesOn" required label={t("collegeOffice.closesOn")} />
                <SeatPlanFields t={t} state={region} />
              </RoundProgrammeRefundFields>
              <div className="sm:col-span-3">
                <Button type="submit">{t("collegeOffice.roundSave")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
