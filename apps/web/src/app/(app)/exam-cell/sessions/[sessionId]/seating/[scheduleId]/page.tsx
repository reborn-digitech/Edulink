import type { Metadata } from "next";
import { schoolZone } from "@/lib/school-zone";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getLocale, getT } from "@/lib/i18n/server";
import { seatingView, sessionView } from "@/lib/exam-cell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field-class";
import { BooksCard, HallLine } from "@/components/exam-cell/hall-sheet";
import { CellOff, Hidden, Labelled, SessionFrame, when } from "@/components/exam-cell/parts";
import { paperHalls } from "@/lib/exam-hall";
import { seatOneAction } from "../../../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.viewSeating"), robots: { index: false, follow: false } };
}

/** One paper's seating, hall by hall, with what each hall has marked; anyone who found no seat, who may be given one; and the paper's blank answer books. */
export default async function SeatingPage({ params }: { params: Promise<{ sessionId: string; scheduleId: string }> }) {
  const ctx = await requireRole("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
  const [t, locale, on, kind, zone] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId), schoolZone(ctx.schoolId)]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const { sessionId, scheduleId } = await params;
  const [s, seating, paper] = await Promise.all([sessionView(ctx, sessionId), seatingView(ctx, scheduleId), paperHalls(ctx, scheduleId)]);
  const back = `/exam-cell/sessions/${s.id}/seating/${scheduleId}`;
  return (
    <SessionFrame t={t} session={s} current="logistics" autonomous={s.autonomous}>
      <p className="text-sm text-fg-muted">
        {seating.code} {seating.name} · {when(seating.at, locale, zone)}
      </p>
      {seating.rooms.map((r) => (
        <Card key={r.id}>
          <CardHeader title={r.name} description={t("examCell.seatedOf", { seated: r.seats.length, capacity: r.capacity })} />
          {r.seats.length > 0 ? <HallLine t={t} locale={locale} timeZone={paper.timeZone} examRoomId={r.id} hall={paper.halls.get(r.id)} /> : null}
          <CardBody className="p-0">
            <ul className="divide-y divide-border">
              {r.seats.map((x) => (
                <li key={x.seatNo} className="flex justify-between px-5 py-2 text-sm">
                  <span>
                    {t("examCell.seatNo", { seat: x.seatNo })} · {x.name}
                  </span>
                  <span className="text-fg-muted">{x.ticket ?? "—"}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ))}
      {seating.unseated.length > 0 ? (
        <Card>
          <CardHeader title={t(paper.canWrite && !seating.rooms.some((r) => r.seats.length < r.capacity) ? "examCell.unseated" : "examCell.unseatedCount", { count: seating.unseated.length })} />
          <CardBody className="space-y-3 text-sm">
            <p>{seating.unseated.map((u) => u.name).join(", ")}</p>
            {paper.canWrite && seating.rooms.length > 0 ? (
              <ActionForm action={seatOneAction} className="flex flex-wrap items-end gap-2">
                <Hidden fields={{ scheduleId, back }} />
                <p className="basis-full text-fg-muted">{t("examCell.seatOneHint")}</p>
                <Labelled label={t("examCell.student")}>
                  <select name="studentMembershipId" required className={fieldClass()}>
                    {seating.unseated.map((u) => (
                      <option key={u.studentMembershipId} value={u.studentMembershipId}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </Labelled>
                <Labelled label={t("examCell.hall")}>
                  <select name="examRoomId" required className={fieldClass()}>
                    {seating.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </Labelled>
                <Button type="submit" size="sm">
                  {t("examCell.seatOne")}
                </Button>
              </ActionForm>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
      <BooksCard t={t} scheduleId={scheduleId} paper={paper} back={back} />
    </SessionFrame>
  );
}
