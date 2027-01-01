import "server-only";
import type { Prisma } from "@prisma/client";
import { SCHOLARSHIP_ELIGIBLE_HEAD_KINDS, scholarshipTerms, type CollegeCategory, type ScholarshipFacts, type ScholarshipHead, type ScholarshipScheme, type StudentLedger } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { formatPaise, type Locale } from "@edulink/i18n";
import { assertCollege } from "./modules";
import { audit } from "./audit";
import { notify } from "./notify";
import { readJson, writeJson } from "./json";
import { todayKey } from "./dates";
import { currentAcademicYear } from "./academic-year";
import { anyTakenBack, assignPlansAs, CONCESSION_LIMIT_DEFAULT_PAISE, createStructure, creditOf, creditsOn, creditTerm, dateToDay, dayToDate, liveConcessions, owedIfTakenBack, regenerateDemands, type CreditTerm, type DemandLine, type KeptTerm } from "./fees";
import { approvalOf, checkedOrder, settleNewStructure, type FeeApproval, type FeeOrder } from "./fee-approval";
import { campusDesk, collegeDesk, collegeStudent, MONEY_READ, MONEY_WRITE, nameOf, officeUserIds, scholarshipFactsOf, SCHOOL_MONEY_WRITE, standingOf, yearKeyOf } from "./college-office";
import { feeWays } from "./fees-payments";
import { assertGuardianAccess } from "./tenancy";
import { forSchool } from "./tenant-context";
import { studentsNotPlaced } from "./college-placing";
import { awaitedByDemand } from "./scholarship-awaited";
import { translator } from "./i18n/dictionary";
import { LOCALES, normaliseLocale } from "./i18n/locales";
import type { ActiveContext } from "./session";

/**
 * A COLLEGE'S FEES (4 October 2026; the ACCOUNTS desk, which hangs on no
 * module). The school's fee module (fees.ts, fees-payments.ts) is the ledger
 * — heads, structures, plans, demands, receipts, the bank import with UTR
 * matching — and a college keeps its money in it unchanged. What a college
 * adds sits here:
 *
 * STRUCTURES BY PROGRAMME, YEAR AND CATEGORY. A college structure is a
 * FeeStructure with `programmeId`, `yearOfStudy` and `category` set, the fee
 * regulating authority's approval reference and the late-fee slabs, one
 * instalment per term. A student is put on the one that matches their
 * programme, year of study and admission category (`raiseDemands`, idempotent:
 * a second run finds everyone already on their structure and changes
 * nothing; a student whose structure is missing is listed by name).
 *
 * CONCESSIONS WITH THE AUTHORITY NAMED, and the principal's approval above
 * the office's limit (CollegeOfficeSettings): a concession worth more than
 * the limit is written PENDING and NOT applied until the principal approves.
 *
 * THE LEDGER NET OF THE STATE'S SHARE (`ledgerFor`). What a scholarship is
 * expected to bring (APPLIED: the office's estimate; SANCTIONED: the
 * sanctioned amount) is a receivable set against the year's open demands in
 * due order, so the family sees what it owes net of it. A disbursement is a
 * payment on the ledger (scholarships.ts records it as the bank credit it
 * is); a lapse takes the receivable away and the demand is the family's
 * again. Computed on read, never stored.
 *
 * MESS AND ROUTE FEES: a month's mess charge for each boarder and a term's
 * route fee for each rider, as demands under the MESS and TRANSPORT heads,
 * each raised once. owner-batch-item5 (27 Oct 2026): a SCHOOL raises them too —
 * its office (ADMIN; the school version has no ACCOUNTS desk) with the HOSTEL or
 * TRANSPORT module on, through `campusDesk`; a college's path is unchanged.
 */

/* -------------------------------------------------------------------------- */
/* Structures                                                                  */
/* -------------------------------------------------------------------------- */

type Slab = { afterDays: number; paise: number };

export async function listCollegeStructures(ctx: ActiveContext, academicYearId?: string) {
  const d = await collegeDesk(ctx, MONEY_READ);
  const year = academicYearId ? await db.academicYear.findFirst({ where: { id: academicYearId, schoolId: d.schoolId }, select: { id: true, name: true } }) : await currentAcademicYear(d.schoolId);
  const read = async (where: Prisma.FeeStructureWhereInput) => {
    const rows = await db.feeStructure.findMany({
      where: { schoolId: d.schoolId, programmeId: { not: null }, archivedAt: null, ...where },
      orderBy: [{ year: { startDate: "desc" } }, { programmeId: "asc" }, { yearOfStudy: "asc" }, { category: "asc" }, { id: "asc" }],
      include: { year: { select: { name: true, startDate: true } }, instalments: { orderBy: { sortOrder: "asc" }, include: { lines: { select: { amountPaise: true, head: { select: { kind: true } } } } } }, _count: { select: { plans: true } } },
    });
    return rows.map((s) => {
      const terms = s.instalments.map((i) => ({ label: i.label, dueDateKey: dateToDay(i.dueDate), totalPaise: i.lines.reduce((a, l) => a + l.amountPaise, 0) }));
      return { yearName: s.year.name, id: s.id, name: s.name, programmeId: s.programmeId!, yearOfStudy: s.yearOfStudy ?? 1, category: s.category as CollegeCategory, approvalRef: s.approvalRef, published: Boolean(s.publishedAt), totalPaise: terms.reduce((a, t) => a + t.totalPaise, 0), terms, lateFeeSlabs: readJson<Slab[]>(s.lateFeeSlabsJson, []), students: s._count.plans, approval: approvalOf(s) };
    });
  };
  // An order that comes after its year is over can show an excess there: it waits for the principal beside this year's.
  const [structures, others] = await Promise.all([year ? read({ academicYearId: year.id }) : [], read({ ...(year ? { academicYearId: { not: year.id } } : {}), approvedPaise: { not: null }, excessReason: null })]);
  return { year: year ? { id: year.id, name: year.name } : null, structures, waitingInOtherYears: others.filter((s) => s.approval.waits) };
}

/**
 * A structure as the authority approved it: one per programme, year of study,
 * category and academic year (a second for the same four is refused — a
 * change after publishing is a new year's structure or an archived one
 * replaced). Written through the fee module and published at once, since an
 * approved fee is not a draft; one whose tuition and development are above the
 * amount of the authority's order waits for the principal's reason (fee-approval.ts).
 */
export async function createCollegeStructure(
  ctx: ActiveContext,
  input: { academicYearId?: string; programmeId: string; yearOfStudy: number; category: CollegeCategory; name: string; terms: { label: string; dueDateKey: string; lines: { headId: string; amountPaise: number }[] }[]; lateFeeSlabs: Slab[] } & FeeOrder,
): Promise<{ id: string; published: boolean; approval: FeeApproval }> {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  const programme = await db.programme.findFirst({ where: { id: input.programmeId, schoolId: d.schoolId }, select: { id: true } });
  if (!programme) throw new AccessError("collegeOffice.refuseProgramme");
  const year = input.academicYearId ? await db.academicYear.findFirst({ where: { id: input.academicYearId, schoolId: d.schoolId }, select: { id: true } }) : await currentAcademicYear(d.schoolId);
  if (!year) throw new AccessError("fees.refuseNoYear");
  const clash = await db.feeStructure.findFirst({ where: { schoolId: d.schoolId, academicYearId: year.id, programmeId: input.programmeId, yearOfStudy: input.yearOfStudy, category: input.category, archivedAt: null }, select: { id: true } });
  if (clash) throw new AccessError("collegeOffice.refuseStructureExists");
  const order = await checkedOrder(d.schoolId, input);
  const slabs = [...input.lateFeeSlabs].sort((a, b) => a.afterDays - b.afterDays);
  const id = await createStructure(ctx, { academicYearId: year.id, name: input.name, gradeLevel: null, instalments: input.terms });
  const approval = await settleNewStructure(d, id, year.id, { ...order, programmeId: input.programmeId, yearOfStudy: input.yearOfStudy, category: input.category, lateFeeSlabsJson: writeJson(slabs) });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.structure", targetType: "FeeStructure", targetId: id, meta: { programmeId: input.programmeId, yearOfStudy: input.yearOfStudy, category: input.category, approvedPaise: order.approvedPaise, comparedPaise: approval.comparedPaise, published: !approval.waits } });
  return { id, published: !approval.waits, approval };
}

/** The late fee a demand overdue by `days` carries under the structure's slabs: the highest slab reached. */
export function lateFeeFor(days: number, slabs: readonly Slab[]): number {
  let fee = 0;
  for (const s of slabs) if (days >= s.afterDays) fee = Math.max(fee, s.paise);
  return fee;
}

/**
 * Every active student of the college on the structure their programme, year
 * of study and category call for, with their demands for each term. A second
 * run changes nothing (the fee module's assignment keeps a student on the
 * same structure as unchanged); a student with nothing paid moves to the
 * right structure; one with money paid against another is refused by the fee
 * module and counted.
 *
 * A YEAR OF STUDY IN DOUBT IS NOT CHARGED. The seat's saved year is moved by hand, one student at a time, so before
 * it is moved it still names last year's. A student whose saved year is not the one their year of entry gives is
 * left out and named (`yearDiffers`) until the seat is moved or the office says the saved year is right
 * (`yearConfirmedFor`: a repeater, a direct second-year student).
 */
export async function raiseDemands(ctx: ActiveContext, input: { academicYearId?: string; programmeId?: string; yearConfirmedFor?: string[] }) {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  const year = input.academicYearId ? await db.academicYear.findFirst({ where: { id: input.academicYearId, schoolId: d.schoolId } }) : await currentAcademicYear(d.schoolId);
  if (!year) throw new AccessError("fees.refuseNoYear");
  const startYear = year.startDate.getUTCFullYear();
  const enrolments = await db.programmeEnrolment.findMany({
    where: { schoolId: d.schoolId, status: "ACTIVE", ...(input.programmeId ? { programmeId: input.programmeId } : {}), student: { status: "ACTIVE", leftAt: null } },
    select: { studentMembershipId: true, placedAt: true, createdAt: true, student: { select: { user: { select: { name: true, preferredName: true } }, feePlans: { where: { academicYearId: year.id }, select: { createdAt: true, structureId: true } } } } },
  });
  // On the roll with no enrolment, so on no structure: named, and not left out without a word (RANK-03).
  const notPlaced = await studentsNotPlaced(d.schoolId, input.programmeId);
  const structures = await db.feeStructure.findMany({ where: { schoolId: d.schoolId, academicYearId: year.id, programmeId: { not: null }, publishedAt: { not: null }, archivedAt: null }, select: { id: true, programmeId: true, yearOfStudy: true, category: true } });
  const byStructure = new Map<string, string[]>();
  const noStructure: { studentMembershipId: string; name: string }[] = [];
  const confirmed = new Set(input.yearConfirmedFor ?? []);
  const yearDiffers = (await yearDifferences(d.schoolId, year, input.programmeId)).filter((x) => !confirmed.has(x.studentMembershipId));
  const waits = new Set(yearDiffers.map((x) => x.studentMembershipId));
  let unchanged = 0;
  for (const e of enrolments) {
    if (waits.has(e.studentMembershipId)) continue;
    const s = await standingOf(e.studentMembershipId, startYear);
    const match = structures.find((x) => x.programmeId === s.programmeId && x.yearOfStudy === s.yearOfStudy && x.category === s.category);
    // The office gave this student an enrolment after another structure's fee of this year was asked: that fee stays, and the fee group counts from next year.
    if (e.placedAt && e.student.feePlans.some((p) => p.createdAt < e.createdAt && p.structureId !== match?.id)) {
      unchanged += 1;
      continue;
    }
    if (!match) {
      noStructure.push({ studentMembershipId: e.studentMembershipId, name: nameOf(e.student.user) });
      continue;
    }
    byStructure.set(match.id, [...(byStructure.get(match.id) ?? []), e.studentMembershipId]);
  }
  const caller = { schoolId: d.schoolId, userId: d.userId, role: d.role, membershipId: d.membershipId };
  let assigned = 0;
  let refused = 0;
  for (const [structureId, ids] of byStructure) {
    const r = await assignPlansAs(caller, { structureId, studentMembershipIds: ids });
    assigned += r.assigned + r.moved;
    unchanged += r.unchanged;
    refused += r.refused.length;
  }
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.raise", targetType: "AcademicYear", targetId: year.id, meta: { students: enrolments.length, assigned, unchanged, refused, noStructure: noStructure.length, yearDiffers: yearDiffers.length, notPlaced: notPlaced.length } });
  return { students: enrolments.length + notPlaced.length, assigned, unchanged, noStructure, refused, yearDiffers, notPlaced };
}

export type YearDiffers = { studentMembershipId: string; name: string; savedYear: number; yearByEntry: number };

/**
 * The active students whose seat's saved year of study is not the one their year of entry gives in this academic
 * year. One already on a structure of the saved year is settled: the office confirmed it, or it was charged before.
 */
async function yearDifferences(schoolId: string, year: { id: string; startDate: Date }, programmeId?: string): Promise<YearDiffers[]> {
  const rows = await db.programmeEnrolment.findMany({
    where: { schoolId, status: "ACTIVE", ...(programmeId ? { programmeId } : {}), student: { status: "ACTIVE", leftAt: null, academicSeat: { isNot: null } } },
    orderBy: { student: { user: { name: "asc" } } },
    select: { studentMembershipId: true, programmeId: true, yearOfEntry: true, student: { select: { user: { select: { name: true, preferredName: true } }, academicSeat: { select: { yearOfStudy: true } }, feePlans: { where: { academicYearId: year.id }, select: { structure: { select: { programmeId: true, yearOfStudy: true } } } } } } },
  });
  const out: YearDiffers[] = [];
  for (const r of rows) {
    const savedYear = r.student.academicSeat!.yearOfStudy;
    const yearByEntry = Math.max(1, year.startDate.getUTCFullYear() - r.yearOfEntry + 1);
    if (savedYear === yearByEntry) continue;
    if (r.student.feePlans.some((p) => p.structure.programmeId === r.programmeId && p.structure.yearOfStudy === savedYear)) continue;
    out.push({ studentMembershipId: r.studentMembershipId, name: nameOf(r.student.user), savedYear, yearByEntry });
  }
  return out;
}

/** Who this year's raise would leave out until the office confirms their year of study: the structures page's list. */
export async function yearsToConfirm(ctx: ActiveContext): Promise<YearDiffers[]> {
  const d = await collegeDesk(ctx, MONEY_READ);
  const year = await currentAcademicYear(d.schoolId);
  return year ? yearDifferences(d.schoolId, year) : [];
}

/* -------------------------------------------------------------------------- */
/* Concessions                                                                 */
/* -------------------------------------------------------------------------- */

export async function officeSettings(schoolId: string): Promise<{ concessionLimitPaise: number }> {
  const row = await db.collegeOfficeSettings.findUnique({ where: { schoolId }, select: { concessionLimitPaise: true } });
  return { concessionLimitPaise: row?.concessionLimitPaise ?? CONCESSION_LIMIT_DEFAULT_PAISE };
}

export async function accountsSettingsFor(ctx: ActiveContext) {
  const d = await collegeDesk(ctx, MONEY_READ);
  return officeSettings(d.schoolId);
}

export async function saveOfficeSettings(ctx: ActiveContext, input: { concessionLimitPaise: number }) {
  const d = await collegeDesk(ctx, ["ADMIN"]);
  // The largest sum the college's money forms take (contracts college-office.ts); the database cannot keep much more.
  if (input.concessionLimitPaise > 2_000_000_000) throw new AccessError("collegeOffice.refuseAmountOver");
  await db.collegeOfficeSettings.upsert({ where: { schoolId: d.schoolId }, create: { schoolId: d.schoolId, concessionLimitPaise: input.concessionLimitPaise, updatedByUserId: d.userId }, update: { concessionLimitPaise: input.concessionLimitPaise, updatedByUserId: d.userId } });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.settings", targetType: "School", targetId: d.schoolId, meta: { concessionLimitPaise: input.concessionLimitPaise } });
  return officeSettings(d.schoolId);
}

type TermLines = { headId: string; grossPaise: number }[];

/**
 * The terms a student's concessions for the year will be taken from (TA-004, testing analysis of 13 November 2026):
 * their demands when they have them; before any is written, the structure of their plan, or else the published
 * structure their standing (programme, year of study, category) calls for, which is the one `raiseDemands` will put
 * them on. Null when none of these exists: a concession granted then could not be valued.
 */
async function termsFor(schoolId: string, studentMembershipId: string, academicYearId: string): Promise<TermLines[] | null> {
  const demands = await db.feeDemand.findMany({ where: { schoolId, studentMembershipId, academicYearId, instalmentId: { not: null } }, select: { linesJson: true } });
  if (demands.length) return demands.map((x) => readJson<TermLines>(x.linesJson, []));
  const plan = await db.studentFeePlan.findUnique({ where: { studentMembershipId_academicYearId: { studentMembershipId, academicYearId } }, select: { structureId: true } });
  let structureId = plan?.structureId ?? null;
  if (!structureId) {
    const year = await db.academicYear.findFirst({ where: { id: academicYearId, schoolId }, select: { startDate: true } });
    const s = year ? await standingOf(studentMembershipId, year.startDate.getUTCFullYear()) : null;
    if (s?.programmeId && s.yearOfStudy !== null && s.category) {
      const match = await db.feeStructure.findFirst({ where: { schoolId, academicYearId, programmeId: s.programmeId, yearOfStudy: s.yearOfStudy, category: s.category, publishedAt: { not: null }, archivedAt: null }, select: { id: true } });
      structureId = match?.id ?? null;
    }
  }
  if (!structureId) return null;
  const instalments = await db.feeInstalment.findMany({ where: { schoolId, structureId }, select: { lines: { select: { headId: true, amountPaise: true } } } });
  return instalments.length ? instalments.map((i) => i.lines.map((l) => ({ headId: l.headId, grossPaise: l.amountPaise }))) : null;
}

/**
 * What a concession takes off this year's terms, in paise. `known` is false when the terms could not be found
 * (see termsFor): such a concession is the principal's to decide, whatever its face value.
 */
function worthOn(terms: TermLines[] | null, c: { headId: string | null; kind: string; value: number }): { paise: number; known: boolean } {
  if (!terms) return { paise: c.kind === "PERCENT" ? 0 : c.value, known: false };
  const gross = terms.flat().filter((l) => !c.headId || l.headId === c.headId).reduce((a, l) => a + l.grossPaise, 0);
  if (c.kind === "PERCENT") return { paise: Math.round((gross * c.value) / 10000), known: true };
  // An amount is taken per instalment (fees.ts), so its worth is the amount once per term, never more than the gross.
  return { paise: Math.min(gross, c.value * Math.max(1, terms.length)), known: true };
}

/** What a concession takes off this year's demands, in paise: worked out on the gross the student's plan asks. */
async function concessionWorth(schoolId: string, studentMembershipId: string, academicYearId: string, c: { headId: string | null; kind: string; value: number }): Promise<number> {
  return worthOn(await termsFor(schoolId, studentMembershipId, academicYearId), c).paise;
}

/**
 * A concession at a college: the reason and the sanctioning authority
 * recorded; worth more than the office's limit, it waits for the principal
 * and is not applied until approved.
 */
export async function grantCollegeConcession(ctx: ActiveContext, input: { studentMembershipId: string; headId?: string | null; kind: "PERCENT" | "AMOUNT"; value: number; reason: string; authority: string }): Promise<{ id: string; approvalStatus: "APPROVED" | "PENDING"; valuePaise: number; keptTerms: KeptTerm[]; creditTerms: CreditTerm[] }> {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  const student = await collegeStudent(d.schoolId, input.studentMembershipId);
  const year = await currentAcademicYear(d.schoolId);
  if (!year) throw new AccessError("fees.refuseNoYear");
  if (input.headId && !(await db.feeHead.findFirst({ where: { id: input.headId, schoolId: d.schoolId }, select: { id: true } }))) throw new AccessError("fees.refuseUnknownHead");
  if (input.kind === "PERCENT" && (input.value <= 0 || input.value > 10000)) throw new AccessError("fees.refusePercent");
  const reason = input.reason.trim().slice(0, 200);
  if (reason.length < 3) throw new AccessError("fees.refuseReason");
  // THE LIMIT ON WHAT THE OFFICE'S CONCESSIONS TAKE TOGETHER (TA-004). This one is valued on the terms it will be
  // taken from, demands or not yet; the limit is compared with it plus every live concession of the student's year
  // the principal has not approved (waiting, or applied by the office on its own word). One that cannot be valued
  // waits for the principal.
  const terms = await termsFor(d.schoolId, student.id, year.id);
  const worth = worthOn(terms, { headId: input.headId ?? null, kind: input.kind, value: input.value });
  const valuePaise = worth.paise;
  const unsanctioned = await db.feeConcession.findMany({ where: { schoolId: d.schoolId, studentMembershipId: student.id, academicYearId: year.id, revokedAt: null, approvalStatus: { in: ["PENDING", "APPROVED"] } }, select: { headId: true, kind: true, value: true, approvalStatus: true, grantedByUserId: true, approvedByUserId: true } });
  const together = unsanctioned.filter((c) => c.approvalStatus === "PENDING" || (c.approvedByUserId !== null && c.approvedByUserId === c.grantedByUserId)).reduce((a, c) => a + worthOn(terms, c).paise, valuePaise);
  const { concessionLimitPaise } = await officeSettings(d.schoolId);
  const approvalStatus = !worth.known || together > concessionLimitPaise ? "PENDING" : "APPROVED";
  const { id, keptTerms, creditTerms } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const row = await tx.feeConcession.create({ data: { schoolId: d.schoolId, studentMembershipId: student.id, academicYearId: year.id, headId: input.headId ?? null, kind: input.kind, value: input.value, reason, grantedByUserId: d.userId, authority: input.authority.trim().slice(0, 120), approvalStatus, ...(approvalStatus === "APPROVED" ? { approvedByUserId: d.userId, approvedAt: new Date() } : {}) }, select: { id: true } });
    if (approvalStatus !== "APPROVED") return { id: row.id, keptTerms: [], creditTerms: [] };
    const r = await regenerateDemands(tx, d.schoolId, student.id, year.id, row.id);
    return { id: row.id, keptTerms: r.keptTerms, creditTerms: r.creditTerms };
  });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.concession", targetType: "Membership", targetId: student.id, meta: { concessionId: id, kind: input.kind, value: input.value, valuePaise, approvalStatus, ...creditMeta(creditTerms) } });
  if (approvalStatus === "PENDING") {
    const principals = await officeUserIds(d.schoolId, ["PRINCIPAL"]);
    await Promise.all(principals.map((userId) => notify({ userId, schoolId: d.schoolId, kind: "SYSTEM", titleKey: "collegeOffice.notifConcessionAsk", titleVars: { name: nameOf(student.user) }, url: "/accounts/concessions" }).catch(() => undefined)));
  }
  return { id, approvalStatus, valuePaise, keptTerms, creditTerms };
}

/** The log's record of what a concession did to terms already paid on. */
const creditMeta = (terms: CreditTerm[]) => (terms.length ? { creditPaise: terms.reduce((a, x) => a + x.creditPaise, 0), overPaise: terms.reduce((a, x) => a + x.overPaise, 0) } : {});

/** What approving a waiting concession would put as a credit on terms with money already on them, and how much of it is more than is left to pay there. */
async function creditIfApproved(schoolId: string, timezone: string, c: { id: string; studentMembershipId: string; academicYearId: string; headId: string | null; kind: string; value: number }): Promise<{ onPaidTermsPaise: number; overPaidPaise: number }> {
  const paid = await db.feeDemand.findMany({ where: { schoolId, studentMembershipId: c.studentMembershipId, academicYearId: c.academicYearId, instalmentId: { not: null }, paidPaise: { gt: 0 }, status: { in: ["OPEN", "PART", "PAID"] } }, select: { linesJson: true, grossPaise: true, paidPaise: true } });
  if (!paid.length) return { onPaidTermsPaise: 0, overPaidPaise: 0 };
  const live = [...(await liveConcessions(db, schoolId, c.studentMembershipId, c.academicYearId, timezone)), { id: c.id, headId: c.headId, kind: c.kind, value: c.value, onKey: todayKey(timezone) }];
  const takenBack = await anyTakenBack(db, schoolId, c.studentMembershipId, c.academicYearId);
  const each = paid.map((x) => creditOf(creditTerm(readJson<DemandLine[]>(x.linesJson, []), live, { takenBack, newId: c.id }), c.id, x));
  return { onPaidTermsPaise: each.reduce((a, x) => a + x.creditPaise, 0), overPaidPaise: each.reduce((a, x) => a + x.overPaise, 0) };
}

export async function pendingConcessions(ctx: ActiveContext) {
  const d = await collegeDesk(ctx, MONEY_READ);
  const rows = await db.feeConcession.findMany({ where: { schoolId: d.schoolId, approvalStatus: "PENDING", revokedAt: null }, orderBy: { createdAt: "asc" }, include: { student: { select: { user: { select: { name: true, preferredName: true } } } }, grantedBy: { select: { name: true } } } });
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { timezone: true } });
  const items = [];
  const refusals = new Map<string, Awaited<ReturnType<typeof owedIfTakenBack>>>();
  for (const c of rows) {
    const key = `${c.studentMembershipId}|${c.academicYearId}`;
    if (!refusals.has(key)) refusals.set(key, await owedIfTakenBack(d.schoolId, c.studentMembershipId, c.academicYearId));
    const owedIfRefused = refusals.get(key)!.get(c.id);
    items.push({ ...(await creditIfApproved(d.schoolId, timezone, c)), ...(owedIfRefused ? { owedIfRefused } : {}), id: c.id, studentMembershipId: c.studentMembershipId, studentName: nameOf(c.student.user), kind: c.kind, value: c.value, valuePaise: await concessionWorth(d.schoolId, c.studentMembershipId, c.academicYearId, c), reason: c.reason, authority: c.authority, grantedBy: c.grantedBy.name, createdAt: c.createdAt.toISOString() });
  }
  return { items };
}

/**
 * The principal's word on a concession above the limit: approved, it is applied now; refused, it is not, and one already
 * in a term with money on it when the limit sent it back goes out of that term, as one taken back does.
 */
export async function decideConcession(ctx: ActiveContext, concessionId: string, input: { approve: boolean; note?: string }): Promise<{ approvalStatus: string; keptTerms?: KeptTerm[]; creditTerms?: CreditTerm[] }> {
  const d = await collegeDesk(ctx, ["PRINCIPAL"]);
  const c = await db.feeConcession.findFirst({ where: { id: concessionId, schoolId: d.schoolId }, select: { id: true, approvalStatus: true, studentMembershipId: true, academicYearId: true, grantedByUserId: true } });
  if (!c) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  // FOUR EYES (A3-S-4, 5 Oct 2026): a concession over the limit is approved by someone other than whoever granted it.
  if (c.grantedByUserId === d.userId) throw new AccessError("collegeDesks.refuseOwnAsk");
  if (c.approvalStatus !== "PENDING") return { approvalStatus: c.approvalStatus };
  const approvalStatus = input.approve ? "APPROVED" : "REFUSED";
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // ONE DECISION, WHOEVER PRESSES. Two presses at once each read PENDING above; the write is on that condition, so the
    // second finds it decided and changes, logs and tells nothing. An approval and a refusal at once left the
    // concession refused and still taken off. One taken back while it waited is not there to approve.
    const moved = await tx.feeConcession.updateMany({ where: { id: c.id, schoolId: d.schoolId, approvalStatus: "PENDING", revokedAt: null }, data: { approvalStatus, approvedByUserId: d.userId, approvedAt: new Date() } });
    if (moved.count !== 1) return null;
    const { keptTerms, creditTerms } = await regenerateDemands(tx, d.schoolId, c.studentMembershipId, c.academicYearId, c.id);
    return input.approve ? { keptTerms, creditTerms } : { keptTerms: [], creditTerms: [] };
  });
  if (!done) {
    const now = await db.feeConcession.findFirst({ where: { id: c.id, schoolId: d.schoolId, revokedAt: null }, select: { approvalStatus: true } });
    if (!now) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
    return { approvalStatus: now.approvalStatus };
  }
  const { keptTerms, creditTerms } = done;
  const said = concessionSaid(done);
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: input.approve ? "college.fees.concessionApprove" : "college.fees.concessionRefuse", targetType: "FeeConcession", targetId: c.id, meta: { note: input.note?.trim().slice(0, 300) ?? null, ...creditMeta(creditTerms) } });
  await notify({ userId: c.grantedByUserId, schoolId: d.schoolId, kind: "SYSTEM", titleKey: input.approve ? "collegeOffice.notifConcessionApproved" : "collegeOffice.notifConcessionRefused", ...(said ? { bodyKey: said.key, bodyVars: said.vars } : {}), url: "/accounts/concessions" }).catch(() => undefined);
  return { approvalStatus, keptTerms, creditTerms };
}

/**
 * What the page and the notice say of a concession approved after money was paid: the credit and its terms, and by how
 * much it is more than was left to pay there; or, for a term already carried into the next year, that it is not taken
 * off. Null when every term it is on was unpaid.
 */
export function concessionSaid(r: { keptTerms?: KeptTerm[]; creditTerms?: CreditTerm[] }, locale: Locale = "en") {
  const kept = r.keptTerms ?? [];
  const credited = r.creditTerms ?? [];
  const sum = (xs: number[]) => formatPaise(xs.reduce((a, x) => a + x, 0), locale);
  const names = (xs: { label: string }[]) => xs.map((x) => x.label).join(", ");
  const vars = { amount: sum(credited.map((x) => x.creditPaise)), terms: names(credited) };
  const over = credited.filter((x) => x.overPaise > 0);
  const notTaken = sum(kept.map((k) => k.notTakenPaise));
  // One term paid in full and the next carried forward: both are said, or the desk never hears of the credit.
  if (kept.length && credited.length) return { key: "collegeOffice.concessionCreditedKept" as const, vars: { ...vars, over: sum(over.map((x) => x.overPaise)), kept: notTaken, keptTerms: names(kept) } };
  if (kept.length) return { key: "collegeOffice.concessionNotTaken" as const, vars: { amount: notTaken, terms: names(kept) } };
  if (!credited.length) return null;
  if (over.length) return { key: "collegeOffice.concessionCreditedOver" as const, vars: { ...vars, over: sum(over.map((x) => x.overPaise)), overTerms: names(over) } };
  return { key: "collegeOffice.concessionCredited" as const, vars };
}

/* -------------------------------------------------------------------------- */
/* The ledger net of the state's share                                         */
/* -------------------------------------------------------------------------- */

/** What one claim is still expected to bring: the estimate while APPLIED, the sanction while SANCTIONED, nothing once settled or gone. */
export function claimReceivable(c: { status: string; expectedPaise: number; sanctionedPaise: number | null; disbursedPaise: number | null }): number {
  if (c.status === "APPLIED") return Math.max(0, c.expectedPaise);
  if (c.status === "SANCTIONED") return Math.max(0, (c.sanctionedPaise ?? 0) - (c.disbursedPaise ?? 0));
  return 0;
}

/**
 * The figure a claim's line shows beside its status (A3-journeys-39): what the state paid once DISBURSED, what was
 * sanctioned once SANCTIONED, what is still expected otherwise (a lapsed or rejected claim: nothing). The
 * receivable alone read ₹0 for a disbursed claim — true of the receivable, wrong as the claim's amount.
 */
export function claimShownPaise(c: { status: string; expectedPaise?: number | null; receivablePaise?: number; sanctionedPaise: number | null; disbursedPaise: number | null }): number {
  if (c.status === "DISBURSED") return c.disbursedPaise ?? 0;
  if (c.status === "SANCTIONED") return c.sanctionedPaise ?? 0;
  return c.expectedPaise ?? c.receivablePaise ?? 0;
}

/**
 * THE STUDENT'S LEDGER FOR A YEAR (the function other builders read): each
 * demand with the scholarship receivable set against it (scholarship-awaited.ts,
 * an earlier year's claim on the balance carried from that year among it), what was paid, and what the family owes net of the
 * state's share. `academicYearId` defaults to the current year. Plain reads;
 * the caller has bound the person.
 */
export async function ledgerFor(studentMembershipId: string, academicYearId?: string): Promise<StudentLedger> {
  const m = await db.membership.findFirst({ where: { id: studentMembershipId, role: "STUDENT" }, select: { id: true, schoolId: true, user: { select: { name: true, preferredName: true } }, school: { select: { timezone: true } } } });
  if (!m) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  const today = todayKey(m.school.timezone);
  const year = academicYearId ? await db.academicYear.findFirst({ where: { id: academicYearId, schoolId: m.schoolId } }) : await currentAcademicYear(m.schoolId);
  const standing = await standingOf(m.id, year ? year.startDate.getUTCFullYear() : null);
  const empty = { demandPaise: 0, scholarshipReceivablePaise: 0, paidPaise: 0, netDuePaise: 0 };
  if (!year) return { student: { studentMembershipId: m.id, name: nameOf(m.user), programmeId: standing.programmeId, category: standing.category, yearOfStudy: standing.yearOfStudy }, year: null, terms: [], claims: [], totals: empty, todayKey: today };
  const yearKey = yearKeyOf(year.startDate);
  const [demands, claims, plan, awaited] = await Promise.all([
    db.feeDemand.findMany({ where: { studentMembershipId: m.id, academicYearId: year.id, status: { notIn: ["CANCELLED", "CARRIED"] } }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] }),
    db.scholarshipClaim.findMany({ where: { studentMembershipId: m.id, OR: [{ academicYear: yearKey }, { academicYear: { lt: yearKey }, status: { in: ["APPLIED", "SANCTIONED"] } }] }, orderBy: { createdAt: "asc" } }),
    db.studentFeePlan.findUnique({ where: { studentMembershipId_academicYearId: { studentMembershipId: m.id, academicYearId: year.id } }, select: { structure: { select: { lateFeeSlabsJson: true } } } }),
    awaitedByDemand(m.schoolId, [m.id]),
  ]);
  const slabs = readJson<Slab[]>(plan?.structure.lateFeeSlabsJson, []);
  const terms = demands.map((x) => {
    const outstanding = x.status === "OPEN" || x.status === "PART" ? Math.max(0, x.netPaise - x.paidPaise) : 0;
    const receivable = awaited.get(x.id) ?? 0;
    const dueKey = dateToDay(x.dueDate);
    const credits = creditsOn(readJson<DemandLine[]>(x.linesJson, []));
    const netDue = outstanding - receivable;
    const overdueDays = netDue > 0 && dueKey < today ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueKey}T00:00:00Z`)) / 86_400_000) : 0;
    return { demandId: x.id, label: x.label, dueDateKey: dueKey, demandPaise: x.netPaise, scholarshipReceivablePaise: receivable, paidPaise: x.paidPaise, netDuePaise: netDue, status: x.status, overdue: overdueDays > 0, lateFeePaise: overdueDays > 0 ? lateFeeFor(overdueDays, slabs) : 0, ...(credits.length ? { credits } : {}) };
  });
  return {
    student: { studentMembershipId: m.id, name: nameOf(m.user), programmeId: standing.programmeId, category: standing.category, yearOfStudy: standing.yearOfStudy },
    year: { id: year.id, name: year.name },
    terms,
    claims: claims.map((c) => ({ id: c.id, scheme: c.scheme as ScholarshipScheme, status: c.status as StudentLedger["claims"][number]["status"], ...(c.academicYear === yearKey ? {} : { academicYear: c.academicYear }), receivablePaise: claimReceivable(c), sanctionedPaise: c.sanctionedPaise, disbursedPaise: c.disbursedPaise })),
    totals: terms.reduce((t, x) => ({ demandPaise: t.demandPaise + x.demandPaise, scholarshipReceivablePaise: t.scholarshipReceivablePaise + x.scholarshipReceivablePaise, paidPaise: t.paidPaise + x.paidPaise, netDuePaise: t.netDuePaise + x.netDuePaise }), empty),
    todayKey: today,
  };
}

/** The desk's read of one student's ledger. */
export async function officeLedger(ctx: ActiveContext, studentMembershipId: string): Promise<StudentLedger> {
  const d = await collegeDesk(ctx, MONEY_READ);
  await collegeStudent(d.schoolId, studentMembershipId);
  return ledgerFor(studentMembershipId);
}

/** The family's read of the ledger, with whether the college takes a payment from home: the money screen names the gateway and UPI only then. */
async function ledgerWithWays(schoolId: string, studentMembershipId: string): Promise<StudentLedger> {
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { id: true, feeUpiId: true, feeUpiPayee: true, feeBankNote: true } });
  const [ledger, ways] = await Promise.all([ledgerFor(studentMembershipId), feeWays(school)]);
  return { ...ledger, payFromHome: ways.online || ways.upi !== null };
}

/**
 * The student's own ledger, or a guardian's read of it: a minor's guardian
 * always, an adult's only while the student grants MONEY (parentMaySee, via
 * assertGuardianAccess with the grant named).
 */
export async function myLedger(ctx: ActiveContext, childId?: string): Promise<StudentLedger> {
  if (ctx.role === "STUDENT" && ctx.membershipId && ctx.schoolId) {
    await assertCollege(ctx.schoolId);
    return ledgerWithWays(ctx.schoolId, ctx.membershipId);
  }
  if (ctx.role === "PARENT") {
    const link = await db.guardianship.findFirst({ where: { parentUserId: ctx.user.id, status: "ACTIVE", ...(childId ? { studentMembershipId: childId } : {}) }, orderBy: { createdAt: "asc" }, select: { studentMembershipId: true, studentSchoolId: true } });
    if (!link) throw new AccessError("access.notYourChild", "NOT_FOUND");
    await assertCollege(link.studentSchoolId);
    await assertGuardianAccess(ctx.user.id, link.studentMembershipId, "MONEY");
    // A guardian's session carries no school: the child's college's rows are read under its binding.
    return forSchool(link.studentSchoolId, () => ledgerWithWays(link.studentSchoolId, link.studentMembershipId));
  }
  throw new AccessError("access.wrongRoleForThisAction");
}

/** For scholarships.ts: the eligible heads' gross for a student's year, or that of `kinds` alone — what a scheme's share is worked out on. */
export async function eligibleGrossPaise(schoolId: string, studentMembershipId: string, academicYearId: string, kinds: readonly ScholarshipHead[] = SCHOLARSHIP_ELIGIBLE_HEAD_KINDS): Promise<number> {
  const heads = new Set((await db.feeHead.findMany({ where: { schoolId, kind: { in: [...kinds] } }, select: { id: true } })).map((h) => h.id));
  const demands = await db.feeDemand.findMany({ where: { schoolId, studentMembershipId, academicYearId, status: { notIn: ["CANCELLED", "CARRIED"] } }, select: { linesJson: true } });
  return demands.flatMap((x) => readJson<{ headId: string; grossPaise: number; concessionPaise: number }[]>(x.linesJson, [])).filter((l) => heads.has(l.headId)).reduce((a, l) => a + l.grossPaise - l.concessionPaise, 0);
}

/**
 * What the scheme gives THIS student on the year's fee (scholarshipTerms): the office's starting estimate of a claim. The
 * share and the heads depend on the student (a girl's tuition under the State's concession of 8 July 2024), so the
 * scheme's own percentage is never read here.
 */
export async function expectedShare(schoolId: string, studentMembershipId: string, academicYearId: string, scheme: ScholarshipScheme, facts?: ScholarshipFacts): Promise<number> {
  const terms = scholarshipTerms(scheme, facts ?? (await scholarshipFactsOf(studentMembershipId)));
  if (!terms.open || terms.percent <= 0) return 0;
  return Math.round(((await eligibleGrossPaise(schoolId, studentMembershipId, academicYearId, terms.heads)) * terms.percent) / 100);
}

/* -------------------------------------------------------------------------- */
/* Mess and route fees                                                         */
/* -------------------------------------------------------------------------- */

async function headOfKind(schoolId: string, kind: "MESS" | "TRANSPORT") {
  const head = await db.feeHead.findFirst({ where: { schoolId, kind, retiredAt: null }, orderBy: { sortOrder: "asc" }, select: { id: true, code: true, name: true } });
  if (!head) throw new AccessError(kind === "MESS" ? "collegeOffice.refuseNoMessHead" : "collegeOffice.refuseNoTransportHead");
  return head;
}

/**
 * A charge raised once: its language-free key, and its label in the institution's own language.
 *
 * ⚠ "ONCE" IS THE KEY, NEVER THE LABEL (QA-07, QA campaign of 24 October 2026). The label is a sentence,
 * and it used to be written in the language of whoever pressed the button and also be what "already raised"
 * looked for: a month billed by a desk in English and again by one in Hindi found no Hindi label and billed
 * every boarder twice. The key ("MESS:2026-10", "ROUTE:<year>:<route>:<term>") is the charge's identity and
 * `FeeDemand.raisedKey` is unique per student; the label is written in the school's language (School.locale),
 * whoever presses. `legacyLabels` are the label in every language, for a charge raised before the key existed.
 */
type OnceCharge = { key: string; label: string; legacyLabels: string[] };

async function chargeNamer(schoolId: string) {
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { locale: true } });
  const own = translator(normaliseLocale(school.locale), "COLLEGE");
  const every = LOCALES.flatMap((l) => [translator(l.code), translator(l.code, "COLLEGE")]);
  return (key: string, labelKey: "collegeOffice.messLabel" | "collegeOffice.routeFeeLabel", vars: Record<string, string>): OnceCharge => ({ key, label: own(labelKey, vars), legacyLabels: [...new Set(every.map((t) => t(labelKey, vars)))] });
}

const isUniqueClash = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

/**
 * One demand for an extra charge (instalment-less, like a library fine), unless the same charge already stands
 * for the student. Two presses at once meet at the unique key and the second is "already". A CANCELLED charge
 * gives its key up, so the same charge raised again after a cancellation is a new demand, as before.
 */
async function raiseOnce(schoolId: string, academicYearId: string, studentMembershipId: string, charge: OnceCharge, dueKey: string, head: { id: string; code: string; name: string }, paise: number): Promise<boolean> {
  try {
    return await db.$tenantTransaction((raw) => raiseOnceOn(raw as typeof db, schoolId, academicYearId, studentMembershipId, charge, dueKey, head, paise));
  } catch (e) {
    // The other press raised it a moment ago.
    if (isUniqueClash(e)) return false;
    throw e;
  }
}

/** `raiseOnce` on the caller's transaction, for a charge that must stand or fall with what it is for (an exam form's added papers). */
export async function raiseOnceOn(tx: typeof db, schoolId: string, academicYearId: string, studentMembershipId: string, charge: OnceCharge, dueKey: string, head: { id: string; code: string; name: string }, paise: number): Promise<boolean> {
  const keyed = await tx.feeDemand.findUnique({ where: { studentMembershipId_raisedKey: { studentMembershipId, raisedKey: charge.key } }, select: { id: true, status: true } });
  if (keyed && keyed.status !== "CANCELLED") return false;
  // Raised before the key existed: the label in whichever language it was pressed in.
  const legacy = await tx.feeDemand.findFirst({ where: { schoolId, studentMembershipId, academicYearId, instalmentId: null, raisedKey: null, label: { in: charge.legacyLabels }, status: { not: "CANCELLED" } }, select: { id: true } });
  if (legacy) return false;
  if (keyed) await tx.feeDemand.update({ where: { id: keyed.id }, data: { raisedKey: null } });
  await tx.feeDemand.create({ data: { schoolId, studentMembershipId, academicYearId, instalmentId: null, label: charge.label, raisedKey: charge.key, dueDate: dayToDate(dueKey), grossPaise: paise, concessionPaise: 0, netPaise: paise, linesJson: writeJson([{ headId: head.id, code: head.code, name: head.name, grossPaise: paise, concessionPaise: 0 }]), status: "OPEN" } });
  return true;
}

/**
 * THE MESS BILL for a month: each boarder with a bed that month, at their
 * hostel's monthly charge, under the MESS head, due on the tenth of the
 * following month. A hostel with no charge is skipped; a month billed twice
 * bills nobody twice.
 */
export async function billMess(ctx: ActiveContext, input: { month: string; hostelId?: string }): Promise<{ billed: number; already: number; skipped: number }> {
  const d = await campusDesk(ctx, MONEY_WRITE, "HOSTEL", SCHOOL_MONEY_WRITE);
  // A real month only (TA-296): "2026-13" rolled over to January 2027 and billed every boarder for a month that is none.
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) throw new AccessError("collegeOffice.refuseDates");
  const year = await currentAcademicYear(d.schoolId);
  if (!year) throw new AccessError("fees.refuseNoYear");
  const head = await headOfKind(d.schoolId, "MESS");
  const charge = (await chargeNamer(d.schoolId))(`MESS:${input.month}`, "collegeOffice.messLabel", { month: input.month });
  const first = `${input.month}-01`;
  const [y, mo] = input.month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const due = new Date(Date.UTC(y, mo, 10)).toISOString().slice(0, 10);
  const hostels = await db.hostel.findMany({ where: { schoolId: d.schoolId, ...(input.hostelId ? { id: input.hostelId } : {}) }, select: { id: true, messMonthlyPaise: true } });
  let billed = 0;
  let already = 0;
  let skipped = 0;
  for (const h of hostels) {
    // A place whose approved expulsion took effect before the month is not a boarder of it (A3-S-15: the day is read, not written ahead).
    const boarders = await db.hostelAllotment.findMany({ where: { schoolId: d.schoolId, room: { hostelId: h.id }, fromDate: { lte: last }, OR: [{ toDate: null }, { toDate: { gte: first } }], expulsions: { none: { status: "APPROVED", effectiveOn: { lt: first } } } }, select: { membershipId: true } });
    if (h.messMonthlyPaise <= 0) {
      skipped += boarders.length;
      continue;
    }
    for (const b of [...new Set(boarders.map((x) => x.membershipId))]) {
      if (await raiseOnce(d.schoolId, year.id, b, charge, due, head, h.messMonthlyPaise)) billed += 1;
      else already += 1;
    }
  }
  const meta = { month: input.month, billed, already };
  // Each kind's own words in the log (the audit-labels test reads the literal actions).
  if (d.college) await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.mess", targetType: "School", targetId: d.schoolId, meta });
  else await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "fees.messBill", targetType: "School", targetId: d.schoolId, meta });
  return { billed, already, skipped };
}

/**
 * A TERM'S ROUTE FEE for each student riding a route that charges one (a
 * campus shuttle on a loop has no roster and charges nobody), under the
 * TRANSPORT head. Raised once per student, route and term (the term's name
 * compared without case or extra spaces).
 */
export async function raiseRouteFees(ctx: ActiveContext, input: { termLabel: string; dueDateKey: string }): Promise<{ raised: number; already: number }> {
  const d = await campusDesk(ctx, MONEY_WRITE, "TRANSPORT", SCHOOL_MONEY_WRITE);
  const year = await currentAcademicYear(d.schoolId);
  if (!year) throw new AccessError("fees.refuseNoYear");
  const head = await headOfKind(d.schoolId, "TRANSPORT");
  const name = await chargeNamer(d.schoolId);
  const term = input.termLabel.trim().replace(/\s+/g, " ");
  const routes = await db.transportRoute.findMany({ where: { schoolId: d.schoolId, active: true, kind: "FIXED", feePerTermPaise: { gt: 0 } }, select: { id: true, name: true, feePerTermPaise: true } });
  let raised = 0;
  let already = 0;
  for (const r of routes) {
    // A seat counts when it is the rider's on the term's due date (TA-049): begun by then as well as not ended before
    // it. A seat booked to start after the day was charged the term for a bus not yet ridden, and a route change
    // booked ahead charged the term on both routes.
    const riders = await db.transportAllotment.findMany({ where: { schoolId: d.schoolId, routeId: r.id, fromDateKey: { lte: input.dueDateKey }, OR: [{ toDateKey: null }, { toDateKey: { gte: input.dueDateKey } }], student: { role: "STUDENT", leftAt: null } }, select: { studentMembershipId: true } });
    for (const rider of [...new Set(riders.map((x) => x.studentMembershipId))]) {
      const charge = name(`ROUTE:${year.id}:${r.id}:${term.toLowerCase()}`, "collegeOffice.routeFeeLabel", { term, route: r.name });
      if (await raiseOnce(d.schoolId, year.id, rider, charge, input.dueDateKey, head, r.feePerTermPaise)) raised += 1;
      else already += 1;
    }
  }
  const meta = { term: input.termLabel, raised, already };
  if (d.college) await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.route", targetType: "School", targetId: d.schoolId, meta });
  else await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "fees.routeFees", targetType: "School", targetId: d.schoolId, meta });
  return { raised, already };
}

