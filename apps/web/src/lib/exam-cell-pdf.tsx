import "server-only";
import path from "node:path";
import React from "react";
import { Document, Font, Image, Page, Path, StyleSheet, Svg, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Translate } from "./i18n/dictionary";
import { encodeQr, qrSvgPath } from "./qr";
import { formatInZone, isoToDisplayDate } from "./dates";
import { readStoredFile } from "./storage";
import type { attendanceSheetData, CourseByParts, documentForPdf, hallTicketForPdf } from "./exam-cell-after";
import { milliText, passMarkMilli } from "./exam-cell-rules";
import { supplementsOf } from "./exam-hall";
import { courseNames, partLines } from "@/components/exam-cell/course-parts";

/**
 * The exam cell's papers as PDFs (module EXAMS, 4 October 2026), in the
 * certificate's manner: Mukta from the bundled files so Devanagari draws,
 * every sentence from the dictionary in the reader's language, nothing
 * worked out here. Drawn on every read from the rows, never stored: a hall
 * ticket (with a box to stick a photograph in, as the college holds none, and
 * a QR to the public check), a hall's attendance sheet, its packing slip, and a grade card, transcript or
 * degree certificate with the signature and seal the paper was issued with.
 */
const FONT_DIR = path.join(process.cwd(), "src", "lib", "pdf-fonts");
let registered = false;
function ensureFonts() {
  if (registered) return;
  Font.register({ family: "Mukta", fonts: [{ src: path.join(FONT_DIR, "Mukta-Regular.ttf") }, { src: path.join(FONT_DIR, "Mukta-Bold.ttf"), fontWeight: 700 }] });
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}

const INK = "#1b1f2a";
const MUTED = "#5b6472";
const LINE = "#d6dce6";
const styles = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 44, paddingHorizontal: 44, fontFamily: ["Mukta", "Helvetica"] as unknown as string, fontSize: 10, color: INK, lineHeight: 1.35 },
  // The page's line height is worked out for its 10 pt text and handed down as that length: the larger name needs its own.
  college: { fontSize: 15, lineHeight: 1.35, fontWeight: 700, textAlign: "center" },
  university: { fontSize: 9, color: MUTED, textAlign: "center" },
  title: { fontSize: 13, fontWeight: 700, textAlign: "center", marginTop: 8, marginBottom: 10 },
  facts: { flexDirection: "row", flexWrap: "wrap", borderWidth: 0.5, borderColor: LINE, padding: 8, marginBottom: 10 },
  fact: { width: "50%", flexDirection: "row", paddingVertical: 1.5 },
  factLabel: { width: "42%", color: MUTED, fontSize: 9 },
  factValue: { width: "58%", fontWeight: 700, fontSize: 9.5 },
  head: { flexDirection: "row", backgroundColor: "#f1f4f8", paddingVertical: 3, paddingHorizontal: 4, fontSize: 8.5, color: MUTED },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE, paddingVertical: 4, paddingHorizontal: 4 },
  cell: { flex: 2 },
  wide: { flex: 5 },
  // A figure ends at its column's right edge: the space keeps it apart from what begins the next column.
  num: { flex: 1.5, textAlign: "right", paddingRight: 8 },
  section: { fontSize: 11, fontWeight: 700, marginTop: 10, marginBottom: 4 },
  summary: { marginTop: 6, flexDirection: "row", justifyContent: "space-between", fontWeight: 700 },
  signatures: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 28 },
  signatureLine: { borderTopWidth: 0.75, borderTopColor: INK, paddingTop: 4, fontSize: 9, color: MUTED, textAlign: "center", width: 170 },
  footer: { position: "absolute", left: 44, right: 44, bottom: 22, fontSize: 7.5, color: MUTED, textAlign: "center" },
  photo: { width: 72, height: 90, borderWidth: 0.75, borderColor: LINE, alignItems: "center", justifyContent: "center" },
  degreeBody: { marginTop: 30, fontSize: 13, textAlign: "center", lineHeight: 1.7 },
});

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value || "—"}</Text>
    </View>
  );
}

function Qr({ text, size }: { text: string; size: number }) {
  const qr = qrSvgPath(encodeQr(text), 2);
  return (
    <Svg width={size} height={size} viewBox={qr.viewBox}>
      <Path d={qr.d} fill="#000000" />
    </Svg>
  );
}

/** The public check's address for a paper: the college's id travels with the code (exam-cell-after.ts `checkExamDocument`). */
export const checkUrl = (origin: string, schoolId: string, code: string) => `${origin}/certificates/exam?school=${encodeURIComponent(schoolId)}&code=${encodeURIComponent(code)}`;

const when = (at: Date | null, timeZone: string) => (at ? formatInZone(at, timeZone, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");

export async function renderHallTicketPdf(doc: Awaited<ReturnType<typeof hallTicketForPdf>>, t: Translate, origin: string): Promise<Buffer> {
  ensureFonts();
  const { ticket, school, papers } = doc;
  let photo: { data: Buffer; format: "png" | "jpg" } | null = null;
  if (doc.photoFileId) {
    const file = await readStoredFile(doc.photoFileId).catch(() => null);
    if (file && (file.mime === "image/png" || file.mime === "image/jpeg")) photo = { data: file.bytes, format: file.mime === "image/png" ? "png" : "jpg" };
  }
  const page = (
    <Document title={t("examCell.ticketTitle")}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.college}>{school.name}</Text>
        {school.affiliatingUniversity ? <Text style={styles.university}>{school.affiliatingUniversity}</Text> : null}
        <Text style={styles.title}>{t("examCell.ticketTitle")} · {ticket.session.name}</Text>
        <View style={{ flexDirection: "row", gap: 12, marginBottom: 10 }}>
          <View style={[styles.facts, { flex: 1, marginBottom: 0 }]}>
            <Fact label={t("examCell.pdfTicketNumber")} value={ticket.universitySeatNo ?? ticket.number} />
            {/* The public check answers with the college's own number, so it stays on the paper beside the university's. */}
            {ticket.universitySeatNo ? <Fact label={t("examCell.pdfOwnNumber")} value={ticket.number} /> : null}
            <Fact label={t("examCell.pdfName")} value={ticket.student.user.name} />
            <Fact label={t("examCell.pdfRoll")} value={ticket.student.studentCode} />
            <Fact label={t("examCell.pdfPrn")} value={doc.prn} />
            <Fact label={t("examCell.pdfProgramme")} value={doc.programme} />
          </View>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF's Image takes no alt; the box is labelled as the photo */}
          <View style={styles.photo}>{photo ? <Image src={photo} style={{ width: 70, height: 88, objectFit: "cover" }} /> : <Text style={{ fontSize: 7, color: MUTED, textAlign: "center" }}>{t("examCell.pdfAffixPhoto")}</Text>}</View>
        </View>
        <View style={styles.head}>
          <Text style={styles.cell}>{t("examCell.pdfCourse")}</Text>
          <Text style={styles.wide}>{t("examCell.pdfCourseName")}</Text>
          <Text style={styles.cell}>{t("examCell.pdfWhen")}</Text>
          <Text style={styles.cell}>{t("examCell.pdfHall")}</Text>
          <Text style={styles.num}>{t("examCell.pdfSeat")}</Text>
        </View>
        {papers.map((p) => (
          <View key={p.code} style={styles.row}>
            <Text style={styles.cell}>
              {p.code}
              {p.kind === "BACKLOG" ? ` (${t("examCell.backlogShort")})` : ""}
            </Text>
            <Text style={styles.wide}>{p.name}</Text>
            <Text style={styles.cell}>{when(p.at, school.timezone)}</Text>
            <Text style={styles.cell}>{p.room ?? "—"}</Text>
            <Text style={styles.num}>{p.seatNo ?? "—"}</Text>
          </View>
        ))}
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 18 }}>
          <View style={{ alignItems: "center" }}>
            <Qr text={checkUrl(origin, ticket.schoolId, ticket.code)} size={80} />
            <Text style={{ fontSize: 7.5, color: MUTED, marginTop: 2 }}>{t("examCell.pdfCheckCode", { code: ticket.code })}</Text>
          </View>
          <Text style={styles.signatureLine}>{t("examCell.pdfControllerSign")}</Text>
        </View>
        <Text style={styles.footer} fixed>
          {t("examCell.pdfTicketFooter")}
        </Text>
      </Page>
    </Document>
  );
  return renderToBuffer(page);
}

/** The number under "Seat number", on every paper of the hall as on the ticket: the university's where it gave one, else the college's own. */
const seatNumber = (s: { form: { ticket: { number: string; universitySeatNo: string | null } | null } }) => s.form.ticket?.universitySeatNo ?? s.form.ticket?.number ?? null;

export async function renderAttendanceSheetPdf(sheet: Awaited<ReturnType<typeof attendanceSheetData>>, t: Translate): Promise<Buffer> {
  ensureFonts();
  const { room, school } = sheet;
  const page = (
    <Document title={t("examCell.sheetTitle")}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.college}>{school.name}</Text>
        <Text style={styles.title}>{t("examCell.sheetTitle")} · {room.session.name}</Text>
        <View style={styles.facts}>
          <Fact label={t("examCell.pdfCourse")} value={`${room.schedule.courseCode} ${room.schedule.courseName}`} />
          <Fact label={t("examCell.pdfWhen")} value={when(room.schedule.at, school.timezone)} />
          <Fact label={t("examCell.pdfHall")} value={room.name} />
          <Fact label={t("examCell.pdfInvigilators")} value={room.invigilation.map((i) => i.staff.user.name).join(", ")} />
        </View>
        <View style={styles.head}>
          <Text style={styles.num}>{t("examCell.pdfSeat")}</Text>
          <Text style={styles.cell}>{t("examCell.pdfTicketNumber")}</Text>
          <Text style={styles.wide}>{t("examCell.pdfName")}</Text>
          <Text style={styles.cell}>{t("examCell.pdfAnswerBook")}</Text>
          <Text style={styles.cell}>{t("examCell.pdfSignature")}</Text>
        </View>
        {room.seats.map((s) => (
          <View key={s.id} style={[styles.row, { minHeight: 22 }]} wrap={false}>
            <Text style={styles.num}>{s.seatNo}</Text>
            <Text style={styles.cell}>{seatNumber(s) ?? "—"}</Text>
            <Text style={styles.wide}>{s.student.user.name}</Text>
            <Text style={styles.cell}>{bookText(s) || " "}</Text>
            <Text style={styles.cell}>{s.present === false ? t("examCell.hallAbsent") : " "}</Text>
          </View>
        ))}
        <View style={styles.summary}>
          <Text>{t("examCell.pdfSeated", { count: room.seats.length })}</Text>
          <Text>{room.seats.length > 0 && room.seats.every((s) => s.present !== null) ? t("examCell.pdfPresentAbsentCount", sat(room.seats)) : t("examCell.pdfPresentAbsent")}</Text>
        </View>
        <View style={styles.signatures}>
          <Text style={styles.signatureLine}>{t("examCell.pdfInvigilatorSign")}</Text>
          <Text style={styles.signatureLine}>{t("examCell.pdfControllerSign")}</Text>
        </View>
      </Page>
    </Document>
  );
  return renderToBuffer(page);
}

/** An answer book's number with its supplements after it: "123456 + S41, S42". */
const bookText = (s: { answerBook: string | null; supplementsJson: string | null }) => [s.answerBook, supplementsOf(s.supplementsJson).join(", ")].filter(Boolean).join(" + ");
const sat = (seats: readonly { present: boolean | null }[]) => ({ present: seats.filter((s) => s.present === true).length, absent: seats.filter((s) => s.present === false).length });

/**
 * A closed hall's packing slip, which goes on the packet: each answer book in the order of the seats, who was absent, and
 * how many books and supplements are inside. By seat number alone, without names: the packet goes on to be assessed.
 */
export async function renderPackingSlipPdf(sheet: Awaited<ReturnType<typeof attendanceSheetData>>, t: Translate): Promise<Buffer> {
  ensureFonts();
  const { room, school } = sheet;
  const present = room.seats.filter((s) => s.present === true);
  const absent = room.seats.filter((s) => s.present === false);
  const page = (
    <Document title={t("examCell.slipTitle")}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.college}>{school.name}</Text>
        <Text style={styles.title}>{t("examCell.slipTitle")} · {room.session.name}</Text>
        <View style={styles.facts}>
          <Fact label={t("examCell.pdfCourse")} value={`${room.schedule.courseCode} ${room.schedule.courseName}`} />
          <Fact label={t("examCell.pdfWhen")} value={when(room.schedule.at, school.timezone)} />
          <Fact label={t("examCell.pdfHall")} value={room.name} />
          <Fact label={t("examCell.pdfInvigilators")} value={room.invigilation.map((i) => i.staff.user.name).join(", ")} />
          <Fact label={t("examCell.slipClosed")} value={when(room.closedAt, school.timezone)} />
          <Fact label={t("examCell.slipPresent")} value={t("examCell.pdfPresentAbsentCount", sat(room.seats))} />
          <Fact label={t("examCell.slipBooks")} value={String(present.filter((s) => s.answerBook).length)} />
          <Fact label={t("examCell.slipSupplements")} value={String(present.reduce((a, s) => a + supplementsOf(s.supplementsJson).length, 0))} />
        </View>
        <View style={styles.head} fixed>
          <Text style={styles.num}>{t("examCell.pdfSeat")}</Text>
          <Text style={styles.cell}>{t("examCell.pdfTicketNumber")}</Text>
          <Text style={styles.cell}>{t("examCell.pdfAnswerBook")}</Text>
          <Text style={styles.wide}>{t("examCell.supplements")}</Text>
        </View>
        {present.map((s) => (
          <View key={s.id} style={styles.row} wrap={false}>
            <Text style={styles.num}>{s.seatNo}</Text>
            <Text style={styles.cell}>{seatNumber(s) ?? "—"}</Text>
            <Text style={styles.cell}>{s.answerBook ?? t("examCell.slipNoNumber")}</Text>
            <Text style={styles.wide}>{supplementsOf(s.supplementsJson).join(", ") || "—"}</Text>
          </View>
        ))}
        <Text style={styles.section}>{t("examCell.slipAbsent", { count: absent.length })}</Text>
        <Text>{absent.map((s) => seatNumber(s) ?? t("examCell.seatNo", { seat: s.seatNo })).join(", ") || "—"}</Text>
        <View style={styles.signatures} wrap={false}>
          <Text style={styles.signatureLine}>{t("examCell.pdfInvigilatorSign")}</Text>
          <Text style={styles.signatureLine}>{t("examCell.pdfControllerSign")}</Text>
        </View>
      </Page>
    </Document>
  );
  return renderToBuffer(page);
}

const KIND_TITLE = { GRADE_CARD: "examCell.docGradeCard", TRANSCRIPT: "examCell.docTranscript", DEGREE: "examCell.docDegree" } as const;
const CLASS_KEY = { DISTINCTION: "examCell.classDISTINCTION", FIRST: "examCell.classFIRST", HIGHER_SECOND: "examCell.classHIGHER_SECOND", SECOND: "examCell.classSECOND", PASS: "examCell.classPASS" } as const;
const clsText = (cls: string | null, t: Translate) => (cls && cls in CLASS_KEY ? t(CLASS_KEY[cls as keyof typeof CLASS_KEY]) : "—");

/** A term's class or, where it has none, its result in words. */
const TERM_STATUS_KEY = { PASS: "examCell.resultPASS", ATKT: "examCell.resultATKT", FAIL: "examCell.resultFAIL" } as const;
const termText = (term: { cls: string | null; status: string }, t: Translate) => (!term.cls && term.status in TERM_STATUS_KEY ? t(TERM_STATUS_KEY[term.status as keyof typeof TERM_STATUS_KEY]) : clsText(term.cls, t));

/** A course's marks under its line: its total, with its pass mark where it fell short, then each head with its parts, and each part under none. */
const marksLines = (t: Translate, m: CourseByParts): string[] => [m.total?.met === false ? t("examCell.totalNeeds", { marks: milliText(m.totalMilli), of: milliText(m.maxMilli), needed: milliText(passMarkMilli(m.maxMilli, m.total.minPercent)) }) : t("examCell.partPlain", { name: t("examCell.colTotal"), marks: milliText(m.totalMilli), of: milliText(m.maxMilli) }), ...partLines(t, m).map((x) => (x.under.length ? `${x.line} (${x.under.map((p) => p.line).join("; ")})` : x.line))];

/** "Minor in Data Science, 18 credits": what a degree certificate and a transcript name beside the degree. */
const TRACK_WORDS: Record<string, "academics.trackMINOR" | "academics.trackHONOURS" | "academics.trackHONOURS_RESEARCH"> = { MINOR: "academics.trackMINOR", HONOURS: "academics.trackHONOURS", HONOURS_RESEARCH: "academics.trackHONOURS_RESEARCH" };
const trackWords = (x: { kind: string; name: string; credits: number }, t: Translate) => t("examCell.pdfTrack", { track: t("academics.trackTitle", { kind: t(TRACK_WORDS[x.kind] ?? "academics.trackMINOR"), name: x.name }), credits: x.credits });

/** The degree's sentence: no class where the programme gives none by its average, and no average where there is none. */
function degreeText(data: Paper["data"], t: Translate): string {
  const said = { name: data.student.name, programme: data.student.programme ?? "—", year: data.yearOfPassing ?? "—" };
  if (data.noDegree) {
    if (data.classBy !== "PERCENT") return t("examCell.awardText", { ...said, cgpa: data.cgpa?.toFixed(2) ?? "—", cls: clsText(data.cls, t) });
    return data.cgpa === null ? t("examCell.awardTextPlain", said) : t("examCell.awardTextNoClass", { ...said, cgpa: data.cgpa.toFixed(2) });
  }
  if (data.classBy !== "PERCENT") return t("examCell.degreeText", { ...said, cgpa: data.cgpa?.toFixed(2) ?? "—", cls: clsText(data.cls, t) });
  return data.cgpa === null ? t("examCell.degreeTextPlain", said) : t("examCell.degreeTextNoClass", { ...said, cgpa: data.cgpa.toFixed(2) });
}

type Paper = Pick<Awaited<ReturnType<typeof documentForPdf>>, "row" | "data" | "zone">;

/** One exam paper's page, on its own or among a class's. */
function examDocumentPage({ row, data, zone }: Paper, t: Translate, origin: string) {
  const signatures = (
    <View style={styles.signatures} wrap={false}>
      <View style={{ alignItems: "center" }}>
        <Qr text={checkUrl(origin, row.schoolId, row.code)} size={70} />
        <Text style={{ fontSize: 7.5, color: MUTED, marginTop: 2 }}>{t("examCell.pdfCheckCode", { code: row.code })}</Text>
      </View>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF's Image takes no alt */}
      <View style={{ width: 64, alignItems: "center" }}>{row.sealPng && row.sealPng.length > 0 ? <Image src={{ data: Buffer.from(row.sealPng), format: "png" }} style={{ width: 60, height: 60, objectFit: "contain" }} /> : null}</View>
      <View style={{ alignItems: "center" }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF's Image takes no alt */}
        <View style={{ height: 40, justifyContent: "flex-end" }}>{row.signaturePng && row.signaturePng.length > 0 ? <Image src={{ data: Buffer.from(row.signaturePng), format: "png" }} style={{ maxHeight: 38, maxWidth: 150, objectFit: "contain" }} /> : null}</View>
        <Text style={styles.signatureLine}>{t("examCell.pdfControllerSign")}</Text>
      </View>
    </View>
  );
  const header = (
    <>
      <Text style={styles.college}>{data.college.name}</Text>
      {data.college.university ? <Text style={styles.university}>{data.college.autonomous ? t("examCell.pdfAutonomousUnder", { university: data.college.university }) : data.college.university}</Text> : null}
      <Text style={styles.title}>{t(data.noDegree ? "examCell.docAward" : KIND_TITLE[data.kind])}</Text>
      <View style={styles.facts}>
        <Fact label={t("examCell.pdfSerial")} value={row.serial} />
        <Fact label={t("examCell.pdfName")} value={data.student.name} />
        <Fact label={t("examCell.pdfRoll")} value={data.student.code} />
        <Fact label={t("examCell.pdfPrn")} value={data.student.prn} />
        <Fact label={t("examCell.pdfProgramme")} value={data.student.programme} />
        <Fact label={t("examCell.pdfIssued")} value={formatInZone(row.issuedAt, zone, { day: "numeric", month: "short", year: "numeric" })} />
      </View>
    </>
  );
  const body =
    data.kind === "DEGREE" ? (
      <>
        <Text style={styles.degreeBody}>{degreeText(data, t)}</Text>
        {(data.tracks ?? []).map((x) => (
          <Text key={`${x.kind}${x.name}`} style={[styles.degreeBody, { marginTop: 8 }]}>{t("examCell.pdfDegreeTrack", { track: trackWords(x, t) })}</Text>
        ))}
      </>
    ) : (
      <>
        {data.terms.map((term, i) => (
          // With the marks by part a term can be longer than a page: then its courses stay whole, and not the term.
          <View key={`${term.sessionName}-${i}`} wrap={term.courses.some((c) => c.marks)}>
            <Text style={styles.section} minPresenceAhead={60}>{term.sessionName}</Text>
            <View style={styles.head}>
              <Text style={styles.cell}>{t("examCell.pdfCourse")}</Text>
              <Text style={styles.wide}>{t("examCell.pdfCourseName")}</Text>
              <Text style={styles.num}>{t("examCell.pdfCredits")}</Text>
              <Text style={styles.num}>{t("examCell.pdfGrade")}</Text>
              <Text style={styles.num}>{t("examCell.pdfPoints")}</Text>
            </View>
            {term.courses.map((c) => (
              <View key={c.code} wrap={false} style={c.marks ? { borderBottomWidth: 0.5, borderBottomColor: LINE } : undefined}>
                <View style={c.marks ? [styles.row, { borderBottomWidth: 0, paddingBottom: 1 }] : styles.row}>
                  <Text style={styles.cell}>{c.code}</Text>
                  <Text style={styles.wide}>{[c.name, c.fromSession ? t("examCell.pdfFromSession", { session: c.fromSession }) : null, c.distinction ? t("examCell.subjectDistinction") : null].filter(Boolean).join(" · ")}</Text>
                  <Text style={styles.num}>{c.credits}</Text>
                  <Text style={styles.num}>{c.grade}</Text>
                  <Text style={styles.num}>{c.points}</Text>
                </View>
                {c.marks ? (
                  <View style={{ paddingHorizontal: 4, paddingBottom: 4 }}>
                    {marksLines(t, c.marks).map((line, k) => (
                      <Text key={k} style={{ fontSize: 8.5, color: MUTED }}>{line}</Text>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
            {term.barred ? <Text style={{ fontSize: 8.5, paddingHorizontal: 4, paddingTop: 4 }}>{t("examCell.barredInTerm", { courses: courseNames(term.barred) })}</Text> : null}
            {term.notEntered ? <Text style={{ fontSize: 8.5, paddingHorizontal: 4, paddingTop: 4 }}>{t("examCell.notEnteredInTerm", { courses: courseNames(term.notEntered) })}</Text> : null}
            <View style={styles.summary} wrap={false}>
              <Text>{t("examCell.pdfSgpa", { sgpa: term.sgpa?.toFixed(2) ?? "—" })}</Text>
              {term.oldPaperCredits ? null : <Text>{t("examCell.pdfCreditsEarned", { credits: term.credits })}</Text>}
              {term.percentMilli === undefined ? null : <Text>{t("examCell.percentOfMarks", { percent: (Math.floor(term.percentMilli / 10) / 100).toFixed(2) })}</Text>}
              <Text>{termText(term, t)}</Text>
            </View>
            {term.oldPaperCredits ? <Text style={{ fontSize: 8.5 }}>{[t("examCell.creditsOwn", { credits: term.credits }), t("examCell.creditsOld", { credits: term.oldPaperCredits })].join(" · ")}</Text> : null}
          </View>
        ))}
        <View style={[styles.summary, { marginTop: 14, borderTopWidth: 0.75, borderTopColor: INK, paddingTop: 6 }]}>
          <Text>{t("examCell.pdfCgpa", { cgpa: data.cgpa?.toFixed(2) ?? "—" })}</Text>
          <Text>{t("examCell.pdfCreditsEarned", { credits: data.creditsEarned })}</Text>
          {data.internshipCredits ? <Text>{t("examCell.pdfInternshipCredits", { credits: data.internshipCredits })}</Text> : null}
        </View>
        {(data.tracks ?? []).map((x) => (
          <Text key={`${x.kind}${x.name}`} style={{ marginTop: 4 }}>{t("examCell.pdfTrackDone", { track: trackWords(x, t), date: x.finishedOn ? isoToDisplayDate(x.finishedOn) : "—" })}</Text>
        ))}
        {data.activityPoints ? <Text style={{ marginTop: 4 }}>{t(data.activityPoints.target === null ? "examCell.pdfActivityPoints" : "examCell.pdfActivityPointsOf", { n: data.activityPoints.total, asked: data.activityPoints.target ?? "" })}</Text> : null}
        {data.besideCredits ? <Text style={{ marginTop: 4 }}>{t("examCell.pdfBesideCredits", { credits: data.besideCredits })}</Text> : null}
      </>
    );
  return (
    <Page key={row.id} size="A4" style={styles.page}>
      {header}
      {body}
      {signatures}
      <Text style={styles.footer} fixed>
        {t("examCell.pdfDocFooter")}
      </Text>
    </Page>
  );
}

export async function renderExamDocumentPdf(paper: Paper, t: Translate, origin: string): Promise<Buffer> {
  ensureFonts();
  return renderToBuffer(<Document title={t(paper.data.noDegree ? "examCell.docAward" : KIND_TITLE[paper.data.kind])}>{examDocumentPage(paper, t, origin)}</Document>);
}

/** A class's grade cards in one file, each starting on a page of its own. */
export async function renderExamDocumentsPdf(papers: readonly Paper[], t: Translate, origin: string): Promise<Buffer> {
  ensureFonts();
  return renderToBuffer(<Document title={t("examCell.docGradeCard")}>{papers.map((p) => examDocumentPage(p, t, origin))}</Document>);
}
