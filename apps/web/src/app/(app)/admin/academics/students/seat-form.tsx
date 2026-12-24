"use client";

import { useState } from "react";
import type { z } from "zod";
import type { seatsSchema } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { useT } from "@/lib/i18n";
import { saveSeatAction } from "../actions";
import { EntryFields } from "./entry-fields";
import { entryKindWords } from "./entry-words";

type Seats = z.infer<typeof seatsSchema>;
type Seat = Seats["seats"][number];
type OfProgramme = { id: string; name: string; programmeId: string };
type Lists = { programmes: { id: string; code: string; durationYears?: number }[]; schemes: OfProgramme[]; divisions: OfProgramme[]; year: number };

/**
 * One student's seat, opened on what the student holds today: saving writes every field, so a form that opened blank
 * reset the entry year, the semester and the division of whoever was given a new roll number. What differs from the
 * seat held is listed before it is saved.
 */
export function SeatForm({ student: first, seats, unseated, list, ...lists }: Lists & Pick<Seats, "seats" | "unseated"> & { student: string; /** The list as it stands on the page, to come back to. */ list: string }) {
  const t = useT();
  const [student, setStudent] = useState(first);
  // A form set back by the browser shows the seat held again, so what is listed as changing starts again with it.
  const [round, setRound] = useState(0);
  const seat = seats.find((s) => s.studentMembershipId === student) ?? null;
  const known = seat !== null || unseated.some((u) => u.studentMembershipId === student);
  return (
    <form id="seat" action={saveSeatAction} onReset={() => { setStudent(first); setRound((n) => n + 1); }} className="grid scroll-mt-24 gap-3 sm:grid-cols-3">
      <input type="hidden" name="list" value={list} />
      <SelectField label={t("academics.colStudent")} name="studentMembershipId" required defaultValue={known ? first : ""} onChange={(e) => setStudent(e.target.value)}>
        <option value="">{t("academics.chooseSeatStudent")}</option>
        {unseated.map((u) => <option key={u.studentMembershipId} value={u.studentMembershipId}>{`${u.name}${u.studentCode ? ` · ${u.studentCode}` : ""}`}</option>)}
        {seats.map((u) => <option key={u.studentMembershipId} value={u.studentMembershipId}>{`${u.name} · ${u.programmeCode}`}</option>)}
      </SelectField>
      {known ? <SeatFields key={`${round} ${student} ${JSON.stringify(seat)}`} student={student} seat={seat} {...lists} /> : null}
    </form>
  );
}

function SeatFields({ student, seat, programmes, schemes, divisions, year }: Lists & { student: string; seat: Seat | null }) {
  const t = useT();
  // An archived programme is not in the list, and its students still sit in it.
  const offered = seat && !programmes.some((p) => p.id === seat.programmeId) ? [{ id: seat.programmeId, code: seat.programmeCode }, ...programmes] : programmes;
  const firstProgramme = offered[0]?.id ?? "";
  const schemeOf = (programmeId: string) => schemes.find((s) => s.programmeId === programmeId)?.id ?? "";
  const [opened] = useState(() => ({
    programmeId: seat?.programmeId ?? firstProgramme,
    schemeId: seat?.schemeId ?? schemeOf(firstProgramme),
    entryYear: String(seat?.entryYear ?? year),
    yearOfStudy: String(seat?.yearOfStudy ?? 1),
    semester: String(seat?.semester ?? 1),
    divisionId: seat?.divisionId ?? "",
    rollNumber: String(seat?.rollNumber ?? ""),
    prn: seat?.prn ?? "",
    // Nobody is taken for a first-year entrant: a new seat starts at "not said" too.
    entryKind: seat?.entryKind ?? "",
    entryYearOfStudy: String(seat?.entryYearOfStudy ?? ""),
  }));
  const [now, setNow] = useState(opened);
  const set = (name: keyof typeof opened) => (e: { target: { value: string } }) => setNow((was) => ({ ...was, [name]: e.target.value }));

  const joined = (year: string) => year || t("academics.entryNotSaid");
  const word = (list: { id: string; name?: string; code?: string }[], id: string) => { const row = list.find((x) => x.id === id); return row?.name ?? row?.code ?? ""; };
  const lines: [string, string, string][] = [
    [t("academics.fieldProgramme"), word(offered, opened.programmeId), word(offered, now.programmeId)],
    [t("academics.fieldScheme"), word(schemes, opened.schemeId), word(schemes, now.schemeId)],
    [t("academics.fieldEntryYear"), opened.entryYear, now.entryYear],
    [t("academics.fieldYearOfStudy"), opened.yearOfStudy, now.yearOfStudy],
    [t("academics.fieldSemester"), opened.semester, now.semester],
    [t("academics.fieldDivision"), word(divisions, opened.divisionId), word(divisions, now.divisionId)],
    // A roll number is a division's: with none chosen, none is kept.
    [t("academics.fieldRoll"), opened.rollNumber, now.divisionId ? now.rollNumber : ""],
    // An emptied number is not erased: the one held stays (academics.ts saveSeat).
    [t("academics.fieldPrn"), opened.prn, now.prn.trim() || opened.prn],
    [t("academics.fieldEntryKind"), entryKindWords(t, opened.entryKind), entryKindWords(t, now.entryKind)],
    [t("academics.fieldEntryYearOfStudy"), joined(opened.entryYearOfStudy), joined(now.entryYearOfStudy)],
  ];
  const changes = lines.filter(([, from, to]) => from !== to);
  return (
    <>
      {/* Whose seat these fields are: the action refuses them for anybody else. */}
      <input type="hidden" name="seatShown" value={student} />
      {/* The way of entry this form opened on: sent back unchanged it is not an answer, and does not undo one a colleague gave meanwhile. */}
      <input type="hidden" name="entryShown" value={`${opened.entryKind}|${opened.entryYearOfStudy}`} />
      <SelectField
        label={t("academics.fieldProgramme")}
        name="programmeId"
        required
        defaultValue={opened.programmeId}
        onChange={(e) => {
          const programmeId = e.target.value;
          setNow((was) => (programmeId === opened.programmeId ? { ...was, programmeId, schemeId: opened.schemeId, divisionId: opened.divisionId } : { ...was, programmeId, schemeId: schemeOf(programmeId), divisionId: "" }));
        }}
      >
        {offered.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
      </SelectField>
      <SelectField key={`scheme ${now.programmeId}`} label={t("academics.fieldScheme")} name="schemeId" required defaultValue={now.schemeId} onChange={set("schemeId")}>
        {schemes.filter((s) => s.programmeId === now.programmeId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </SelectField>
      <TextField label={t("academics.fieldEntryYear")} name="entryYear" type="number" min={2000} max={2100} defaultValue={opened.entryYear} onChange={set("entryYear")} />
      <TextField label={t("academics.fieldYearOfStudy")} name="yearOfStudy" type="number" min={1} max={6} defaultValue={opened.yearOfStudy} onChange={set("yearOfStudy")} />
      <TextField label={t("academics.fieldSemester")} name="semester" type="number" min={1} max={12} defaultValue={opened.semester} onChange={set("semester")} />
      <SelectField key={`division ${now.programmeId}`} label={t("academics.fieldDivision")} name="divisionId" defaultValue={now.divisionId} onChange={set("divisionId")}>
        <option value="">{t("academics.none")}</option>
        {divisions.filter((d) => d.programmeId === now.programmeId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </SelectField>
      <TextField label={t("academics.fieldRoll")} name="rollNumber" type="number" min={1} max={9999} defaultValue={opened.rollNumber} onChange={set("rollNumber")} />
      <TextField label={t("academics.fieldPrn")} name="prn" maxLength={20} hint={t("academics.fieldPrnHint")} defaultValue={opened.prn} onChange={set("prn")} />
      <EntryFields blank={t("academics.entryNotSaid")} years={offered.find((p) => p.id === now.programmeId)?.durationYears ?? 6} kind={now.entryKind} year={now.entryYearOfStudy} onChange={(entryKind, entryYearOfStudy) => setNow((was) => ({ ...was, entryKind, entryYearOfStudy }))} />
      {seat ? (
        <div className="text-sm text-fg-muted sm:col-span-3" aria-live="polite">
          {changes.length ? (
            <>
              <p className="font-medium text-fg">{t("academics.seatChanges")}</p>
              <ul className="list-inside list-disc">{changes.map(([field, from, to]) => <li key={field}>{t("academics.seatChange", { field, from: from || t("academics.none"), to: to || t("academics.none") })}</li>)}</ul>
            </>
          ) : (
            <p>{t("academics.seatNoChange")}</p>
          )}
        </div>
      ) : null}
      <div>
        <Button type="submit">{t("academics.saveSeat")}</Button>
      </div>
    </>
  );
}
