/**
 * A DOOR'S ANSWER, SUMMED UP BY CODE BEFORE THE MODEL READS IT (the data questions, 11 October 2026). The
 * model never counts: a door's JSON is reduced by its shape, whatever the door, to the lines a sentence
 * needs, and the model is told to take its numbers from them (prompt.ts DATA_RULES):
 *
 *   - a value is written as a person reads it: paise as rupees, minutes of the day as a clock, thousandths
 *     as the number, a day as "15 July 2026", yes and no;
 *   - an array becomes its count, then counts by the fields that sort it (status, kind, class, state, paid,
 *     unread, overdue…), the sums of its amounts in rupees, its earliest and latest day, and its first five
 *     rows — the rows the question's words, class, year or term pick out first;
 *   - a person's name is never a field the model reads (a row of a person keeps its class and its role, never
 *     who): the office gets counts and class names, never a list of children;
 *   - an id, a code, a link, a picture, a colour or a translation key is left out;
 *   - the rows that are a post, a circular or one of the person's own threads are numbered like passages
 *     ([7]) so the answer can cite them, and the service turns a cited row into a LINK citation (links.ts):
 *     the link is built by code from the row, never written by the model.
 *
 * The whole stays under TOOL_ANSWER_MAX_CHARS: rows go before counts do. Pure: tests/assistant-data.test.ts.
 */
import type { Role } from "../constants";
import { translator, type TranslationKey } from "../i18n/dictionary";
import { LOCALES } from "../i18n/locales";
import { TOOL_ANSWER_MAX_CHARS } from "./config";
import type { QuestionHints } from "./doors";
import { inWindow, windowWords } from "./when";

export type LinkKind = "POST" | "CIRCULAR" | "CONVERSATION" | "THREAD" | "COMPOSE";

/** A numbered row the answer may cite: the service makes it a LINK citation when the answer does. */
export type RowLink = { n: number; kind: LinkKind; id: string | null; pagePath: string; at: string | null; who: string | null };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** The rows of these doors are numbered, with the page each opens (only ever the person's own page: links.ts checks the role). */
export const ROW_LINKS: { door: string; array: string; link: (row: Obj) => Omit<RowLink, "n"> | null }[] = [
  {
    door: "/api/v1/shared/bulletin",
    array: "items",
    // A post whose author's role the feed does not carry (the office's circulars) is the school's.
    link: (r) => (typeof r.id === "string" ? { kind: r.requiresAck ? "CIRCULAR" : "POST", id: r.id, pagePath: `/bulletin/${r.id}`, at: str(r.createdAt), who: str(r.authorRole) ?? "SCHOOL" } : null),
  },
  {
    door: "/api/v1/shared/bulletin/global",
    array: "items",
    link: (r) => (typeof r.id === "string" ? { kind: "POST", id: r.id, pagePath: `/bulletin/${r.id}`, at: str(r.createdAt), who: r.ours ? "SCHOOL" : "OTHER_SCHOOL" } : null),
  },
  {
    door: "/api/v1/office/circulars",
    array: "rows",
    link: (r) => (typeof r.postId === "string" ? { kind: "CIRCULAR", id: r.postId, pagePath: `/bulletin/${r.postId}`, at: str(r.publishedAt), who: "ADMIN" } : null),
  },
  {
    door: "/api/v1/shared/inbox",
    array: "conversations",
    link: (r) => {
      const other = Array.isArray(r.others) && isObj(r.others[0]) ? str(r.others[0].role) : null;
      return typeof r.id === "string" ? { kind: "CONVERSATION", id: r.id, pagePath: `/remarks/c/${r.id}`, at: str(r.lastMessageAt), who: other } : null;
    },
  },
  {
    door: "/api/v1/shared/inbox",
    array: "threads",
    link: (r) => (typeof r.id === "string" ? { kind: "THREAD", id: r.id, pagePath: `/remarks/${r.id}`, at: str(r.lastMessageAt), who: "TEACHER" } : null),
  },
];

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

/* ---- what is left out ------------------------------------------------------ */

const SKIP_KEY = /^(?:id|ids|.+Id|.+Ids|avatar.*|.+Avatar|logo.*|.+Logo|.+Url|url|href|.+Href|color|colour|font|media|reactions|myReactions|.+Hash|hash|token|secret|.+Key(?<!dateKey|DateKey|todayKey|monthKey|weekKey)|code|(?!(?:course|subject|programme|paper)Code$).+Code|serial|reference|cursor|nextCursor|timezone|canModerate|canClose|schools|options|layout|scale|theme|brand.*|signatures?|website|.*[Aa]ddress.*|.*[Pp]hone.*|.*[Ee]mail.*|postalCode|pinCode|pincode|upi|upiId|bankNote|textKey|consent|socialCategory|seatKind|seatShare)$/;
/** Name fields that name a thing, never a person: kept. */
const THING_NAME = /^(?:class|school|subject|course|session|series|term|house|hostel|room|route|stop|company|drive|programme|program|department|division|offering|book|fee|head|plan|category|template|cycle|paper|exam|unit|chapter|stream|scheme|structure|year|month|kind|level|event|activity|committee|site|bank|venue|file|item|asset|vendor|scholarship|criterion|metric|survey|round|batch|group|award|competition|title|awaitingTerm|leave|badge|topic|practice|sheet|test|quiz|period|slot|bed|block|ward|lab)Name$/;
/** A row with one of these is a person's: its plain `name` is a person's name. */
const PERSON_MARKERS = ["userId", "membershipId", "studentMembershipId", "studentUserId", "email", "phone", "avatarKey", "avatar", "guardianshipId", "relation", "preferredName", "teacherMembershipId", "parentUserId"];

/** Keys whose text names who did something, never what: "by", "decidedBy", "author", "pointOfContact"… */
const PERSON_KEY = /^(?:by|.+By|author|applicant|student|teacher|parent|guardian|member|borrower|nominee|nominated|recipient|sender|owner|pointOfContact|contact|contactPerson|mentor|mentee|supervisor|signatory)$/;

function isPersonNameKey(key: string, row: Obj): boolean {
  if (key === "name" || key === "fullName" || key === "displayName" || key === "preferredName") return PERSON_MARKERS.some((m) => m in row) || key !== "name";
  if (PERSON_KEY.test(key) && typeof row[key] === "string") return true;
  return /Name$/.test(key) && !THING_NAME.test(key);
}

/* ---- values as a person reads them ----------------------------------------- */

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-07-15" → "15 July 2026": a day the stripper never reads as a phone number beside a clock time. */
export function readableDay(key: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return key;
  return `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

/** Where a caller names no zone (QuestionHints.zone). */
const INDIA = "Asia/Kolkata";

/** An instant as its day where the school is: "11 October 2026". */
export function readableInstant(iso: string, zone: string = INDIA): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return readableDay(d.toLocaleDateString("en-CA", { timeZone: zone }));
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function rupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** One field as the model reads it: its key and its value, or null to leave it out. */
function field(key: string, value: unknown, zone?: string): [string, string] | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const paise = /^(.*?)(?:P|p)aise$/.exec(key);
    if (paise) return [paise[1] ? `${paise[1]} in rupees` : "rupees", rupees(value)];
    const minute = /^(.*?)Minute$/.exec(key);
    if (minute && Number.isInteger(value) && value >= 0 && value <= 1440) return [`${minute[1]} time`, `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`];
    const milli = /^(.*?)Milli$/.exec(key);
    if (milli) return [milli[1]!, String(Math.round(value) / 1000)];
    return [key, String(value)];
  }
  if (typeof value === "boolean") return [key, value ? "yes" : "no"];
  if (typeof value === "string") {
    if (ISO_INSTANT.test(value)) return [key, readableInstant(value, zone)];
    if (ISO_DAY.test(value)) return [key, readableDay(value)];
    const flat = value.replace(/\s+/g, " ").trim();
    // A post's or a message's words are summed up, never quoted at length (the owner's rule).
    return [key, flat.length > 140 ? `${flat.slice(0, 137)}…` : flat];
  }
  return null;
}

/* ---- picking the rows ------------------------------------------------------ */

const GROUP_FIELDS = ["status", "state", "kind", "type", "category", "paid", "unread", "overdue", "taken", "className", "class", "gradeLevel", "grade", "role", "authorRole", "audience", "requiresAck", "method", "scope", "previewMine", "result", "outcome", "decision", "acked", "dueSoon"];
const STOP = new Set(["what", "which", "when", "where", "many", "much", "have", "does", "with", "from", "this", "that", "there", "their", "about", "still", "today", "show", "tell", "list", "give", "your", "mine", "my", "the", "and", "are", "for", "how", "any", "all", "did", "has", "was", "been", "were", "will", "into", "they", "them", "those", "these", "count", "number"]);

/** The question's own words that may pick out a row ("maths", "bonafide", "term"), four letters or more, their first four letters. */
export function rowWords(question: string): string[] {
  const words = (question.toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) ?? []).filter((w) => !STOP.has(w));
  // A code the question names ("PHY301", "G-01") is matched whole.
  const codes = (question.toLowerCase().match(/[a-z]+-?\d+[a-z]*/g) ?? []).filter((w) => /[a-z]/.test(w) && /\d/.test(w));
  return [...new Set([...words.map((w) => (/^[a-z]+$/.test(w) ? w.slice(0, 4) : w)), ...codes])];
}

/** A row's words for picking it (its codes too, which the model is never shown, but the question may name). */
function textOf(row: Obj): string {
  return Object.entries(row)
    .filter(([k, v]) => typeof v === "string" && !/^(?:id|.+Id)$/.test(k))
    .map(([, v]) => String(v).toLowerCase())
    .join(" ");
}

/** A value's day in the school's zone, for the window: "2026-10-19", or null when it is no day. */
function dayOf(value: unknown, zone: string = INDIA): string | null {
  if (typeof value !== "string") return null;
  if (ISO_DAY.test(value)) return value;
  if (!ISO_INSTANT.test(value)) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-CA", { timeZone: zone });
}

/** Does any of the row's own days fall in the question's window (Vidura pass 2)? */
export function rowInWindow(row: Obj, hints: QuestionHints): boolean {
  const w = hints.window;
  if (!w) return false;
  return Object.values(row).some((v) => {
    const day = dayOf(v, hints.zone);
    return day !== null && inWindow(day, w);
  });
}

/** Does a door's answer carry any day at all (a date, a day key, an instant), at any depth? Pure. */
export function carriesDays(raw: unknown, depth = 0): boolean {
  if (depth > 6) return false;
  if (dayOf(raw) !== null) return true;
  if (Array.isArray(raw)) return raw.slice(0, 50).some((v) => carriesDays(v, depth + 1));
  if (isObj(raw)) return Object.entries(raw).some(([k, v]) => /^(?:date|day|month|week|dateKey|dayKey|monthKey|weekOf)$|[a-z](?:Date|DateKey|Day|DayKey|Month|At|On)$/.test(k) || carriesDays(v, depth + 1));
  return false;
}

/** How well a row answers the question: its class, year, term, its days against the window, and the question's words. */
function rowScore(row: Obj, hints: QuestionHints, words: string[]): number {
  const text = textOf(row);
  let score = 0;
  if (rowInWindow(row, hints)) score += 5;
  if (hints.grade !== null && new RegExp(`(?:grade|class|std)\\s*${hints.grade}\\b|^${hints.grade}$`).test(text + " " + String(row.gradeLevel ?? row.grade ?? ""))) score += 4;
  if (hints.yearStart !== null && new RegExp(`${hints.yearStart}\\s*[-–/]\\s*(?:20)?${String((hints.yearStart + 1) % 100).padStart(2, "0")}`).test(text)) score += 3;
  if (hints.term !== null && new RegExp(`\\bterm\\s*${hints.term}\\b|\\bsem(?:ester)?\\s*${hints.term}\\b`).test(text)) score += 3;
  for (const w of words) if (text.includes(w)) score += 1;
  return score;
}

/** An amount still owed: outstanding, due, balance, pending, unpaid. */
const DUE_KEY = /^(?:outstanding|due|balance|pending|unpaid|remaining)(?:Amount)?[Pp]aise$/;
/** The statuses of a row that is still owed (a demand, an instalment of the payment calendar). */
const OWING = new Set(["OPEN", "DUE", "DUE_SOON", "OVERDUE", "UPCOMING", "PART", "PARTIAL", "PENDING", "UNPAID"]);

/** A list of dues (demands, instalments) rather than of payments: a row carries what is owed, or an owing status. */
function isDues(rows: Obj[]): boolean {
  return rows.some((r) => Object.keys(r).some((k) => DUE_KEY.test(k) && typeof r[k] === "number") || (typeof r.status === "string" && OWING.has(r.status)));
}

/** Does this row still owe something: its own outstanding figure, else its status? */
function owes(row: Obj): boolean {
  const due = Object.keys(row).filter((k) => DUE_KEY.test(k) && typeof row[k] === "number");
  if (due.length) return due.some((k) => (row[k] as number) > 0);
  return typeof row.status === "string" ? OWING.has(row.status) : true;
}

/**
 * Amounts in paise that a door names without saying so (its contract's `paise`): renamed before the walk so they are
 * read as rupees like every other (F-1: the payment calendar's "amount: 1500000" was put before the model as it was).
 */
const PAISE_FIELDS: Record<string, readonly string[]> = {
  "/api/v1/family/fees/calendar": ["amount"],
  "/api/v1/fees/overview": ["current", "d30", "d90", "d90plus"],
};

/**
 * Rows that repeat another row's amount, left out of the code-made totals (18 Oct 2026): the payment calendar's
 * reminders each carry what their due still owes on the day they are sent, so summing every row counted a due once
 * more per reminder (₹77,500 for ZZ Northgate's ₹27,500). The rows themselves are still shown and counted as rows.
 * fees-family.ts calendarTotalPaise is the same rule for the door's own total.
 */
const REPEAT_ROWS: Record<string, (row: Obj) => boolean> = {
  "/api/v1/family/fees/calendar": (row) => row.kind === "REMINDER",
};

function withPaiseNames(value: unknown, keys: readonly string[], depth = 0): unknown {
  if (depth > 6) return value;
  if (Array.isArray(value)) return value.map((v) => withPaiseNames(v, keys, depth + 1));
  if (!isObj(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => (keys.includes(k) && typeof v === "number" ? [`${k}Paise`, v] : [k, withPaiseNames(v, keys, depth + 1)])));
}

/**
 * F-1 (18 Oct 2026): the fixed sentence for a window in which the rows show nothing due — read by the model, so it
 * answers "nothing" rather than computing a figure from the totals of every row. Pure.
 */
export function windowNothingDue(words: string): string {
  return `nothing is due in ${words} (the rows in ${words} total ₹0 still to pay, and the totals on the other lines count every row, not only ${words}'s)`;
}

/**
 * WHAT A DOOR'S ANSWER SAYS OF A PERSON THAT THE MODEL NEVER READS. The assistant still reads the rest of the answer; a
 * door that is private as a whole is in doors.ts, NEVER_DOORS. `holding`: only in a row that has one of these fields too,
 * on a door that uses the same name for something else. `titled`: only in a notice whose title is one of these sentences,
 * in whichever language the door said it. tests/gap-leaks.test.ts holds the list against the whole catalog.
 */
const TAKEN_OUT: readonly { door: RegExp; fields: readonly string[]; holding?: readonly string[]; titled?: readonly TranslationKey[] }[] = [
  // `category` here is a person's own caste category (SC, ST, OBC, EWS…), not a kind of thing. The pupil record's is never handed to the model, so it is not handed on from these either.
  { door: /^\/api\/v1\/(?:college\/admissions\/applications|placement\/(?:students|drives\/\{driveId\}\/eligibility)|accounts\/ledger|student\/(?:ledger|placement|scholarships))(?:\/\{|$)/, fields: ["category", "socialCategory"] },
  // On an admission's application these say it too: a caste certificate is asked of some categories alone, a quota may be the minority's, a reserved seat names its group, and so may the reason for a seat over the intake.
  { door: /^\/api\/v1\/college\/admissions\/applications(?:\/\{|$)/, fields: ["documents", "quota", "seatKind", "seatShare", "supernumeraryReason"] },
  // Why somebody was away, often an illness: for whoever marks the register, not for the model (the owner, 23 December 2026: "Close the private ones").
  { door: /^\/api\/v1\/(?:academics\/lectures\/\{lectureId\}|staff\/attendance\/register)$/, fields: ["absenceNote"] },
  { door: /^\/api\/v1\/(?:staff\/attendance\/(?:register|me)|office\/staff-attendance|family\/(?:attendance|overview|student\/overview))$/, fields: ["note"] },
  // Who has not given the year's undertaking against ragging, and that a student lives in a hostel or in lodging: its own doors are closed whole.
  { door: /^\/api\/v1\/family\/(?:student\/)?overview$/, fields: ["undertakings"] },
  { door: /^\/api\/v1\/family\/students\/\{membershipId\}\/absence-notes$/, fields: ["reason", "text"] },
  // Why leave was asked: its kind says "sick" as plainly as the words do.
  { door: /^\/api\/v1\/(?:admin\/(?:leave|calendar)|staff\/leave|hostel\/(?:leave|night|overview)|family\/hostel)$/, holding: ["applicantName", "fromAt"], fields: ["reason", "kind", "destination", "decisionNote"] },
  // A sanctioned post: the category it is reserved for, and why it is vacant, which says of its last holder that they died.
  { door: /^\/api\/v1\/staff\/posts(?:\/\{|$)/, fields: ["category", "vacantReason"] },
  // Why a shortage of attendance should be excused; and, on the page of a whole examination session, why a student was let sit all the same, and unfair means.
  { door: /^\/api\/v1\/academics\/(?:condonations|mine)$/, holding: ["ground"], fields: ["ground", "note", "decisionNote", "hasDocument"] },
  { door: /^\/api\/v1\/exam-cell\/sessions\/\{sessionId\}$/, fields: ["waiverReason", "malpractice"] },
  // Why grace marks were asked for, and what was answered: a student's illness as often as a rule.
  { door: /^\/api\/v1\/exam-cell(?:\/sessions\/\{sessionId\})?$/, holding: ["rule"], fields: ["reason", "decisionNote"] },
  // Why a result is held back, or a paper was never sat: an open case of unfair means, and a student debarred for one, are among the reasons. That it is so, and in which examination, is read.
  { door: /^\/api\/v1\/exam-cell\/(?:mine|after|sessions\/\{sessionId\}\/(?:results|missed-papers))$/, holding: ["released", "sessionName", "threshold"], fields: ["reason"] },
  // A student's national number, beside the credits that go to the credit bank under it.
  { door: /^\/api\/v1\/exam-cell\/after$/, fields: ["apaarId"] },
  // Why a student's claim for activity points was refused or lowered, in the teacher's words.
  { door: /^\/api\/v1\/(?:student|academics)\/points$/, fields: ["decisionNote"] },
  // Why a class was not held, in the words of whoever recorded it: they may say why a teacher was away. That it was not is read.
  { door: /^\/api\/v1\/academics\/(?:lectures(?:\/\{lectureId\})?|faculty-home)$/, fields: ["cancelReason"] },
  // Why an internal mark is corrected, and why that was refused: a student's illness on the day of the test as often as a slip of the pen.
  { door: /^\/api\/v1\/academics\/internal\/corrections$/, fields: ["reason", "decisionNote"] },
  // Why a person's access was paused, or an expert's pay.
  { door: /^\/api\/v1\/admin\/(?:people|alumni)$/, fields: ["suspendedReason", "muteReason"] },
  { door: /^\/api\/v1\/expert\/payout$/, fields: ["note"] },
  // What a person wrote, or was written of them, to be let off something or lent something: an illness, a death or money trouble at home.
  { door: /^\/api\/v1\/(?:academics\/late-registrations|accounts\/concessions|fees\/pupils\/\{studentMembershipId\}|duties\/teaching-practice)$/, fields: ["reason"] },
  { door: /^\/api\/v1\/(?:admin\/payroll\/advances|account\/payslips)$/, fields: ["reason", "decisionNote"] },
  { door: /^\/api\/v1\/library\/(?:members\/\{membershipId\}|fines|mine)$/, fields: ["waivedReason"] },
  { door: /^\/api\/v1\/(?:office\/substitutions|staff\/substitutions\/me)$/, fields: ["declineReason"] },
  { door: /^\/api\/v1\/college\/admissions\/applications(?:\/\{|$)/, fields: ["cancelReason"] },
  { door: /^\/api\/v1\/college\/admissions\/(?:applications|refund-exceptions)(?:\/\{|$)/, holding: ["askedAt"], fields: ["reason", "note"] },
  // The numbers a person is paid and taxed by, even their last digits. A GSTIN holds the whole PAN.
  { door: /^\/api\/v1\/(?:admin\/payroll\/(?:salaries|runs\/\{month\})|expert\/(?:payout|invoices)|gigs\/questions|iqac\/faculty-records)$/, fields: ["bankLast4", "bankIfsc", "ifsc", "bankName", "upiId", "upiMasked", "panLast4", "pfUan", "esiNumber", "gstin"] },
  // The contact of a person at the host of an internship, who is not of the college, why one was cancelled, and what the teacher noted on a visit.
  { door: /^\/api\/v1\/(?:placement\/internships|student\/placement|family\/placement)$/, fields: ["host", "cancelledReason"] },
  { door: /^\/api\/v1\/(?:placement\/internships|student\/placement|family\/placement)$/, holding: ["mode"], fields: ["note"] },
  // Why a paper was retracted, in the words of whoever wrote it: it may speak of misconduct. That it was, and when, is read.
  { door: /^\/api\/v1\/iqac\/research$/, fields: ["retractedReason"] },
  // Why a teacher's degree or past post was sent back, in the words of whoever looked at the paper: it may doubt a certificate. That it was sent back is read.
  { door: /^\/api\/v1\/iqac\/faculty-records\/history$/, fields: ["returnedReason"] },
  // A teacher's number at a council or at AICTE, by which somebody else could pass for them. What it is and until when it holds is read.
  { door: /^\/api\/v1\/iqac\/faculty-records\/credentials$/, fields: ["number"] },
  // Why a student has an outside mentor, in the words of whoever asked for one.
  { door: /^\/api\/v1\/shared\/mentoring$/, fields: ["purpose"] },
  // A notice's second line may be any of these: the words a leave was refused with, a mentor's message, why messages were paused, the last digits of a new bank account, which pupil may be struggling. Its title and its day are read, but for the titles that say such a thing themselves.
  { door: /^\/api\/v1\/shared\/notifications$/, fields: ["body"] },
  { door: /^\/api\/v1\/shared\/notifications$/, titled: ["examCell.notifyMalpractice", "examCell.notifyUnfairWaits", "examCell.notifyUnfairWritten", "examCell.notifyUnfairHearingOff", "examCell.notifyUnfairNoticeOff", "examCell.notifyUnfairNobody", "duties.examSquad.notifyFlagged", "iqac.notifyCaseTitle", "caseWork.notifyTitle", "iqac.notifyComplaintAppealed", "notifTitle.incidentIllness", "assistantService.counsellorTitle"], fields: ["title"] },
];

/** Is this title that sentence of the dictionary, in any of its languages and whatever name stands in it? */
function saysSentence(title: unknown, key: TranslationKey): boolean {
  return typeof title === "string" && LOCALES.some(({ code }) => {
    const [before = "", after = ""] = translator(code)(key).split(/\{\w+\}/);
    return title.startsWith(before) && title.endsWith(after);
  });
}

function withoutPrivate(value: unknown, rules: typeof TAKEN_OUT): unknown {
  if (rules.length === 0) return value;
  if (Array.isArray(value)) return value.map((v) => withoutPrivate(v, rules));
  if (!isObj(value)) return value;
  const out = rules.filter((r) => (!r.holding || r.holding.some((k) => k in value)) && (!r.titled || r.titled.some((key) => saysSentence(value.title, key)))).flatMap((r) => r.fields);
  return Object.fromEntries(Object.entries(value).filter(([k]) => !out.includes(k)).map(([k, v]) => [k, withoutPrivate(v, rules)]));
}

/* ---- the walk -------------------------------------------------------------- */

type Line = { text: string; row: boolean; link?: Omit<RowLink, "n"> };

function compactRow(row: Obj, zone?: string): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(row)) {
    if (SKIP_KEY.test(k) || isPersonNameKey(k, row)) continue;
    if (Array.isArray(v)) {
      if (v.length && v.every((x) => typeof x === "string" || typeof x === "number")) parts.push(`${k}: ${v.slice(0, 6).join(", ")}${v.length > 6 ? "…" : ""}`);
      else if (v.length && v.every(isObj) && k === "others") parts.push(`with: ${v.map((o) => str((o as Obj).role)?.toLowerCase() ?? "someone").join(", ")}`);
      else if (v.length) parts.push(`${k}: ${v.length}`);
      continue;
    }
    if (isObj(v)) {
      for (const [k2, v2] of Object.entries(v)) {
        if (SKIP_KEY.test(k2) || isPersonNameKey(k2, v) || isObj(v2) || Array.isArray(v2)) continue;
        const f = field(k2, v2, zone);
        if (f) parts.push(`${k}.${f[0]}: ${f[1]}`);
      }
      continue;
    }
    const f = field(k, v, zone);
    if (f) parts.push(`${f[0]}: ${f[1]}`);
  }
  return parts.join("; ");
}

function arrayLines(rows: unknown[], path: string, out: Line[], opts: WalkOpts, depth: number): void {
  if (!rows.length) {
    out.push({ text: `${path}: none`, row: false });
    return;
  }
  if (!rows.every(isObj)) {
    const scalars = rows.filter((r) => typeof r === "string" || typeof r === "number");
    out.push({ text: `${path}: ${rows.length}${scalars.length ? ` (${scalars.slice(0, 10).join(", ")}${scalars.length > 10 ? "…" : ""})` : ""}`, row: false });
    return;
  }
  const objs = rows as Obj[];
  const facts: string[] = [`${objs.length} ${objs.length === 1 ? "row" : "rows"}`];
  if (objs.length > 1) {
    for (const g of GROUP_FIELDS) {
      const values = objs.map((r) => r[g]).filter((v) => v !== undefined && v !== null && typeof v !== "object");
      if (values.length < 2) continue;
      const counts = new Map<string, number>();
      for (const v of values) counts.set(typeof v === "boolean" ? (v ? "yes" : "no") : String(v), (counts.get(typeof v === "boolean" ? (v ? "yes" : "no") : String(v)) ?? 0) + 1);
      if (counts.size > 12) continue;
      facts.push(`by ${g}: ${[...counts].map(([k, n]) => `${k} ${n}`).join(", ")}`);
    }
  }
  const paiseKeys = [...new Set(objs.flatMap((r) => Object.keys(r).filter((k) => /[Pp]aise$/.test(k) && typeof r[k] === "number")))];
  const repeat = REPEAT_ROWS[opts.door];
  const counted = repeat ? objs.filter((r) => !repeat(r)) : objs;
  for (const k of paiseKeys) facts.push(`total ${field(k, 0)![0]}: ${rupees(counted.reduce((s, r) => s + (typeof r[k] === "number" ? (r[k] as number) : 0), 0))}`);
  const dateKeys = [...new Set(objs.flatMap((r) => Object.keys(r).filter((k) => typeof r[k] === "string" && (ISO_INSTANT.test(r[k] as string) || ISO_DAY.test(r[k] as string)))))];
  for (const k of dateKeys.slice(0, 2)) {
    const values = objs.map((r) => r[k]).filter((v): v is string => typeof v === "string").sort();
    if (values.length > 1) facts.push(`${k} from ${field(k, values[0], opts.hints.zone)![1]} to ${field(k, values.at(-1), opts.hints.zone)![1]}`);
  }
  // Vidura pass 2: how many of the rows fall in the days the question asks about (counted by code, like the rest).
  if (opts.hints.window && dateKeys.length) {
    const words = windowWords(opts.hints.window);
    const inside = objs.filter((r) => rowInWindow(r, opts.hints));
    facts.push(`in ${words}: ${inside.length} ${inside.length === 1 ? "row" : "rows"}`);
    // F-1 (18 Oct 2026): the window's own totals, made by code like the others, so the model never adds them up; and
    // a window in which the rows show nothing due said so in a fixed sentence ("this term" of a paid Term 1 was
    // answered ₹16,000 while the fee door's total, for every term, was ₹12,500).
    const short = words.split(",")[0]!;
    const insideCounted = repeat ? inside.filter((r) => !repeat(r)) : inside;
    for (const k of paiseKeys) facts.push(`total ${field(k, 0)![0]} in ${short}: ${rupees(insideCounted.reduce((s, r) => s + (typeof r[k] === "number" ? (r[k] as number) : 0), 0))}`);
    if (paiseKeys.length && isDues(objs) && !insideCounted.some(owes)) facts.push(windowNothingDue(short));
  }
  out.push({ text: `${path}: ${facts.join("; ")}`, row: false });

  // The rows: the ones the question picks out first, then in the door's own order.
  const rule = ROW_LINKS.find((r) => r.door === opts.door && r.array === path.replace(/^.*\./, ""));
  // A list of things that happened (posts, messages, requests) newest first, so "the latest" is the first row shown.
  const when = dateKeys.find((k) => /(?:created|published|lastMessage|sent|filed|posted|decided|issued)At$|^at$/.test(k));
  const at = (r: Obj) => (when && typeof r[when] === "string" ? (r[when] as string) : "");
  const ranked = objs
    .map((row, i) => ({ row, i, score: rowScore(row, opts.hints, opts.words) }))
    .sort((a, b) => b.score - a.score || (when ? at(b.row).localeCompare(at(a.row)) : 0) || a.i - b.i);
  // A list the question names by its block (QA-51: "my attendance in each course") shows every row up to NAMED_ROWS.
  const shown = opts.named?.has(path.split(".")[0]!) ? Math.max(opts.rowsPerArray, NAMED_ROWS) : opts.rowsPerArray;
  for (const { row } of ranked.slice(0, shown)) {
    const link = rule?.link(row) ?? undefined;
    out.push({ text: `  - ${compactRow(row, opts.hints.zone)}`, row: true, link });
    // A row with a list of its own the question is about (a report card's subjects): its lines too, one level down.
    if (depth < 2) {
      for (const [k, v] of Object.entries(row)) {
        if (Array.isArray(v) && v.length && v.every(isObj) && k !== "others" && !SKIP_KEY.test(k)) {
          const inner: Line[] = [];
          arrayLines(v, `${path}.${k}`, inner, { ...opts, rowsPerArray: Math.max(1, Math.min(opts.rowsPerArray, 4)) }, depth + 1);
          out.push(...inner.map((l) => ({ ...l, text: `    ${l.text.trim()}`, row: true, link: undefined })));
        }
      }
    }
  }
}

type WalkOpts = { door: string; hints: QuestionHints; words: string[]; rowsPerArray: number; /** The door's top-level blocks the question names (namedBlocks). */ named?: ReadonlySet<string> };

/** How many rows of a list the question names by its block are shown, whatever the other lists are cut to. */
export const NAMED_ROWS = 10;

/**
 * Hindi and Marathi words for a door's block, beside the English stems the question's own words are matched by
 * (rowWords): "मेरी उपस्थिति" names a door's `attendance` as "my attendance" does.
 */
const BLOCK_WORDS: Record<string, readonly string[]> = {
  attendance: ["उपस्थिति", "उपस्थिती", "हाजिरी", "हाज़िरी", "हजेरी"],
  marks: ["अंक", "गुण"],
};

/**
 * THE BLOCKS OF A DOOR THE QUESTION NAMES (QA-51, QA campaign of 24 October 2026). A door that answers several things
 * at once (a college student's academics: registration, today, the week, attendance, condonations, marks, mentor) was
 * summed up in its own order and cut at the door's share of the data, so "what is my attendance in each course" never
 * reached the attendance block and was answered "I am not sure". A top-level block whose key the question's words
 * name (an English stem of four letters, or BLOCK_WORDS) is put first and its list shown whole (NAMED_ROWS). Pure.
 */
export function namedBlocks(data: unknown, question: string, words: string[]): string[] {
  if (!isObj(data)) return [];
  const q = question.toLowerCase();
  const stems = words.filter((w) => /^[a-z]{4}$/.test(w));
  return Object.keys(data).filter((k) => {
    const v = data[k];
    if (SKIP_KEY.test(k) || !(Array.isArray(v) || isObj(v))) return false;
    const key = k.toLowerCase();
    return stems.some((w) => key.startsWith(w)) || (BLOCK_WORDS[k] ?? []).some((w) => q.includes(w));
  });
}

function walk(value: unknown, path: string, out: Line[], opts: WalkOpts, depth: number): void {
  if (Array.isArray(value)) return arrayLines(value, path || "rows", out, opts, depth);
  if (!isObj(value)) {
    const f = field(path || "value", value, opts.hints.zone);
    if (f) out.push({ text: `${f[0]}: ${f[1]}`, row: false });
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    if (SKIP_KEY.test(k) || isPersonNameKey(k, value)) continue;
    const p = path ? `${path}.${k}` : k;
    if (Array.isArray(v)) walk(v, p, out, opts, depth + 1);
    else if (isObj(v)) {
      if (depth < 4) walk(v, p, out, opts, depth + 1);
    } else {
      const f = field(k, v, opts.hints.zone);
      if (f) out.push({ text: `${path ? `${path}.` : ""}${f[0]}: ${f[1]}`, row: false });
    }
  }
}

/** The envelope's data, whichever shape the door answers in. */
export function unwrapDoor(raw: unknown): unknown {
  return isObj(raw) && "data" in raw && Object.keys(raw).length <= 3 && (isObj(raw.data) || Array.isArray(raw.data)) ? raw.data : raw;
}

export type DoorSummary = { text: string; links: RowLink[] };

/**
 * A door's JSON as the lines the model reads. Numbered rows start at `firstNumber`; the summary uses as many
 * rows per list as fit under `maxChars` (five, three, one, none), counts first. Pure.
 */
export function summariseDoor(raw: unknown, opts: { door: string; hints: QuestionHints; question: string; firstNumber: number; maxChars?: number }): DoorSummary {
  const max = opts.maxChars ?? TOOL_ANSWER_MAX_CHARS;
  const paiseFields = PAISE_FIELDS[opts.door];
  const read = withoutPrivate(unwrapDoor(raw), TAKEN_OUT.filter((r) => r.door.test(opts.door)));
  const data = paiseFields ? withPaiseNames(read, paiseFields) : read;
  const words = rowWords(opts.question);
  const named = namedBlocks(data, opts.question, words);
  const ordered = named.length && isObj(data) ? Object.fromEntries([...named.map((k) => [k, data[k]] as const), ...Object.entries(data).filter(([k]) => !named.includes(k))]) : data;
  let lines: Line[] = [];
  for (const rowsPerArray of [5, 3, 1, 0]) {
    lines = [];
    walk(ordered, "", lines, { door: opts.door, hints: opts.hints, words, rowsPerArray, named: new Set(named) }, 0);
    if (lines.reduce((s, l) => s + l.text.length + 1, 0) <= max) break;
  }
  const links: RowLink[] = [];
  let n = opts.firstNumber;
  const text: string[] = [];
  let used = 0;
  for (const l of lines) {
    let t = l.text;
    if (l.link) {
      const link: RowLink = { ...l.link, n };
      t = t.replace(/^(\s*- )/, `$1[${n}] `);
      if (used + t.length + 1 > max) break;
      links.push(link);
      n += 1;
    }
    if (used + t.length + 1 > max) break;
    text.push(t);
    used += t.length + 1;
  }
  return { text: text.join("\n"), links };
}

/** The numbers in brackets that begin a row of the text (after stripping): the rows still there to cite. Pure. */
export function numberedRowsIn(text: string): Set<number> {
  return new Set([...text.matchAll(/^\s*- \[(\d{1,3})\]/gm)].map((m) => Number(m[1])));
}

/** Who the summary of a role's own row speaks for: never used for a name, only for the role word in a link's title. */
export type WhoWord = Role | "SCHOOL" | "OTHER_SCHOOL" | "STAFF";
