import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * A PERSON'S DATA AT A COLLEGE (29 December 2026; the Digital Personal Data Protection Act 2023): the notice each person was
 * shown, by version; what they ask the college about their data, with the day it was received, is due and was answered; and
 * the college's own register of data breaches. Never the data itself, and never the name of anybody a breach touched.
 */
export const DATA_REQUEST_KINDS = ["ACCESS", "CORRECTION", "ERASURE", "CONSENT_WITHDRAWN", "NOMINEE", "COMPLAINT"] as const;
export type DataRequestKind = (typeof DATA_REQUEST_KINDS)[number];
export const DATA_REQUEST_STATUSES = ["OPEN", "ANSWERED", "REFUSED", "WITHDRAWN"] as const;
export type DataRequestStatus = (typeof DATA_REQUEST_STATUSES)[number];
export const NOTICE_LANGUAGES = ["en", "hi", "mr"] as const;
/**
 * The notice, whose words are `dataPrivacy.notice` in the dictionaries. A change of what it says in any language is a new
 * version, put first here: the phone and the web each say which version they drew (tests/gap-shelf.test.ts holds the words to it).
 */
export const NOTICE_VERSIONS = ["2026-12-29"] as const;
export const NOTICE_VERSION: string = NOTICE_VERSIONS[0];
export const NOTICE_PARTS = ["held", "why", "who", "long", "rights", "board"] as const;
/** Requests of one person that one college holds open at a time. */
export const DATA_REQUESTS_OPEN_MAX = 20;
/** Requests that are closed, on one page of the college's register. */
export const DATA_REQUESTS_A_PAGE = 50;
/** People found by name in the list of who was shown the notice. */
export const NOTICE_PEOPLE_SHOWN = 50;

const day = realDateKey;
const instant = z.string().datetime({ offset: true });
/** "Send me a copy" needs no words; every other kind says what it is about. */
const saysWhat = (r: { kind: DataRequestKind; words: string }) => r.kind === "ACCESS" || r.words.length >= 3;
const NO_WORDS = { path: ["words"], message: "dataPrivacy.refuseNoWords" };
const words = z.string().trim().max(1000).default("");

/* ------------------------------------------------------------------ the person */

export const myDataRequestSchema = z.object({
  id: z.string(),
  schoolId: z.string(),
  college: z.string(),
  kind: z.enum(DATA_REQUEST_KINDS),
  /** The student it is about, where a guardian asked; null: the person themself. */
  about: z.string().nullable(),
  words: z.string(),
  receivedOn: z.string(),
  /** Null: the college has not set a day yet. */
  dueOn: z.string().nullable(),
  answeredOn: z.string().nullable(),
  status: z.enum(DATA_REQUEST_STATUSES),
  /** What the college answered; null for a guardian once the student is eighteen. */
  note: z.string().nullable(),
});
export type MyDataRequest = z.infer<typeof myDataRequestSchema>;

/** A college that holds the person's data, and whom they may ask about there. */
export const myDataCollegeSchema = z.object({
  schoolId: z.string(),
  name: z.string(),
  /** Students under eighteen whose guardian the person is. */
  children: z.array(z.object({ studentMembershipId: z.string(), name: z.string() })),
  /** The day this version of the notice was first shown; null: not yet. */
  seenAt: z.string().nullable(),
});
export type MyDataCollege = z.infer<typeof myDataCollegeSchema>;

export const myDataSchema = z.object({
  noticeVersion: z.string(),
  colleges: z.array(myDataCollegeSchema),
  requests: z.array(myDataRequestSchema),
  /** What a guardian asked about the reader before they turned eighteen, shown to them from then; `askedBy` null: the account is gone. */
  askedAboutMe: z.array(myDataRequestSchema.extend({ askedBy: z.string().nullable() })).optional(),
});
export type MyData = z.infer<typeof myDataSchema>;

/** GET /api/v1/privacy/copy: a member of a college's staff's own data, sent as a JSON attachment (no envelope): its fixed head, then one key for each name in `sections`. */
export const staffDataCopySchema = z
  .object({
    format: z.literal("relay-person-export"),
    version: z.literal(1),
    exportedAt: z.string(),
    exportedBy: z.object({ userId: z.string(), role: z.string() }),
    subject: z.object({ membershipId: z.string(), name: z.string(), schoolId: z.string(), schoolName: z.string() }),
    sections: z.array(z.string()),
  })
  .passthrough();
export type StaffDataCopy = z.infer<typeof staffDataCopySchema>;

/** `studentMembershipId` names the child it is about; left out, it is about the person who asks. */
export const dataRequestAskSchema = z
  .object({ schoolId: z.string().min(1).max(40), kind: z.enum(DATA_REQUEST_KINDS), studentMembershipId: z.string().min(1).max(40).nullish(), words })
  .refine(saysWhat, NO_WORDS);
export type DataRequestAsk = z.infer<typeof dataRequestAskSchema>;

export const noticeSeenSchema = z.object({ version: z.enum(NOTICE_VERSIONS), language: z.enum(NOTICE_LANGUAGES) });
export type NoticeSeenInput = z.infer<typeof noticeSeenSchema>;

/* ------------------------------------------------------------------ the college */

export const deskDataRequestSchema = z.object({
  id: z.string(),
  kind: z.enum(DATA_REQUEST_KINDS),
  askedBy: z.string(),
  /** The student it is about, where that is not who asked. */
  about: z.object({ name: z.string(), studentCode: z.string().nullable(), left: z.boolean() }).nullable(),
  words: z.string(),
  receivedOn: z.string(),
  dueOn: z.string().nullable(),
  answeredOn: z.string().nullable(),
  status: z.enum(DATA_REQUEST_STATUSES),
  note: z.string(),
  /** Entered by the office for somebody who asked on paper or in person: its words can be put right, and nobody is told in the app. */
  entered: z.boolean(),
  /** The reader asked it themself, and somebody else answers it. */
  own: z.boolean(),
  late: z.boolean(),
  /** Sent back with a change, so that an older page undoes nobody's. */
  seen: z.string(),
});
export type DeskDataRequest = z.infer<typeof deskDataRequestSchema>;

export const dataBreachSchema = z.object({
  id: z.string(),
  foundAt: z.string(),
  what: z.string(),
  /** Null: not known yet. */
  peopleCount: z.number().int().nullable(),
  boardToldAt: z.string().nullable(),
  boardReportAt: z.string().nullable(),
  peopleToldAt: z.string().nullable(),
  note: z.string(),
  closedAt: z.string().nullable(),
  seen: z.string(),
});
export type DataBreach = z.infer<typeof dataBreachSchema>;

export const privacyDeskQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).optional(), q: z.string().trim().max(80).optional() });
export type PrivacyDeskQuery = z.infer<typeof privacyDeskQuerySchema>;

const shownTo = z.object({ people: z.number().int(), shown: z.number().int() });
export const privacyDeskSchema = z.object({
  today: z.string(),
  timeZone: z.string(),
  /** Every open request: those with no day set first, then by the day they are due. */
  open: z.array(deskDataRequestSchema),
  /** The closed ones, the last answered first, a page at a time. */
  closed: z.object({ items: z.array(deskDataRequestSchema), total: z.number().int(), page: z.number().int(), pages: z.number().int() }),
  breaches: z.array(dataBreachSchema),
  notice: z.object({
    version: z.string(),
    students: shownTo,
    staff: shownTo,
    guardians: shownTo,
    /** Found by `q`; `more`: how many others the name fits. */
    found: z.object({ people: z.array(z.object({ userId: z.string(), name: z.string(), role: z.string(), shown: z.array(z.object({ version: z.string(), language: z.enum(NOTICE_LANGUAGES), at: z.string() })) })), more: z.number().int() }).nullable(),
  }),
});
export type PrivacyDesk = z.infer<typeof privacyDeskSchema>;

/** A request somebody made on paper or in person. `studentCode`: the student it is about, where that is not who asked. */
export const dataRequestEntrySchema = z
  .object({ askedByName: z.string().trim().min(2).max(120), kind: z.enum(DATA_REQUEST_KINDS), words, receivedOn: day, dueOn: day.nullable(), studentCode: z.string().trim().max(60).nullish() })
  .refine(saysWhat, NO_WORDS);
export type DataRequestEntry = z.infer<typeof dataRequestEntrySchema>;
export const dataRequestCorrectSchema = z
  .object({ askedByName: z.string().trim().min(2).max(120), kind: z.enum(DATA_REQUEST_KINDS), words, receivedOn: day, dueOn: day.nullable(), studentCode: z.string().trim().max(60).nullish(), seen: z.string().min(1).max(40) })
  .refine(saysWhat, NO_WORDS);
export type DataRequestCorrect = z.infer<typeof dataRequestCorrectSchema>;
export const dataRequestDaySchema = z.object({ dueOn: day, seen: z.string().min(1).max(40) });
export type DataRequestDay = z.infer<typeof dataRequestDaySchema>;
/** `WITHDRAWN` only for what the office entered itself: the person took it back, or it was entered by mistake. */
export const dataRequestAnswerSchema = z.object({ outcome: z.enum(["ANSWERED", "REFUSED", "WITHDRAWN"]), note: z.string().trim().min(3).max(1000), answeredOn: day, seen: z.string().min(1).max(40) });
export type DataRequestAnswer = z.infer<typeof dataRequestAnswerSchema>;

const breachFields = {
  foundAt: instant,
  what: z.string().trim().min(3).max(1000),
  peopleCount: z.number().int().min(0).max(100_000_000).nullable(),
  boardToldAt: instant.nullable(),
  boardReportAt: instant.nullable(),
  peopleToldAt: instant.nullable(),
  note: z.string().trim().max(1000).default(""),
};
export const dataBreachEntrySchema = z.object(breachFields);
export type DataBreachEntry = z.infer<typeof dataBreachEntrySchema>;
export const dataBreachChangeSchema = z.object({ ...breachFields, closed: z.boolean(), seen: z.string().min(1).max(40) });
export type DataBreachChange = z.infer<typeof dataBreachChangeSchema>;
