"use server";

import {
  allocationSaveSchema,
  convocationBuildSchema,
  examDocumentIssueSchema,
  gradeCardsClassSchema,
  examDocumentRevokeSchema,
  examBooksSaveSchema,
  examFormDecideSchema,
  examHallSaveSchema,
  examMarkCorrectSchema,
  examMarksImportSchema,
  examMissedPaperBackSchema,
  examReleaseSchema,
  examResultDelaySchema,
  examRoomSaveSchema,
  examScheduleSaveSchema,
  examSeatNumbersSchema,
  examSeatOneSchema,
  examSessionSaveSchema,
  examWithholdSchema,
  graceDecideSchema,
  graceProposeSchema,
  invigilationAssignSchema,
  invigilationSwapSchema,
  latePaperAddSchema,
  latePaperBackSchema,
  malpracticeDecideSchema,
  malpracticeReportSchema,
  myUnfairWriteSchema,
  unfairWriteSchema,
  moderationNoteSchema,
  myBacklogAddSchema,
  myRevaluationAskSchema,
  paperAssignSchema,
  paperModerateSchema,
  remunerationSaveSchema,
  revaluationDecideSchema,
} from "@edulink/contracts";
import { redirect } from "next/navigation";
import { parseRupees } from "@edulink/i18n";
import { requireApiUser } from "@/lib/tenancy";
import { getT } from "@/lib/i18n/server";
import { answerForm } from "@/lib/form-action";
import { RuleRefusal } from "@/lib/rule-refusal";
import { afterResponse } from "@/lib/after-response";
import { isDateKey, zonedStartOfDay } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import type { FieldMap, FormState } from "@/lib/form-state";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { assignInvigilator, buildSeating, createSession, decideForm, generateForms, issueHallTickets, markDutyDone, saveRemuneration, saveRoom, saveSchedule, setSessionStatus, submitForm, swapInvigilator, updateSession } from "@/lib/exam-cell";
import { addModerationNote, correctMark, decideGrace, enterMarks, importMarks, importReport, proposeGrace, publishRun, refuseUnconfirmed, runResults } from "@/lib/exam-cell-marks";
import { addBacklog, addLatePaper, askRevaluation, assignPaper, buildConvocation, buildPrintingLists, decideRevaluation, gradeCardsForPdf, issueDocument, issueGradeCards, moderatePaper, pushCredits, returnAllocation, revokeDocument, saveAllocation, saveControllerSignature, submitPaper, takeLatePaperBack } from "@/lib/exam-cell-after";
import { dropTakenBack, openMissedPapers, takeMissedBack } from "@/lib/exam-missed-papers";
import { saveResultDelay } from "@/lib/exam-result-days";
import { saveSeatNumbers, seatNumbersReport } from "@/lib/exam-seat-numbers";
import { holdResult, releaseResult } from "@/lib/exam-withheld";
import { saveBooks, saveHall, seatOne } from "@/lib/exam-hall";
import { casePage, decideMalpractice, reportMalpractice, writeMyUnfair, writeUnfair } from "@/lib/exam-unfair";
import { withPaper } from "@/lib/form-paper";

/**
 * The exam cell's forms (module EXAMS, 4 Oct 2026): every one posts here with
 * a `back` path — the page it came from — and returns there with ?ok= or
 * ?error= carrying a sentence in the reader's language. Who may do what is
 * decided in src/lib/exam-cell*.ts, as it is for the /api/v1 doors, so the
 * page and the phone are held to the same rules.
 */

const BACK = /^\/(exam-cell|student\/exams|faculty\/exams|parent\/results)(\/[\w-]*)*$/;

function backOf(formData: FormData): string {
  const raw = String(formData.get("back") ?? "");
  const [path, query = ""] = raw.split("?");
  if (!path || !BACK.test(path)) return "/exam-cell";
  const keep = new URLSearchParams(query);
  keep.delete("ok");
  keep.delete("error");
  const q = keep.toString();
  return q ? `${path}?${q}` : path;
}

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();
const num = (formData: FormData, name: string) => {
  const v = str(formData, name);
  return v === "" ? NaN : Number(v);
};
const rupees = (formData: FormData, name: string) => {
  const v = str(formData, name);
  return v === "" ? 0 : (parseRupees(v) ?? NaN);
};
/** A datetime-local field, on the college's own clock, as an ISO instant. */
const instant = (formData: FormData, name: string, zone: string) => {
  const v = str(formData, name);
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(v);
  if (!m || !isDateKey(m[1]!) || Number(m[2]) > 23 || Number(m[3]) > 59) return "bad";
  return new Date(zonedStartOfDay(m[1]!, zone).getTime() + (Number(m[2]) * 60 + Number(m[3])) * 60_000).toISOString();
};

type Done = TranslationKey | { key: TranslationKey; vars: Record<string, string | number> } | { key: TranslationKey; note: { key: TranslationKey; vars: Record<string, string | number> } } | { text: string; stays?: boolean } | null;
/** A form the action could not read: the box it is about when the action knows it, the schema's error as the cause when it came from one (lib/form-state.ts reads both). */
class FormError extends Error {
  override name = "FormError";
  constructor(
    readonly formField?: string,
    cause?: unknown,
  ) {
    super("form", cause === undefined ? undefined : { cause });
  }
}

/**
 * Every form answers in place (A3-journeys-27, risks batch): through
 * <ActionForm>, a refusal keeps what was typed and sits under the box it is
 * about (lib/form-state.ts), a done is a toast and the page it came from is
 * refreshed. Nothing redirects with ?error= any more.
 */
async function run(previous: FormState, formData: FormData, work: (ctx: ActiveContext) => Promise<Done>, fields?: FieldMap): Promise<FormState> {
  return answerForm(previous, formData, async () => work(await requireApiUser()), { revalidate: [backOf(formData)], fields });
}

function parsed<T>(result: { success: true; data: T } | { success: false; error?: unknown }): T {
  if (!result.success) throw new FormError(undefined, result.error);
  return result.data;
}

function sessionInput(formData: FormData, zone: string) {
  const opens = instant(formData, "formOpensAt", zone);
  const closes = instant(formData, "formClosesAt", zone);
  if (opens === "bad" || closes === "bad") throw new FormError(opens === "bad" ? "formOpensAt" : "formClosesAt");
  const slabs = [1, 2, 3]
    .map((i) => ({ fromDateKey: str(formData, `slabFrom${i}`), paise: rupees(formData, `slabFee${i}`) }))
    .filter((s) => s.fromDateKey !== "");
  return parsed(
    examSessionSaveSchema.safeParse({
      name: str(formData, "name"),
      kind: str(formData, "kind") || "REGULAR",
      termId: str(formData, "termId"),
      formOpensAt: opens,
      formClosesAt: closes,
      feePerCoursePaise: rupees(formData, "feePerCourse"),
      feePerBacklogPaise: rupees(formData, "feePerBacklog"),
      photocopyFeePaise: rupees(formData, "photocopyFee"),
      revalFeePaise: rupees(formData, "revalFee"),
      lateFeeSlabs: slabs,
      feeHeadId: str(formData, "feeHeadId") || null,
    }),
  );
}

/* --------------------------------------------------------------- sessions */

/** The session form's boxes by the schema's names (the fees are typed in rupees and checked in paise). */
const SESSION_FIELDS: FieldMap = {
  feePerCoursePaise: "feePerCourse",
  feePerBacklogPaise: "feePerBacklog",
  photocopyFeePaise: "photocopyFee",
  revalFeePaise: "revalFee",
  "lateFeeSlabs.0.paise": "slabFee1",
  "lateFeeSlabs.0.fromDateKey": "slabFrom1",
  lateFeeSlabs: "slabFrom1",
};

/** A new session answers in place (A3-journeys-27): a bad fee or date keeps the form as typed and is said under its box. */
export async function createSessionAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(
    previous,
    formData,
    async () => {
      const ctx = await requireApiUser();
      const input = sessionInput(formData, await schoolZone(ctx.schoolId));
      await createSession(ctx, input);
      return { key: "examCell.sessionCreated", vars: { name: input.name } };
    },
    { revalidate: [backOf(formData)], fields: SESSION_FIELDS },
  );
}

export async function updateSessionAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await updateSession(ctx, str(formData, "sessionId"), sessionInput(formData, await schoolZone(ctx.schoolId)));
    return "examCell.sessionSaved";
  });
}

export async function sessionStatusAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const status = str(formData, "status");
    if (status !== "FORMS" && status !== "CONDUCT" && status !== "ASSESSMENT" && status !== "CLOSED") throw new FormError();
    await setSessionStatus(ctx, str(formData, "sessionId"), status);
    return "examCell.statusMoved";
  });
}

export async function generateFormsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await generateForms(ctx, str(formData, "sessionId"));
    return { key: "examCell.formsGenerated", vars: { count: r.count ?? 0 } };
  });
}

export async function submitFormAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await submitForm(ctx, str(formData, "formId"));
    return r.count ? "examCell.formSubmittedWithout" : "examCell.formSubmitted";
  });
}

export async function decideFormAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const approve = str(formData, "approve") === "1";
    const read = examFormDecideSchema.safeParse({ approve, waiveFee: str(formData, "waiveFee") === "1", reason: str(formData, "reason") || undefined });
    // The schema's one rule of its own: a refusal and a waiver each need a reason. Its bare "not valid" did not say so.
    if (read.error?.issues[0]?.message === "reason") throw new RuleRefusal(approve ? "examCell.refuseWaiveNeedsReason" : "examCell.refuseNeedsReason", 422, undefined, "reason");
    const input = parsed(read);
    await decideForm(ctx, str(formData, "formId"), input);
    return approve ? "examCell.formApproved" : str(formData, "sendBack") ? "examCell.formSentBack" : "examCell.formRefused";
  });
}

/** An old paper past its last day, by the university's order: the student and the paper are one choice, "student|course". */
export async function addLatePaperAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx) => {
      const [studentMembershipId, courseId] = str(formData, "paper").split("|");
      const r = await addLatePaper(ctx, str(formData, "sessionId"), parsed(latePaperAddSchema.safeParse({ studentMembershipId, courseId, order: { number: str(formData, "orderNumber"), day: str(formData, "orderDay") } })));
      return r.count ? "examCell.lateAddedBack" : "examCell.lateAdded";
    },
    { studentMembershipId: "paper", courseId: "paper", "order.number": "orderNumber", "order.day": "orderDay" },
  );
}

/** An order put on the wrong student's form, taken back. */
export async function takeLatePaperBackAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await takeLatePaperBack(ctx, str(formData, "sessionId"), parsed(latePaperBackSchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId"), courseId: str(formData, "courseId") })));
    return r.count ? "examCell.lateBackDoneAgain" : "examCell.lateBackDone";
  });
}

/* -------------------------------------------------------------- logistics */

export async function saveScheduleAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const at = instant(formData, "at", await schoolZone(ctx.schoolId));
    if (!at || at === "bad") throw new FormError();
    const r = await saveSchedule(ctx, str(formData, "sessionId"), parsed(examScheduleSaveSchema.safeParse({ courseId: str(formData, "courseId"), at, durationMin: num(formData, "durationMin") || 180 })));
    const key = r.count ? "examCell.scheduleSavedUnseated" : "examCell.scheduleSaved";
    // The move stands; whoever now has two duties at once is named, and that stays on the page.
    return r.clashes ? { key, note: { key: "examCell.scheduleDutyClash", vars: { people: [...new Set(r.clashes.map((x) => x.name))].join(", ") } } } : key;
  });
}

export async function saveRoomAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveRoom(ctx, str(formData, "sessionId"), parsed(examRoomSaveSchema.safeParse({ scheduleId: str(formData, "scheduleId"), name: str(formData, "name"), capacity: num(formData, "capacity") })));
    return "examCell.roomSaved";
  });
}

export async function buildSeatingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await buildSeating(ctx, str(formData, "sessionId"), str(formData, "scheduleId") || undefined);
    return r.count ? { key: "examCell.seatingLeft", vars: { count: r.count } } : "examCell.seatingBuilt";
  });
}

/**
 * A hall's attendance: only the seats whose boxes differ from what the page showed (`was_`) are sent, so a seat another
 * invigilator marked meanwhile is left alone. A number typed with nothing chosen beside it says the student is present.
 */
export async function saveHallAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const act = str(formData, "act");
    const marks = formData.getAll("seat").flatMap((raw) => {
      const seatId = String(raw);
      const was = JSON.parse(str(formData, `was_${seatId}`) || "{}") as { mark?: string; book?: string; more?: string; seen?: string | null };
      const [book, more] = [str(formData, `book_${seatId}`), str(formData, `more_${seatId}`)];
      const chosen = str(formData, `mark_${seatId}`);
      const mark = chosen === "" && book ? "P" : chosen;
      if (mark === (was.mark ?? "") && book === (was.book ?? "") && more === (was.more ?? "")) return [];
      return [{ seatId, present: mark === "" ? null : mark === "P", answerBook: book || null, supplements: more.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean), seen: was.seen ?? null }];
    });
    const input = parsed(examHallSaveSchema.safeParse({ act: act === "CLOSE" ? "CLOSE" : "SAVE", restPresent: act === "REST", marks }));
    const r = await saveHall(ctx, str(formData, "examRoomId"), input);
    return act === "CLOSE" ? "examCell.hallClosedDone" : { key: "examCell.hallSaved", vars: { count: r.count ?? 0 } };
  });
}

export async function reopenHallAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveHall(ctx, str(formData, "examRoomId"), parsed(examHallSaveSchema.safeParse({ act: "REOPEN", reason: str(formData, "reason") })));
    return "examCell.hallReopened";
  });
}

export async function seatOneAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await seatOne(ctx, str(formData, "scheduleId"), parsed(examSeatOneSchema.safeParse({ examRoomId: str(formData, "examRoomId"), studentMembershipId: str(formData, "studentMembershipId") })));
    return "examCell.seatOneDone";
  });
}

export async function saveBooksAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const input = parsed(examBooksSaveSchema.safeParse({ received: num(formData, "received"), used: num(formData, "used"), spoilt: num(formData, "spoilt"), left: num(formData, "left") }));
    await saveBooks(ctx, str(formData, "scheduleId"), input, str(formData, "seen") || null);
    return "examCell.booksSaved";
  });
}

export async function issueTicketsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await issueHallTickets(ctx, str(formData, "sessionId"));
    return { key: "examCell.ticketsIssued", vars: { count: r.count ?? 0 } };
  });
}

export async function assignInvigilatorAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await assignInvigilator(ctx, str(formData, "sessionId"), parsed(invigilationAssignSchema.safeParse({ examRoomId: str(formData, "examRoomId"), staffMembershipId: str(formData, "staffMembershipId") })));
    return "examCell.dutyAssigned";
  });
}

export async function swapInvigilatorAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await swapInvigilator(ctx, str(formData, "invigilationId"), parsed(invigilationSwapSchema.safeParse({ staffMembershipId: str(formData, "staffMembershipId"), note: str(formData, "note") })));
    return "examCell.dutySwapped";
  });
}

export async function dutyDoneAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await markDutyDone(ctx, str(formData, "invigilationId"));
    return "examCell.dutyDone";
  });
}

/** A case recorded opens on its own page, where the next step is entered. */
export async function reportMalpracticeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const made = await reportMalpractice(
      ctx,
      str(formData, "sessionId"),
      parsed(malpracticeReportSchema.safeParse({ scheduleId: str(formData, "scheduleId"), studentMembershipId: str(formData, "studentMembershipId"), note: str(formData, "note"), offenceCode: str(formData, "offenceCode") || undefined, squadVisitId: str(formData, "squadVisitId") || undefined })),
    );
    return redirect(casePage(made.id!));
  });
}

export async function decideMalpracticeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await withPaper(ctx, formData, (fileId) =>
      decideMalpractice(ctx, str(formData, "malpracticeId"), parsed(malpracticeDecideSchema.safeParse({ decision: str(formData, "decision"), note: str(formData, "note"), onDay: str(formData, "onDay") || undefined, fileId, again: str(formData, "again") === "yes" || undefined, onAppeal: str(formData, "onAppeal") === "yes" || undefined }))),
    );
    return "examCell.malpracticeDecided";
  });
}

/** A step of a case. Who sits at a hearing is typed one person to a line, the role after the first comma. */
export async function unfairStepAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const members = str(formData, "members")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => (line.includes(",") ? { name: line.slice(0, line.indexOf(",")), role: line.slice(line.indexOf(",") + 1) } : { name: line, role: "" }));
    await withPaper(ctx, formData, (fileId) => writeUnfair(ctx, str(formData, "malpracticeId"), parsed(unfairWriteSchema.safeParse({ act: "STEP", kind: str(formData, "kind"), onDay: str(formData, "onDay"), text: str(formData, "text"), members, fileId }))));
    return "examCell.unfairStepSaved";
  });
}

export async function unfairStrikeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await writeUnfair(ctx, str(formData, "malpracticeId"), parsed(unfairWriteSchema.safeParse({ act: "STRIKE", stepId: str(formData, "stepId"), reason: str(formData, "reason"), otherStudent: str(formData, "otherStudent") === "yes" || undefined })));
    return "examCell.unfairStruck";
  });
}

export async function unfairReportAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await writeUnfair(ctx, str(formData, "malpracticeId"), parsed(unfairWriteSchema.safeParse({ act: "REPORT", offenceCode: str(formData, "offenceCode") || undefined, note: formData.has("note") ? str(formData, "note") : undefined })));
    return "examCell.unfairReportSaved";
  });
}

export async function unfairHoldAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await writeUnfair(ctx, str(formData, "malpracticeId"), parsed(unfairWriteSchema.safeParse({ act: "HOLD", hold: str(formData, "hold") || null })));
    return "examCell.unfairHoldSaved";
  });
}

/** The student's reply to a notice, or their appeal. */
export async function myUnfairAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const act = str(formData, "act");
    await withPaper(ctx, formData, (fileId) => writeMyUnfair(ctx, parsed(myUnfairWriteSchema.safeParse({ malpracticeId: str(formData, "malpracticeId"), act, text: str(formData, "text"), fileId }))));
    return act === "APPEAL" ? "examCell.unfairAppealSent" : "examCell.unfairReplySent";
  });
}

export async function saveRemunerationAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveRemuneration(ctx, str(formData, "sessionId"), parsed(remunerationSaveSchema.safeParse({ staffMembershipId: str(formData, "staffMembershipId"), kind: str(formData, "kind"), count: num(formData, "count"), ratePaise: rupees(formData, "rate") })));
    return "examCell.remunerationSaved";
  });
}

/* ------------------------------------------------------------------ marks */

export async function enterMarksAction(previous: FormState, formData: FormData): Promise<FormState> {
  // A mark refused is the box it was typed in: the library names the entry by its place in the list sent.
  const boxOf: FieldMap = {};
  return run(previous, formData, async (ctx) => {
    const ids = formData.getAll("studentMembershipId").map(String);
    // A course with its own table has one box for each examination part, named by the part's key.
    const parts = formData.getAll("partKey").map(String);
    const boxes = parts.length ? ids.flatMap((id) => parts.map((partKey) => ({ id, name: `marks_${id}_${partKey}`, partKey }))) : ids.map((id) => ({ id, name: `marks_${id}`, partKey: undefined }));
    const entries = boxes
      .map(({ id, name, partKey }) => {
        const raw = str(formData, name).toUpperCase();
        if (raw === "") return null;
        const of = { studentMembershipId: id, ...(partKey ? { partKey } : {}) };
        if (raw === "AB") return { ...of, marks: null, absent: true };
        return { ...of, marks: Number(raw), absent: false };
      })
      .filter((e): e is { studentMembershipId: string; partKey?: string; marks: number | null; absent: boolean } => e !== null);
    if (entries.length === 0) throw new FormError();
    entries.forEach((e, i) => (boxOf[`entries.${i}.marks`] = `marks_${e.studentMembershipId}${e.partKey ? `_${e.partKey}` : ""}`));
    const r = await enterMarks(ctx, str(formData, "sessionId"), { courseId: str(formData, "courseId"), entries: entries.map((e) => ({ ...e, marks: e.marks !== null && Number.isNaN(e.marks) ? -1 : e.marks })) });
    return { key: "examCell.marksEntered", vars: { matched: r.matched, mismatched: r.mismatched, pending: r.pending } };
  }, boxOf);
}

export async function importMarksAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const input = parsed(examMarksImportSchema.safeParse({ text: str(formData, "text") }));
    const r = await importMarks(ctx, str(formData, "sessionId"), input.text);
    // The counts and each row not written with its reason (A3-journeys-17).
    return { text: importReport(await getT(), r), stays: r.unmatched.length + (r.totalsUnread?.length ?? 0) + (r.internalsKept?.length ?? 0) > 0 };
  });
}

export async function seatNumbersAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const input = parsed(examSeatNumbersSchema.safeParse({ text: str(formData, "text") }));
    const r = await saveSeatNumbers(ctx, str(formData, "sessionId"), input.text, { defer: afterResponse("exam.seatNumbers") });
    return { text: seatNumbersReport(await getT(), r), stays: r.refused.length > 0 };
  });
}

export async function correctMarkAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const raw = str(formData, "marks").toUpperCase();
    await correctMark(ctx, str(formData, "sessionId"), parsed(examMarkCorrectSchema.safeParse({ courseId: str(formData, "courseId"), studentMembershipId: str(formData, "studentMembershipId"), marks: raw === "AB" ? null : Number(raw), absent: raw === "AB", reason: str(formData, "reason"), partKey: str(formData, "partKey") || undefined })));
    return "examCell.markCorrected";
  });
}

export async function proposeGraceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await proposeGrace(ctx, str(formData, "sessionId"), parsed(graceProposeSchema.safeParse({ courseId: str(formData, "courseId"), studentMembershipId: str(formData, "studentMembershipId"), marks: num(formData, "marks"), rule: str(formData, "rule") || "TO_PASS", reason: str(formData, "reason"), partKey: str(formData, "partKey") || undefined })));
    return "examCell.graceProposed";
  });
}

export async function decideGraceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const approve = str(formData, "approve") === "1";
    await decideGrace(ctx, str(formData, "graceId"), parsed(graceDecideSchema.safeParse({ approve, note: str(formData, "note") || undefined })));
    return approve ? "examCell.graceApproved" : "examCell.graceRefused";
  });
}

export async function moderationNoteAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await addModerationNote(ctx, str(formData, "sessionId"), parsed(moderationNoteSchema.safeParse({ courseId: str(formData, "courseId") || null, note: str(formData, "note") })));
    return "examCell.noteSaved";
  });
}

export async function runResultsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await runResults(ctx, str(formData, "sessionId"), str(formData, "reason") || undefined);
    return { key: "examCell.runDone", vars: { count: r.count ?? 0 } };
  });
}

export async function publishRunAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    if (str(formData, "confirmed") !== "1") await refuseUnconfirmed(ctx, str(formData, "sessionId"), str(formData, "runId"));
    await publishRun(ctx, str(formData, "sessionId"), str(formData, "runId"));
    return "examCell.runPublished";
  });
}

export async function holdResultAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await holdResult(ctx, str(formData, "sessionId"), parsed(examWithholdSchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId"), reason: str(formData, "reason"), note: str(formData, "note") })));
    return "examCell.holdDone";
  });
}

export async function releaseResultAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await releaseResult(ctx, str(formData, "sessionId"), parsed(examReleaseSchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId") })));
    return "examCell.releaseDone";
  });
}

export async function openMissedAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await openMissedPapers(ctx, str(formData, "sessionId"));
    return { key: "examCell.missedOpened", vars: { count: r.count ?? 0 } };
  });
}

export async function missedBackAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await takeMissedBack(ctx, str(formData, "sessionId"), parsed(examMissedPaperBackSchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId"), courseId: str(formData, "courseId") })));
    return r.stands ? "examCell.missedBackStands" : "examCell.missedBackDone";
  });
}

export async function missedAgainAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await openMissedPapers(ctx, str(formData, "sessionId"), parsed(examMissedPaperBackSchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId"), courseId: str(formData, "courseId") })));
    return { key: "examCell.missedOpened", vars: { count: r.count ?? 0 } };
  });
}

/** The office's: the registration behind a paper taken back. */
export async function missedDropAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await dropTakenBack(ctx, str(formData, "sessionId"), parsed(examMissedPaperBackSchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId"), courseId: str(formData, "courseId") })));
    return r.count ? "examCell.missedDropDone" : "examCell.missedNone";
  });
}

export async function resultDelayAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveResultDelay(ctx, str(formData, "sessionId"), parsed(examResultDelaySchema.safeParse({ reason: str(formData, "reason") })).reason);
    return "examCell.delaySaved";
  });
}

/* ---------------------------------------------------------- after results */

export async function decideRevaluationAction(previous: FormState, formData: FormData): Promise<FormState> {
  // One box for each written paper of a course with its own table: one left empty stands as it is.
  const boxes = [...formData.keys()].filter((k) => k.startsWith("paper."));
  const typed = boxes.filter((k) => str(formData, k));
  const papers = typed.map((k) => ({ partKey: k.slice("paper.".length), marks: Number(str(formData, k)) }));
  return run(previous, formData, async (ctx) => {
    const marks = str(formData, "marks");
    await decideRevaluation(ctx, str(formData, "revaluationId"), parsed(revaluationDecideSchema.safeParse({ outcome: str(formData, "outcome"), marks: marks ? Number(marks) : null, note: str(formData, "note") || undefined, ...(boxes.length ? { papers } : {}) })));
    return "examCell.revalDecided";
  }, Object.fromEntries(typed.map((k, i) => [`papers.${i}.marks`, k])));
}

export async function issueDocumentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await issueDocument(ctx, parsed(examDocumentIssueSchema.safeParse({ kind: str(formData, "kind"), studentMembershipId: str(formData, "studentMembershipId"), sessionId: str(formData, "sessionId") || undefined })));
    return "examCell.documentIssued";
  });
}

export async function issueGradeCardsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await issueGradeCards(ctx, parsed(gradeCardsClassSchema.safeParse({ sessionId: str(formData, "sessionId"), divisionId: str(formData, "divisionId") })));
    return { key: "examCell.cardsIssued", vars: { count: r.count ?? 0 } };
  });
}

/** Whether a class has cards to print, asked before its file is opened: the refusal then stands by the button, where the file's own door answers in raw text. */
export async function classCardsReadyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(previous, formData, async () => {
    await gradeCardsForPdf(await requireApiUser(), parsed(gradeCardsClassSchema.safeParse({ sessionId: str(formData, "sessionId"), divisionId: str(formData, "divisionId") })));
    return null;
  });
}

/** A paper withdrawn with its reason (TA-068). */
export async function revokeDocumentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await revokeDocument(ctx, str(formData, "documentId"), parsed(examDocumentRevokeSchema.safeParse({ reason: str(formData, "reason") })));
    return "examCell.documentRevoked";
  });
}

export async function pushCreditsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await pushCredits(ctx);
    return { key: "examCell.creditsSent", vars: { count: r.count ?? 0 } };
  });
}

export async function convocationAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const input = parsed(convocationBuildSchema.safeParse({ year: num(formData, "year"), finalize: str(formData, "finalize") === "1" }));
    const r = await buildConvocation(ctx, input);
    const left = r.leftOut?.map((x) => `${x.name} (${x.track}: ${x.earned}/${x.asked})`).join(", ");
    return { key: "examCell.convocationBuilt", vars: { count: r.count ?? 0 }, ...(left ? { note: { key: "examCell.convocationLeftOut" as const, vars: { names: left } } } : {}) };
  });
}

export async function signatureAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const file = formData.get("image");
    if (!(file instanceof File) || file.size === 0) throw new FormError();
    if (file.type !== "image/png") throw new RuleRefusal("examCell.refuseSignatureFile", 422, undefined, "image");
    const url = `data:image/png;base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
    await saveControllerSignature(ctx, url);
    return "examCell.signatureSaved";
  });
}

/* ---------------------------------------------------------------- conduct */

export async function assignPaperAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await assignPaper(ctx, str(formData, "sessionId"), parsed(paperAssignSchema.safeParse({ scheduleId: str(formData, "scheduleId"), setterMembershipId: str(formData, "setterMembershipId") })));
    return "examCell.paperAssigned";
  });
}

export async function moderatePaperAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await moderatePaper(ctx, str(formData, "paperId"), parsed(paperModerateSchema.safeParse({ note: str(formData, "note") })).note);
    return "examCell.paperModerated";
  });
}

export async function printingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await buildPrintingLists(ctx, str(formData, "sessionId"), Math.max(0, Math.min(50, num(formData, "spare") || 0)));
    return "examCell.printingBuilt";
  });
}

export async function allocationAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveAllocation(ctx, str(formData, "sessionId"), parsed(allocationSaveSchema.safeParse({ scheduleId: str(formData, "scheduleId"), assessorMembershipId: str(formData, "assessorMembershipId"), bundle: str(formData, "bundle"), count: num(formData, "count") })));
    return "examCell.bundleAllotted";
  });
}

export async function returnAllocationAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await returnAllocation(ctx, str(formData, "allocationId"));
    return "examCell.bundleReturned";
  });
}

/** The setter's paper from the duties page: a PDF chosen there and the outcome map as "Q1 CO1 10" lines. */
export async function submitPaperAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new FormError();
    const coMap = str(formData, "coMap")
      .split(/\r?\n/)
      .map((l) => l.trim().split(/[\s,]+/))
      .filter((p) => p.length >= 3)
      .map(([question, co, marks]) => ({ question: question!, co: co!, marks: Number(marks) }));
    await submitPaper(ctx, str(formData, "paperId"), { fileName: file.name.slice(0, 120), mime: "application/pdf", dataBase64: Buffer.from(await file.arrayBuffer()).toString("base64"), coMap });
    return "examCell.paperSubmitted";
  }, { dataBase64: "file" });
}

/* ------------------------------------------------------- the student's own */

export async function askRevaluationAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await askRevaluation(ctx, parsed(myRevaluationAskSchema.safeParse({ sessionId: str(formData, "sessionId"), courseId: str(formData, "courseId"), kind: str(formData, "kind") })));
    return r.count ? "examCell.revalAsked" : "examCell.revalAskedNoFee";
  });
}

export async function addBacklogAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const leave = str(formData, "leave") === "1";
    await addBacklog(ctx, parsed(myBacklogAddSchema.safeParse({ sessionId: str(formData, "sessionId"), courseId: str(formData, "courseId"), leave, confirm: str(formData, "confirm") === "1" })));
    return leave ? "examCell.backlogLeft" : "examCell.backlogAdded";
  });
}
