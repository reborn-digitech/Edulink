import { z } from "zod";
import { realDateKey } from "./calendar-keys";
import { squadPlaceView, squadRoundWrite } from "./duties";
import { hostelMedicalSchema } from "./hostel";
import { FEE_MOST_PAISE as MOST_PAISE } from "./fees";
import type { PurchaseHead } from "./inventory";

/**
 * college-office: the coded lists and the door shapes of the college office
 * (the owner's college plan of 4 October 2026): admissions from the CET
 * Cell's rounds (module ADMISSIONS), scholarships against the fee ledger
 * (module SCHOLARSHIPS), the accounts desk (role ACCOUNTS, no module), the
 * no-dues clearance, and the college settings of the library, hostel and
 * transport.
 *
 * EVERY AMOUNT IS INTEGER PAISE; the platform holds no money (decision
 * 0003). A refund, a disbursement, a caution deposit returned: each is a
 * RECORD of what the college's own bank or the state's portal did.
 */

const id = z.string().min(1).max(64);
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");
const iso = z.string().datetime();
const isoOrNull = iso.nullable();
const paise = z.number().int().min(0);
const OVER = "collegeOffice.refuseAmountOver";
const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

/* ---------------------------------------------------------------------- */
/* Coded lists                                                             */
/* ---------------------------------------------------------------------- */

/**
 * THE CATEGORY A COLLEGE ADMITS AND CHARGES BY. The reservation categories
 * Maharashtra's CET Cell allots under (VJ and NT-1/2/3 are one fee category,
 * VJNT, as the fee regulating authority's structures and MahaDBT's schemes
 * treat them; SEBC is filed under OBC's fee line), plus the seat kinds that
 * carry their own fee: NRI, the institute-level quota and the management
 * quota. Free text where a filing wants one of these is refused.
 */
export const COLLEGE_CATEGORIES = ["OPEN", "SC", "ST", "OBC", "VJNT", "SBC", "EWS", "NRI", "INSTITUTE", "MANAGEMENT"] as const;
export const collegeCategorySchema = z.enum(COLLEGE_CATEGORIES);
export type CollegeCategory = z.infer<typeof collegeCategorySchema>;

/**
 * TWO FACTS THE LIST ABOVE MIXES (the owner's answer of 22 December 2026, "Two separate facts"): the student's own social
 * category, and the kind of seat they were admitted on. COLLEGE_CATEGORIES stays, as THE FEE GROUP: which fee structure a
 * student is asked. It is worked out from the two once, when the enrolment is made, and never rewritten, so no fee moves
 * when the two facts are filled in (apps/web/src/lib/category-seat.ts and programme-enrolment.ts).
 *
 * THE STUDENT'S OWN SOCIAL CATEGORY AT A COLLEGE. The schools' list (PUPIL_CATEGORIES, certificates.ts) stays theirs.
 * The groups after OBC are the State of Maharashtra's own and are offered only where the college's State is Maharashtra.
 * Source: State CET Cell, information brochure 2026-27, rule 6, whose Nomadic Tribes 1, 2 and 3 are NT-B, NT-C and NT-D.
 */
export const SOCIAL_CATEGORIES = ["GENERAL", "EWS", "SC", "ST", "OBC", "SEBC", "SBC", "VJ", "NT_B", "NT_C", "NT_D"] as const;
export const socialCategorySchema = z.enum(SOCIAL_CATEGORIES);
export type SocialCategory = z.infer<typeof socialCategorySchema>;
export const MAHARASHTRA_SOCIAL_CATEGORIES = ["SEBC", "SBC", "VJ", "NT_B", "NT_C", "NT_D"] as const satisfies readonly SocialCategory[];

/**
 * The fee group each social category is asked by: the group's own fee on every seat that has none of its own (the
 * owner's answer of 22 December 2026, "Their group's fee"). NT is what a record from before says, the group not said.
 */
export const FEE_GROUP_OF_CATEGORY = {
  GENERAL: "OPEN", EWS: "EWS", SC: "SC", ST: "ST", OBC: "OBC", SEBC: "OBC", SBC: "SBC", VJ: "VJNT", NT_B: "VJNT", NT_C: "VJNT", NT_D: "VJNT", NT: "VJNT",
} as const satisfies Record<SocialCategory | "NT", CollegeCategory>;

/** THE KIND OF SEAT, one per enrolment. SC to EWS are seats reserved for that group. */
export const SEAT_KINDS = ["OPEN", "SC", "ST", "OBC", "SEBC", "SBC", "VJ", "NT_B", "NT_C", "NT_D", "EWS", "TFWS", "MINORITY", "INSTITUTE", "MANAGEMENT", "NRI"] as const;
export const seatKindSchema = z.enum(SEAT_KINDS);
export type SeatKind = z.infer<typeof seatKindSchema>;
/** The kinds that are reserved seats: what a return on reserved seats counts, both set aside and filled. */
export const RESERVED_SEAT_KINDS = ["SC", "ST", "OBC", "SEBC", "SBC", "VJ", "NT_B", "NT_C", "NT_D", "EWS"] as const satisfies readonly SeatKind[];

/**
 * WHOM A SEAT WAS SET ASIDE FOR within its kind. It is said of the SEAT and is never read as a fact about the student:
 * no certificate number, percentage or type of disability is asked or kept with it (decision 0002, amendment of 23
 * December 2026).
 */
export const SEAT_SHARES = ["WOMEN", "OTHER_STATE", "DISABILITY", "DEFENCE", "ORPHAN"] as const;
export const seatShareSchema = z.enum(SEAT_SHARES);
export type SeatShare = z.infer<typeof seatShareSchema>;

/** A round's seats by kind and share, {"SC":8,"SC/WOMEN":2}: eight seats, two of the eight for women. */
export const seatPlanSchema = z.record(z.string(), z.number().int().min(0).max(5000)).superRefine((plan, ctx) => {
  const shares = new Map<string, number>();
  for (const [key, seats] of Object.entries(plan)) {
    const [kind = "", share, more] = key.split("/");
    const known = (SEAT_KINDS as readonly string[]).includes(kind) && more === undefined && (share === undefined || (SEAT_SHARES as readonly string[]).includes(share));
    if (!known) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "seat", path: [key] });
    else if (share !== undefined) shares.set(kind, (shares.get(kind) ?? 0) + seats);
  }
  for (const [kind, seats] of shares) if (seats > (plan[kind] ?? 0)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "share", path: [kind] });
});
export type SeatPlan = z.infer<typeof seatPlanSchema>;

/** The quota a seat was filled under: the CET Cell's CAP rounds, the institute-level round, management, NRI, a minority institution's quota, the tuition-fee-waiver scheme. */
export const ADMISSION_QUOTAS = ["CAP", "INSTITUTE", "MANAGEMENT", "NRI", "MINORITY", "TFWS"] as const;
export const admissionQuotaSchema = z.enum(ADMISSION_QUOTAS);
export type AdmissionQuota = z.infer<typeof admissionQuotaSchema>;

/** A round: the CET Cell's three CAP rounds, the institute-level round for the seats left, or merit-list admission for a non-professional programme. */
export const ADMISSION_ROUND_KINDS = ["CAP_1", "CAP_2", "CAP_3", "INSTITUTE", "MERIT"] as const;
export const admissionRoundKindSchema = z.enum(ADMISSION_ROUND_KINDS);
export type AdmissionRoundKind = z.infer<typeof admissionRoundKindSchema>;

export const COLLEGE_APPLICATION_STATUSES = ["APPLIED", "SCRUTINY", "OFFERED", "FEE_DUE", "ADMITTED", "CANCELLED", "REFUNDED"] as const;
export const collegeApplicationStatusSchema = z.enum(COLLEGE_APPLICATION_STATUSES);
export type CollegeApplicationStatus = z.infer<typeof collegeApplicationStatusSchema>;

/** The documents the scrutiny checks: caste and income certificates, domicile, a gap certificate, a migration certificate, the mark sheets, and the last institution's report on conduct (UGC ragging regulations 2009, 6.1(f)): asked of every applicant, and holding up no offer. */
export const SCRUTINY_DOCUMENTS = ["caste", "income", "domicile", "gap", "migration", "marksheets", "conduct"] as const;
export const scrutinyDocumentSchema = z.enum(SCRUTINY_DOCUMENTS);
export type ScrutinyDocument = z.infer<typeof scrutinyDocumentSchema>;
export const SCRUTINY_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export const scrutinyStatusSchema = z.enum(SCRUTINY_STATUSES);

/**
 * WHAT EACH CATEGORY MUST SHOW. A reserved category's seat needs the caste
 * certificate and an income certificate (the non-creamy-layer one for OBC,
 * VJNT and SBC); EWS needs the income certificate; a state-quota seat needs
 * domicile; everyone shows mark sheets. The gap and migration certificates
 * are asked only of a candidate who has a gap year or comes from another
 * board or university — the office adds them to that application's list.
 */
export const DOCUMENTS_BY_CATEGORY: Record<CollegeCategory, readonly ScrutinyDocument[]> = {
  OPEN: ["domicile", "marksheets"],
  SC: ["caste", "income", "domicile", "marksheets"],
  ST: ["caste", "income", "domicile", "marksheets"],
  OBC: ["caste", "income", "domicile", "marksheets"],
  VJNT: ["caste", "income", "domicile", "marksheets"],
  SBC: ["caste", "income", "domicile", "marksheets"],
  EWS: ["income", "domicile", "marksheets"],
  NRI: ["marksheets"],
  INSTITUTE: ["marksheets"],
  MANAGEMENT: ["marksheets"],
};

/**
 * THE CET CELL'S ALLOTMENT LIST, column by column, as the Maharashtra State
 * CET Cell publishes an institute's CAP allotment (the FE/B.Pharm/MBA lists
 * of the 2025 rounds): serial, application id, the candidate's name, gender,
 * category, seat type, the choice code allotted, the merit number. A pasted
 * sheet is read in this order, with or without its heading row.
 */
export const CAP_SHEET_COLUMNS = ["srNo", "applicationId", "name", "gender", "category", "seatType", "choiceCode", "meritNo"] as const;

/**
 * THE REFUND SLABS for a cancelled admission. Source: the UGC's notification
 * on refund of fees, F.No.1-3/2007(CPP-II), 23 April 2018, as the UGC
 * reiterated it for 2024-25 (public notice of 4 June 2024) and the fee
 * regulating authorities apply it to unaided colleges. Measured from the
 * formally notified last date of admission:
 *   ≥ 15 days before … 100 % (less the processing charge: 5 %, at most ₹5,000)
 *   < 15 days before … 90 %
 *   ≤ 15 days after … 80 %
 *   16–30 days after … 50 %
 *   > 30 days after … 0 %
 * A CAUTION DEPOSIT is returned whole, whatever the slab. The office RECORDS
 * the refund the slab allows; the college pays it from its own bank.
 */
export const REFUND_SLABS = [
  { code: "FULL", fromDaysBeforeLast: 15, toDaysAfterLast: null, percent: 100, processing: true },
  { code: "BEFORE_LAST", fromDaysBeforeLast: 0, toDaysAfterLast: null, percent: 90, processing: false },
  { code: "WITHIN_15_AFTER", fromDaysBeforeLast: null, toDaysAfterLast: 15, percent: 80, processing: false },
  { code: "WITHIN_30_AFTER", fromDaysBeforeLast: null, toDaysAfterLast: 30, percent: 50, processing: false },
  { code: "NONE", fromDaysBeforeLast: null, toDaysAfterLast: null, percent: 0, processing: false },
] as const;
export type RefundSlabCode = (typeof REFUND_SLABS)[number]["code"] | "UGC_WHOLE" | "UGC_LESS_1000" | "AICTE_BEFORE_START" | "AICTE_SEAT_REFILLED" | "AICTE_SEAT_NOT_FILLED";
export const REFUND_SLAB_SOURCE = { title: "UGC notification on refund of fees, F.No.1-3/2007(CPP-II)", dated: "2018-04-23", reiterated: "2024-06-04" } as const;
/** The processing charge on a full refund: 5 % of the fee, at most ₹5,000 (in paise). */
export const REFUND_PROCESSING = { percent: 5, capPaise: 500_000 } as const;
/**
 * THE RULE A CANCELLATION IS REFUNDED UNDER, confirmed by the office once for each admission round (the owner's
 * decision of 23 December 2026, "Once per round"): the platform suggests it from the programme's council
 * (councilRefundRule), and every cancellation in the round then follows it.
 *   UGC_2018 … the slabs above.
 *   UGC_2024 … the UGC's 2024-25 policy, which its letter D.O. No. F.12-5/2024 of 27 October 2025 keeps until it is
 *              replaced: the whole fee to a first announced day, all but ₹1,000 to a second, then the slabs above.
 *   AICTE …    the AICTE Approval Process Handbook 2024-27, clause 6.45: at most ₹1,000 kept before the course starts;
 *              after it, where the seat is filled again, ₹1,000 and a share of the monthly fee and hostel rent, and
 *              where it is not, the refundable deposit alone goes back. The refund is to be paid within 7 days.
 * The announced days are kept on the round with the rule.
 */
export const REFUND_RULES = ["UGC_2018", "UGC_2024", "AICTE"] as const;
export const refundRuleSchema = z.enum(REFUND_RULES);
export type RefundRule = z.infer<typeof refundRuleSchema>;
/** What the two newer rules let a college keep, in paise: ₹1,000. */
export const REFUND_FLAT_KEEP_PAISE = 100_000;
/** The days a technical college has to pay the refund (AICTE handbook 2024-27, clause 6.45). */
export const AICTE_REFUND_DAYS = 7;
/**
 * The rule a programme's council points to: the technical council's for a programme that answers to it, else the UGC's
 * policy of 2024-25. The slabs of 2018 are never suggested by themselves: a college that is under them says so.
 */
export const councilRefundRule = (regulator: string | null | undefined): RefundRule => (regulator === "AICTE" ? "AICTE" : "UGC_2024");
/** The days each rule is read by. */
export const REFUND_RULE_DAYS = {
  UGC_2018: ["lastDateKey"],
  UGC_2024: ["wholeUntilKey", "flatUntilKey", "lastDateKey"],
  AICTE: ["classesStartKey"],
} as const satisfies Record<RefundRule, readonly string[]>;
/** A round's own refund rule and its announced days. It is confirmed once it names a rule or says `byCouncil`; every cancellation in the round follows it. */
export const refundRulesSchema = z.object({
  rule: refundRuleSchema.optional(),
  /** In place of a rule, for a round that holds programmes of more than one council: each programme by its own council's (councilRefundRule). */
  byCouncil: z.boolean().optional(),
  /** The formally notified last date of admission. */
  lastDateKey: realDateKey.optional(),
  /** UGC_2024: the day the whole fee is returned until, and the day all but ₹1,000 is. */
  wholeUntilKey: realDateKey.optional(),
  flatUntilKey: realDateKey.optional(),
  /** AICTE: the day classes begin. */
  classesStartKey: realDateKey.optional(),
}).refine((r) => !(r.rule && r.byCouncil), { path: ["rule"] });
export type RefundRules = z.infer<typeof refundRulesSchema>;
/** The rule a seat of the round is refunded under; null while the round's rule is not confirmed. */
export const refundRuleOf = (rules: RefundRules | null | undefined, regulator: string | null | undefined): RefundRule | null => rules?.rule ?? (rules?.byCouncil ? councilRefundRule(regulator) : null);

/**
 * THE SCHOLARSHIP SCHEMES a Maharashtra college files on MahaDBT, with the
 * categories each is open to (null: any), the family-income ceiling in
 * rupees and the share of the eligible fee (tuition, development and exam
 * heads) the scheme covers. Source: MahaDBT's scheme sheet as a college
 * publishes it ("MahaDBT portal scholarship schemes, college based",
 * 7 April 2026) and the central schemes' guidelines; the figures are the
 * office's starting point for the receivable, which the sanctioned amount
 * replaces, and are to be checked against the sheet each year.
 */
export const SCHOLARSHIP_SCHEMES = ["GOI_POST_MATRIC_SC", "GOI_POST_MATRIC_ST", "OBC_POST_MATRIC", "VJNT_SBC", "RSM_FEE_SCHOLARSHIP_100", "RSM_FEE_SCHOLARSHIP_50", "EBC", "MINORITY", "PM_USP", "OTHER"] as const;
export const scholarshipSchemeSchema = z.enum(SCHOLARSHIP_SCHEMES);
export type ScholarshipScheme = z.infer<typeof scholarshipSchemeSchema>;
export const SCHOLARSHIP_SCHEME_TABLE: Record<ScholarshipScheme, { categories: readonly CollegeCategory[] | null; incomeCeilingRupees: number | null; coversPercent: number; portal: "MAHADBT" | "NSP" | "OTHER" }> = {
  GOI_POST_MATRIC_SC: { categories: ["SC"], incomeCeilingRupees: 250_000, coversPercent: 100, portal: "MAHADBT" },
  GOI_POST_MATRIC_ST: { categories: ["ST"], incomeCeilingRupees: 250_000, coversPercent: 100, portal: "MAHADBT" },
  OBC_POST_MATRIC: { categories: ["OBC"], incomeCeilingRupees: 100_000, coversPercent: 100, portal: "MAHADBT" },
  VJNT_SBC: { categories: ["VJNT", "SBC"], incomeCeilingRupees: 100_000, coversPercent: 100, portal: "MAHADBT" },
  RSM_FEE_SCHOLARSHIP_100: { categories: ["OPEN", "EWS"], incomeCeilingRupees: 250_000, coversPercent: 100, portal: "MAHADBT" },
  RSM_FEE_SCHOLARSHIP_50: { categories: ["OPEN", "EWS"], incomeCeilingRupees: 800_000, coversPercent: 50, portal: "MAHADBT" },
  EBC: { categories: ["OPEN", "EWS"], incomeCeilingRupees: 800_000, coversPercent: 50, portal: "MAHADBT" },
  MINORITY: { categories: null, incomeCeilingRupees: 200_000, coversPercent: 100, portal: "NSP" },
  PM_USP: { categories: null, incomeCeilingRupees: 450_000, coversPercent: 0, portal: "NSP" },
  OTHER: { categories: null, incomeCeilingRupees: null, coversPercent: 0, portal: "OTHER" },
};
export const SCHOLARSHIP_SOURCE = { title: "MahaDBT portal scholarship schemes, college based", dated: "2026-04-07" } as const;
export const SCHOLARSHIP_STATUSES = ["APPLIED", "SANCTIONED", "DISBURSED", "LAPSED", "REJECTED"] as const;
export const scholarshipStatusSchema = z.enum(SCHOLARSHIP_STATUSES);
export type ScholarshipStatus = z.infer<typeof scholarshipStatusSchema>;

/** The fee heads a college adds to the school's (TUITION, TRANSPORT, EXAM, ACTIVITY, OTHER). */
export const COLLEGE_FEE_HEAD_KINDS = ["DEVELOPMENT", "LIBRARY", "LABORATORY", "HOSTEL", "MESS", "CAUTION_DEPOSIT", "UNIVERSITY"] as const;
/** The heads a scholarship's share is worked out on. */
export const SCHOLARSHIP_ELIGIBLE_HEAD_KINDS = ["TUITION", "DEVELOPMENT", "EXAM"] as const;

/**
 * WHAT A SCHEME GIVES ONE STUDENT, one function for the office, the fee demand, the student's page and the phone: whether
 * it is open, the share the State pays and the fee heads it pays it on, and which facts are not on record.
 *
 * Beside the scheme's own row above stands the State's fee concession (Maharashtra resolution of 8 July 2024, paras 1 to
 * 5, with the circular of 19 July 2024): on a professional seat from the State's central rounds, with a family income up
 * to ₹8 lakh, a girl of the OBC, SEBC or EWS group owes no tuition and her examination fee is returned, and a boy of
 * these groups owes half the tuition. It is read for the schemes those groups claim under (OBC_POST_MATRIC;
 * RSM_FEE_SCHOLARSHIP_50 and EBC). The resolution covers orphans too: that is not held of a person, so the office types
 * the sum itself. A seat at a private deemed or self-financed university is outside it: say `stateSeat: false`.
 *
 * A FACT NOT ON RECORD IS NAMED, AND THE LOWER SHARE IS USED, never the higher: each unknown fact is tried every way it
 * could turn out, and the lowest share any of them opens is the answer. `missing` lists only the facts that could change it.
 */
export type ScholarshipFacts = {
  /** The student's own social category as the record has it; null while it is blank. */
  category: string | null;
  /** The enrolment's fee group: read while the category is blank, and a management, institute or NRI one is outside every scheme limited to groups. */
  feeGroup: string | null;
  /** The family's yearly income in rupees. */
  income: number | null;
  gender: string | null;
  /** A professional programme. */
  professional: boolean | null;
  /** Admitted on a seat of the State's central rounds. */
  stateSeat: boolean | null;
};
export const SCHOLARSHIP_FACTS = ["income", "gender", "professional", "stateSeat"] as const;
export type ScholarshipFact = "category" | (typeof SCHOLARSHIP_FACTS)[number];
export type ScholarshipHead = (typeof SCHOLARSHIP_ELIGIBLE_HEAD_KINDS)[number];
export type ScholarshipTerms = { open: boolean; percent: number; heads: readonly ScholarshipHead[]; missing: ScholarshipFact[] };
/** The income up to which the resolution of 8 July 2024 applies, in rupees. */
export const STATE_FEE_CONCESSION_INCOME = 800_000;
const CONCESSION_SCHEMES: Partial<Record<ScholarshipScheme, readonly string[]>> = { OBC_POST_MATRIC: ["OBC", "SEBC"], RSM_FEE_SCHOLARSHIP_50: ["EWS"], EBC: ["EWS"] };
const OWN_FEE_GROUPS: readonly string[] = ["MANAGEMENT", "INSTITUTE", "NRI"] satisfies CollegeCategory[];

type KnownFacts = { income: number; gender: string; professional: boolean; stateSeat: boolean };
type OneAnswer = { percent: number; heads: readonly ScholarshipHead[] } | null;

/** The answer when every fact is known; null where the scheme is not open. */
function termsWhenKnown(scheme: ScholarshipScheme, group: string | null, word: string | null, f: KnownFacts): OneAnswer {
  const rule = SCHOLARSHIP_SCHEME_TABLE[scheme];
  if (rule.categories && !(rule.categories as readonly string[]).includes(word ?? "")) return null;
  const base: OneAnswer = rule.incomeCeilingRupees === null || f.income <= rule.incomeCeilingRupees ? { percent: rule.coversPercent, heads: SCHOLARSHIP_ELIGIBLE_HEAD_KINDS } : null;
  if (base?.percent === 100) return base;
  const conceded = (CONCESSION_SCHEMES[scheme] ?? []).includes(group ?? "") && f.professional && f.stateSeat && f.income <= STATE_FEE_CONCESSION_INCOME;
  if (conceded && f.gender === "F") return { percent: 100, heads: ["TUITION", "EXAM"] };
  return base ?? (conceded ? { percent: 50, heads: ["TUITION"] } : null);
}

export function scholarshipTerms(scheme: ScholarshipScheme, facts: ScholarshipFacts): ScholarshipTerms {
  const rule = SCHOLARSHIP_SCHEME_TABLE[scheme];
  const blank = facts.category === null || !facts.category.trim();
  const none = (missing: ScholarshipFact[]): ScholarshipTerms => ({ open: false, percent: 0, heads: [], missing });
  if (rule.categories && facts.feeGroup !== null && OWN_FEE_GROUPS.includes(facts.feeGroup)) return none([]);
  const category = facts.category?.trim() || null;
  // The word a scheme's row is read by. A category that is not of the lists, like a blank one, leaves the old word.
  const own = category !== null && Object.hasOwn(FEE_GROUP_OF_CATEGORY, category) ? FEE_GROUP_OF_CATEGORY[category as keyof typeof FEE_GROUP_OF_CATEGORY] : null;
  const word = own ?? facts.feeGroup;
  if (rule.categories && word === null) return none(["category"]);
  // The concession's group: SEBC's old word is OBC, so while the category is blank the word says enough.
  const group = own !== null ? category : facts.feeGroup;

  const incomes = facts.income !== null ? [facts.income] : [...new Set([0, rule.incomeCeilingRupees ?? 0, STATE_FEE_CONCESSION_INCOME])].flatMap((n) => [n, n + 1]);
  const genders = facts.gender ? [facts.gender] : ["F", "M"];
  const yesNo = (v: boolean | null) => (v === null ? [true, false] : [v]);
  const tried: { facts: KnownFacts; answer: OneAnswer }[] = [];
  for (const income of incomes) for (const gender of genders) for (const professional of yesNo(facts.professional)) for (const stateSeat of yesNo(facts.stateSeat)) {
    const known = { income, gender, professional, stateSeat };
    tried.push({ facts: known, answer: termsWhenKnown(scheme, group, word, known) });
  }
  const same = (a: OneAnswer, b: OneAnswer) => (a === null || b === null ? a === b : a.percent === b.percent && a.heads.length === b.heads.length);
  // A fact is missing where two tries that differ in it alone give two answers.
  const missing: ScholarshipFact[] = SCHOLARSHIP_FACTS.filter((k) => tried.some((a) => tried.some((b) => SCHOLARSHIP_FACTS.every((o) => (o === k) !== (a.facts[o] === b.facts[o])) && !same(a.answer, b.answer))));
  const open = tried.flatMap((x) => (x.answer ? [x.answer] : []));
  if (rule.categories && blank) missing.unshift("category");
  if (open.length === 0) return none(missing);
  const lowest = open.reduce((a, b) => (b.percent < a.percent || (b.percent === a.percent && b.heads.length < a.heads.length) ? b : a));
  return { open: true, percent: lowest.percent, heads: lowest.heads, missing };
}

/** The events a no-dues clearance is for, and the desks that each clear a line. */
export const NO_DUES_EVENT_CODES = ["EXAM_FORM", "HOSTEL_EXIT", "LEAVING"] as const;
export const noDuesEventSchema = z.enum(NO_DUES_EVENT_CODES);
export const NO_DUES_DESKS = ["ACCOUNTS", "LIBRARY", "HOSTEL", "LAB"] as const;
export const noDuesDeskSchema = z.enum(NO_DUES_DESKS);

/** Whom a college notice is for, beyond the school's ALL/PARENTS/TEACHERS/STUDENTS: one programme, department, division or intake year (batch). */
export const AUDIENCE_TARGET_KINDS = ["PROGRAMME", "DEPARTMENT", "DIVISION", "BATCH"] as const;
export const audienceTargetSchema = z.object({ kind: z.enum(AUDIENCE_TARGET_KINDS), id: trimmed(1, 64) });
export type AudienceTarget = z.infer<typeof audienceTargetSchema>;

export const LIBRARY_ERESOURCE_KINDS = ["NLIST", "DELNET", "EJOURNAL", "EBOOK", "DATABASE", "OTHER"] as const;
export const TRANSPORT_ROUTE_KINDS = ["FIXED", "LOOP"] as const;

/* ---------------------------------------------------------------------- */
/* Admissions                                                              */
/* ---------------------------------------------------------------------- */

export const admissionRoundSchema = z.object({
  id: z.string(),
  programmeId: z.string().nullable(),
  intakeYear: z.number().int(),
  kind: admissionRoundKindSchema,
  name: z.string(),
  opensAt: iso,
  closesAt: iso,
  seats: z.record(z.string(), z.number().int()),
  status: z.enum(["OPEN", "CLOSED"]),
  allotments: z.number().int(),
  applications: z.number().int(),
  admitted: z.number().int(),
  /** The seats by kind and share (seatPlanSchema's keys); null on a round saved with the ten old codes alone. */
  seatPlan: z.record(z.string(), z.number().int()).nullable().optional(),
  refundRules: refundRulesSchema.nullable().optional(),
});
export type AdmissionRoundView = z.infer<typeof admissionRoundSchema>;
export const admissionRoundsSchema = z.object({ rounds: z.array(admissionRoundSchema) });
export const admissionRoundSaveSchema = z.object({
  programmeId: id.nullable().optional(),
  intakeYear: z.number().int().min(2000).max(2100),
  kind: admissionRoundKindSchema,
  name: trimmed(2, 80),
  opensOn: dateKey,
  closesOn: dateKey,
  seats: z.record(collegeCategorySchema, z.number().int().min(0).max(5000)),
  /** The seats by kind and share. With it `seats` is worked out from it; a request with the old seats alone clears it. */
  seatPlan: seatPlanSchema.optional(),
  /** Left out: as the round has it; null: none. */
  refundRules: refundRulesSchema.nullable().optional(),
});
/** A round's dates alone (TA-572): the office extends a round, or closes it by moving the closing day, without retyping its seats. */
export const admissionRoundDatesSchema = z.object({ opensOn: realDateKey, closesOn: realDateKey });

export const capImportBodySchema = z.object({ text: z.string().min(1).max(500_000) });
export const capImportResultSchema = z.object({
  added: z.number().int(),
  already: z.number().int(),
  refused: z.array(z.object({ line: z.number().int(), reason: z.string() })),
  unmatchedProgramme: z.number().int(),
});

/** `admitted` counts the seats of the round alone; `extra` the admissions the principal gave beyond them, which fill none of its seats. */
export const vacancyRowSchema = z.object({ category: collegeCategorySchema, seats: z.number().int(), admitted: z.number().int(), extra: z.number().int().optional(), vacant: z.number().int() });
/** One kind of seat of a round. `kind` and `share` are SEAT_KINDS and SEAT_SHARES as text, so that a kind added later does not break a phone in use. */
export const seatRowSchema = z.object({ kind: z.string(), seats: z.number().int(), admitted: z.number().int(), extra: z.number().int().optional(), vacant: z.number().int(), shares: z.array(z.object({ share: z.string(), seats: z.number().int(), admitted: z.number().int() })) });
export const vacancyReportSchema = z.object({ roundId: z.string(), programmeId: z.string().nullable(), rows: z.array(vacancyRowSchema), totals: vacancyRowSchema.omit({ category: true }),
  /** One line a kind of seat, with its shares under it, where the round has a seat plan. */
  seatRows: z.array(seatRowSchema).optional(),
  /** Admitted students of the intake whose seat is not on record: in no line of seatRows. */
  unplaced: z.number().int().optional(),
});

export const scrutinyItemSchema = z.object({ doc: scrutinyDocumentSchema, required: z.boolean(), fileId: z.string().nullable(), status: scrutinyStatusSchema, note: z.string().nullable() });
export const collegeApplicationSchema = z.object({
  id: z.string(),
  roundId: z.string(),
  roundName: z.string(),
  programmeId: z.string(),
  number: z.number().int(),
  applicantName: z.string(),
  birthdateKey: dateKey.nullable(),
  category: collegeCategorySchema,
  quota: admissionQuotaSchema,
  gender: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  cetApplicationId: z.string().nullable(),
  meritRank: z.number().int().nullable(),
  documents: z.array(scrutinyItemSchema),
  scrutinyComplete: z.boolean(),
  antiRaggingStudentAt: isoOrNull,
  antiRaggingParentAt: isoOrNull,
  status: collegeApplicationStatusSchema,
  admissionFeePaise: paise.nullable(),
  admissionFeePaidAt: isoOrNull,
  admittedMembershipId: z.string().nullable(),
  admittedAt: isoOrNull,
  cancelledAt: isoOrNull,
  cancelReason: z.string().nullable(),
  refundPaise: paise.nullable(),
  refundSlab: z.string().nullable(),
  refundRecordedAt: isoOrNull,
  /** LIFECYCLE-4: the principal's approval of a seat beyond the round's seats or the intake. */
  supernumeraryAt: isoOrNull.optional(),
  supernumeraryReason: z.string().nullable().optional(),
  /** The group the applicant claims, the seat, and the applicant's own number (`phone` is the parent's); codes as text, null while not on record. */
  socialCategory: z.string().nullable().optional(),
  seatKind: z.string().nullable().optional(),
  seatShare: z.string().nullable().optional(),
  studentPhone: z.string().nullable().optional(),
  /** A refund outside the slab (5 Oct 2026): the office's ask and the principal's word on it; null while none was asked. */
  refundAsk: z.object({ paise: paise, reason: z.string(), status: z.enum(["ASKED", "APPROVED", "REFUSED"]), askedAt: iso, decidedAt: isoOrNull, note: z.string().nullable(), slabPaise: paise.nullable() }).nullable().optional(),
  createdAt: iso,
});
export type CollegeApplicationView = z.infer<typeof collegeApplicationSchema>;
export const collegeApplicationsQuerySchema = z.object({ roundId: id.optional(), status: collegeApplicationStatusSchema.optional() });
export const collegeApplicationsSchema = z.object({ items: z.array(collegeApplicationSchema) });
const studentPhoneSchema = z.string().trim().regex(/^\+?\d{10,15}$/);
export const collegeApplicationCreateSchema = z.object({
  roundId: id,
  /** From an imported allotment row: name, gender, category and seat come from it. */
  capAllotmentId: id.optional(),
  programmeId: id.optional(),
  applicantName: trimmed(2, 120).optional(),
  birthdateKey: dateKey.optional(),
  category: collegeCategorySchema.optional(),
  quota: admissionQuotaSchema.optional(),
  gender: z.enum(["M", "F", "T"]).optional(),
  /** A parent's or guardian's number: at admission it becomes the number the college rings on the student's record. */
  phone: z.string().trim().regex(/^\+?\d{10,15}$/).optional(),
  /** The applicant's own email. At admission it goes to the student's record, never to the account; it signs nobody in, and no message is sent to it. */
  email: z.string().trim().email().max(200).optional(),
  meritRank: z.number().int().min(1).max(10_000_000).optional(),
  /** The gap and migration certificates, when this candidate must show them. */
  extraDocuments: z.array(z.enum(["gap", "migration"])).max(2).optional(),
  /** The category claimed and the seat, from which `category` (the fee group) and `quota` are worked out. */
  socialCategory: socialCategorySchema.optional(),
  seatKind: seatKindSchema.optional(),
  seatShare: seatShareSchema.nullable().optional(),
  /** The applicant's own number. It goes to the student's record at admission, never to the account, and signs nobody in. */
  studentPhone: studentPhoneSchema.optional(),
});
export const collegeDocumentBodySchema = z.object({ doc: scrutinyDocumentSchema, fileId: id.nullable().optional(), status: scrutinyStatusSchema.optional(), note: z.string().trim().max(300).optional() });
/** POST /api/v1/college/admissions/applications/{id}/seat: the applicant's category and the seat, filled in or corrected on the application's own page. */
export const collegeApplicationSeatBodySchema = z.object({ socialCategory: socialCategorySchema, seatKind: seatKindSchema, seatShare: seatShareSchema.nullable() });
/** The applicant's date of birth on an application not yet admitted (admission needs it). */
export const collegeApplicationBirthdateBodySchema = z.object({ birthdateKey: dateKey });
export const antiRaggingBodySchema = z.object({ by: z.enum(["STUDENT", "PARENT"]) });
export const admissionFeeBodySchema = z.object({ amountPaise: z.number().int().min(100).max(MOST_PAISE, OVER), method: z.enum(["CASH", "CHEQUE", "BANK", "UPI"]), reference: trimmed(3, 80) });
export const collegeOfferBodySchema = z.object({ feeStructureId: id.optional() });
export const collegeSupernumeraryBodySchema = z.object({ reason: trimmed(3, 300) });
export const collegeAdmitBodySchema = z.object({ prn: z.string().trim().max(40).optional(), apaarId: z.string().trim().regex(/^\d{12}$/).optional(), abcId: z.string().trim().regex(/^\d{12}$/).optional(), /** The category, seat and own number, where the application still lacks them. */ socialCategory: socialCategorySchema.optional(), seatKind: seatKindSchema.optional(), seatShare: seatShareSchema.nullable().optional(), studentPhone: studentPhoneSchema.optional() });
/* National numbers, the university's registration of a student, and a second programme elsewhere (24 December 2026).
 * Read by the office and the student, and never by the assistant (decision 0002). */
/** How the second programme is taught there: in class, by distance, or online. */
export const OTHER_PROGRAMME_MODES = ["REGULAR", "DISTANCE", "ONLINE"] as const;
export const UNIVERSITY_RESULTS = ["ELIGIBLE", "PROVISIONAL", "NOT_ELIGIBLE"] as const;
/** Where a student's registration stands. NUMBERED: the number is on record and nothing was written of how it came. */
export const UNIVERSITY_STATES = ["NOT_SENT", "WAITING", "OBJECTION", "ELIGIBLE", "PROVISIONAL", "NOT_ELIGIBLE", "NUMBERED"] as const;
export const UNIVERSITY_STEPS = ["SENT", "OBJECTION", "REPLY", "RESULT"] as const;
/** The most students one step is written for: a division, or a page of the list. */
export const UNIVERSITY_STEP_MOST = 300;
const MOST_OBJECTIONS = 20;

export const otherProgrammeSchema = z.object({ name: trimmed(2, 160), institution: trimmed(2, 160), mode: z.enum(OTHER_PROGRAMME_MODES), /** The day the office saw that the hours do not clash; null: not seen. */ hoursClearOn: dateKey.nullable() });
export type OtherProgramme = z.infer<typeof otherProgrammeSchema>;
/** One objection of the university with the college's answer. It is open while `repliedOn` is null. */
export const universityObjectionSchema = z.object({ on: realDateKey, text: trimmed(3, 600), repliedOn: realDateKey.nullable(), reply: z.string().trim().max(600) });
export type UniversityObjection = z.infer<typeof universityObjectionSchema>;
const readObjection = z.object({ on: z.string(), text: z.string(), repliedOn: z.string().nullable(), reply: z.string() });
export const universityRegistrationSchema = z.object({ state: z.enum(UNIVERSITY_STATES), sentOn: dateKey.nullable(), reference: z.string().nullable(), objections: z.array(readObjection), result: z.enum(UNIVERSITY_RESULTS).nullable(), resultOn: dateKey.nullable(), /** Sent back with a correction, so that two people do not write over each other. */ updatedAt: iso.nullable(),
  /** What the university said for programmes the student was in before, the last one last. Read only. */
  earlier: z.array(z.object({ programmeCode: z.string(), sentOn: z.string().nullable(), reference: z.string().nullable(), objections: z.array(readObjection), result: z.enum(UNIVERSITY_RESULTS).nullable(), resultOn: z.string().nullable() })).optional(),
});
export type UniversityRegistrationView = z.infer<typeof universityRegistrationSchema>;

/** On a college student's record (certificates.ts, pupilRecordViewSchema): the three numbers, the registration and the second programme. */
export const collegeNumbersSchema = z.object({
  prn: z.string().nullable(),
  apaarId: z.string().nullable(),
  abcId: z.string().nullable(),
  otherProgramme: otherProgrammeSchema.nullable(),
  university: universityRegistrationSchema,
  /** True for the college's admin, who writes them; the head, the student and a guardian who may open the record read. */
  canEdit: z.boolean(),
});
export type CollegeNumbers = z.infer<typeof collegeNumbersSchema>;

const listQuery = { programmeId: id.optional(), divisionId: id.optional(), q: z.string().trim().max(80).optional(), page: z.coerce.number().int().min(1).max(1000).optional() };
const divisionPick = z.object({ id: z.string(), name: z.string(), programmeId: z.string() });
const listedStudent = { studentMembershipId: z.string(), name: z.string(), studentCode: z.string().nullable(), programmeCode: z.string().nullable(), divisionName: z.string().nullable(), rollNumber: z.number().int().nullable(), prn: z.string().nullable() };
const listed = { total: z.number().int(), page: z.number().int(), pages: z.number().int(), canEdit: z.boolean(), programmes: z.array(z.object({ id: z.string(), code: z.string() })), divisions: z.array(divisionPick) };

/** GET /api/v1/admin/records/numbers. FAILED: whose credits could not go to the credit bank for want of the number, those who have left among them. */
export const NUMBERS_SHOW = ["MISSING", "FAILED", "ALL"] as const;
export const studentNumbersQuerySchema = z.object({ ...listQuery, show: z.enum(NUMBERS_SHOW).optional() });
export const studentNumbersListSchema = z.object({
  counts: z.object({ students: z.number().int(), noApaar: z.number().int(), noAbc: z.number().int(), creditsFailed: z.number().int() }),
  rows: z.array(z.object({ ...listedStudent, apaarId: z.string().nullable(), abcId: z.string().nullable(), left: z.boolean(), creditsFailed: z.number().int() })),
  ...listed,
});
export type StudentNumbersList = z.infer<typeof studentNumbersListSchema>;
/** POST /api/v1/admin/records/numbers/{membershipId}: one student. A blank takes a number back, null the second programme; what is left out stays. */
export const studentNumbersSaveSchema = z.object({
  apaarId: z.string().trim().max(24).optional(),
  abcId: z.string().trim().max(24).optional(),
  /** The two numbers as the page that sends them read them: one left as it was read is not written, and one that somebody has changed since is not written over. */
  was: z.object({ apaarId: z.string().nullable(), abcId: z.string().nullable() }).optional(),
  otherProgramme: z.object({ name: trimmed(2, 160), institution: trimmed(2, 160), mode: z.enum(OTHER_PROGRAMME_MODES), hoursClear: z.boolean() }).nullable().optional(),
});
export type StudentNumbersSave = z.infer<typeof studentNumbersSaveSchema>;
/** POST /api/v1/admin/records/numbers: a class pasted; each line a roll number (of `divisionId`), a PRN or a college code, then the APAAR and the credit bank's number. */
export const studentNumbersSheetSchema = z.object({ text: z.string().max(400_000), divisionId: id.optional(), preview: z.boolean().optional() });

/** What a paste or a step did, or would do: each student by name, and each line refused with its reason. */
export const studentLinesResultSchema = z.object({
  preview: z.boolean(),
  changed: z.number().int(),
  unchanged: z.number().int(),
  lines: z.array(z.object({ line: z.number().int().nullable(), studentMembershipId: z.string(), name: z.string(), studentCode: z.string().nullable(), prn: z.string().nullable().optional(), apaarId: z.string().nullable().optional(), abcId: z.string().nullable().optional(), result: z.enum(UNIVERSITY_RESULTS).nullable().optional(), /** Terms whose credits wait for the credit bank again. */ creditsBack: z.number().int().optional() })),
  refused: z.array(z.object({ line: z.number().int().nullable(), studentMembershipId: z.string().nullable(), name: z.string().nullable(), reason: z.string() })),
});
export type StudentLinesResult = z.infer<typeof studentLinesResultSchema>;

/** GET /api/v1/admin/records/university. NO_NUMBER: eligible, for now or for good, and no number yet. */
export const UNIVERSITY_SHOW = ["NOT_SENT", "WAITING", "OBJECTION", "PROVISIONAL", "NOT_ELIGIBLE", "NO_NUMBER", "ALL"] as const;
export const universityQuerySchema = z.object({ ...listQuery, show: z.enum(UNIVERSITY_SHOW).optional() });
export const universityListSchema = z.object({
  counts: z.object({ students: z.number().int(), notSent: z.number().int(), waiting: z.number().int(), objection: z.number().int(), provisional: z.number().int(), notEligible: z.number().int(), noNumber: z.number().int() }),
  rows: z.array(z.object({ ...listedStudent, state: z.enum(UNIVERSITY_STATES), sentOn: dateKey.nullable(), reference: z.string().nullable(), /** The last objection, open or answered. */ objection: readObjection.nullable(), /** The decision itself, which the state does not say while an objection made after it is open. */ result: z.enum(UNIVERSITY_RESULTS).nullable(), resultOn: dateKey.nullable() })),
  ...listed,
});
export type UniversityList = z.infer<typeof universityListSchema>;
/** POST /api/v1/admin/records/university: one step for the students named. SENT takes `reference`, OBJECTION and REPLY take `text`, RESULT takes `result`. */
export const universityStepSchema = z.object({ step: z.enum(UNIVERSITY_STEPS), studentMembershipIds: z.array(id).min(1).max(UNIVERSITY_STEP_MOST), on: realDateKey, reference: z.string().trim().max(80).optional(), text: z.string().trim().max(600).optional(), result: z.enum(UNIVERSITY_RESULTS).optional() });
export type UniversityStep = z.infer<typeof universityStepSchema>;
/** POST /api/v1/admin/records/university/sheet: each line a roll number, PRN or college code, then the number the university gave, then its answer where the line says one (dated `on`). */
export const universitySheetSchema = z.object({ text: z.string().max(400_000), divisionId: id.optional(), on: realDateKey.optional(), preview: z.boolean().optional() });
/** POST /api/v1/admin/records/university/{membershipId}: one student's registration written whole, to correct it or take a step back. `updatedAt` as it was read. */
export const universitySaveSchema = z.object({
  sentOn: realDateKey.nullable(),
  reference: z.string().trim().max(80).nullable(),
  objections: z.array(universityObjectionSchema).max(MOST_OBJECTIONS),
  result: z.enum(UNIVERSITY_RESULTS).nullable(),
  resultOn: realDateKey.nullable(),
  /** The number the university gave; a blank takes it back; left out, it stays. */
  prn: z.string().trim().max(40).optional(),
  /** The number as the page read it, as `was` of the two national numbers. */
  prnWas: z.string().nullable().optional(),
  updatedAt: iso.nullable(),
});
export type UniversitySave = z.infer<typeof universitySaveSchema>;

export const collegeAdmittedSchema = z.object({ studentMembershipId: z.string(), studentCode: z.string(), enrolmentId: z.string(), demands: z.number().int(), receiptSerial: z.string().nullable() });
export const collegeCancelBodySchema = z.object({ reason: trimmed(3, 300),
  /** The refund follows the round's rule and days, so none need be sent; a rule or a day that is not the round's is refused. */
  rule: refundRuleSchema.optional(),
  lastDateKey: dateKey.optional(),
  wholeUntilKey: dateKey.optional(),
  flatUntilKey: dateKey.optional(),
  classesStartKey: dateKey.optional(),
  /** AICTE, once classes have begun: whether the seat was filled again, and, where it was, the share of the monthly fee and hostel rent kept. A share sent alone says that it was. */
  seatRefilled: z.boolean().optional(),
  refilledSharePaise: paise.max(MOST_PAISE, OVER).optional(),
});
export const collegeRefundBodySchema = z.object({ reference: trimmed(3, 80) });
export const admissionRegisterQuerySchema = z.object({ intakeYear: z.coerce.number().int().min(2000).max(2100) });

/* ---------------------------------------------------------------------- */
/* Fee structures, demands, concessions                                    */
/* ---------------------------------------------------------------------- */

export const lateFeeSlabSchema = z.object({ afterDays: z.number().int().min(1).max(365), paise: z.number().int().min(0).max(10_000_000) });
/** What the authority's order allows for one year of tuition and development, its day, and the calendar year in which the last session it covers begins. */
const feeOrderAmounts = {
  approvedPaise: z.number().int().min(0).max(MOST_PAISE, OVER).nullable().optional(),
  approvedOn: realDateKey.nullable().optional(),
  approvedToSession: z.number().int().min(2000).max(2100).nullable().optional(),
};
export const collegeFeeStructureBodySchema = z.object({
  academicYearId: id.optional(),
  programmeId: id,
  yearOfStudy: z.number().int().min(1).max(6),
  category: collegeCategorySchema,
  approvalRef: trimmed(3, 120),
  ...feeOrderAmounts,
  name: trimmed(2, 80),
  /** One instalment per term: its label, due day and lines by head. */
  terms: z.array(z.object({ label: trimmed(1, 40), dueDateKey: dateKey, lines: z.array(z.object({ headId: id, amountPaise: z.number().int().min(0).max(MOST_PAISE, OVER) })).min(1).max(30) })).min(1).max(4),
  lateFeeSlabs: z.array(lateFeeSlabSchema).max(6).default([]),
});
export const collegeFeeStructureSchema = z.object({
  id: z.string(),
  name: z.string(),
  yearName: z.string().optional(),
  programmeId: z.string(),
  yearOfStudy: z.number().int(),
  category: collegeCategorySchema,
  approvalRef: z.string().nullable(),
  published: z.boolean(),
  totalPaise: paise,
  terms: z.array(z.object({ label: z.string(), dueDateKey: dateKey, totalPaise: paise })),
  lateFeeSlabs: z.array(lateFeeSlabSchema),
  students: z.number().int(),
  /** The structure beside the authority's order: `waits` while its tuition and development are above the amount with no reason of the principal's. `version` goes back with a correction or a reason. */
  approval: z.object({ approvedPaise: paise.nullable(), approvedOn: dateKey.nullable(), toSession: z.number().int().nullable(), comparedPaise: paise, abovePaise: paise, ended: z.boolean(), reason: z.string().nullable(), waits: z.boolean(), version: z.string() }).optional(),
});
export const collegeFeeOrderBodySchema = z.object({ approvalRef: trimmed(3, 120), ...feeOrderAmounts, version: z.string().min(1).max(64) });
export const collegeFeeAboveBodySchema = z.object({ reason: trimmed(10, 600), version: z.string().min(1).max(64) });
export const collegeFeeStructureSavedSchema = z.object({ id: z.string(), /** False while it is above the order and waits for the principal's reason. */ published: z.boolean() });

/** Money collected under the heads of the kind UNIVERSITY, and the payments noted to the university. */
export const universityDuesQuerySchema = z.object({ academicYearId: id.optional() });
export const universityDuesSchema = z.object({
  year: z.object({ id: z.string(), name: z.string() }).nullable(),
  years: z.array(z.object({ id: z.string(), name: z.string() })),
  /** By head: asked of `students`, of whom `studentsPaid` have paid it whole; collected; paid on; still to pay on, or paid ahead of the collection. */
  heads: z.array(z.object({ headId: z.string(), name: z.string(), askedPaise: paise, students: z.number().int(), studentsPaid: z.number().int(), collectedPaise: paise, paidOnPaise: paise, leftPaise: paise, aheadPaise: paise })),
  notes: z.array(z.object({ id: z.string(), headId: z.string(), headName: z.string(), amountPaise: paise, students: z.number().int().nullable(), paidOn: dateKey, reference: z.string(), note: z.string(), voided: z.boolean(), voidReason: z.string().nullable() })),
  canNote: z.boolean(),
});
export const universityPaymentBodySchema = z.object({ academicYearId: id, headId: id, /** One transfer to the university, up to Rs 1,000 crore. */ amountPaise: z.number().int().min(1).max(1_000_000_000_000, OVER), students: z.number().int().min(1).max(100_000).nullable().optional(), paidOn: realDateKey, reference: trimmed(1, 80), note: z.string().trim().max(300).optional() });
export const universityPaymentVoidBodySchema = z.object({ reason: trimmed(3, 300) });
export const collegeFeeStructuresSchema = z.object({ structures: z.array(collegeFeeStructureSchema), /** Those of another year that are above their order and wait for the principal. */ waitingInOtherYears: z.array(collegeFeeStructureSchema).optional(), year: z.object({ id: z.string(), name: z.string() }).nullable() });
export const raiseDemandsBodySchema = z.object({ academicYearId: id.optional(), programmeId: id.optional(), /** Students whose saved year of study the office says is right though their year of entry gives another. */ yearConfirmedFor: z.array(id).max(3000).optional() });
export const raiseDemandsResultSchema = z.object({ students: z.number().int(), assigned: z.number().int(), unchanged: z.number().int(), noStructure: z.array(z.object({ studentMembershipId: z.string(), name: z.string() })), refused: z.number().int(), /** Left out until the seat is moved or the year confirmed. */ yearDiffers: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), savedYear: z.number().int(), yearByEntry: z.number().int() })).optional(), /** On the roll with no active enrolment in a programme, so no fee is asked until the office places them; counted in `students`. */ notPlaced: z.array(z.object({ studentMembershipId: z.string(), name: z.string() })).optional() });
/** The terms whose balance was already carried into the next year when the concession was approved, and how much of it was not taken off each. */
const keptTermsSchema = z.array(z.object({ label: z.string(), notTakenPaise: paise })).optional();
/** The terms already paid on that the concession is now a credit on, and how much of each credit is more than was left to pay there. */
const creditTermsSchema = z.array(z.object({ label: z.string(), creditPaise: paise, overPaise: paise })).optional();
export const collegeConcessionBodySchema = z.object({
  studentMembershipId: id,
  headId: id.nullable().optional(),
  kind: z.enum(["PERCENT", "AMOUNT"]),
  value: z.number().int().min(1).max(MOST_PAISE, OVER),
  reason: trimmed(3, 200),
  /** Who sanctioned it, as the order names them: the governing body, the trust, the fee regulating authority. */
  authority: trimmed(3, 120),
});
export const collegeConcessionResultSchema = z.object({ id: z.string(), approvalStatus: z.enum(["APPROVED", "PENDING"]), valuePaise: paise, keptTerms: keptTermsSchema, creditTerms: creditTermsSchema });
export const concessionDecisionBodySchema = z.object({ approve: z.boolean(), note: z.string().trim().max(300).optional() });
export const pendingConcessionsSchema = z.object({ items: z.array(z.object({ id: z.string(), studentMembershipId: z.string(), studentName: z.string(), kind: z.string(), value: z.number().int(), valuePaise: paise, onPaidTermsPaise: paise.optional(), overPaidPaise: paise.optional(), owedIfRefused: z.object({ owedPaise: paise, terms: z.array(z.string()) }).optional(), reason: z.string(), authority: z.string().nullable(), grantedBy: z.string(), createdAt: iso })) });
export const accountsSettingsSchema = z.object({ concessionLimitPaise: paise });

/* ---------------------------------------------------------------------- */
/* The ledger, scholarships                                                */
/* ---------------------------------------------------------------------- */

export const ledgerTermSchema = z.object({
  demandId: z.string(),
  label: z.string(),
  dueDateKey: dateKey,
  demandPaise: paise,
  /** The state's share still to come on this demand (sanctioned or expected, not yet disbursed). */
  scholarshipReceivablePaise: paise,
  paidPaise: paise,
  /** What the family owes on it: demand − paid − receivable, never below 0. */
  netDuePaise: paise,
  status: z.string(),
  overdue: z.boolean(),
  /** The late fee the structure's slabs put on an overdue term, if paid today (the college charges it at its counter; shown, not raised). */
  lateFeePaise: paise,
  /** The concessions given after money was paid on it, each with the day it was approved; already taken off demandPaise. */
  credits: z.array(z.object({ onKey: dateKey, amountPaise: paise })).optional(),
});
export const studentLedgerSchema = z.object({
  student: z.object({ studentMembershipId: z.string(), name: z.string(), programmeId: z.string().nullable(), category: z.string().nullable(), yearOfStudy: z.number().int().nullable() }),
  year: z.object({ id: z.string(), name: z.string() }).nullable(),
  terms: z.array(ledgerTermSchema),
  /** This year's claims, and those of earlier years the State has still to pay, which carry their `academicYear`. */
  claims: z.array(z.object({ id: z.string(), scheme: scholarshipSchemeSchema, status: scholarshipStatusSchema, academicYear: z.string().optional(), receivablePaise: paise, sanctionedPaise: paise.nullable(), disbursedPaise: paise.nullable() })),
  totals: z.object({ demandPaise: paise, scholarshipReceivablePaise: paise, paidPaise: paise, netDuePaise: paise }),
  todayKey: dateKey,
  /** To the student and a guardian: whether the college takes a payment from home (its gateway or UPI), or at its counter alone. */
  payFromHome: z.boolean().optional(),
});
export type StudentLedger = z.infer<typeof studentLedgerSchema>;
export const studentLedgerQuerySchema = z.object({ childId: id.optional(), academicYearId: id.optional() });

export const scholarshipClaimSchema = z.object({
  id: z.string(),
  studentMembershipId: z.string(),
  studentName: z.string(),
  scheme: scholarshipSchemeSchema,
  academicYear: z.string(),
  portalApplicationId: z.string().nullable(),
  appliedAt: isoOrNull,
  expectedPaise: paise,
  sanctionedPaise: paise.nullable(),
  sanctionedAt: isoOrNull,
  disbursedPaise: paise.nullable(),
  disbursedAt: isoOrNull,
  disbursementRef: z.string().nullable(),
  status: scholarshipStatusSchema,
  documents: z.array(z.object({ key: z.string(), fileId: z.string(), name: z.string(), uploadedAt: iso })),
  alumniGiftId: z.string().nullable(),
  /** Days since applied (or sanctioned) while the money is still to come; null once settled. */
  ageDays: z.number().int().nullable(),
});
export type ScholarshipClaimView = z.infer<typeof scholarshipClaimSchema>;
export const scholarshipClaimsQuerySchema = z.object({ status: scholarshipStatusSchema.optional(), academicYear: z.string().regex(/^\d{4}-\d{2}$/).optional(), scheme: scholarshipSchemeSchema.optional() });
export const scholarshipClaimsSchema = z.object({ items: z.array(scholarshipClaimSchema), /** How many there are in all, where the list stops short of it. */ total: z.number().int().optional() });
export const scholarshipClaimCreateSchema = z.object({
  studentMembershipId: id,
  scheme: scholarshipSchemeSchema,
  academicYear: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  portalApplicationId: z.string().trim().min(4).max(40).optional(),
  appliedOn: dateKey.optional(),
  /** Null: worked out from the scheme's share of the eligible heads this year. */
  expectedPaise: paise.max(MOST_PAISE, OVER).optional(),
  alumniGiftId: id.optional(),
});
export const scholarshipClaimUpdateSchema = z.discriminatedUnion("action", [
  /** What is expected, set again while the claim is only applied for: the office's own sum, or left out to work it out afresh from the record. */
  z.object({ action: z.literal("EXPECTED"), amountPaise: paise.max(MOST_PAISE, OVER).optional() }),
  z.object({ action: z.literal("SANCTION"), amountPaise: paise.max(MOST_PAISE, OVER), on: dateKey }),
  z.object({ action: z.literal("DISBURSE"), amountPaise: paise.max(MOST_PAISE, OVER), on: dateKey, reference: trimmed(3, 80) }),
  z.object({ action: z.literal("LAPSE"), reason: trimmed(3, 300) }),
  z.object({ action: z.literal("REJECT"), reason: trimmed(3, 300) }),
  z.object({ action: z.literal("PORTAL_ID"), portalApplicationId: trimmed(4, 40) }),
]);
export const scholarshipSchemesSchema = z.object({
  schemes: z.array(z.object({ scheme: scholarshipSchemeSchema, categories: z.array(collegeCategorySchema).nullable(), incomeCeilingRupees: z.number().int().nullable(), coversPercent: z.number().int(), portal: z.string(), eligible: z.boolean().nullable(), /** For one student: the heads the share is paid on, and the facts not on record that could change it (the lower share is shown until they are). */ heads: z.array(z.enum(SCHOLARSHIP_ELIGIBLE_HEAD_KINDS)).optional(), missing: z.array(z.enum(["category", ...SCHOLARSHIP_FACTS])).optional() })),
  source: z.object({ title: z.string(), dated: z.string() }),
});
export const studentScholarshipsSchema = z.object({ claims: z.array(scholarshipClaimSchema), schemes: scholarshipSchemesSchema.shape.schemes, /** The old word: the fee group. */ category: z.string().nullable(), /** The student's own category as the record has it (SOCIAL_CATEGORIES, or NT from before); null while it is blank. */ socialCategory: z.string().nullable().optional() });
export const scholarshipDocumentBodySchema = z.object({ key: z.enum(["income", "caste", "domicile", "fee_receipt", "bank_passbook", "marksheet", "other"]), fileId: id, name: trimmed(1, 120) });

/* ---------------------------------------------------------------------- */
/* No-dues                                                                 */
/* ---------------------------------------------------------------------- */

export const noDuesLineSchema = z.object({ desk: noDuesDeskSchema, owedPaise: paise, /** The scholarship the State still owes on the line: not in `owedPaise`, and it holds nothing up. */ awaitedPaise: paise.optional(), itemsOut: z.number().int(), cleared: z.boolean(), clearedByName: z.string().nullable(), clearedAt: isoOrNull });
export const noDuesSchema = z.object({ studentMembershipId: z.string(), studentName: z.string(), event: noDuesEventSchema, lines: z.array(noDuesLineSchema), completed: z.boolean(), completedAt: isoOrNull });
export const noDuesQuerySchema = z.object({ event: noDuesEventSchema });
export const noDuesClearBodySchema = z.object({ event: noDuesEventSchema, desk: noDuesDeskSchema, note: z.string().trim().max(300).optional() });
export const noDuesListSchema = z.object({ items: z.array(noDuesSchema.pick({ studentMembershipId: true, studentName: true, completed: true }).extend({ uncleared: z.array(noDuesDeskSchema) })) });
/** leftOn is a day on the calendar (TA-113): 2026-02-30 is a 422 naming leftOn. */
export const collegeLeavingBodySchema = z.object({ leftOn: realDateKey, reason: z.enum(["TRANSFERRED", "GRADUATED", "LEFT"]), cautionReturnRef: z.string().trim().max(80).optional(), /** What the leaving paper prints, as the office's own leaving form asks it: LEAVING_CONDUCTS and leavingBodySchema of admin.ts, which this file cannot import (admin reads certificates, which reads this one). */ conduct: z.enum(["EXCELLENT", "GOOD", "SATISFACTORY"]).nullable().optional(), destination: z.string().trim().max(160).optional(), note: z.string().trim().max(500).optional() });
/**
 * A refundable deposit: HELD while the student is here, DUE to one who has left, UNCLAIMED when it is still not given
 * back DEPOSIT_UNCLAIMED_DAYS after the leaving, RETURNED, or KEPT whole for what the student owed.
 */
export const DEPOSIT_STATES = ["HELD", "DUE", "UNCLAIMED", "RETURNED", "KEPT"] as const;
export type DepositState = (typeof DEPOSIT_STATES)[number];
export const DEPOSIT_UNCLAIMED_DAYS = 90;
/** The day a leaver's deposit went back and the bank's reference; `correct` writes over a return already recorded. */
export const depositReturnBodySchema = z.object({ paidOn: realDateKey, reference: trimmed(1, 80), correct: z.boolean().optional() });
export const depositReturnResultSchema = z.object({ studentMembershipId: z.string(), amountPaise: paise, paidOn: dateKey, reference: z.string() });
export const collegeLeavingResultSchema = z.object({ studentMembershipId: z.string(), cautionReturnPaise: paise, givenBackPaise: paise.optional(), alumnus: z.boolean() });

/* ---------------------------------------------------------------------- */
/* The accounts desk                                                       */
/* ---------------------------------------------------------------------- */

export const accountsOverviewSchema = z.object({
  year: z.object({ id: z.string(), name: z.string() }).nullable(),
  collection: z.array(z.object({ programmeId: z.string().nullable(), term: z.string(), demandPaise: paise, collectedPaise: paise, outstandingPaise: paise })),
  defaulters: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), overduePaise: paise, oldestDueKey: dateKey })),
  /** Everybody overdue, counted: `defaulters` names the 200 who owe most. */
  defaultersTotal: z.number().int().optional(),
  receivableAgeing: z.array(z.object({ bucket: z.enum(["0_30", "31_90", "91_180", "OVER_180"]), claims: z.number().int(), receivablePaise: paise })),
  /** What families paid and the scholarships paid to the college, two parts that add up, both by the day the money came. */
  incomeExpense: z.object({ feesCollectedPaise: paise, scholarshipsDisbursedPaise: paise, purchasesPaise: paise, payrollGrossPaise: paise, /** Refundable deposits, apart from the income: received this year and given back this year. */ depositsReceivedPaise: paise.optional(), depositsReturnedPaise: paise.optional(), /** Collected for the university and paid on to it, in no other figure here. */ universityCollectedPaise: paise.optional(), universityPaidOnPaise: paise.optional() }),
  /** The refundable deposits inside `collection`'s demands and inside what is collected on them; the finance table leaves them out of the fees. */
  depositsInFees: z.object({ demandedPaise: paise, collectedPaise: paise }).optional(),
  /** The university's money inside the same two figures of `collection`. */
  universityInFees: z.object({ demandedPaise: paise, collectedPaise: paise }).optional(),
  pendingConcessions: z.number().int(),
});
export const financeTableSchema = z.object({
  /** feesCollectedPaise is what families paid; scholarshipsDisbursedPaise the scholarships paid to the college; they add up. */
  years: z.array(z.object({ academicYear: z.string(), feesDemandedPaise: paise, feesCollectedPaise: paise, scholarshipsDisbursedPaise: paise, salariesPaise: paise, purchasesPaise: paise, libraryPaise: paise,
    /** Refundable deposits, in no other figure here. */
    depositsReceivedPaise: paise.optional(), depositsReturnedPaise: paise.optional(),
    /** Collected for the university and paid on to it, in no other figure here. */
    universityCollectedPaise: paise.optional(), universityPaidOnPaise: paise.optional(),
    /** The library's spending by the heads on the bills: null where no bill of the year carries a head. `unheadedPaise`: the bills that carry none. */
    libraryByHeadPaise: paise.nullable().optional(), unheadedPaise: paise.optional() })),
});
export const financeTableQuerySchema = z.object({ years: z.coerce.number().int().min(1).max(5).default(3) });
export const accountsReportQuerySchema = z.object({ report: z.enum(["collection", "defaulters", "receivable", "income-expense", "finance-table", "deposits"]) });
export const messBillBodySchema = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), hostelId: id.optional() });
export const messBillResultSchema = z.object({ billed: z.number().int(), already: z.number().int(), skipped: z.number().int() });
export const routeFeesBodySchema = z.object({ termLabel: trimmed(1, 40), dueDateKey: dateKey });
export const routeFeesResultSchema = z.object({ raised: z.number().int(), already: z.number().int() });

/* ---------------------------------------------------------------------- */
/* Library, hostel, transport at a college; the calendar                  */
/* ---------------------------------------------------------------------- */

export const eResourceSchema = z.object({ id: z.string(), name: z.string(), url: z.string(), kind: z.enum(LIBRARY_ERESOURCE_KINDS), clicks: z.number().int(), active: z.boolean(),
  /** The membership, for the library's desk, the principal and the quality coordinator at a college; a reader is not sent it. Never a password. */
  membership: z.object({ memberNumber: z.string().nullable(), validFrom: dateKey.nullable(), validUntil: dateKey.nullable(), costPaise: paise.nullable(),
    /** RUNNING today, ENDED before today, COMING after it, NOT_SAID while a day is missing. */
    standing: z.enum(["RUNNING", "ENDED", "COMING", "NOT_SAID"]),
    /** Only where the days above are still to come and an earlier membership runs today: until when it runs, and until when it is renewed without a day between, or the day it starts again. */
    runs: z.object({ until: dateKey, renewedUntil: dateKey.nullable(), againFrom: dateKey.nullable() }).optional(),
    before: z.array(z.object({ memberNumber: z.string().optional(), validFrom: dateKey, validUntil: dateKey, costPaise: paise.optional() })), version: z.string() }).optional() });
export type EResourceView = z.infer<typeof eResourceSchema>;
export const eResourcesSchema = z.object({ items: z.array(eResourceSchema) });
export const eResourceSaveSchema = z.object({ name: trimmed(2, 120), url: z.string().trim().url().max(500).refine((u) => u.startsWith("https://"), "https"), kind: z.enum(LIBRARY_ERESOURCE_KINDS),
  /** A college's membership; what is left out stays as it was. `renew`: these days are the next membership, and the one before is kept with its cost. */
  memberNumber: z.string().trim().max(60).optional(), validFrom: dateKey.nullable().optional(), validUntil: dateKey.nullable().optional(), costPaise: z.number().int().min(0).max(1_000_000_000).nullable().optional(), renew: z.boolean().optional(), /** Take a renewal back: the membership before it stands again. */ takeBack: z.boolean().optional(),
  /** What the form was drawn with (`membership.version`). */
  version: z.string().max(40).optional() });
/** The people whose access the library asked the provider for: up to 500 at a time, by student code, library card or e-mail address. */
export const eResourceUsersSaveSchema = z.object({ codes: z.array(z.string().trim().min(1).max(200)).min(1).max(500) });
export const eResourceUserSchema = z.object({ membershipId: z.string(), name: z.string(), code: z.string().nullable(), email: z.string().nullable(), role: z.string(), givenOn: dateKey, /** Left the college: ask the provider to close the access, then take the line off. */ left: z.boolean() });
export const eResourceUsersSchema = z.object({ resourceId: z.string(), name: z.string(), total: z.number().int(), left: z.number().int(), page: z.number().int(), pages: z.number().int(), users: z.array(eResourceUserSchema),
  /** After a save: how many were added, were there already, and the codes nobody at the college answers to. */
  added: z.number().int().optional(), already: z.number().int().optional(), notFound: z.array(z.string()).optional() });
export type EResourceUsers = z.infer<typeof eResourceUsersSchema>;
export const eResourceUsersQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });
/** The list as a file; `batch` gives fifty at a time, as some providers take them. */
export const eResourceUsersExportQuerySchema = z.object({ format: z.enum(["csv", "xlsx"]).default("csv"), batch: z.coerce.number().int().min(1).max(1000).optional() });
export const eResourceOpenSchema = z.object({ url: z.string(), clicks: z.number().int() });
export const isbnImportBodySchema = z.object({ text: z.string().min(1).max(200_000) });
export const isbnImportResultSchema = z.object({ added: z.number().int(), already: z.number().int(), invalid: z.array(z.string()) });
/** `titles` and `copies` are books; `periodicals` those whose subscription runs. */
export const libraryTableSchema = z.object({ academicYear: z.string(), titles: z.number().int(), copies: z.number().int(), periodicals: z.number().int(), eResources: z.number().int(), eResourceClicks: z.number().int(), issues: z.number().int(), members: z.number().int(), issuesPerStudent: z.number(), expenditurePaise: paise,
  /** Of the year's purchase bills, the lines that carry no head of spending: the library's figure cannot count them. */
  unheadedPaise: paise.optional(),
  /** What was kept of the year asked for: null is "not kept for past years", never today's figure. The numbers above stay numbers for whoever reads them now. */
  kept: z.object({ titles: z.number().int().nullable(), copies: z.number().int().nullable(), periodicals: z.number().int().nullable(), theses: z.number().int().nullable().optional(), boundVolumes: z.number().int().nullable().optional(), eResources: z.number().int().nullable(), eResourceClicks: z.number().int().nullable(), members: z.number().int().nullable(), issuesPerStudent: z.number().nullable(), expenditurePaise: paise.nullable() }).optional(),
  /** The reading room's visits of the year; null where the register held none by then. */
  readingRoom: z.object({ visits: z.number().int(), days: z.number().int(), readersADay: z.number().nullable() }).nullable().optional(),
  /** What the e-resource memberships that began in the year cost, as typed on them: beside the spending, never added to it. Null where none has a cost. */
  eResourceCostPaise: paise.nullable().optional(),
  /** Copies the accession register received in the year. Null where no copy has its day on record. */
  copiesReceived: z.number().int().nullable().optional(),
});
export const yearQuerySchema = z.object({ year: z.string().regex(/^\d{4}-\d{2}$/).optional() });
/** `note` only for whoever may read it; a phone installed before reads no round without one, so to the others it goes out empty. */
export const squadRoundSchema = z.object({ id: z.string(), hostelId: z.string(), hostelName: z.string(), at: iso, members: z.string(), note: z.string().optional(), flagged: z.boolean(), place: squadPlaceView.place, placeName: squadPlaceView.placeName, version: squadPlaceView.version });
/** `total`: every round the reader may see, whether listed or not. */
export const squadRoundsSchema = z.object({ items: z.array(squadRoundSchema), total: z.number().int().min(0).optional() });
export const squadRoundSaveSchema = z.object(squadRoundWrite);
export const hostelTableSchema = z.object({ academicYear: z.string(), hostels: z.number().int(), beds: z.number().int(), occupied: z.number().int(), occupancyPercent: z.number(), boarders: z.number().int(), incidents: z.number().int(), squadRounds: z.number().int(), flaggedRounds: z.number().int(), lateReturns: z.number().int(),
  /** The beds on one named day of the year asked for; null is "not kept for past years", never today's figure. */
  kept: z.object({ onKey: dateKey.nullable(), hostels: z.number().int().nullable(), beds: z.number().int().nullable(), occupied: z.number().int().nullable(), occupancyPercent: z.number().nullable() }).optional(),
});
export const roomChangeBodySchema = z.object({ allotmentId: id, roomId: id, bed: z.number().int().min(1).max(100),
  /** As hostelAllotSchema's: a person's yes, asked for at a college when the move is into another hostel (EXTRA-P09). */
  confirmed: z.boolean().optional() });
export const hostelRulesBodySchema = z.object({ curfewMinute: z.number().int().min(0).max(1439), nightOutAllowed: z.boolean(), messMonthlyPaise: paise.max(100_000_000),
  /** Whom a boarder is taken to when ill; left out, it stays as it is, and null takes it away. */
  medical: hostelMedicalSchema.nullable().optional() });
export const routeCollegeBodySchema = z.object({ kind: z.enum(TRANSPORT_ROUTE_KINDS), feePerTermPaise: paise.max(100_000_000) });
export const calendarImportBodySchema = z.object({ text: z.string().min(1).max(200_000) });
export const calendarImportResultSchema = z.object({ added: z.number().int(), already: z.number().int(), refused: z.array(z.object({ line: z.number().int(), reason: z.string() })) });
export const collegeLibrarySettingsSchema = z.object({ facultyLimit: z.number().int().min(0).max(50), facultyLoanDays: z.number().int().min(1).max(365), collegeStudentLimit: z.number().int().min(0).max(30), collegeStudentLoanDays: z.number().int().min(1).max(180), bookBankExtra: z.number().int().min(0).max(20) });

/* ---------------------------------------------------------------------- */
/* The student's own                                                       */
/* ---------------------------------------------------------------------- */

export const studentAccountSchema = z.object({
  consentApplies: z.boolean(),
  grants: z.array(z.object({ grant: z.string(), on: z.boolean() })),
  twoFactorOn: z.boolean(),
  exportPath: z.string(),
  noDues: z.array(z.object({ event: noDuesEventSchema, completed: z.boolean() })),
});
export const studentNoDuesSchema = z.object({ items: z.array(noDuesSchema) });
export const reconciliationQuerySchema = z.object({ scheme: scholarshipSchemeSchema, academicYear: z.string().regex(/^\d{4}-\d{2}$/) });
export const collegeSavedSchema = z.object({ id: z.string() });
export const concessionDecidedSchema = z.object({ approvalStatus: z.string(), keptTerms: keptTermsSchema, creditTerms: creditTermsSchema });
export const roomChangedSchema = z.object({ allotmentId: z.string() });
export const hostelRulesSchema = z.object({ id: z.string(), curfewMinute: z.number().int(), nightOutAllowed: z.boolean(), messMonthlyPaise: z.number().int(), medical: hostelMedicalSchema.nullable().optional() });
export const routeCollegeSchema = z.object({ id: z.string(), kind: z.string(), feePerTermPaise: z.number().int() });

/**
 * GET /api/v1/accounts/lookup?q= — the counter question (5 Oct 2026, the campaign's ACCOUNTS phone recommendation):
 * a student of this college by PRN, college code or name, at most twenty, for the desk to open the ledger and the
 * no-dues of. Read only.
 */
export const accountsLookupQuerySchema = z.object({ q: z.string().trim().min(2).max(60) });
export const accountsLookupSchema = z.object({
  items: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), prn: z.string().nullable(), studentCode: z.string().nullable(), programme: z.string().nullable(), yearOfStudy: z.number().int().nullable() })),
});
export type AccountsLookup = z.infer<typeof accountsLookupSchema>;

/**
 * The principal's two approvals the college office's builder left (5 Oct 2026, integration decision 10): a refund
 * outside the slab and a hostel expulsion. The office (or the warden) asks; only the principal decides; each
 * decision is an audit row the head's decision log reads back.
 */
export const refundExceptionAskSchema = z.object({ refundPaise: paise, reason: z.string().trim().min(10).max(600) });
export const headDecisionSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(600).default("") });
export const refundExceptionSchema = z.object({
  applicationId: z.string(),
  applicantName: z.string(),
  status: z.enum(["ASKED", "APPROVED", "REFUSED"]),
  slabPaise: paise,
  /** The code of the slab that gave slabPaise (REFUND_SLABS and the two newer rules), which says the rule. */
  refundSlab: z.string().nullable().optional(),
  askedPaise: paise,
  reason: z.string(),
  askedByName: z.string(),
  askedAt: iso,
  decidedAt: isoOrNull,
  note: z.string().nullable(),
});
export const refundExceptionsSchema = z.object({ items: z.array(refundExceptionSchema), canDecide: z.boolean() });

/**
 * GET /api/v1/college/admissions/refunds-awaiting (R-60, risks batch 5 Oct 2026): the cancelled seats whose admission
 * fee was paid and whose refund the college's bank has not yet paid (no reference recorded), those past their last day first and then the oldest cancellation first,
 * for the office and the accounts desk. `askStatus` is the refund outside the slab when one was asked (ASKED waits for
 * the principal before the bank pays).
 */
export const refundAwaitingSchema = z.object({
  applicationId: z.string(),
  number: z.number().int(),
  applicantName: z.string(),
  programmeName: z.string(),
  cancelledAt: z.string().nullable(),
  admissionFeePaise: z.number().int(),
  refundPaise: z.number().int(),
  refundSlab: z.string().nullable(),
  askStatus: z.string().nullable(),
  /** The last day to pay a refund by the technical council's rule (AICTE_REFUND_DAYS), and whether it has passed; null and false under the other rules. */
  payByKey: z.string().nullable().optional(),
  overdue: z.boolean().optional(),
});
export const refundsAwaitingSchema = z.object({ items: z.array(refundAwaitingSchema) });
export type RefundsAwaiting = z.infer<typeof refundsAwaitingSchema>;

export const HOSTEL_EXPULSION_STATUSES = ["ASKED", "APPROVED", "REFUSED", "WITHDRAWN"] as const;
export const hostelExpulsionProposeSchema = z.object({ allotmentId: id, reason: z.string().trim().min(10).max(1000), incidentId: id.nullable().default(null), effectiveOn: dateKey });
export const hostelExpulsionSchema = z.object({
  id: z.string(),
  allotmentId: z.string(),
  membershipId: z.string(),
  name: z.string(),
  hostelName: z.string(),
  roomNumber: z.string(),
  reason: z.string(),
  incidentId: z.string().nullable(),
  effectiveOn: dateKey,
  status: z.enum(HOSTEL_EXPULSION_STATUSES),
  proposedByName: z.string(),
  proposedAt: iso,
  decidedAt: isoOrNull,
  decisionNote: z.string().nullable(),
});
export const hostelExpulsionsSchema = z.object({ items: z.array(hostelExpulsionSchema), canPropose: z.boolean(), canDecide: z.boolean() });

/* ---------------------------------------------------------------------- */
/* The year's accounts by head, April to March                              */
/* ---------------------------------------------------------------------- */

/**
 * The heads of a college's yearly accounts, one list for every return that asks by head. CAPITAL is what stays with the
 * college after the year (a building, equipment, books); RUNNING is what the year itself used up.
 */
export const ACCOUNT_HEADS = [
  { code: "FEES", side: "INCOME", kind: "RUNNING" },
  { code: "GRANTS", side: "INCOME", kind: "RUNNING" },
  { code: "DONATIONS", side: "INCOME", kind: "RUNNING" },
  { code: "INTEREST", side: "INCOME", kind: "RUNNING" },
  { code: "CONSULTANCY", side: "INCOME", kind: "RUNNING" },
  { code: "RENT_RECEIVED", side: "INCOME", kind: "RUNNING" },
  { code: "OTHER_INCOME", side: "INCOME", kind: "RUNNING" },
  { code: "CAPITAL_GRANTS", side: "INCOME", kind: "CAPITAL" },
  { code: "SALARIES", side: "SPENDING", kind: "RUNNING" },
  { code: "MAINTENANCE", side: "SPENDING", kind: "RUNNING" },
  { code: "CONSUMABLES", side: "SPENDING", kind: "RUNNING" },
  { code: "RESEARCH", side: "SPENDING", kind: "RUNNING" },
  { code: "COUNCIL_FEES", side: "SPENDING", kind: "RUNNING" },
  { code: "ACTIVITIES", side: "SPENDING", kind: "RUNNING" },
  { code: "STUDENT_AID", side: "SPENDING", kind: "RUNNING" },
  { code: "HOSTEL_TRANSPORT", side: "SPENDING", kind: "RUNNING" },
  { code: "OFFICE", side: "SPENDING", kind: "RUNNING" },
  { code: "OTHER_SPENDING", side: "SPENDING", kind: "RUNNING" },
  { code: "BUILDINGS", side: "SPENDING", kind: "CAPITAL" },
  { code: "LABORATORIES", side: "SPENDING", kind: "CAPITAL" },
  { code: "LIBRARY", side: "SPENDING", kind: "CAPITAL" },
  { code: "FURNITURE", side: "SPENDING", kind: "CAPITAL" },
  { code: "OTHER_CAPITAL", side: "SPENDING", kind: "CAPITAL" },
] as const;
export type AccountHead = (typeof ACCOUNT_HEADS)[number]["code"];
export const accountHeadSchema = z.enum(ACCOUNT_HEADS.map((h) => h.code) as [AccountHead, ...AccountHead[]]);

/** Which head of the year's accounts a bill's line stands beside. */
export const ACCOUNT_HEAD_OF_PURCHASE = { BOOKS: "LIBRARY", JOURNALS: "LIBRARY", E_RESOURCES: "LIBRARY", EQUIPMENT: "LABORATORIES", FURNITURE: "FURNITURE", MAINTENANCE: "MAINTENANCE", CONSUMABLES: "CONSUMABLES", OTHER: "OTHER_SPENDING" } as const satisfies Record<PurchaseHead, AccountHead>;

/** Up to Rs 1,000 crore under one head in one year. */
const yearPaise = z.number().int().min(0).max(1_000_000_000_000, OVER);
const yearLine = z.object({ paise: yearPaise.nullable(), note: z.string().trim().max(200).default("") });
export const yearAccountQuerySchema = z.object({ /** The calendar year of its April; without one, the last year that is over. */ year: z.coerce.number().int().min(2000).max(2100).optional() });
export const yearAccountSchema = z.object({
  /** The calendar year of its April. */
  year: z.number().int(),
  /** The years a page offers, the newest first: the last ten that are over and any earlier one that was typed. */
  years: z.array(z.number().int()),
  heads: z.array(z.object({
    code: accountHeadSchema,
    side: z.enum(["INCOME", "SPENDING"]),
    kind: z.enum(["RUNNING", "CAPITAL"]),
    /** The audited amount; null: not typed, which is not 0. */
    paise: paise.nullable(),
    note: z.string(),
    /** What the records here add up to for the same months, never saved; null: nothing is recorded, or this head has no record here. */
    platformPaise: paise.nullable(),
  })),
  /** The bills of the year whose lines carry no head, in no head's `platformPaise`. */
  unheadedBillsPaise: paise,
  /** What is typed so far, and how many heads of that side are empty. */
  income: z.object({ typedPaise: paise, empty: z.number().int() }),
  spending: z.object({ typedPaise: paise, empty: z.number().int() }),
  /** The three amounts accreditation asks for; `paise` is null while a head it is added up from is empty, and `empty` names those heads. */
  accreditation: z.object({ total: z.object({ paise: paise.nullable(), empty: z.array(accountHeadSchema) }), infra: z.object({ paise: paise.nullable(), empty: z.array(accountHeadSchema) }), maintenance: z.object({ paise: paise.nullable(), empty: z.array(accountHeadSchema) }) }),
  auditorName: z.string().nullable(),
  /** The day on the auditor's report. Until it is typed the year is not offered to the quality cell. */
  auditedOn: dateKey.nullable(),
  fileId: z.string().nullable(),
  canType: z.boolean(),
});
export type YearAccountView = z.infer<typeof yearAccountSchema>;
/** POST /api/v1/accounts/year: only the heads that changed, each with the line it was read as (`was`), so that nobody's later line is written over. */
export const yearAccountSaveSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  lines: z.record(accountHeadSchema, yearLine.extend({ was: z.object({ paise: paise.nullable(), note: z.string() }) })).default({}),
  auditor: z.object({ name: z.string().trim().max(120), auditedOn: realDateKey.nullable(), was: z.object({ name: z.string(), auditedOn: z.string().nullable() }) }).optional(),
  /** The auditor's paper, the caller's own fresh upload; null takes the one there off. `fileWas` is the one the page showed. */
  fileId: z.string().min(1).max(80).nullable().optional(),
  fileWas: z.string().max(80).nullable().optional(),
});
export type YearAccountSave = z.infer<typeof yearAccountSaveSchema>;
export const yearAccountSavedSchema = z.object({ year: z.number().int(), changed: z.number().int() });
