import { formatPaise, type Locale, type TranslationKey, type Translate } from "@edulink/i18n";
import type { DriveApplicationView, EligibilityFail, InternshipView, OfferKind, OfferView, PlacementSector } from "@edulink/contracts";

/**
 * The placement module's words on the phone (4 Oct 2026), the web's
 * components/placement/parts.tsx again: every coded value as a key, the
 * package as lakh a year, each eligibility reason as a sentence.
 */
export const DRIVE_STATUS_KEY: Record<string, TranslationKey> = { DRAFT: "placement.statusDRAFT", OPEN: "placement.statusOPEN", SHORTLISTING: "placement.statusSHORTLISTING", ROUNDS: "placement.statusROUNDS", OFFERS: "placement.statusOFFERS", CLOSED: "placement.statusCLOSED" };
export const APP_STATUS_KEY: Record<string, TranslationKey> = { APPLIED: "placement.appAPPLIED", SHORTLISTED: "placement.appSHORTLISTED", ROUND: "placement.appROUND", SELECTED: "placement.appSELECTED", REJECTED: "placement.appREJECTED", WITHDRAWN: "placement.appWITHDRAWN" };
export const OUTCOME_KEY: Record<string, TranslationKey> = { PASSED: "placement.outcomePASSED", REJECTED: "placement.outcomeREJECTED", ABSENT: "placement.outcomeABSENT", ON_HOLD: "placement.outcomeON_HOLD" };
/** A company's sectors, as the web's SECTOR_KEY (TA-351: the recruiter's form on the phone asks for them). */
export const SECTOR_KEY: Record<PlacementSector, TranslationKey> = { IT_SOFTWARE: "placement.sectorIT_SOFTWARE", CORE_ENGINEERING: "placement.sectorCORE_ENGINEERING", BFSI: "placement.sectorBFSI", CONSULTING: "placement.sectorCONSULTING", MANUFACTURING: "placement.sectorMANUFACTURING", PHARMA_HEALTH: "placement.sectorPHARMA_HEALTH", FMCG_RETAIL: "placement.sectorFMCG_RETAIL", EDTECH: "placement.sectorEDTECH", GOVT_PSU: "placement.sectorGOVT_PSU", STARTUP: "placement.sectorSTARTUP", OTHER: "placement.sectorOTHER" };
export const INTERNSHIP_STATUS_KEY: Record<string, TranslationKey> = { PROPOSED: "placement.internPROPOSED", APPROVED: "placement.internAPPROVED", SUBMITTED: "placement.internSUBMITTED", EVALUATED: "placement.internEVALUATED", CREDITED: "placement.internCREDITED", REFUSED: "placement.internREFUSED" };
const FAIL_KEY: Record<EligibilityFail["code"], TranslationKey> = {
  CGPA: "placement.failCGPA",
  CGPA_UNKNOWN: "placement.failCGPA_UNKNOWN",
  BACKLOGS: "placement.failBACKLOGS",
  BACKLOGS_UNKNOWN: "placement.failBACKLOGS_UNKNOWN",
  PROGRAMME: "placement.failPROGRAMME",
  BATCH: "placement.failBATCH",
  GENDER: "placement.failGENDER",
  OPTED_OUT: "placement.failOPTED_OUT",
  PLACED: "placement.failPLACED",
};

/** The state in words: an internship that was cancelled is sent as refused, with its day (packages/contracts). */
export const internshipStatusKey = (i: { status: string; cancelledOn?: string }): TranslationKey => (i.cancelledOn ? "placement.internCANCELLED" : INTERNSHIP_STATUS_KEY[i.status]!);
const MODE_KEY: Record<string, TranslationKey> = { ON_SITE: "placement.internModeON_SITE", ONLINE: "placement.internModeONLINE", MIXED: "placement.internModeMIXED" };
export const VISIT_MODE_KEY: Record<string, TranslationKey> = { ON_SITE: "placement.visitModeON_SITE", ONLINE: "placement.visitModeONLINE", PHONE: "placement.visitModePHONE" };

/** Where and how it is done, what it pays, whom to ask there, the visits, the days and the marks by item, each where it is said. */
export function internshipFacts(i: InternshipView, t: Translate, locale: Locale, day: (key: string) => string): string[] {
  return [
    i.cancelledOn ? (i.cancelledReason ? t("placement.internCancelledWhy", { date: day(i.cancelledOn), reason: i.cancelledReason }) : t("placement.internCancelledOn", { date: day(i.cancelledOn) })) : null,
    i.city || null,
    i.mode ? t(MODE_KEY[i.mode]!) : null,
    i.stipendPaise === 0 ? t("placement.stipendNone") : i.stipendPaise ? t("placement.stipendIs", { amount: formatPaise(i.stipendPaise, locale) }) : null,
    i.host ? t("placement.hostIs", { contact: [i.host.name, i.host.role, i.host.phone, i.host.email].filter(Boolean).join(", ") }) : null,
    i.daysConfirmed === null || i.daysConfirmed === undefined ? null : t("placement.daysConfirmedIs", { days: i.daysConfirmed }),
    i.visits?.length ? t("placement.visitsAre", { visits: i.visits.map((v) => `${day(v.on)} (${t(VISIT_MODE_KEY[v.mode]!)})`).join(", ") }) : null,
    i.itemMarks?.length ? t("placement.itemsAre", { items: i.itemMarks.map((x) => `${x.item} ${x.marks}/${x.outOf}`).join(", "), marks: i.vivaMarks ?? "—" }) : null,
  ].filter((x): x is string => x !== null);
}

export function lpa(rupees: number, t: Translate): string {
  return t("placement.lpa", { amount: String(Math.round((rupees / 100_000) * 100) / 100) });
}
export function packageRange(min: number, max: number, t: Translate): string {
  return min === max ? lpa(min, t) : `${lpa(min, t)} – ${lpa(max, t)}`;
}
export function reasons(failed: EligibilityFail[], t: Translate): string[] {
  return failed.map((f) => t(FAIL_KEY[f.code], { need: needOf(f), have: f.have ?? "—" }));
}
/** A package floor (PLACED, in rupees) reads in lakh, as on the web (A3-journeys-19). */
function needOf(f: EligibilityFail): string {
  if (f.need === null) return "";
  return f.code === "PLACED" && /^\d+(\.\d+)?$/.test(f.need) ? String(Math.round((Number(f.need) / 100_000) * 100) / 100) : f.need;
}
export function applicationLabel(a: Pick<DriveApplicationView, "status" | "round">, t: Translate): string {
  return a.status === "ROUND" ? t("placement.appRoundN", { round: a.round ?? 1 }) : t(APP_STATUS_KEY[a.status]!);
}
/** What an offer is for, as on the web; a job is not said beside every offer, so the line names only the two kinds of internship. */
export const OFFER_KIND_KEY: Record<OfferKind, TranslationKey> = { JOB: "placement.offerKindJOB", INTERNSHIP: "placement.offerKindINTERNSHIP", INTERNSHIP_TO_JOB: "placement.offerKindINTERNSHIP_TO_JOB" };

export function offerLine(o: OfferView, t: Translate): string {
  const state = o.joinedAt ? t("placement.offerJoined") : o.acceptedAt ? t("placement.offerAcceptedState") : o.declinedAt ? t("placement.offerDeclinedState") : t("placement.offerWaiting");
  const internship = o.kind && o.kind !== "JOB" ? t(OFFER_KIND_KEY[o.kind]) : null;
  return [o.companyName, internship, internship && o.packageRupees === 0 ? null : lpa(o.packageRupees, t), state, o.dreamException ? t("placement.dreamOffer") : null].filter(Boolean).join(" · ");
}
