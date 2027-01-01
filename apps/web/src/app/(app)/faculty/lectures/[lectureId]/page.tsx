import { isoToDisplayDate } from "@/lib/dates";
import type { Metadata } from "next";
import { randomBytes } from "node:crypto";
import { CalendarXIcon, CheckSquareIcon } from "@phosphor-icons/react/ssr";
import { exactKindOf, LECTURE_MARKS, TAUGHT_AS_KINDS, TOPIC_MAX, type AbsenceReason } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { ModuleFlash } from "@/components/module-flash";
import { MARK_KEY, clock, lectureKindLabel } from "@/components/academics/parts";
import { streamsOf } from "@/lib/streams";
import { requireRole } from "@/lib/tenancy";
import { isModuleOn } from "@/lib/modules";
import { lectureSheet } from "@/lib/academics-attendance";
import { ActionForm } from "@/components/ui/action-form";
import { SelectField, TextField } from "@/components/ui/field";
import { getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { cancelLectureAction, lectureTopicAction, markLectureAction, restoreLectureAction } from "../../actions";

/** As on the school's day register, whose own list sits in a browser-only file this page cannot read. */
const REASON_KEY: Record<AbsenceReason, TranslationKey> = {
  ILLNESS: "familyCare.reasonILLNESS",
  FAMILY: "familyCare.reasonFAMILY",
  RELIGIOUS: "familyCare.reasonRELIGIOUS",
  TRAVEL: "familyCare.reasonTRAVEL",
  OTHER: "familyCare.reasonOTHER",
};

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.markLecture") };
}

/**
 * One lecture's register: every student registered on the offering, present
 * unless marked otherwise, with their running percentage. The form carries a
 * client id minted for this render, so a second press of the same form
 * writes nothing; the phone does the same through its outbox. The topic is
 * saved with the marks, or by itself once every student's exam form is in. A
 * class that was not held is said so here, with its reason, and put back here.
 */
export default async function LecturePage({ params, searchParams }: { params: Promise<{ lectureId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("FACULTY", "HOD");
  const t = await getT();
  if (!(await isModuleOn(ctx.schoolId, "ACADEMICS"))) return <ModuleOff page module="ACADEMICS" t={t} college />;
  const { lectureId } = await params;
  const sheet = await lectureSheet(ctx, lectureId);
  const l = sheet.lecture;
  const streams = await streamsOf(ctx.schoolId);
  const kind = exactKindOf(l);
  const batch = l.labBatchName ? t("streamRecords.batchN", { name: l.labBatchName }) : null;
  const theory = (TAUGHT_AS_KINDS as readonly string[]).includes(kind);
  const clientId = `web-${randomBytes(9).toString("hex")}`;
  const taught = (
    <div className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="wasTopic" value={l.topic ?? ""} />
      <input type="hidden" name="wasKind" value={kind} />
      <TextField className="sm:col-span-2" label={t("academics.fieldTopic")} name="topic" maxLength={TOPIC_MAX} defaultValue={l.topic ?? ""} hint={t("academics.fieldTopicHint")} />
      {theory ? (
        <SelectField label={t("academics.singleKind")} name="classKind" defaultValue={kind} hint={t("academics.taughtAsHint")}>
          {TAUGHT_AS_KINDS.map((k) => <option key={k} value={k}>{lectureKindLabel(k, t, streams)}</option>)}
        </SelectField>
      ) : (
        <input type="hidden" name="classKind" value={kind} />
      )}
    </div>
  );
  if (sheet.cancelled) {
    return (
      <div className="space-y-6">
        <PageHeader title={[l.courseCode, l.courseName].join(" · ")} description={[isoToDisplayDate(l.dateKey), clock(l.startMinute, l.endMinute), lectureKindLabel(kind, t, streams), l.divisionName, batch].filter(Boolean).join(" · ")} />
        <ModuleFlash t={t} params={await searchParams} />
        <Card>
          <CardHeader icon={<CalendarXIcon weight="duotone" className="size-5" />} title={t("academics.classNotHeldTitle")} description={t(l.marked ? "academics.classNotHeldMarkedBody" : "academics.classNotHeldBody")} />
          <CardBody className="space-y-4">
            {l.cancelReason ? <p className="text-sm text-fg">{t("academics.notHeldReasonLine", { reason: l.cancelReason })}</p> : null}
            {sheet.canCancel ? (
              <form action={restoreLectureAction}>
                <input type="hidden" name="lectureId" value={l.lectureId} />
                <Button type="submit" variant="secondary">{t("academics.putClassBack")}</Button>
              </form>
            ) : null}
          </CardBody>
        </Card>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHeader title={[l.courseCode, l.courseName].join(" · ")} description={[isoToDisplayDate(l.dateKey), clock(l.startMinute, l.endMinute), lectureKindLabel(kind, t, streams), l.divisionName, batch, l.roomName].filter(Boolean).join(" · ")} />
      <ModuleFlash t={t} params={await searchParams} />
      <Card>
        <CardHeader icon={<CheckSquareIcon weight="duotone" className="size-5" />} title={t(sheet.entries.length === 1 ? "academics.registerTitleOne" : "academics.registerTitle", { n: sheet.entries.length })} description={t("academics.registerBody", { threshold: sheet.threshold })} />
        <CardBody>
          {sheet.entries.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.noRegistered")} description={t("academics.noRegisteredBody")} />
          ) : (
            <ActionForm action={markLectureAction} className="space-y-4">
              <input type="hidden" name="lectureId" value={l.lectureId} />
              <input type="hidden" name="clientId" value={clientId} />
              <ul className="divide-y divide-border text-sm">
                {sheet.entries.map((e) => (
                  <li key={e.studentMembershipId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    {e.closed ? null : <input type="hidden" name="student" value={e.studentMembershipId} />}
                    <span>
                      <span className="tabular-nums text-fg-muted">{e.rollNumber ?? "—"}</span> <span className="font-medium text-fg">{e.name}</span>{" "}
                      {e.percent !== null ? <Badge tone={e.percent >= sheet.threshold ? "ok" : "danger"}>{`${e.percent}%`}</Badge> : null}
                      {e.absenceNote ? (
                        <span className="block text-xs font-medium text-warn" data-testid="absence-note-line">
                          {t(e.absenceNote.byFamily ? "familyCare.registerLine" : "familyCare.registerLineStudent", { reason: t(REASON_KEY[e.absenceNote.reason]) })}
                          {e.absenceNote.text ? ` · “${e.absenceNote.text}”` : ""}
                        </span>
                      ) : null}
                    </span>
                    {e.closed ? (
                      <span className="text-fg-muted">
                        {t(e.status ? MARK_KEY[e.status]! : "academics.markNone")} · {e.closed.sentOn ? t("academics.closedByForm", { date: isoToDisplayDate(e.closed.sentOn) }) : t("academics.closedByFormNoDay")}
                      </span>
                    ) : (
                    <fieldset className="flex gap-1" disabled={!sheet.canMark}>
                      <legend className="sr-only">{e.name}</legend>
                      {LECTURE_MARKS.map((m) => (
                        <label key={m} className="flex min-h-11 cursor-pointer items-center gap-1 rounded-[var(--radius-md)] border border-border px-2">
                          <input type="radio" name={`mark:${e.studentMembershipId}`} value={m} defaultChecked={(e.status ?? "PRESENT") === m} />
                          {t(MARK_KEY[m]!)}
                        </label>
                      ))}
                    </fieldset>
                    )}
                  </li>
                ))}
              </ul>
              {sheet.canMark ? taught : null}
              {sheet.canMark ? <Button type="submit">{t(l.marked ? "academics.saveChanges" : "academics.saveMarks")}</Button> : <p className="text-sm text-fg-muted">{t(sheet.frozen ? "academics.frozenLecture" : "academics.cannotMark")}</p>}
            </ActionForm>
          )}
        </CardBody>
      </Card>
      {sheet.canWriteTopic && !sheet.canMark ? (
        <Card>
          <CardHeader title={t("academics.fieldTopic")} />
          <CardBody>
            <ActionForm action={lectureTopicAction} className="space-y-4">
              <input type="hidden" name="lectureId" value={l.lectureId} />
              {taught}
              <Button type="submit" variant="secondary">{t("academics.saveTopic")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      {sheet.canCancel ? (
        <Card>
          <CardHeader icon={<CalendarXIcon weight="duotone" className="size-5" />} title={t("academics.cancelClassTitle")} description={t("academics.cancelClassBody")} />
          <CardBody>
            <ActionForm action={cancelLectureAction} className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="lectureId" value={l.lectureId} />
              <TextField className="sm:col-span-2" label={t("academics.fieldNotHeldReason")} name="reason" required minLength={3} maxLength={200} hint={t("academics.fieldNotHeldReasonHint")} />
              <div className="self-center">
                <Button type="submit" variant="secondary">{t("academics.cancelClass")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
