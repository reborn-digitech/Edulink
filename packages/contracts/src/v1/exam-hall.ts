import { z } from "zod";

/**
 * exam-hall: who sat in an examination hall and with which answer book (24 December 2026), marked there by an
 * invigilator of that hall or by the exam controller; and a paper's blank answer books, received, used, spoilt and left.
 */
const cuid = z.string().regex(/^c[a-z0-9]{20,}$/, "id");
const iso = z.string().datetime();
/** The number printed on an answer book or a supplement, as it stands there. */
const bookNumber = z.string().trim().min(1).max(30);

/** NOT_YET: before the paper's day, or the session's sittings have not begun. CLOSED: the controller alone corrects. LOCKED: the results are out. */
export const HALL_STATES = ["NOT_YET", "OPEN", "CLOSED", "LOCKED"] as const;
export type HallState = (typeof HALL_STATES)[number];

/** GET /api/v1/exam-cell/rooms/{examRoomId}/attendance — one hall for its paper, seat by seat. */
export const examHallSchema = z.object({
  examRoomId: z.string(),
  sessionId: z.string(),
  scheduleId: z.string(),
  roomName: z.string(),
  sessionName: z.string(),
  courseCode: z.string(),
  courseName: z.string(),
  at: iso,
  durationMin: z.number().int(),
  /** The college's own clock, which the time is shown on. */
  timeZone: z.string(),
  state: z.enum(HALL_STATES),
  /** Whether this reader may mark and close now; and whether they may open a closed hall again. */
  canMark: z.boolean(),
  canReopen: z.boolean(),
  closedAt: iso.nullable(),
  closedBy: z.string().nullable(),
  present: z.number().int(),
  absent: z.number().int(),
  unmarked: z.number().int(),
  /** Present, with no answer book number. */
  noBook: z.number().int(),
  seats: z.array(
    z.object({
      seatId: z.string(),
      seatNo: z.number().int(),
      name: z.string(),
      ticket: z.string().nullable(),
      present: z.boolean().nullable(),
      answerBook: z.string().nullable(),
      supplements: z.array(z.string()),
      markedAt: iso.nullable(),
      /** Another seat of this session holds the same answer book number, or one of the same supplement numbers: its paper, hall and seat, never a name. */
      sameBook: z.object({ courseCode: z.string(), roomName: z.string(), seatNo: z.number().int() }).nullable(),
    }),
  ),
});
export type ExamHall = z.infer<typeof examHallSchema>;

/** GET /api/v1/exam-cell/rooms/{examRoomId}/sheet — the attendance sheet, or with `slip=1` the closed hall's packing slip. */
export const examSheetQuerySchema = z.object({ slip: z.literal("1").optional() });

const hallMarkSchema = z.object({
  seatId: cuid,
  present: z.boolean().nullable(),
  answerBook: bookNumber.nullable().default(null),
  supplements: z.array(bookNumber).max(20).default([]),
  /** The seat's `markedAt` as it was read: a seat somebody else has marked since is not written over. */
  seen: iso.nullable(),
});
export type HallMark = z.infer<typeof hallMarkSchema>;
/** POST /api/v1/exam-cell/rooms/{examRoomId}/attendance — the seats that changed; `restPresent` marks everybody not marked yet as present. CLOSE saves them first. */
export const examHallSaveSchema = z
  .object({ act: z.enum(["SAVE", "CLOSE", "REOPEN"]), marks: z.array(hallMarkSchema).max(500).default([]), restPresent: z.boolean().default(false), reason: z.string().trim().max(300).optional() })
  .refine((v) => v.act !== "REOPEN" || (v.reason ?? "").length >= 5, { message: "reason", path: ["reason"] });
export type ExamHallSave = z.infer<typeof examHallSaveSchema>;

const books = z.number().int().min(0).max(100_000);
export const examBooksSaveSchema = z.object({ received: books, used: books, spoilt: books, left: books });
/** A paper's blank answer books as they are kept: counts only. */
export const examBooksSchema = examBooksSaveSchema.extend({ byUserId: z.string(), at: iso });
export type ExamBooks = z.infer<typeof examBooksSchema>;
/** A student without a seat, given the next free one of a hall of their paper. */
export const examSeatOneSchema = z.object({ examRoomId: cuid, studentMembershipId: cuid });
