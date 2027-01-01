import { z } from "zod";
import { caseHoldSchema } from "./cases";
import { examActionResultSchema, malpracticeDecisionSchema } from "./college-exams";

/**
 * A case of unfair means at a paper (24 December 2026): its number, what was found as a code, the report, and its dated
 * steps from what was seized to the decision and an appeal. Read by the exam controller, the principal and, from the day
 * the college gives them notice, by the student it is about. Never by a guardian, another student or the assistant.
 */
const iso = z.string().datetime({ offset: true });
const cuid = z.string().regex(/^c[a-z0-9]{20,}$/, "id");
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");
const words = (min: number, max: number) => z.string().trim().min(min).max(max);

/** POST /api/v1/exam-cell/sessions/{sessionId}/malpractice answers this. `nobodyDecides`: nobody but the reporter could decide the case; the office is asked to name somebody. */
export const malpracticeReportedSchema = examActionResultSchema.extend({ nobodyDecides: z.boolean().optional() });
export type MalpracticeReported = z.infer<typeof malpracticeReportedSchema>;

export const UNFAIR_STEP_KINDS = ["SEIZED", "NOTICE", "REPLY", "HEARING", "DECISION", "APPEAL", "APPEAL_DECISION", "OTHER"] as const;
export type UnfairStepKind = (typeof UNFAIR_STEP_KINDS)[number];
/** The steps the exam cell enters by themselves; a decision goes through its own door. */
export const UNFAIR_ENTERED = ["SEIZED", "NOTICE", "REPLY", "HEARING", "APPEAL", "OTHER"] as const;
/** What a decision is better defended with. A case that lacks one can still be decided, and the page says what is missing. */
export const UNFAIR_WANTED = ["NOTICE", "REPLY", "HEARING"] as const;

export const unfairMemberSchema = z.object({ name: words(1, 120), role: z.string().trim().max(120).default(""), membershipId: cuid.optional() });
export type UnfairMember = z.infer<typeof unfairMemberSchema>;

/** POST /api/v1/exam-cell/malpractice/{malpracticeId}/steps: a step entered or struck out, the report put right, or the case kept beyond its years. */
export const unfairWriteSchema = z
  .object({
    act: z.enum(["STEP", "STRIKE", "REPORT", "HOLD"]),
    kind: z.enum(UNFAIR_ENTERED).optional(),
    onDay: dateKey.optional(),
    text: z.string().trim().max(4000).default(""),
    members: z.array(unfairMemberSchema).max(20).default([]),
    fileId: z.string().min(1).max(200).nullable().optional(),
    stepId: cuid.optional(),
    reason: z.string().trim().max(300).default(""),
    /** With STRIKE of a squad's visit: its words are right and it was another student, so the visit is offered again on the squad's desk. */
    otherStudent: z.boolean().optional(),
    offenceCode: z.string().max(40).optional(),
    note: z.string().trim().max(1000).optional(),
    hold: caseHoldSchema.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    const need = (path: string, ok: unknown, message = "required") => !ok && ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (v.act === "STEP") {
      need("kind", v.kind);
      need("onDay", v.onDay);
      need("text", v.text.length >= 3 || v.fileId, "examCell.unfairNeedsWords");
    }
    if (v.act === "STRIKE") {
      need("stepId", v.stepId);
      need("reason", v.reason.length >= 3);
    }
    if (v.act === "HOLD") need("hold", v.hold !== undefined);
  });
export type UnfairWrite = z.infer<typeof unfairWriteSchema>;

/** GET /api/v1/exam-cell/malpractice/{malpracticeId}/steps */
export const unfairCaseSchema = z.object({
  id: z.string(),
  number: z.string(),
  /** One of UNFAIR_OFFENCES; null on a case recorded before there were codes. */
  offenceCode: z.string().nullable(),
  sessionId: z.string(),
  sessionName: z.string(),
  courseCode: z.string(),
  courseName: z.string(),
  paperAt: iso,
  timeZone: z.string(),
  studentName: z.string(),
  hallTicket: z.string().nullable(),
  hall: z.object({ name: z.string(), seatNo: z.number().int() }).nullable(),
  /** The report; empty once the years a case is kept are over (`emptied`). */
  note: z.string(),
  emptied: z.boolean(),
  reportedOn: dateKey,
  reportedBy: z.string(),
  bySquad: z.boolean(),
  /** From the report to the first decision, or to today. */
  days: z.number().int(),
  decision: malpracticeDecisionSchema.nullable(),
  decidedOn: dateKey.nullable(),
  appealOpen: z.boolean(),
  /** What the record does not hold yet: of NOTICE, REPLY and HEARING. */
  missing: z.array(z.string()),
  /** The published results were worked out before this decision. */
  resultsBefore: z.boolean(),
  hold: caseHoldSchema.nullable(),
  /** Until when the words are kept, once decided. */
  keptUntil: dateKey.nullable(),
  /** False for whoever reported the case: somebody else decides it. */
  mayDecide: z.boolean(),
  /** To whoever reported it, where the college has nobody else who may decide: the office has to name somebody. */
  nobodyDecides: z.boolean().optional(),
  mayWrite: z.boolean(),
  mayFixReport: z.boolean(),
  mayFixNote: z.boolean(),
  steps: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(UNFAIR_STEP_KINDS),
      onDay: dateKey,
      text: z.string(),
      decision: malpracticeDecisionSchema.nullable(),
      members: z.array(z.object({ name: z.string(), role: z.string() })),
      hasFile: z.boolean(),
      by: z.string(),
      enteredAt: iso,
      struck: z.object({ at: iso, by: z.string(), reason: z.string() }).nullable(),
      mayStrike: z.boolean(),
      /** The words of a flying squad's visit, entered on a case that was open already. */
      fromVisit: z.boolean().optional(),
    }),
  ),
});
export type UnfairCase = z.infer<typeof unfairCaseSchema>;

/** GET /api/v1/exam-cell/mine/unfair-means: the student's own cases, each from the day the college gave them notice; nobody is named in them. */
export const myUnfairMeansSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      number: z.string().nullable(),
      offenceCode: z.string().nullable(),
      sessionName: z.string(),
      courseCode: z.string(),
      courseName: z.string(),
      paperOn: dateKey,
      /** What the report says; empty until a notice, or a hearing, stands. */
      note: z.string(),
      emptied: z.boolean(),
      decision: malpracticeDecisionSchema.nullable(),
      decidedOn: dateKey.nullable(),
      steps: z.array(z.object({ id: z.string(), kind: z.enum(UNFAIR_STEP_KINDS), onDay: dateKey, text: z.string(), decision: malpracticeDecisionSchema.nullable(), hasFile: z.boolean() })),
      mayReply: z.boolean(),
      mayAppeal: z.boolean(),
    }),
  ),
});
export type MyUnfairMeans = z.infer<typeof myUnfairMeansSchema>;
/** POST /api/v1/exam-cell/mine/unfair-means: the student's reply before the decision, or their appeal after it. */
export const myUnfairWriteSchema = z.object({ malpracticeId: cuid, act: z.enum(["REPLY", "APPEAL"]), text: words(3, 4000), fileId: z.string().min(1).max(200).nullable().optional() });
export type MyUnfairWrite = z.infer<typeof myUnfairWriteSchema>;
/** GET /api/v1/exam-cell/malpractice/{malpracticeId}/file: the paper of one step. */
export const unfairFileQuerySchema = z.object({ step: cuid });
