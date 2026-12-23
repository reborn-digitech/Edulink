import {
  FEE_GROUP_OF_CATEGORY,
  MAHARASHTRA_SOCIAL_CATEGORIES,
  RESERVED_SEAT_KINDS,
  SEAT_KINDS,
  SEAT_SHARES,
  SOCIAL_CATEGORIES,
  seatPlanSchema,
  type AdmissionQuota,
  type AdmissionRoundKind,
  type CollegeCategory,
  type SeatKind,
  type SeatPlan,
  type SeatShare,
  type SocialCategory,
} from "@edulink/contracts";
import type { Translate, TranslationKey } from "./i18n/dictionary";

/**
 * THE STUDENT'S CATEGORY, THE SEAT AND THE FEE GROUP: three facts that one word used to hold (the owner's "Two separate
 * facts", 22 December 2026). Pure functions, so that a page, a door, a return and a test read them alike.
 *
 *   the social category … the student's own; PupilRecord.category
 *   the seat …            its kind and whom it was set aside for; ProgrammeEnrolment.seatKind and seatShare
 *   the fee group …       which fee structure is asked; ProgrammeEnrolment.category, in the ten old codes
 *
 * The enrolment's three columns are written by programme-enrolment.ts alone.
 */

/* ---------------------------------------------------------- the category */

/** What a record may say: the college's list, or NT from before the four nomadic groups were told apart. */
export type RecordedCategory = SocialCategory | "NT";

const isMaharashtra = (state: string) => state.trim().toLowerCase() === "maharashtra";

/**
 * The categories a college picks from, by the State in its own address (School.region). Null while the State is blank:
 * the form asks for it first, since the groups after OBC are Maharashtra's own.
 */
export function categoriesOffered(state: string | null | undefined): readonly SocialCategory[] | null {
  if (!state?.trim()) return null;
  return isMaharashtra(state) ? SOCIAL_CATEGORIES : SOCIAL_CATEGORIES.filter((c) => !(MAHARASHTRA_SOCIAL_CATEGORIES as readonly string[]).includes(c));
}

/** The category a record holds, or null where it holds none or a word of neither list. */
export function recordedCategory(stored: string | null | undefined): RecordedCategory | null {
  const code = stored?.trim() ?? "";
  return Object.hasOwn(FEE_GROUP_OF_CATEGORY, code) ? (code as RecordedCategory) : null;
}

/**
 * What picking a category writes on the student's record. The weaker section has one answer at a college, so EWS also sets
 * the record's own yes; another category leaves that answer as it stands.
 */
export function categoryOnRecord(category: SocialCategory): { category: SocialCategory; ews?: true } {
  return category === "EWS" ? { category, ews: true } : { category };
}

/* ---------------------------------------------------------- the seat */

export const isSeatKind = (v: string | null | undefined): v is SeatKind => (SEAT_KINDS as readonly string[]).includes(v ?? "");
export const isSeatShare = (v: string | null | undefined): v is SeatShare => (SEAT_SHARES as readonly string[]).includes(v ?? "");
/** A seat reserved for one group. An open, fee-waiver, minority, institute, management or NRI seat is not, whoever sits on it. */
export const isReservedSeat = (kind: string | null | undefined): boolean => (RESERVED_SEAT_KINDS as readonly string[]).includes(kind ?? "");

/** The seats with a fee of their own, whatever the student's group. */
const OWN_FEE = ["MANAGEMENT", "INSTITUTE", "NRI"] as const satisfies readonly (SeatKind & CollegeCategory)[];
type OwnFeeSeat = (typeof OWN_FEE)[number];
const hasOwnFee = (kind: string): kind is OwnFeeSeat => (OWN_FEE as readonly string[]).includes(kind);

/**
 * THE FEE GROUP, worked out once, when the enrolment is made. A management, institute or NRI seat has a fee of its own; on
 * every other seat, an open, fee-waiver or minority one too, the student is asked the fee of THEIR OWN GROUP (the owner's
 * answer of 22 December 2026, "Their group's fee"). Null where the group is not on record: it is asked first.
 */
export function feeGroupFor(category: string | null | undefined, seatKind: SeatKind): CollegeCategory | null {
  if (hasOwnFee(seatKind)) return seatKind;
  const recorded = recordedCategory(category);
  return recorded ? FEE_GROUP_OF_CATEGORY[recorded] : null;
}

/**
 * Whether the seat came from the State's central rounds, which the State's fee concession asks (scholarshipTerms in the
 * contracts). A management, institute or NRI seat never did, nor did one from an institute-level or merit round. A quota
 * of INSTITUTE that no such round stands behind is what an enrolment is given when nobody knew, so it says nothing: null.
 */
export function seatFromStateRounds(e: { seatKind: string | null; quota: string; roundKind: string | null }): boolean | null {
  if (hasOwnFee(e.seatKind ?? "") || e.quota === "MANAGEMENT" || e.quota === "NRI") return false;
  if (e.roundKind && !e.roundKind.startsWith("CAP")) return false;
  if (e.quota === "INSTITUTE") return null;
  return e.roundKind || e.quota === "CAP" ? true : null;
}

/** The seats that are a quota by themselves. An open or a reserved seat is the round's. */
const OWN_QUOTA = ["MANAGEMENT", "NRI", "MINORITY", "TFWS", "INSTITUTE"] as const satisfies readonly (SeatKind & AdmissionQuota)[];
export const ownQuota = (kind: SeatKind): AdmissionQuota | null => (OWN_QUOTA as readonly string[]).includes(kind) ? (kind as AdmissionQuota) : null;
/** The quota, worked out from the round and the seat and no longer asked: an open or reserved seat is CAP in one of the CET Cell's rounds and INSTITUTE in any other. */
export function quotaForSeat(round: AdmissionRoundKind, kind: SeatKind): AdmissionQuota {
  return ownQuota(kind) ?? (round.startsWith("CAP") ? "CAP" : "INSTITUTE");
}

/* ---------------------------------------------------------- a round's seats */

/** The old code a kind of seat is counted under in AdmissionRound.seatsJson; a fee-waiver or minority seat never had one. */
export function oldCodeOfSeat(kind: SeatKind): CollegeCategory | null {
  if (kind === "OPEN" || hasOwnFee(kind)) return kind;
  return kind === "TFWS" || kind === "MINORITY" ? null : FEE_GROUP_OF_CATEGORY[kind];
}

/** The plan a round keeps (AdmissionRound.seatPlanJson), or null where it has none or it does not read. */
export function readSeatPlan(json: string | null | undefined): SeatPlan | null {
  if (!json) return null;
  try {
    const parsed = seatPlanSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A plan as lines, in the list's order: each kind with its seats, and the shares that lie inside them. */
export function seatPlanLines(plan: SeatPlan): { kind: SeatKind; seats: number; shares: { share: SeatShare; seats: number }[] }[] {
  return SEAT_KINDS.filter((kind) => plan[kind] !== undefined).map((kind) => ({
    kind,
    seats: plan[kind]!,
    shares: SEAT_SHARES.flatMap((share) => (plan[`${kind}/${share}`] === undefined ? [] : [{ share, seats: plan[`${kind}/${share}`]! }])),
  }));
}

/** The totals written beside the plan in the ten old codes, for a phone in use. A share is inside its kind and is not added again. */
export function oldSeatsOfPlan(plan: SeatPlan): Partial<Record<CollegeCategory, number>> {
  const out: Partial<Record<CollegeCategory, number>> = {};
  for (const { kind, seats } of seatPlanLines(plan)) {
    const code = oldCodeOfSeat(kind);
    if (code) out[code] = (out[code] ?? 0) + seats;
  }
  return out;
}

/* ---------------------------------------------------------- the CET Cell's words */

const squeeze = (cell: string) => cell.toUpperCase().replace(/[^A-Z0-9]+/g, "");

/** A group as the CET Cell writes it. Nomadic Tribes 1, 2 and 3 are its NT-B, NT-C and NT-D, and NT-A is the Vimukta Jati (brochure 2026-27, rule 6). */
const GROUP_WORDS: Record<string, SocialCategory> = {
  OPEN: "GENERAL", GENERAL: "GENERAL", GEN: "GENERAL",
  EWS: "EWS", SC: "SC", ST: "ST", OBC: "OBC", SEBC: "SEBC", SBC: "SBC",
  VJ: "VJ", VJA: "VJ", DTA: "VJ", VJDT: "VJ", VJDTA: "VJ", NTA: "VJ", DTVJ: "VJ", VJDTNTA: "VJ",
  NT1: "NT_B", NTB: "NT_B", NT2: "NT_C", NTC: "NT_C", NT3: "NT_D", NTD: "NT_D",
  NT1NTB: "NT_B", NT2NTC: "NT_C", NT3NTD: "NT_D",
};
const SEAT_WORDS: Record<string, SeatKind> = {
  TFWS: "TFWS", EWS: "EWS", MI: "MINORITY", MINORITY: "MINORITY", AI: "OPEN", ALLINDIA: "OPEN",
  INSTITUTE: "INSTITUTE", INSTITUTELEVEL: "INSTITUTE", MANAGEMENT: "MANAGEMENT", NRI: "NRI",
};
const SHARE_PREFIX: Record<string, SeatShare | null> = { G: null, L: "WOMEN", PWD: "DISABILITY", DEF: "DEFENCE" };
/** GOPENS, LSCH, PWDOBCS, DEFOPENS, GNT2O: whom for, the group, and last the State, home or other university. */
const SEAT_CODE = new RegExp(`^(G|L|PWD|DEF)?(${Object.keys(GROUP_WORDS).filter((w) => w !== "GENERAL" && w !== "GEN" && w !== "EWS").sort((a, b) => b.length - a.length).join("|")})([SHO])?$`);

export type AllotmentReading = { socialCategory: SocialCategory | null; seatKind: SeatKind | null; seatShare: SeatShare | null };

/**
 * ONE LINE OF AN ALLOTMENT LIST, its two cells read apart: the category cell gives the student's category and the seat
 * cell the seat. A word this does not know leaves its own fact blank for the office, and the seat is NEVER taken from the
 * category. One case crosses over: an EWS seat gives the category EWS where the category cell says open.
 */
export function readAllotmentCells(categoryCell: string, seatCell: string): AllotmentReading {
  const word = squeeze(categoryCell);
  let socialCategory = GROUP_WORDS[word] ?? GROUP_WORDS[word.replace(/^[GL](?=OPEN$)/, "")] ?? null;
  const seat = squeeze(seatCell);
  const code = SEAT_CODE.exec(seat);
  let seatKind = SEAT_WORDS[seat] ?? null;
  let seatShare: SeatShare | null = null;
  if (code) {
    const group = GROUP_WORDS[code[2]!]!;
    seatKind = group === "GENERAL" ? "OPEN" : group;
    seatShare = SHARE_PREFIX[code[1] ?? "G"] ?? null;
  } else if (seat === "ORPHAN") {
    // The list names no group for an orphan's seat, so the kind is left for the office.
    seatShare = "ORPHAN";
  }
  if (seatKind === "EWS" && socialCategory === "GENERAL") socialCategory = "EWS";
  return { socialCategory, seatKind, seatShare };
}

/* ---------------------------------------------------------- the words */

const CATEGORY_KEY = {
  GENERAL: "collegeOffice.socGENERAL", EWS: "collegeOffice.socEWS", SC: "collegeOffice.socSC", ST: "collegeOffice.socST", OBC: "collegeOffice.socOBC", SEBC: "collegeOffice.socSEBC",
  SBC: "collegeOffice.socSBC", VJ: "collegeOffice.socVJ", NT_B: "collegeOffice.socNT_B", NT_C: "collegeOffice.socNT_C", NT_D: "collegeOffice.socNT_D", NT: "collegeOffice.socNT",
} as const satisfies Record<RecordedCategory, TranslationKey>;
const SHARE_KEY = {
  WOMEN: "collegeOffice.shareWOMEN", OTHER_STATE: "collegeOffice.shareOTHER_STATE", DISABILITY: "collegeOffice.shareDISABILITY", DEFENCE: "collegeOffice.shareDEFENCE", ORPHAN: "collegeOffice.shareORPHAN",
} as const satisfies Record<SeatShare, TranslationKey>;
const SEAT_KEY = {
  OPEN: "collegeOffice.seatOPEN", TFWS: "collegeOffice.seatTFWS", MINORITY: "collegeOffice.seatMINORITY", INSTITUTE: "collegeOffice.seatINSTITUTE", MANAGEMENT: "collegeOffice.seatMANAGEMENT", NRI: "collegeOffice.seatNRI",
} as const satisfies Record<Exclude<SeatKind, SocialCategory>, TranslationKey>;

/** The category in the reader's language; a blank or unknown one says that it is not on record. */
export function categoryWords(t: Translate, category: string | null | undefined): string {
  const code = recordedCategory(category);
  return t(code ? CATEGORY_KEY[code] : "collegeOffice.categoryNotOnRecord");
}
/** The kind of seat in the reader's language: a reserved seat names its group. */
export function seatWords(t: Translate, kind: string | null | undefined): string {
  if (!isSeatKind(kind)) return t("collegeOffice.seatNotOnRecord");
  return isReservedSeat(kind) ? t("collegeOffice.seatReserved", { group: categoryWords(t, kind) }) : t(SEAT_KEY[kind as keyof typeof SEAT_KEY]);
}
/** Whom the seat was set aside for; empty where for nobody in particular. */
export function shareWords(t: Translate, share: string | null | undefined): string {
  return isSeatShare(share) ? t(SHARE_KEY[share]) : "";
}
