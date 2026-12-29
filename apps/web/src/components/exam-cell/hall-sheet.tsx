import Link from "next/link";
import type { ExamHall, ExamMarksSheet } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { fieldClass } from "@/components/ui/field-class";
import { reopenHallAction, saveBooksAction, saveHallAction } from "@/app/(app)/exam-cell/actions";
import { formatInZone } from "@/lib/dates";
import type { paperHalls } from "@/lib/exam-hall";
import type { Translate } from "@/lib/i18n/dictionary";
import { EDGE_ANSWER, Hidden, Labelled } from "./parts";

/**
 * A hall's own sheet (24 December 2026): the seats in order, each with present or absent and its answer book's number;
 * the line each hall has on the paper's seating page; the paper's blank answer books; and what the hall says of a
 * student beside the marks.
 */
type Seat = ExamHall["seats"][number];
const clock = (iso: string, timeZone: string, locale: string) => formatInZone(new Date(iso), timeZone, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }, locale);
const link = "font-medium text-accent-strong hover:underline";
const markOf = (s: Seat) => (s.present === null ? "" : s.present ? "P" : "A");
const wordOf = (t: Translate, present: boolean | null) => t(present === null ? "examCell.hallUnmarked" : present ? "examCell.hallPresent" : "examCell.hallAbsent");

export function HallSheet({ t, locale, hall, back }: { t: Translate; locale: string; hall: ExamHall; back: string }) {
  const seats = (
    <ul className="divide-y divide-border">
      {hall.seats.map((s) => (
        <li key={s.seatId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
          <span className="min-w-48 flex-1">
            <span className="tabular-nums text-fg-muted">{t("examCell.seatNo", { seat: s.seatNo })}</span> <span className="font-medium text-fg">{s.name}</span> <span className="text-fg-muted">{s.ticket ?? ""}</span>
            {s.sameBook ? <span className="block text-xs font-medium text-warn">{t("examCell.sameBook", { course: s.sameBook.courseCode, room: s.sameBook.roomName, seat: s.sameBook.seatNo })}</span> : null}
          </span>
          {/* Keyed by its stamp: a seat marked elsewhere is drawn afresh, or its old choice would be sent back over the new mark. */}
          {hall.canMark ? <SeatBoxes key={s.markedAt} t={t} seat={s} /> : <span>{[wordOf(t, s.present), s.answerBook, ...s.supplements].filter(Boolean).join(" · ")}</span>}
        </li>
      ))}
    </ul>
  );
  const note = hall.state === "NOT_YET" ? "examCell.hallNotYet" : hall.state === "LOCKED" ? "examCell.hallLocked" : hall.state === "CLOSED" ? (hall.canMark ? "examCell.hallClosedYours" : "examCell.hallClosedAsk") : null;
  return (
    <>
      <Card>
        <CardHeader title={t("examCell.hallCounts", { present: hall.present, absent: hall.absent, unmarked: hall.unmarked })} description={hall.noBook > 0 ? t("examCell.hallNoBook", { count: hall.noBook }) : undefined} />
        <CardBody className="space-y-2 text-sm">
          {hall.closedAt ? <p>{t("examCell.hallClosedOn", { when: clock(hall.closedAt, hall.timeZone, locale), name: hall.closedBy ?? "—" })}</p> : null}
          {note ? <p className="text-fg-muted">{t(note)}</p> : null}
          <p className="flex flex-wrap gap-4">
            <a className={link} href={`/api/v1/exam-cell/rooms/${hall.examRoomId}/sheet`}>
              {t("examCell.attendanceSheet")}
            </a>
            {hall.closedAt ? (
              <a className={link} href={`/api/v1/exam-cell/rooms/${hall.examRoomId}/sheet?slip=1`}>
                {t("examCell.slipTitle")}
              </a>
            ) : null}
          </p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("examCell.hallOpen")} description={hall.canMark && hall.seats.length > 0 ? t("examCell.hallIntro") : undefined} />
        <CardBody className="p-0">
          {hall.seats.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-fg-muted">
              {t("examCell.hallNobody")} {t("examCell.hallNotBuilt")}
            </p>
          ) : hall.canMark ? (
            <ActionForm action={saveHallAction} className={EDGE_ANSWER}>
              <Hidden fields={{ examRoomId: hall.examRoomId, back }} />
              {seats}
              <div className="flex flex-wrap gap-2 p-5">
                <Button type="submit" name="act" value="SAVE">
                  {t("examCell.hallSave")}
                </Button>
                {hall.unmarked > 0 ? (
                  <Button type="submit" name="act" value="REST" variant="secondary">
                    {t("examCell.hallSaveRest")}
                  </Button>
                ) : null}
                {hall.state === "OPEN" ? (
                  <ConfirmSubmit name="act" value="CLOSE" variant="secondary" confirm={t("examCell.hallCloseAsk")}>
                    {t("examCell.hallClose")}
                  </ConfirmSubmit>
                ) : null}
              </div>
            </ActionForm>
          ) : (
            seats
          )}
        </CardBody>
      </Card>
      {hall.canReopen ? (
        <Card>
          <CardHeader title={t("examCell.hallReopen")} description={t("examCell.hallReopenHint")} />
          <CardBody>
            <ActionForm action={reopenHallAction} className="flex flex-wrap items-end gap-2">
              <Hidden fields={{ examRoomId: hall.examRoomId, back }} />
              <Labelled label={t("examCell.reason")} className="min-w-64 flex-1">
                <input name="reason" required minLength={5} maxLength={300} className={fieldClass()} />
              </Labelled>
              <Button type="submit" size="sm" variant="secondary">
                {t("examCell.hallReopen")}
              </Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}

function SeatBoxes({ t, seat }: { t: Translate; seat: Seat }) {
  const who = { name: seat.name, seat: seat.seatNo };
  const more = seat.supplements.join(", ");
  return (
    <span className="flex flex-wrap items-center gap-2" data-typing="en">
      <input type="hidden" name="seat" value={seat.seatId} />
      <input type="hidden" name={`was_${seat.seatId}`} value={JSON.stringify({ mark: markOf(seat), book: seat.answerBook ?? "", more, seen: seat.markedAt })} />
      <select name={`mark_${seat.seatId}`} defaultValue={markOf(seat)} aria-label={t("examCell.presenceOf", who)} className={fieldClass("w-40")}>
        <option value="">{wordOf(t, null)}</option>
        <option value="P">{wordOf(t, true)}</option>
        <option value="A">{wordOf(t, false)}</option>
      </select>
      <input name={`book_${seat.seatId}`} defaultValue={seat.answerBook ?? ""} maxLength={30} autoComplete="off" aria-label={t("examCell.answerBookOf", who)} placeholder={t("examCell.pdfAnswerBook")} className={fieldClass("w-44")} />
      <input name={`more_${seat.seatId}`} defaultValue={more} maxLength={650} autoComplete="off" aria-label={t("examCell.supplementsOf", who)} placeholder={t("examCell.supplements")} className={fieldClass("w-44")} />
    </span>
  );
}

type Paper = Awaited<ReturnType<typeof paperHalls>>;
/** Under a hall's name on the seating page: how many are present, whether it is closed, and the way to its sheet. */
export function HallLine({ t, locale, timeZone, examRoomId, hall }: { t: Translate; locale: string; timeZone: string; examRoomId: string; hall: Paper["halls"] extends Map<string, infer H> ? H | undefined : never }) {
  if (!hall) return null;
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 px-5 pb-3 text-sm">
      <span>{t("examCell.hallCounts", { present: hall.present, absent: hall.absent, unmarked: hall.unmarked })}</span>
      {hall.noBook > 0 ? <span className="text-warn">{t("examCell.hallNoBook", { count: hall.noBook })}</span> : null}
      {hall.closedAt ? <span className="text-fg-muted">{[t("examCell.slipClosed"), clock(hall.closedAt, timeZone, locale)].join(": ")}</span> : null}
      <Link className={link} href={`/faculty/exams/halls/${examRoomId}`}>
        {t("examCell.hallOpen")}
      </Link>
    </p>
  );
}

const BOOKS = [["received", "examCell.booksReceived"], ["used", "examCell.booksUsed"], ["spoilt", "examCell.booksSpoilt"], ["left", "examCell.booksLeft"]] as const;
export function BooksCard({ t, scheduleId, paper, back }: { t: Translate; scheduleId: string; paper: Paper; back: string }) {
  const { books } = paper;
  const sum = books ? books.used + books.spoilt + books.left : 0;
  return (
    <Card>
      <CardHeader title={t("examCell.booksTitle")} description={t("examCell.booksHint")} />
      <CardBody className="space-y-3 text-sm">
        <p>{books ? BOOKS.map(([k, label]) => `${t(label)}: ${books[k]}`).join(" · ") : t("examCell.booksNone")}</p>
        {books && sum !== books.received ? <p className="font-medium text-warn">{t("examCell.booksOff", { sum, received: books.received })}</p> : null}
        <p className="text-fg-muted">{t("examCell.booksNumbered", { count: paper.numbered, supplements: paper.supplements })}</p>
        {paper.canWrite ? (
          <ActionForm action={saveBooksAction} className="flex flex-wrap items-end gap-2">
            <Hidden fields={{ scheduleId, back, seen: books?.at ?? "" }} />
            {BOOKS.map(([k, label]) => (
              <Labelled key={k} label={t(label)}>
                <input name={k} type="number" min={0} max={100000} required defaultValue={books?.[k]} className={fieldClass("w-28")} />
              </Labelled>
            ))}
            <Button type="submit" size="sm">
              {t("examCell.hallSave")}
            </Button>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}

/** What the hall's own sheet says of a student, beside the marks; in red where the mark that stands says otherwise. */
export function HallNote({ t, row }: { t: Translate; row: ExamMarksSheet["rows"][number] }) {
  if (!row.hall) return null;
  const { present, answerBook } = row.hall;
  const other = row.matched && row.absent === present;
  const text = !present ? t("examCell.sheetHallAbsent") : answerBook ? t("examCell.sheetHallBook", { book: answerBook }) : t("examCell.sheetHallNoBook");
  return <span className="block text-xs">{other || !present ? <Badge tone={other ? "danger" : "warn"}>{text}</Badge> : <span className="text-fg-muted">{text}</span>}</span>;
}
