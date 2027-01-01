import type { Metadata } from "next";
import Link from "next/link";
import { REMUNERATION_KINDS } from "@edulink/contracts";
import { schoolZone } from "@/lib/school-zone";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getLocale, getT } from "@/lib/i18n/server";
import { dutyClashes, sessionView } from "@/lib/exam-cell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateTimeField } from "@/components/ui/date-time-field";
import { SelectField, TextAreaField } from "@/components/ui/field";
import { OffenceField, offenceText } from "@/components/exam-cell/unfair";
import { CellOff, DUTY_STATUS_KEY, Hidden, Labelled, MALPRACTICE_KEY, REMUNERATION_KEY, SessionFrame, money, when } from "@/components/exam-cell/parts";
import { assignInvigilatorAction, buildSeatingAction, dutyDoneAction, issueTicketsAction, reportMalpracticeAction, saveRemunerationAction, saveRoomAction, saveScheduleAction, swapInvigilatorAction } from "../../../actions";
import { SeatNumbersCard } from "@/components/exam-cell/seat-numbers";
import { BESIDE_BOX, BESIDE_BUTTON, fieldClass } from "@/components/ui/field-class";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.tabLogistics"), robots: { index: false, follow: false } };
}

/**
 * The sittings: the date sheet, halls, seating on alternate seats, hall
 * tickets, invigilation with swaps, each hall's attendance sheet, the cases
 * of unfair means (each on a page of its own), and remuneration.
 */
export default async function LogisticsPage({ params, searchParams }: { params: Promise<{ sessionId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireRole("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
  const [t, locale, on, kind, zone] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId), schoolZone(ctx.schoolId)]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const { sessionId } = await params;
  const { ok, error } = await searchParams;
  const s = await sessionView(ctx, sessionId);
  const clashes = s.canWrite && !s.published ? await dutyClashes(ctx.schoolId!, s.id) : [];
  const back = `/exam-cell/sessions/${s.id}/logistics`;
  const w = s.canWrite;
  const sitting = s.forms.filter((f) => f.status === "APPROVED");
  const options = (of: typeof s.staff) =>
    of.map((m) => (
      <option key={m.membershipId} value={m.membershipId}>
        {m.left ? t("examCell.staffLeft", { name: m.name }) : m.name}
      </option>
    ));
  const staffOptions = options(s.staff.filter((m) => !m.left));
  return (
    <SessionFrame t={t} session={s} current="logistics" autonomous={s.autonomous} ok={ok} error={error}>
      <Card>
        <CardHeader title={t("examCell.dateSheet")} description={t("examCell.dateSheetHint")} />
        <CardBody className="space-y-4">
          {s.schedule.length === 0 ? <p className="text-sm text-fg-muted">{t("examCell.noSchedule")}</p> : null}
          {s.schedule.map((x) => (
            <div key={x.id} className="space-y-2 rounded-[var(--radius-md)] border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-fg">
                  {x.code} {x.name}
                </p>
                <p className="text-xs text-fg-muted">
                  {when(x.at, locale, zone)} · {t("examCell.minutes", { count: x.durationMin })} · {t("examCell.expected", { count: x.expected })}
                </p>
              </div>
              <ul className="space-y-1.5">
                {x.rooms.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      {r.name} · {t("examCell.seatedOf", { seated: r.seated, capacity: r.capacity })}
                      {r.invigilators.map((i) => (
                        <span key={i.id} className="ml-2 inline-flex items-center gap-1">
                          <Badge tone="outline">
                            {i.name} · {t(DUTY_STATUS_KEY[i.status]!)}
                          </Badge>
                          {w && i.status !== "DONE" ? (
                            <ActionForm action={dutyDoneAction} className="inline">
                              <Hidden fields={{ invigilationId: i.id, back }} />
                              <Button type="submit" size="sm" variant="ghost">
                                {t("examCell.markDone")}
                              </Button>
                            </ActionForm>
                          ) : null}
                        </span>
                      ))}
                    </span>
                    <a className="text-xs font-medium text-accent-strong hover:underline" href={`/api/v1/exam-cell/rooms/${r.id}/sheet`}>
                      {t("examCell.attendanceSheet")}
                    </a>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-3">
                {w ? (
                  <>
                    <ActionForm action={saveRoomAction} className="flex flex-wrap items-start gap-2">
                      <Hidden fields={{ sessionId: s.id, scheduleId: x.id, back }} />
                      <Labelled label={t("examCell.hallName")}>
                        <input name="name" required maxLength={60} className={fieldClass()} />
                      </Labelled>
                      <Labelled className={BESIDE_BUTTON} label={t("examCell.capacity")}>
                        <input name="capacity" type="number" min={2} max={500} required className={fieldClass()} />
                      </Labelled>
                      <Button type="submit" size="sm" variant="secondary" className={BESIDE_BOX}>
                        {t("examCell.addHall")}
                      </Button>
                    </ActionForm>
                    <ActionForm action={buildSeatingAction} className={BESIDE_BOX}>
                      <Hidden fields={{ sessionId: s.id, scheduleId: x.id, back }} />
                      <Button type="submit" size="sm" variant="secondary">
                        {t("examCell.buildSeating")}
                      </Button>
                    </ActionForm>
                  </>
                ) : null}
                {/* Whoever reads this page may read the seating, and from it each hall's attendance and answer books. */}
                <a className={`inline-flex min-h-11 items-center text-sm font-medium text-accent-strong hover:underline ${w ? BESIDE_BOX : ""}`} href={`/exam-cell/sessions/${s.id}/seating/${x.id}`}>
                  {t("examCell.viewSeating")}
                </a>
              </div>
            </div>
          ))}
          {w ? (
            <ActionForm action={saveScheduleAction} className="flex flex-wrap items-start gap-2">
              <Hidden fields={{ sessionId: s.id, back }} />
              <Labelled label={t("examCell.course")}>
                <select name="courseId" required className={fieldClass()}>
                  {s.courses.map((c) => (
                    <option key={c.courseId} value={c.courseId}>
                      {c.code} {c.name}
                    </option>
                  ))}
                  {s.marks
                    .filter((m) => !s.courses.some((c) => c.courseId === m.courseId))
                    .map((m) => (
                      <option key={m.courseId} value={m.courseId}>
                        {m.code}
                      </option>
                    ))}
                </select>
              </Labelled>
              <DateTimeField label={t("examCell.when")} name="at" defaultTime="10:00" required className="w-full sm:w-auto sm:min-w-[20rem]" />
              <Labelled className={BESIDE_BUTTON} label={t("examCell.duration")}>
                <input name="durationMin" type="number" min={30} max={360} defaultValue={180} className={fieldClass()} />
              </Labelled>
              <Button type="submit" size="sm" className={BESIDE_BOX}>
                {t("examCell.addPaper")}
              </Button>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>

      {w ? (
        <Card>
          <CardHeader title={t("examCell.ticketsTitle")} description={t("examCell.ticketsHint", { count: sitting.filter((f) => !f.hallTicket).length })} />
          <CardBody className="flex flex-wrap gap-2">
            <ActionForm action={issueTicketsAction}>
              <Hidden fields={{ sessionId: s.id, back }} />
              <Button type="submit">{t("examCell.issueTickets")}</Button>
            </ActionForm>
            <ActionForm action={buildSeatingAction}>
              <Hidden fields={{ sessionId: s.id, back }} />
              <Button type="submit" variant="secondary">
                {t("examCell.buildAllSeating")}
              </Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}

      <SeatNumbersCard t={t} session={s} back={back} />

      {w ? (
        <Card>
          <CardHeader title={t("examCell.invigilationTitle")} />
          <CardBody className="space-y-3">
            {clashes.length > 0 ? (
              <div className="rounded-[var(--radius-md)] border border-border p-3 text-sm" data-testid="duty-clashes">
                <p className="font-medium text-warn">{t("examCell.dutyClashes")}</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-fg">
                  {clashes.map((x, i) => (
                    <li key={i}>{t("examCell.dutyClashLine", { name: x.name, course: x.courseCode, hall: x.hall, at: when(x.at, locale, zone), otherCourse: x.otherCourseCode, otherHall: x.otherHall, otherAt: when(x.otherAt, locale, zone) })}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <ActionForm action={assignInvigilatorAction} className="flex flex-wrap items-start gap-2">
              <Hidden fields={{ sessionId: s.id, back }} />
              <Labelled label={t("examCell.hall")}>
                <select name="examRoomId" required className={fieldClass()}>
                  {s.schedule.flatMap((x) =>
                    x.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {x.code} · {r.name}
                      </option>
                    )),
                  )}
                </select>
              </Labelled>
              <Labelled className={BESIDE_BUTTON} label={t("examCell.staff")}>
                <select name="staffMembershipId" required className={fieldClass()}>
                  {staffOptions}
                </select>
              </Labelled>
              <Button type="submit" size="sm" className={BESIDE_BOX}>
                {t("examCell.assignDuty")}
              </Button>
            </ActionForm>
            <ActionForm action={swapInvigilatorAction} className="flex flex-wrap items-start gap-2">
              <Hidden fields={{ back }} />
              <Labelled label={t("examCell.duty")}>
                <select name="invigilationId" required className={fieldClass()}>
                  {s.schedule.flatMap((x) =>
                    x.rooms.flatMap((r) =>
                      r.invigilators
                        .filter((i) => i.status !== "DONE")
                        .map((i) => (
                          <option key={i.id} value={i.id}>
                            {x.code} · {r.name} · {i.name}
                          </option>
                        )),
                    ),
                  )}
                </select>
              </Labelled>
              <Labelled label={t("examCell.swapTo")}>
                <select name="staffMembershipId" required className={fieldClass()}>
                  {staffOptions}
                </select>
              </Labelled>
              <Labelled className={BESIDE_BUTTON} label={t("examCell.reason")}>
                <input name="note" required minLength={3} maxLength={300} className={fieldClass()} />
              </Labelled>
              <Button type="submit" size="sm" variant="secondary" className={BESIDE_BOX}>
                {t("examCell.swap")}
              </Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={t("examCell.malpracticeTitle")} />
        <CardBody className="space-y-3">
          {s.malpractice.length === 0 ? <p className="text-sm text-fg-muted">{t("examCell.noMalpractice")}</p> : null}
          {s.malpractice.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[var(--radius-md)] border border-border p-3 text-sm">
              <p className="min-w-0 break-words font-medium text-fg">{[m.number, m.studentName, m.courseCode, offenceText(t, m.offenceCode)].filter(Boolean).join(" · ")}</p>
              {m.decision ? <Badge tone="warn">{t(MALPRACTICE_KEY[m.decision]!)}</Badge> : <Badge tone="neutral">{t("examCell.unfairWaiting")}</Badge>}
              {m.days !== undefined ? <span className="text-fg-muted">{t(m.decision ? "examCell.unfairDaysTook" : "examCell.unfairDaysOpen", { days: m.days })}</span> : null}
              {ctx.role === "ADMIN" ? null : (
                <Link href={`/exam-cell/unfair-means/${m.id}`} className="inline-flex min-h-11 items-center font-medium text-accent underline">
                  {m.number ? t("examCell.unfairOpen", { number: m.number }) : t("examCell.unfairOpenNoNumber")}
                </Link>
              )}
            </div>
          ))}
          {w && s.schedule.length > 0 ? (
            <ActionForm action={reportMalpracticeAction} className="grid gap-4 sm:grid-cols-2">
              <Hidden fields={{ sessionId: s.id, back }} />
              <SelectField label={t("examCell.paper")} name="scheduleId">
                {s.schedule.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code}
                  </option>
                ))}
              </SelectField>
              <SelectField label={t("examCell.student")} name="studentMembershipId">
                {sitting.map((f) => (
                  <option key={f.studentMembershipId} value={f.studentMembershipId}>
                    {f.name}
                  </option>
                ))}
              </SelectField>
              <OffenceField t={t} />
              <TextAreaField className="sm:col-span-2" label={t("examCell.whatHappened")} hint={t("examCell.unfairReportHint")} name="note" minLength={5} maxLength={1000} rows={3} required />
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" variant="secondary">
                  {t("examCell.reportCase")}
                </Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("examCell.remunerationTitle")} description={t("examCell.remunerationHint")} />
        <CardBody className="space-y-3">
          {s.remuneration.map((r) => (
            <p key={r.id} className="text-sm">
              {r.name} · {t(REMUNERATION_KEY[r.kind]!)} · {t("examCell.payLine", { count: r.count, rate: money(r.ratePaise, locale), amount: money(r.amountPaise, locale), duties: r.duties })}
            </p>
          ))}
          {w ? (
            <ActionForm action={saveRemunerationAction} className="flex flex-wrap items-start gap-2">
              <Hidden fields={{ sessionId: s.id, back }} />
              <Labelled label={t("examCell.staff")}>
                <select name="staffMembershipId" className={fieldClass()}>
                  {options(s.staff)}
                </select>
              </Labelled>
              <Labelled label={t("examCell.payKind")}>
                <select name="kind" className={fieldClass()}>
                  {REMUNERATION_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(REMUNERATION_KEY[k]!)}
                    </option>
                  ))}
                </select>
              </Labelled>
              <Labelled label={t("examCell.count")}>
                <input name="count" type="number" min={0} max={1000} required className={fieldClass()} />
              </Labelled>
              <Labelled className={BESIDE_BUTTON} label={t("examCell.rate")}>
                <input name="rate" inputMode="decimal" required className={fieldClass()} />
              </Labelled>
              <Button type="submit" size="sm" variant="secondary" className={BESIDE_BOX}>
                {t("examCell.save")}
              </Button>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
    </SessionFrame>
  );
}
