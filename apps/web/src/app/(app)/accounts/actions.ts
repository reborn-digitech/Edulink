"use server";

import {
  ACCOUNT_HEADS,
  admissionFeeBodySchema,
  admissionRoundDatesSchema,
  admissionRoundSaveSchema,
  collegeApplicationBirthdateBodySchema,
  collegeAdmitBodySchema,
  collegeApplicationCreateSchema,
  collegeApplicationSeatBodySchema,
  collegeCancelBodySchema,
  collegeConcessionBodySchema,
  collegeFeeAboveBodySchema,
  collegeFeeOrderBodySchema,
  collegeFeeStructureBodySchema,
  collegeLibrarySettingsSchema,
  depositReturnBodySchema,
  eResourceSaveSchema,
  hostelRulesBodySchema,
  refundRulesSchema,
  routeCollegeBodySchema,
  scholarshipClaimCreateSchema,
  scholarshipClaimUpdateSchema,
  SEAT_KINDS,
  SEAT_SHARES,
  type HostelMedical,
  FEE_PROPOSAL_ADMISSIONS,
  FEE_PROPOSAL_LINES,
  feeProposalSaveSchema,
  universityPaymentBodySchema,
  universityPaymentVoidBodySchema,
  yearAccountSaveSchema,
} from "@edulink/contracts";
import { formatPaise, parseRupees } from "@edulink/i18n";
import { storeAttachments } from "@/lib/uploads";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import { AccessError, requireApiUser } from "@/lib/tenancy";
import { answerForm } from "@/lib/form-action";
import { RuleRefusal } from "@/lib/rule-refusal";
import { schoolZone } from "@/lib/school-zone";
import { roundOfForm } from "@/lib/squad-rounds";
import type { FieldMap, FormState } from "@/lib/form-state";
import { BY_COUNCIL } from "@/components/college-office/refund-rule";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import type { ActiveContext } from "@/lib/session";
import { admitStudent, approveSupernumerary, cancelAdmission, createApplication, importAllotments, offerSeat, recordAdmissionFee, recordRefund, recordUndertaking, saveRound, saveRoundDates, saveRoundRefundRules, setApplicationBirthdate, setApplicationSeat, setDocument } from "@/lib/college-admissions";
import { billMess, createCollegeStructure, decideConcession, concessionSaid, grantCollegeConcession, raiseDemands, raiseRouteFees, saveOfficeSettings } from "@/lib/college-fees";
import { allowAboveOrder, saveFeeOrder, type FeeApproval } from "@/lib/fee-approval";
import { saveFeeProposal } from "@/lib/fee-proposal";
import { noteRemittance, voidRemittance } from "@/lib/university-dues";
import { saveYearAccount } from "@/lib/year-accounts";
import { addClaimDocument, createClaim, updateClaim } from "@/lib/scholarships";
import { clearLine } from "@/lib/no-dues";
import { leaveCollege } from "@/lib/college-records";
import type { DepartureInput } from "@/lib/school-record";
import { recordDepositReturn } from "@/lib/deposits";
import { changeRoom, importCalendar, importIsbnList, isbnImportSentence, logSquadRound, removeSquadRound, saveCollegeLibrarySettings, saveEResource, saveHostelRules, saveRouteCollege } from "@/lib/college-campus";

/**
 * THE COLLEGE OFFICE'S FORMS (4 October 2026): the accounts desk, college
 * admissions, scholarships, no-dues, leaving, and the college settings of the
 * library, hostel and transport. Every form posts here with a `back` path and
 * returns there with ?ok= or ?error= in the reader's language; who may do
 * what is decided in the libraries, as for the /api/v1 doors.
 */

const BACK = /^\/(accounts|admin\/college-admissions|admin\/college-campus|library\/college|hostel\/squad|student\/scholarships)(\/[\w-]*)*$/;

function backOf(formData: FormData): string {
  const raw = String(formData.get("back") ?? "");
  const [path, query = ""] = raw.split("?");
  if (!path || !BACK.test(path)) return "/accounts";
  const keep = new URLSearchParams(query);
  keep.delete("ok");
  keep.delete("error");
  const q = keep.toString();
  return q ? `${path}?${q}` : path;
}


const str = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();
const int = (formData: FormData, name: string) => {
  const v = str(formData, name);
  return v === "" ? Number.NaN : Number(v);
};
/** An amount as typed, in paise. An empty box is NaN, which every caller refuses or leaves out; what is typed and cannot be read is refused at its box, never left out. */
const rupees = (formData: FormData, name: string) => {
  const typed = str(formData, name);
  if (!typed) return Number.NaN;
  const paise = parseRupees(typed);
  if (paise === null) throw new RuleRefusal("fees.refuseAmount", 422, undefined, name);
  return paise;
};

type Said = { key: TranslationKey; vars?: Record<string, string | number> };
type Done = TranslationKey | { key: TranslationKey; vars?: Record<string, string | number>; note?: Said } | { note: Said } | null;
/** A form the schema refused, its error the cause (lib/form-state.ts reads which box it is about). */
class FormError extends Error {
  override name = "FormError";
  constructor(cause?: unknown) {
    super("form", cause === undefined ? undefined : { cause });
  }
}
function parsed<T>(result: { success: true; data: T } | { success: false; error?: unknown }): T {
  if (!result.success) throw new FormError(result.error);
  return result.data;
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

/* ------------------------------- Admissions ------------------------------- */

const REFUND_DAYS = ["lastDateKey", "wholeUntilKey", "flatUntilKey", "classesStartKey"] as const;
/** The days of a refund rule as the form has them; an empty box is no day. */
const refundDaysIn = (formData: FormData) => Object.fromEntries(REFUND_DAYS.flatMap((k) => (str(formData, k) ? [[k, str(formData, k)]] : [])));
/** A round's rule and days; the list's "each programme by its own council" is no rule but byCouncil. */
const refundRulesIn = (formData: FormData): Record<string, unknown> => {
  const rule = str(formData, "rule");
  return { ...(rule === BY_COUNCIL ? { byCouncil: true } : rule ? { rule } : {}), ...refundDaysIn(formData) };
};

export async function saveRoundAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const seatPlan: Record<string, number> = {};
    for (const [k, v] of formData.entries()) if (k.startsWith("seat_") && String(v).trim() !== "") seatPlan[k.slice(5)] = Number(v);
    for (const kind of SEAT_KINDS) if (SEAT_SHARES.reduce((n, share) => n + (seatPlan[`${kind}/${share}`] ?? 0), 0) > (seatPlan[kind] ?? 0)) throw new RuleRefusal("collegeOffice.refuseSeatShares", 422, undefined, `seat_${kind}`);
    await saveRound(ctx, parsed(admissionRoundSaveSchema.safeParse({ programmeId: str(formData, "programmeId") || null, intakeYear: int(formData, "intakeYear"), kind: str(formData, "kind"), name: str(formData, "name"), opensOn: str(formData, "opensOn"), closesOn: str(formData, "closesOn"), seats: {}, seatPlan, refundRules: refundRulesIn(formData) })), { keepConfirmedRefund: true });
    return "collegeOffice.roundSaved";
  }, { "collegeOffice.refuseRoundDates": "closesOn", "collegeOffice.refuseRefundDays": "flatUntilKey", ...Object.fromEntries(SEAT_KINDS.flatMap((kind) => [kind, ...SEAT_SHARES.map((share) => `${kind}/${share}`)]).map((key) => [`seatPlan.${key}`, `seat_${key}`])) });
}

/** A round's dates alone (TA-572): extend it, or close it by moving the closing day; the seats are not retyped. */
export async function saveRoundDatesAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveRoundDates(ctx, str(formData, "roundId"), parsed(admissionRoundDatesSchema.safeParse({ opensOn: str(formData, "opensOn"), closesOn: str(formData, "closesOn") })));
    return "collegeOffice.roundDatesSaved";
  }, { "collegeOffice.refuseRoundDates": "closesOn" });
}

/** The office confirms the rule and the days every cancellation of the round follows; a day not announced yet may be left out. */
export async function saveRoundRefundAction(previous: FormState, formData: FormData): Promise<FormState> {
  const work = async (ctx: ActiveContext): Promise<Done> => {
    const typed = refundRulesIn(formData);
    const rules = parsed(refundRulesSchema.safeParse(typed.byCouncil || typed.rule ? typed : { ...typed, rule: "" }));
    const { recorded } = await saveRoundRefundRules(ctx, str(formData, "roundId"), rules);
    return recorded ? { key: "collegeOffice.roundRefundSavedAfter", vars: { n: recorded } } : "collegeOffice.roundRefundSaved";
  };
  return run(previous, formData, work, { "collegeOffice.refuseRefundDays": "flatUntilKey" });
}

/** How many refused lines of a pasted list are named at once; the rest are counted. */
const IMPORT_REFUSED_SHOWN = 20;

export async function importAllotmentsAction(previous: FormState, formData: FormData): Promise<FormState> {
  const text = String(formData.get("text") ?? "");
  const answer = await run(previous, formData, async (ctx) => {
    const r = await importAllotments(ctx, str(formData, "roundId"), text);
    const done = { key: "collegeOffice.importDone" as const, vars: { added: r.added, already: r.already, refused: r.refused.length } };
    if (r.refused.length === 0) return done;
    const t = await getT();
    const typed = text.split(/\r\n|\r|\n/);
    const lines = r.refused.slice(0, IMPORT_REFUSED_SHOWN).map((x) => t("collegeOffice.importRefusedLine", { line: x.line, said: (typed[x.line - 1] ?? "").split(/[,\t]+/).slice(0, 3).join(" ").trim().slice(0, 80), reason: t(`collegeOffice.importRefused_${x.reason}` as TranslationKey) }));
    if (r.refused.length > IMPORT_REFUSED_SHOWN) lines.push(t("collegeOffice.placingAndMore", { n: r.refused.length - IMPORT_REFUSED_SHOWN }));
    return { ...done, note: { key: "collegeOffice.importRefused" as const, vars: { lines: lines.join("\n") } } };
  });
  // A form starts clean when its count of times done moves on: where a line was refused it stands, so that the pasted text can be mended.
  return answer.note ? { ...answer, n: previous.n } : answer;
}

/** What the library refuses about a date of birth, said at that box. */
const BIRTHDATE_FIELDS: FieldMap = { "collegeOffice.refuseDates": "birthdateKey", "collegeOffice.refuseBirthdate": "birthdateKey", "common.birthdateBefore1900": "birthdateKey" };

export async function createApplicationAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const extra = formData.getAll("extra").map(String).filter((x) => x === "gap" || x === "migration");
    const fromAllotment = str(formData, "capAllotmentId");
    const contact = Object.fromEntries((["gender", "phone", "studentPhone", "email"] as const).flatMap((k) => (str(formData, k) ? [[k, k === "phone" || k === "studentPhone" ? str(formData, k).replace(/[\s().-]/g, "") : str(formData, k)]] : [])));
    const input = fromAllotment
      ? { roundId: str(formData, "roundId"), capAllotmentId: fromAllotment, ...(str(formData, "programmeId") ? { programmeId: str(formData, "programmeId") } : {}), ...(str(formData, "birthdateKey") ? { birthdateKey: str(formData, "birthdateKey") } : {}), extraDocuments: extra }
      : { roundId: str(formData, "roundId"), programmeId: str(formData, "programmeId"), applicantName: str(formData, "applicantName"), socialCategory: str(formData, "socialCategory"), seatKind: str(formData, "seatKind"), seatShare: str(formData, "seatShare") || null, ...(str(formData, "meritRank") ? { meritRank: int(formData, "meritRank") } : {}), ...(str(formData, "birthdateKey") ? { birthdateKey: str(formData, "birthdateKey") } : {}), extraDocuments: extra };
    const a = await createApplication(ctx, parsed(collegeApplicationCreateSchema.safeParse({ ...input, ...contact })));
    return { key: "collegeOffice.applicationSaved", vars: { name: a.applicantName } };
  }, { ...BIRTHDATE_FIELDS, "collegeOffice.refuseCategoryState": "socialCategory" });
}

export async function documentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const status = str(formData, "status");
    // The scanned certificate, when one is attached: stored, and its id kept on the checklist (files.ts lets the office read it).
    const file = formData.get("file");
    let fileId: string | undefined;
    if (file instanceof File && file.size > 0) fileId = (await storeAttachments([file], { max: 1 }))[0]?.fileId;
    await setDocument(ctx, str(formData, "applicationId"), { doc: str(formData, "doc") as never, ...(status ? { status: status as "PENDING" | "VERIFIED" | "REJECTED" } : {}), ...(str(formData, "note") ? { note: str(formData, "note") } : {}) }, { fileId: fileId ?? null });
    return "collegeOffice.documentSaved";
  });
}

/** The applicant's date of birth on an application not yet admitted, which admission needs. */
export async function applicationBirthdateAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx) => {
      const b = parsed(collegeApplicationBirthdateBodySchema.safeParse({ birthdateKey: str(formData, "birthdateKey") }));
      await setApplicationBirthdate(ctx, str(formData, "applicationId"), b.birthdateKey);
      return "collegeOffice.birthdateSaved";
    },
    BIRTHDATE_FIELDS,
  );
}

/** The applicant's category and the seat, filled in or corrected on the application. */
export async function applicationSeatAction(previous: FormState, formData: FormData): Promise<FormState> {
  const work = async (ctx: ActiveContext): Promise<Done> => {
    await setApplicationSeat(ctx, str(formData, "applicationId"), parsed(collegeApplicationSeatBodySchema.safeParse({ socialCategory: str(formData, "socialCategory"), seatKind: str(formData, "seatKind"), seatShare: str(formData, "seatShare") || null })));
    return "collegeOffice.seatSaved";
  };
  return run(previous, formData, work, { "collegeOffice.refuseCategoryState": "socialCategory", "collegeOffice.refuseKindFull": "seatKind" });
}

export async function undertakingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await recordUndertaking(ctx, str(formData, "applicationId"), str(formData, "by") === "PARENT" ? "PARENT" : "STUDENT");
    return "collegeOffice.undertakingSaved";
  });
}

export async function offerAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const a = await offerSeat(ctx, str(formData, "applicationId"));
    return a.status === "FEE_DUE" ? "collegeOffice.offeredFeeDue" : "collegeOffice.offeredNoStructure";
  });
}

export async function admissionFeeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const amountPaise = rupees(formData, "amount");
    // The schema's least is said in paise ("Use 100 or more."), which a person who types rupees would read wrongly.
    if (amountPaise < 100) throw new RuleRefusal("fees.refuseAmount", 422, undefined, "amount");
    await recordAdmissionFee(ctx, str(formData, "applicationId"), parsed(admissionFeeBodySchema.safeParse({ amountPaise, method: str(formData, "method"), reference: str(formData, "reference") })));
    return "collegeOffice.feeRecorded";
  }, { amountPaise: "amount", "collegeOffice.refuseFeeShort": "amount", "collegeOffice.refuseFeeOver": "amount" });
}

export async function admitAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const ownPhone = str(formData, "studentPhone").replace(/[\s().-]/g, "");
    const phone = ownPhone ? parsed(collegeAdmitBodySchema.pick({ studentPhone: true }).safeParse({ studentPhone: ownPhone })) : {};
    const r = await admitStudent(ctx, str(formData, "applicationId"), { ...phone, ...(str(formData, "prn") ? { prn: str(formData, "prn") } : {}), ...(str(formData, "apaarId") ? { apaarId: str(formData, "apaarId") } : {}), ...(str(formData, "abcId") ? { abcId: str(formData, "abcId") } : {}) });
    return { key: "collegeOffice.admitted", vars: { code: r.studentCode } };
  });
}

export async function supernumeraryAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await approveSupernumerary(ctx, str(formData, "applicationId"), { reason: str(formData, "reason") });
    return "collegeOffice.supernumeraryDone";
  });
}

export async function cancelAdmissionAction(previous: FormState, formData: FormData): Promise<FormState> {
  const work = async (ctx: ActiveContext): Promise<Done> => {
    // The rule and the days are the ones the page showed (hidden boxes): where the round's have changed since, the cancellation is refused rather than recorded on figures nobody saw.
    const rule = str(formData, "rule");
    const refilled = str(formData, "seatRefilled");
    const b = parsed(collegeCancelBodySchema.safeParse({ reason: str(formData, "reason"), ...(rule ? { rule } : {}), ...refundDaysIn(formData), ...(refilled ? { seatRefilled: refilled === "YES" } : {}), ...(str(formData, "refilledShare") ? { refilledSharePaise: rupees(formData, "refilledShare") } : {}) }));
    await cancelAdmission(ctx, str(formData, "applicationId"), b);
    return "collegeOffice.cancelled";
  };
  return run(previous, formData, work, { "collegeOffice.refuseRefundAfterStart": "refilledShare", refilledSharePaise: "refilledShare" });
}

export async function refundAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await recordRefund(ctx, str(formData, "applicationId"), str(formData, "reference"));
    return "collegeOffice.refundRecorded";
  });
}

/* ------------------------------ Fees, accounts ---------------------------- */

/** The order as the form has it: an empty box is "not typed". */
const orderIn = (formData: FormData) => {
  const amount = rupees(formData, "approvedPaise");
  return { approvalRef: str(formData, "approvalRef"), approvedPaise: Number.isFinite(amount) ? amount : null, approvedOn: str(formData, "approvedOn") || null, approvedToSession: str(formData, "approvedToSession") ? int(formData, "approvedToSession") : null };
};
/** What the desk must act on after a structure or its order is saved: it stays on the page. */
const orderNote = async (a: FeeApproval, published: boolean): Promise<Said | undefined> => {
  if (a.waits) return { key: published ? "collegeOffice.structureAboveStands" : "collegeOffice.structureAboveWaits", vars: { charged: formatPaise(a.comparedPaise, await getLocale()), approved: formatPaise(a.approvedPaise!, await getLocale()) } };
  if (a.approvedPaise === null) return { key: "collegeOffice.structureNotCompared" };
  return a.ended ? { key: "collegeOffice.structureOrderEnded" } : undefined;
};

export async function feeOrderAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const a = await saveFeeOrder(ctx, str(formData, "structureId"), parsed(collegeFeeOrderBodySchema.safeParse({ ...orderIn(formData), version: str(formData, "version") })));
    return { key: "collegeOffice.orderSaved", note: await orderNote(a, a.published) };
  });
}

export async function aboveOrderAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await allowAboveOrder(ctx, str(formData, "structureId"), parsed(collegeFeeAboveBodySchema.safeParse({ reason: str(formData, "reason"), version: str(formData, "version") })));
    return "collegeOffice.aboveSaved";
  });
}

export async function universityPaymentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await noteRemittance(ctx, parsed(universityPaymentBodySchema.safeParse({ academicYearId: str(formData, "academicYearId"), headId: str(formData, "headId"), amountPaise: rupees(formData, "amount"), students: str(formData, "students") ? int(formData, "students") : null, paidOn: str(formData, "paidOn"), reference: str(formData, "reference"), note: str(formData, "note") })));
    return "collegeOffice.universityNoteSaved";
  }, { amountPaise: "amount" });
}

export async function universityVoidAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await voidRemittance(ctx, str(formData, "remittanceId"), parsed(universityPaymentVoidBodySchema.safeParse({ reason: str(formData, "reason") })));
    return "collegeOffice.universityVoidSaved";
  });
}

/** The year's accounts by head. Every box is posted and only what was changed is sent, each with what the page had shown. */
export async function yearAccountAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const lines: Record<string, unknown> = {};
    for (const { code } of ACCOUNT_HEADS) {
      const amount = rupees(formData, `amount_${code}`);
      const paise = Number.isFinite(amount) ? amount : null;
      const note = str(formData, `note_${code}`);
      const was = { paise: str(formData, `was_${code}`) ? int(formData, `was_${code}`) : null, note: str(formData, `wasnote_${code}`) };
      if (paise !== was.paise || note !== was.note) lines[code] = { paise, note, was };
    }
    const now = { name: str(formData, "auditorName"), auditedOn: str(formData, "auditedOn") || null };
    const was = { name: str(formData, "wasAuditorName"), auditedOn: str(formData, "wasAuditedOn") || null };
    const file = formData.get("file");
    const [stored] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
    try {
      const fileId = stored ? await ticketForStored(ctx.user.id, stored) : str(formData, "noFile") === "1" ? null : undefined;
      const { changed } = await saveYearAccount(ctx, parsed(yearAccountSaveSchema.safeParse({ year: int(formData, "year"), lines, ...(now.name !== was.name || now.auditedOn !== was.auditedOn ? { auditor: { ...now, was } } : {}), ...(fileId === undefined ? {} : { fileId, fileWas: str(formData, "wasFile") || null }) })));
      return changed ? "collegeOffice.yearSaved" : { note: { key: "collegeOffice.yearNothingChanged" } };
    } catch (error) {
      if (stored) await dropUnlessHeld(stored);
      throw error;
    }
  }, { fileId: "file", "auditor.auditedOn": "auditedOn", "auditor.name": "auditorName", ...Object.fromEntries(ACCOUNT_HEADS.flatMap(({ code }) => [[code, `amount_${code}`], [`lines.${code}.paise`, `amount_${code}`], [`lines.${code}.note`, `note_${code}`]])) });
}

/** An amount of the fee proposal at its box: null where the box is empty, refused there where it is past what a line can hold. */
const proposalAmount = (formData: FormData, name: string, mostPaise: number): number | null => {
  const paise = rupees(formData, name);
  if (!Number.isFinite(paise)) return null;
  if (paise > mostPaise) throw new RuleRefusal("collegeOffice.refuseProposalAmount", 422, { most: formatPaise(mostPaise) }, name);
  return paise;
};

/** One part of a session's fee proposal; the form says which. */
export async function feeProposalAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const part = str(formData, "part");
    const base = { part, year: int(formData, "year"), version: str(formData, "version") };
    const save = async (body: Record<string, unknown>) => saveFeeProposal(ctx, parsed(feeProposalSaveSchema.safeParse({ ...base, ...body })));
    const said = (changed: number): Done => (changed ? "collegeOffice.yearSaved" : { note: { key: "collegeOffice.yearNothingChanged" } });
    const dayIn = (name: string) => str(formData, name) || null;
    if (part === "START") return (await save({})).changed ? "collegeOffice.proposalStarted" : null;
    if (part === "REMOVE") return (await save({})).changed ? "collegeOffice.proposalRemoved" : null;
    if (part === "SENT") return said((await save({ sentOn: dayIn("sentOn"), applicationNumber: str(formData, "applicationNumber"), lateCause: str(formData, "lateCause") })).changed);
    if (part === "LINES") {
      const lines = Object.fromEntries(FEE_PROPOSAL_LINES.flatMap((code) => { const paise = proposalAmount(formData, `line_${code}`, 1_000_000_000_000); return paise === null ? [] : [[code, paise]]; }));
      return said((await save({ lines, take: str(formData, "take") === "1" })).changed);
    }
    if (part === "COURSES") {
      const courses = Array.from({ length: Math.min(200, int(formData, "rows") || 0) }, (_, i) => {
        const [askedPaise, interimPaise, finalPaise] = ["asked", "interim", "final"].map((k) => proposalAmount(formData, `${k}_${i}`, 1_000_000_000));
        const programmeId = str(formData, `course_${i}`);
        if (!programmeId && (askedPaise ?? interimPaise ?? finalPaise) !== null) throw new RuleRefusal("collegeOffice.refuseProposalPick", 422, undefined, `course_${i}`);
        return { programmeId, yearOfStudy: str(formData, `study_${i}`) ? int(formData, `study_${i}`) : null, askedPaise, interimPaise, finalPaise };
      });
      return said((await save({ courses: courses.filter((c) => c.programmeId) })).changed);
    }
    if (part === "STUDENTS") {
      const students = str(formData, "programmes").split(",").filter(Boolean).flatMap((programmeId) => FEE_PROPOSAL_ADMISSIONS.flatMap((admissionKind) => {
        const [name, typed] = [`n_${programmeId}_${admissionKind}`, str(formData, `n_${programmeId}_${admissionKind}`)];
        if (typed && !/^\d{1,5}$/.test(typed)) throw new RuleRefusal("collegeOffice.refuseProposalNumber", 422, undefined, name);
        return typed ? [{ programmeId, admissionKind, students: Number(typed) }] : [];
      }));
      return said((await save({ studentsYear: int(formData, "studentsYear"), students, take: str(formData, "take") === "1" })).changed);
    }
    if (part === "FILL") {
      const { changed, above = [] } = await save({ ordersVersion: str(formData, "ordersVersion"), approvalRef: str(formData, "approvalRef") });
      const note = above.length ? { note: { key: "collegeOffice.proposalFillAbove" as const, vars: { names: above.join(", ") } } } : {};
      if (!changed) return { note: above.length ? note.note! : { key: "collegeOffice.proposalFillNone" } };
      return { key: changed === 1 ? "collegeOffice.proposalFilledOne" : "collegeOffice.proposalFilled", vars: { n: changed }, ...note };
    }
    // The orders, each with its paper; one that is refused is thrown away again.
    const kept: Awaited<ReturnType<typeof storeAttachments>> = [];
    try {
      const paper = async (name: string) => {
        const file = formData.get(name);
        const [stored] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
        if (stored) kept.push(stored);
        return stored ? await ticketForStored(ctx.user.id, stored) : str(formData, `no_${name}`) === "1" ? null : undefined;
      };
      const [interimFileId, orderFileId] = [await paper("interimFileId"), await paper("orderFileId")];
      return said((await save({ interimOrderOn: dayIn("interimOrderOn"), finalOrderOn: dayIn("finalOrderOn"), reviewAskedOn: dayIn("reviewAskedOn"), ...(interimFileId === undefined ? {} : { interimFileId }), ...(orderFileId === undefined ? {} : { orderFileId }) })).changed);
    } catch (error) {
      for (const stored of kept) await dropUnlessHeld(stored);
      throw error;
    }
  });
}

export async function structureAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const heads = formData.getAll("headId").map(String);
    const terms = [1, 2]
      .map((n) => ({ label: str(formData, `term${n}Label`), dueDateKey: str(formData, `term${n}Due`), lines: heads.map((headId) => ({ headId, amountPaise: rupees(formData, `term${n}_${headId}`) })).filter((l) => Number.isFinite(l.amountPaise) && l.amountPaise > 0) }))
      .filter((x) => x.label && x.lines.length > 0);
    const slabs = [1, 2].map((n) => ({ afterDays: int(formData, `slab${n}Days`), paise: rupees(formData, `slab${n}Amount`) })).filter((x) => Number.isFinite(x.afterDays) && Number.isFinite(x.paise) && x.afterDays > 0);
    const saved = await createCollegeStructure(ctx, parsed(collegeFeeStructureBodySchema.safeParse({ ...orderIn(formData), programmeId: str(formData, "programmeId"), yearOfStudy: int(formData, "yearOfStudy"), category: str(formData, "category"), name: str(formData, "name"), terms, lateFeeSlabs: slabs })));
    const note = await orderNote(saved.approval, saved.published);
    return saved.published ? { key: "collegeOffice.structureSaved", note } : { note: note! };
  });
}

export async function raiseDemandsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await raiseDemands(ctx, { yearConfirmedFor: formData.getAll("yearConfirmedFor").map(String) });
    const notPlaced = r.notPlaced.length;
    return { key: notPlaced ? "collegeOffice.demandsRaisedNotPlaced" : "collegeOffice.demandsRaised", vars: { ...(notPlaced ? { notPlaced } : {}), assigned: r.assigned, unchanged: r.unchanged, missing: r.noStructure.length, refused: r.refused, waiting: r.yearDiffers.length } };
  });
}

export async function concessionAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const kind = str(formData, "kind") === "PERCENT" ? "PERCENT" : "AMOUNT";
    const value = kind === "PERCENT" ? Math.round(Number(str(formData, "value")) * 100) : rupees(formData, "value");
    const r = await grantCollegeConcession(ctx, parsed(collegeConcessionBodySchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId"), headId: str(formData, "headId") || null, kind, value, reason: str(formData, "reason"), authority: str(formData, "authority") })));
    if (r.approvalStatus === "PENDING") return "collegeOffice.concessionPending";
    return concessionSaid(r, await getLocale()) ?? "collegeOffice.concessionApplied";
  }, { "fees.refusePercent": "value", "fees.refuseReason": "reason" });
}

export async function decideConcessionAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const approve = str(formData, "approve") === "1";
    const r = await decideConcession(ctx, str(formData, "concessionId"), { approve });
    const said = concessionSaid(r, await getLocale());
    if (said) return said;
    // What was decided, which is not what was pressed where another principal had decided it first.
    return r.approvalStatus === "APPROVED" ? "collegeOffice.concessionApproved" : "collegeOffice.concessionRefused";
  });
}

export async function officeSettingsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const limit = rupees(formData, "limit");
    if (!Number.isFinite(limit) || limit < 0) throw new FormError();
    await saveOfficeSettings(ctx, { concessionLimitPaise: limit });
    return "collegeOffice.settingsSaved";
  }, { "collegeOffice.refuseAmountOver": "limit" });
}

export async function messBillAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await billMess(ctx, { month: str(formData, "month") });
    return { key: "collegeOffice.messBilled", vars: { billed: r.billed, already: r.already } };
  });
}

export async function routeFeesAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await raiseRouteFees(ctx, { termLabel: str(formData, "termLabel"), dueDateKey: str(formData, "dueDateKey") });
    return { key: "collegeOffice.routeFeesRaised", vars: { raised: r.raised, already: r.already } };
  });
}

/* ------------------------------ Scholarships ------------------------------ */

/**
 * The scholarship forms answer in place (A3-journeys-27): a refusal keeps
 * what was typed and is said under the box it is about. Which box each of
 * the library's refusals and the schema's figures is:
 */
const CLAIM_EXPECTED_FIELDS: FieldMap = { "collegeOffice.refuseSchemeNotOpen": "expected", "collegeOffice.refuseSchemeNoCategory": "expected", "fees.refuseAmount": "expected", amountPaise: "expected" };
const CLAIM_FIELDS: FieldMap = { "collegeOffice.refuseSchemeNotOpen": "scheme", "collegeOffice.refuseSchemeNoCategory": "scheme", "collegeOffice.refuseDates": "appliedOn", expectedPaise: "expected" };
const CLAIM_STEP_FIELDS: FieldMap = { "collegeOffice.refuseDates": "on", "collegeOffice.refuseDisbursedAmount": "amount", amountPaise: "amount" };

export async function createClaimAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(
    previous,
    formData,
    async () => {
      const ctx = await requireApiUser();
      const expected = str(formData, "expected");
      await createClaim(ctx, parsed(scholarshipClaimCreateSchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId"), scheme: str(formData, "scheme"), ...(str(formData, "portalApplicationId") ? { portalApplicationId: str(formData, "portalApplicationId") } : {}), ...(str(formData, "appliedOn") ? { appliedOn: str(formData, "appliedOn") } : {}), ...(expected ? { expectedPaise: rupees(formData, "expected") } : {}) })));
      return "collegeOffice.claimSaved";
    },
    { revalidate: [backOf(formData)], fields: CLAIM_FIELDS },
  );
}

export async function updateClaimAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(
    previous,
    formData,
    async () => {
      const ctx = await requireApiUser();
      const action = str(formData, "action");
      const body =
        action === "EXPECTED"
          ? { action, ...(str(formData, "expected") ? { amountPaise: rupees(formData, "expected") } : {}) }
          : action === "SANCTION"
            ? { action, amountPaise: rupees(formData, "amount"), on: str(formData, "on") }
            : action === "DISBURSE"
              ? { action, amountPaise: rupees(formData, "amount"), on: str(formData, "on"), reference: str(formData, "reference") }
              : action === "PORTAL_ID"
                ? { action, portalApplicationId: str(formData, "portalApplicationId") }
                : { action, reason: str(formData, "reason") };
      await updateClaim(ctx, str(formData, "claimId"), parsed(scholarshipClaimUpdateSchema.safeParse(body)));
      return "collegeOffice.claimUpdated";
    },
    { revalidate: [backOf(formData)], fields: str(formData, "action") === "EXPECTED" ? CLAIM_EXPECTED_FIELDS : CLAIM_STEP_FIELDS },
  );
}

/* ------------------------------ No-dues, leaving -------------------------- */

export async function clearLineAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await clearLine(ctx, str(formData, "studentMembershipId"), { event: str(formData, "event") as "EXAM_FORM" | "HOSTEL_EXIT" | "LEAVING", desk: str(formData, "desk") as "ACCOUNTS" | "LIBRARY" | "HOSTEL" | "LAB", ...(str(formData, "note") ? { note: str(formData, "note") } : {}) });
    return "collegeOffice.lineCleared";
  });
}

export async function leaveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const reason = str(formData, "reason");
    const r = await leaveCollege(ctx, str(formData, "studentMembershipId"), { leftOn: str(formData, "leftOn"), reason: reason === "GRADUATED" || reason === "TRANSFERRED" ? reason : "LEFT", ...(str(formData, "cautionReturnRef") ? { cautionReturnRef: str(formData, "cautionReturnRef") } : {}), conduct: (str(formData, "conduct") || null) as DepartureInput["conduct"], destination: str(formData, "destination"), note: str(formData, "note") });
    // With a reference typed the deposit has gone back already, and the desk is not told to pay it again.
    if (r.givenBackPaise > 0) return { key: "collegeOffice.leftDoneGiven", vars: { amount: formatPaise(r.givenBackPaise) } };
    if (r.cautionReturnPaise > 0) return { key: "collegeOffice.leftDone", vars: { amount: formatPaise(r.cautionReturnPaise) } };
    return "collegeOffice.leftDoneNone";
  });
}

/** The day and the reference of a deposit given back after the leaving (EXTRA-M15). */
export async function depositReturnAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx) => {
      const r = await recordDepositReturn(ctx, str(formData, "studentMembershipId"), parsed(depositReturnBodySchema.safeParse({ paidOn: str(formData, "paidOn"), reference: str(formData, "reference"), correct: str(formData, "correct") === "1" })));
      return { key: "collegeOffice.depositRecorded", vars: { amount: formatPaise(r.amountPaise) } };
    },
    { "collegeOffice.refuseDates": "paidOn", "collegeOffice.refuseDepositFuture": "paidOn", "collegeOffice.refuseDepositReturned": "studentMembershipId" },
  );
}

/* ------------------------- Library, hostel, transport --------------------- */

export async function collegeLibrarySettingsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveCollegeLibrarySettings(ctx, parsed(collegeLibrarySettingsSchema.safeParse({ facultyLimit: int(formData, "facultyLimit"), facultyLoanDays: int(formData, "facultyLoanDays"), collegeStudentLimit: int(formData, "collegeStudentLimit"), collegeStudentLoanDays: int(formData, "collegeStudentLoanDays"), bookBankExtra: int(formData, "bookBankExtra") })));
    return "collegeOffice.settingsSaved";
  });
}

export async function eResourceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveEResource(ctx, parsed(eResourceSaveSchema.safeParse({ name: str(formData, "name"), url: str(formData, "url"), kind: str(formData, "kind") })));
    return "collegeOffice.eResourceSaved";
  });
}

export async function isbnImportAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const text = String(formData.get("text") ?? "");
    if (!text.trim()) throw new AccessError("campusForms.isbnEmpty");
    // The school's catalogue form and this one say the same (qb-C, QB-11): one title or many, the failing ISBNs named.
    return isbnImportSentence(await importIsbnList(ctx, text));
  });
}

/** The doctor or hospital a hostel calls: all four boxes empty is none, and any of them needs the name. */
function doctorIn(formData: FormData): HostelMedical | null {
  const [provider, far, hours, phone] = ["doctorProvider", "doctorDistance", "doctorHours", "doctorPhone"].map((name) => str(formData, name)) as [string, string, string, string];
  if (!provider && !far && !hours && !phone) return null;
  if (provider.length < 2) throw new RuleRefusal("hostel.refuseDoctor", 422, undefined, "doctorProvider");
  if (far && !(/^\d{1,3}(\.\d{1,2})?$/.test(far) && Number(far) <= 500)) throw new RuleRefusal("hostel.refuseDistance", 422, undefined, "doctorDistance");
  return { provider, distanceKm: far ? Number(far) : null, hours, phone };
}

export async function hostelRulesAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const [h, m] = str(formData, "curfew").split(":").map(Number);
    await saveHostelRules(ctx, str(formData, "hostelId"), parsed(hostelRulesBodySchema.safeParse({ curfewMinute: (h ?? 0) * 60 + (m ?? 0), nightOutAllowed: formData.get("nightOutAllowed") === "on", messMonthlyPaise: rupees(formData, "mess"), medical: doctorIn(formData) })));
    return "collegeOffice.settingsSaved";
  });
}

export async function squadRoundAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const round = roundOfForm(formData, await schoolZone(ctx.schoolId));
    await logSquadRound(ctx, round);
    return round.id ? "duties.antiRagging.corrected" : "collegeOffice.squadLogged";
  });
}

export async function removeSquadRoundAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await removeSquadRound(ctx, str(formData, "id"));
    return "duties.antiRagging.removed";
  });
}

export async function roomChangeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    // A yes counts for the boarder, the room and the bed it was asked about, and no other (components/hostel/bed-confirm.tsx).
    const confirmed = str(formData, "confirmed") !== "" && str(formData, "confirmed") === ["allotmentId", "roomId", "bed"].map((name) => str(formData, name)).join("|");
    await changeRoom(ctx, { allotmentId: str(formData, "allotmentId"), roomId: str(formData, "roomId"), bed: int(formData, "bed"), confirmed });
    return "collegeOffice.roomChanged";
  });
}

export async function routeCollegeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveRouteCollege(ctx, str(formData, "routeId"), parsed(routeCollegeBodySchema.safeParse({ kind: str(formData, "kind"), feePerTermPaise: rupees(formData, "fee") || 0 })));
    return "collegeOffice.settingsSaved";
  });
}

export async function calendarImportAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await importCalendar(ctx, String(formData.get("text") ?? ""));
    return { key: "collegeOffice.calendarImported", vars: { added: r.added, already: r.already, refused: r.refused.length } };
  });
}

/* ------------------------------ The student's own ------------------------- */

export async function claimDocumentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new FormError();
    const [stored] = await storeAttachments([file], { max: 1 });
    if (!stored) throw new FormError();
    const key = str(formData, "key");
    await addClaimDocument(ctx, str(formData, "claimId"), { key: ["income", "caste", "domicile", "fee_receipt", "bank_passbook", "marksheet", "other"].includes(key) ? key : "other", fileId: stored.fileId, name: stored.name.slice(0, 120) }, { storedHere: true });
    return "collegeOffice.documentSaved";
  });
}
