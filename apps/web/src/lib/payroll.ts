import "server-only";
import { openPan, spreadHeldPan, writePan } from "./pan";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  COMPONENT_KIND,
  PAYROLL_EXPORT_SLUG,
  PAYROLL_FROZEN_STATUSES,
  PF_RATES,
  ratesOn,
  WAGES_OFFICE_SAYS,
  type PayrollRunStatus,
  type SalaryPaymentView,
  type AdvanceStatus,
  type MyPayslips,
  type PaymentMode,
  type PayrollExportFile,
  type PayrollExportKind,
  type PayrollRunView,
  type PayrollSettings,
  type PayrollStatement,
  type PayrollSummary,
  type PayslipEdit,
  type PayslipLine,
  type PayslipView,
  type PfPension,
  type SalaryComponentCode,
  type SalaryFormula,
  type SalaryStructureSave,
  type SalaryStructureView,
  type StaffAdvanceView,
  type StaffSalarySave,
  type StaffSalaryView,
  type PtState,
} from "@edulink/contracts";
import { normaliseLocale, type Locale } from "@edulink/i18n";
import { db } from "./db";
import { AccessError } from "./access-error";
import { assertModuleOn } from "./modules";
import { audit } from "./audit";
import { notify } from "./notify";
import { noticeDate } from "./notice-dates";
import type { TranslationKey } from "./i18n/dictionary";
import { open, seal, sealingAvailable } from "./secret-box";
import { readJson, readJsonArray } from "./json";
import { toCsv } from "./csv";
import { safePaise } from "./safe-paise";
import { FILE_HEADINGS, rowOf, salaryNarration } from "./module-file-headings";
import { closedDayKeys, listHolidays } from "./holidays";
import { dateKeyInZone, isTeachingDay, parseTeachingDays, todayKey } from "./dates";
import { dayKeyOf } from "./joining-day";
import { SCHOOL_STAFF_ROLES } from "./staff-records";
import { RuleRefusal } from "./rule-refusal";
import { inSlipOrder, maskVpa, slipRefsOf, VPA_PATTERN } from "./salary-payment-rules";
import {
  computeSlip,
  dailyPayOf,
  dayKeysOf,
  daysInMonthOf,
  deductionLimit,
  financialYearOf,
  fullPayOf,
  fundWages,
  insurancePeriodOf,
  isStatutory,
  lopHalfDaysFor,
  monthlyGross,
  monthsOfFinancialYear,
  monthsFromTo,
  onPayRules,
  paidWeights,
  payBaseOf,
  pensionEndsOn,
  professionalTax,
  providentFund,
  slipDigest,
  splitOver,
  totalsOf,
  wagePartsOf,
  withinInsurance,
  type ComponentInput,
  type DayFacts,
  type EarlierPay,
  type PayBase,
  type PfArrears,
  type PfDay,
  type PfStanding,
  type WagePart,
} from "./payroll-rules";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";
import { designationOnPaper } from "./said";

/**
 * HR and payroll — the PAYROLL module (the owner's decision of 3 October
 * 2026), the ADMIN's to run.
 *
 * THE MONTH. `draftRun` makes (or draws afresh) a DRAFT run: everyone on the
 * staff roll with a salary in force that month gets a slip, its days paid
 * from the staff register and approved leave (payroll-rules.ts
 * `lopHalfDaysFor`: unpaid leave and unexcused absence lose pay), its
 * figures from the salary structure and the coded statutory rates. The
 * office reviews each slip (arrears, a month's TDS, its own loss-of-pay
 * figure, a note) and LOCKS the run; from then on nothing in it changes —
 * every write checks the status inside the run's row lock, and the lock
 * stores the SHA-256 of the slips, which data:audit recomputes. Staff are
 * told their slip is ready and read it (and its PDF) on their own account.
 *
 * MONEY NEVER MOVES (decision 0003). The bank advice is a file the school
 * uploads to its own bank; the ECR and the ESI file go to the portals by
 * the school's own hand. The bank account and the PAN are sealed
 * (secret-box) and opened only into those files — each cut audited, the
 * numbers never in an answer, a page or the log. The UPI id (owner-batch-
 * item2b, 27 October 2026) is sealed the same way and opened only into the
 * UPI advice and the pay-from-your-app link (salary-payments.ts).
 *
 * PAID. Once locked the school pays, outside the app, and records how each
 * slip was paid (salary-payments.ts, the SalaryPayment table); when the last
 * slip with money due is recorded the run is PAID, and a void takes it back
 * to LOCKED. PAID is frozen exactly as LOCKED is: every reader of "the
 * locked runs" reads PAYROLL_FROZEN_STATUSES.
 *
 * WHO. The admin writes everything. The head reads the summary (cost by
 * month and department, headcount) and a run's totals, and a run's slips
 * only once the admin has shared that run. Every member of staff reads their
 * own slips, statement and structure — never anyone else's. Nobody writes
 * their own salary, slip or advance while somebody else keeps payroll at the
 * school (TA-407, `ownPay`); the head is told of every lock with its totals.
 */

export type Office = ActiveContext & { schoolId: string; membershipId: string; role: Role };
type Tx = typeof db;
/** LOCKED or PAID: a run whose slips are frozen. */
const FROZEN = [...PAYROLL_FROZEN_STATUSES] as string[];
export const isFrozen = (status: string) => FROZEN.includes(status);

/** The office, and at a college the accounts desk: who writes here. */
const keeps = (role: string | null) => role === "ADMIN" || role === "ACCOUNTS";

export async function office(ctx: ActiveContext, write: boolean): Promise<Office> {
  // At a college the ACCOUNTS desk keeps this with the office (4 Oct 2026); the principal reads.
  const roles: Role[] = write ? ["ADMIN", "ACCOUNTS"] : ["ADMIN", "PRINCIPAL", "ACCOUNTS"];
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "PAYROLL");
  return ctx as Office;
}

async function staffMember(ctx: ActiveContext): Promise<Office> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !(SCHOOL_STAFF_ROLES as readonly string[]).includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "PAYROLL");
  return ctx as Office;
}

/**
 * TA-407, the owner's decision of 14 November 2026 (option 1): OWN PAY IS REFUSED WHERE A SECOND PERSON EXISTS. An
 * ADMIN or ACCOUNTS clerk cannot save their own salary, edit their own slip or record or decide their own advance
 * while another person (another account, ACTIVE, not left, not disabled) holds ADMIN or ACCOUNTS at the school; in a
 * one-person office the write goes ahead and the head is told of it. Answers whether this write is the caller's own
 * (and so whether the head is to be told); a write for somebody else answers false.
 */
async function ownPay(caller: Office, payeeUserId: string): Promise<boolean> {
  if (payeeUserId !== caller.user.id) return false;
  const others = await db.membership.count({ where: { schoolId: caller.schoolId, role: { in: ["ADMIN", "ACCOUNTS"] }, status: "ACTIVE", leftAt: null, userId: { not: caller.user.id }, user: { disabledAt: null } } });
  if (others > 0) throw new AccessError("payroll.refuseOwnPay");
  return true;
}

/** ₹15,000 for a notice: the amount as gig-payments' rupees() says it. */
const inr = (paise: number) => {
  const r = paise / 100;
  return `₹${new Intl.NumberFormat("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 }).format(r)}`;
};

/** TA-407: the head (every ACTIVE principal of the school but the caller) told of a payroll event. */
async function tellHead(caller: Office, titleKey: TranslationKey, bodyKey: TranslationKey, bodyVars: Record<string, string | number>, url: string): Promise<void> {
  const heads = await db.membership.findMany({ where: { schoolId: caller.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null, userId: { not: caller.user.id } }, select: { userId: true } });
  for (const userId of new Set(heads.map((h) => h.userId))) {
    await notify({ userId, schoolId: caller.schoolId, kind: "SYSTEM", titleKey, titleVars: bodyVars, bodyKey, bodyVars, url }).catch(() => {});
  }
}

/** TA-407: a member of staff told of a change to their own pay (never the caller themself, whose own write the head hears of). */
async function tellPayee(caller: Office, userId: string, bodyKey: TranslationKey, bodyVars: Record<string, string | number>): Promise<void> {
  if (userId === caller.user.id) return;
  await notify({ userId, schoolId: caller.schoolId, kind: "SYSTEM", titleKey: "payroll.notifyPayChangedTitle", bodyKey, bodyVars, url: "/account/payslips" }).catch(() => {});
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
function assertMonth(month: string, field = "month"): void {
  if (!MONTH.test(month)) throw new RuleRefusal("payroll.refuseMonth", 422, undefined, field);
}
const nameOf = (u: { name: string; preferredName: string | null }) => u.preferredName ?? u.name;
const bankBound = (schoolId: string, membershipId: string) => `payroll:${schoolId}:${membershipId}:bank`;
/** What a sealed UPI id belongs to: it opens only on its own school's and person's row. */
export const upiBound = (schoolId: string, membershipId: string) => `payroll:${schoolId}:${membershipId}:upi`;

/* --------------------------------------------------------------- settings */

const DEFAULT_SETTINGS: PayrollSettings = { pfEnabled: true, pfOnFullBasic: false, esiEnabled: true, ptState: "MH", employerName: "", pfEstablishmentCode: "", esiEmployerCode: "" };

export async function settingsOf(schoolId: string): Promise<PayrollSettings> {
  const row = await db.payrollSettings.findUnique({ where: { schoolId } });
  if (!row) return { ...DEFAULT_SETTINGS };
  return { pfEnabled: row.pfEnabled, pfOnFullBasic: row.pfOnFullBasic, esiEnabled: row.esiEnabled, ptState: row.ptState as PtState, employerName: row.employerName, pfEstablishmentCode: row.pfEstablishmentCode, esiEmployerCode: row.esiEmployerCode };
}

export async function savePayrollSettings(ctx: ActiveContext, input: PayrollSettings): Promise<PayrollSettings> {
  const caller = await office(ctx, true);
  await db.payrollSettings.upsert({ where: { schoolId: caller.schoolId }, create: { schoolId: caller.schoolId, ...input, updatedByUserId: caller.user.id }, update: { ...input, updatedByUserId: caller.user.id } });
  await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "payroll.settings", targetType: "School", targetId: caller.schoolId, meta: { pf: input.pfEnabled, pfFull: input.pfOnFullBasic, esi: input.esiEnabled, pt: input.ptState } });
  return settingsOf(caller.schoolId);
}

/* ------------------------------------------------------------- structures */

type StructureRow = { id: string; name: string; archivedAt: Date | null; components: { code: string; label: string; kind: string; formula: string; value: number; statutory: boolean; notWages: boolean; position: number }[]; _count: { salaries: number } };
const STRUCTURE_SELECT = { id: true, name: true, archivedAt: true, components: { orderBy: { position: "asc" as const }, select: { code: true, label: true, kind: true, formula: true, value: true, statutory: true, notWages: true, position: true } }, _count: { select: { salaries: true } } } as const;

function structureView(r: StructureRow): SalaryStructureView {
  return {
    id: r.id,
    name: r.name,
    components: r.components.map((c) => ({ code: c.code as SalaryComponentCode, label: c.label, kind: c.kind as SalaryStructureView["components"][number]["kind"], formula: c.formula as SalaryFormula, value: c.value, statutory: c.statutory, notWages: c.notWages })),
    staffCount: r._count.salaries,
    archived: Boolean(r.archivedAt),
  };
}

export async function listStructures(ctx: ActiveContext): Promise<{ structures: SalaryStructureView[]; canEdit: boolean }> {
  const caller = await office(ctx, false);
  const rows = await db.salaryStructure.findMany({ where: { schoolId: caller.schoolId }, orderBy: [{ archivedAt: "asc" }, { name: "asc" }], select: STRUCTURE_SELECT });
  return { structures: rows.map(structureView), canEdit: keeps(caller.role) };
}

/**
 * TA-407: whose monthly gross a structure rewritten in place changes, with the gross before and after. Everyone on
 * the roll (ACTIVE, not left) whose revision in force today, or a later one, is on the structure; for each, the first
 * such revision whose gross the new components move.
 */
async function structureGrossChanges(schoolId: string, structureId: string, after: ComponentInput[]): Promise<{ membershipId: string; userId: string; before: number; after: number }[]> {
  const onIt = await db.staffSalary.findMany({ where: { schoolId, structureId, membership: { status: "ACTIVE", leftAt: null } }, select: { membershipId: true } });
  if (!onIt.length) return [];
  const today = dateKeyInZone(new Date(), await zoneOf(schoolId));
  const revisions = await db.staffSalary.findMany({ where: { schoolId, membershipId: { in: [...new Set(onIt.map((r) => r.membershipId))] } }, orderBy: [{ membershipId: "asc" }, { effectiveFromKey: "asc" }], select: { ...SALARY_SELECT, membership: { select: { userId: true } } } });
  const out = new Map<string, { membershipId: string; userId: string; before: number; after: number }>();
  for (const [i, r] of revisions.entries()) {
    const next = revisions[i + 1];
    const live = r.effectiveFromKey > today || !next || next.membershipId !== r.membershipId || next.effectiveFromKey > today;
    if (!live || r.structureId !== structureId || out.has(r.membershipId)) continue;
    const before = monthlyGross(r.basicPaise, componentsOf(r), overridesOf(r));
    const now = monthlyGross(r.basicPaise, after, overridesOf(r));
    if (before !== now) out.set(r.membershipId, { membershipId: r.membershipId, userId: r.membership.userId, before, after: now });
  }
  return [...out.values()];
}

/**
 * A structure whole. Each code once, BASIC among them; an earning's formula
 * is FIXED or a share of basic (a share of the gross it is part of has no
 * answer); the statutory codes, BASIC and ADVANCE take no value of their own.
 * Whether an earning counts as wages for the provident fund is the office's to
 * say for a special or another earning alone: the law settles the others.
 */
export async function saveStructure(ctx: ActiveContext, input: SalaryStructureSave): Promise<SalaryStructureView> {
  const caller = await office(ctx, true);
  const codes = input.components.map((c) => c.code);
  if (new Set(codes).size !== codes.length) throw new RuleRefusal("payroll.refuseDuplicateCode", 422, undefined, "components");
  if (!codes.includes("BASIC")) throw new RuleRefusal("payroll.refuseNoBasic", 422, undefined, "components");
  for (const c of input.components) {
    if (COMPONENT_KIND[c.code] === "EARNING" && c.formula === "PERCENT_OF_GROSS") throw new RuleRefusal("payroll.refuseEarningOfGross", 422, { code: c.code }, "components");
    if (c.formula !== "FIXED" && c.value > 10_000 && !isStatutory(c.code)) throw new RuleRefusal("payroll.refusePercent", 422, { code: c.code }, "components");
  }
  const clash = await db.salaryStructure.findFirst({ where: { schoolId: caller.schoolId, name: input.name, ...(input.id ? { id: { not: input.id } } : {}) }, select: { id: true } });
  if (clash) throw new RuleRefusal("payroll.refuseStructureTaken", 409, undefined, "name");
  // Whether an earning is wages, left out by a caller that rewrites a structure, stays as the structure has it.
  const stored = input.id ? await db.salaryComponent.findMany({ where: { schoolId: caller.schoolId, structureId: input.id }, select: { code: true, notWages: true } }) : [];
  const rows = input.components.map((c, i) => {
    const fixedOnly = c.code === "BASIC" || c.code === "ADVANCE" || isStatutory(c.code);
    return { schoolId: caller.schoolId, code: c.code, label: c.label, kind: COMPONENT_KIND[c.code], formula: fixedOnly ? "FIXED" : c.formula, value: fixedOnly ? 0 : c.value, statutory: isStatutory(c.code), notWages: (c.notWages ?? stored.some((s) => s.code === c.code && s.notWages)) && (WAGES_OFFICE_SAYS as readonly string[]).includes(c.code), position: i };
  });
  /** A component as the audit line keeps it; that the provident fund leaves an earning out is said only where it does. */
  const amounts = (c: { code: string; formula: string; value: number; notWages: boolean }) => ({ code: c.code, formula: c.formula, value: c.value, ...(c.notWages ? { notWages: true } : {}) });
  // TA-407: a structure rewritten in place changes the pay of everyone on it. The caller's own pay among them is refused
  // while somebody else keeps payroll (alone, the head is told); each other member of staff whose gross moves is told.
  const changes = input.id ? await structureGrossChanges(caller.schoolId, input.id, rows.map((r) => ({ code: r.code, label: r.label, formula: r.formula as SalaryFormula, value: r.value }))) : [];
  const mine = changes.find((c) => c.userId === caller.user.id);
  const own = mine ? await ownPay(caller, mine.userId) : false;
  const id = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    let structureId = input.id;
    let before: ReturnType<typeof amounts>[] | null = null;
    if (structureId) {
      const found = await tx.salaryStructure.findFirst({ where: { id: structureId, schoolId: caller.schoolId }, select: { id: true, components: { orderBy: { position: "asc" }, select: { code: true, formula: true, value: true, notWages: true } } } });
      if (!found) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      before = found.components.map(amounts);
      await tx.salaryStructure.update({ where: { id: structureId }, data: { name: input.name, ...(input.archived === undefined ? {} : { archivedAt: input.archived ? new Date() : null }) } });
      await tx.salaryComponent.deleteMany({ where: { structureId } });
    } else {
      structureId = (await tx.salaryStructure.create({ data: { schoolId: caller.schoolId, name: input.name }, select: { id: true } })).id;
    }
    await tx.salaryComponent.createMany({ data: rows.map((r) => ({ ...r, structureId: structureId! })) });
    // The amounts before and after (TA-407), in the same transaction as the rewrite.
    await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "payroll.structure.save", targetType: "SalaryStructure", targetId: structureId, meta: { created: !input.id, codes, componentsBefore: before, componentsAfter: rows.map(amounts), staffChanged: changes.length, ownPay: own } }, tx);
    return structureId;
  });
  for (const c of changes) await tellPayee(caller, c.userId, "payroll.notifyPayStructureBody", { structure: input.name, before: inr(c.before), after: inr(c.after) });
  if (mine && own) await tellHead(caller, "payroll.notifyOwnPayTitle", "payroll.notifyOwnStructureBody", { name: nameOf(caller.user), structure: input.name, before: inr(mine.before), after: inr(mine.after) }, "/admin/payroll");
  return structureView(await db.salaryStructure.findUniqueOrThrow({ where: { id }, select: STRUCTURE_SELECT }));
}

/* --------------------------------------------------------------- salaries */

const SALARY_SELECT = { id: true, membershipId: true, structureId: true, effectiveFromKey: true, basicPaise: true, overridesJson: true, pfUan: true, esiNumber: true, panSealed: true, panLast4: true, bankAccountSealed: true, bankLast4: true, bankIfsc: true, bankName: true, upiSealed: true, upiMasked: true, paymentMode: true, pfPension: true, ptNotDue: true, structure: { select: { name: true, components: { orderBy: { position: "asc" as const }, select: { code: true, label: true, formula: true, value: true, notWages: true } } } } } as const;
type SalaryRow = { id: string; membershipId: string; structureId: string; effectiveFromKey: string; basicPaise: number; overridesJson: string; pfUan: string | null; esiNumber: string | null; panSealed: string | null; panLast4: string | null; bankAccountSealed: string | null; bankLast4: string | null; bankIfsc: string | null; bankName: string | null; upiSealed: string | null; upiMasked: string | null; paymentMode: string; pfPension: string | null; ptNotDue: boolean | null; structure: { name: string; components: { code: string; label: string; formula: string; value: number; notWages: boolean }[] } };

const componentsOf = (s: SalaryRow): ComponentInput[] => s.structure.components.map((c) => ({ code: c.code as SalaryComponentCode, label: c.label, formula: c.formula as SalaryFormula, value: c.value, notWages: c.notWages }));
const overridesOf = (s: SalaryRow) => readJson<Partial<Record<SalaryComponentCode, number>>>(s.overridesJson, {});

const lastDayOf = (month: string) => `${month}-${String(daysInMonthOf(month)).padStart(2, "0")}`;

/** Each person's salaries that had begun by the month's last day, the latest first. */
async function revisionsFor(schoolId: string, membershipIds: string[], month: string, client: Tx = db): Promise<Map<string, SalaryRow[]>> {
  if (!membershipIds.length) return new Map();
  const rows = await client.staffSalary.findMany({ where: { schoolId, membershipId: { in: membershipIds }, effectiveFromKey: { lte: lastDayOf(month) } }, orderBy: { effectiveFromKey: "desc" }, select: SALARY_SELECT });
  const out = new Map<string, SalaryRow[]>();
  for (const r of rows) out.set(r.membershipId, [...(out.get(r.membershipId) ?? []), r]);
  return out;
}

/** The salary in force on the month's last day for each person. One that began inside the month pays from its own day (`earlierPay`). */
export async function salariesFor(schoolId: string, membershipIds: string[], month: string): Promise<Map<string, SalaryRow>> {
  return new Map([...(await revisionsFor(schoolId, membershipIds, month))].map(([id, rows]) => [id, rows[0]!]));
}

const payOf = (s: SalaryRow) => ({ basicPaise: s.basicPaise, components: componentsOf(s), overrides: overridesOf(s) });
/** The salaries that paid the days of the month before its last one began, oldest first. `salaries`: those begun by the month's end, the latest first. */
const earlierPay = (salaries: SalaryRow[], month: string): EarlierPay[] =>
  salaries.slice(1).flatMap((s, i) => (salaries[i]!.effectiveFromKey > `${month}-01` ? [{ ...payOf(s), until: salaries[i]!.effectiveFromKey }] : [])).reverse();

/** The salaries that speak for a day of the month, the latest first, each with the last of those days. */
const coveringOf = (salaries: SalaryRow[], month: string): { salary: SalaryRow; last: string }[] => {
  const days = dayKeysOf(month);
  return salaries.flatMap((salary, i) => {
    const next = salaries[i - 1]?.effectiveFromKey;
    const last = days.filter((d) => !next || d < next).at(-1);
    return last ? [{ salary, last }] : [];
  });
};

/** Whether somebody's pay was within State insurance's limit on any day of the contribution period before this month, from the day they joined. */
function withinLimitEarlier(salaries: SalaryRow[], month: string, joined: string | null): boolean {
  const { from } = insurancePeriodOf(month);
  const first = joined && joined > `${from}-01` ? joined : `${from}-01`;
  return salaries.some((s, i) => {
    const began = s.effectiveFromKey.slice(0, 7);
    const next = salaries[i - 1]?.effectiveFromKey ?? "9999-12-31";
    return began < month && next > first && first.slice(0, 7) < month && withinInsurance(began > from ? began : from, fullPayOf(payOf(s)));
  });
}

/** Who has a locked slip with State insurance on it earlier in the month's contribution period. */
async function insuredOnSlips(schoolId: string, membershipIds: string[], month: string, client: Tx = db): Promise<Set<string>> {
  const rows = await client.payslip.findMany({ where: { schoolId, membershipId: { in: membershipIds }, run: { status: { in: FROZEN }, month: { gte: insurancePeriodOf(month).from, lt: month } } }, select: { membershipId: true, linesJson: true } });
  return new Set(rows.filter((r) => line(readJsonArray<PayslipLine>(r.linesJson), "ESI_EMPLOYEE")).map((r) => r.membershipId));
}

const inFund = (s: SalaryRow) => s.structure.components.some((c) => c.code === "PF_EMPLOYEE" || c.code === "PF_EMPLOYER");
/**
 * What a person's salaries say of the provident fund, oldest first: in it from the day a structure that carries it
 * began, and in the pension scheme or out of it. The fund follows each day's own salary, as the pay does, so somebody
 * brought in from 17 September 2026 pays from the 17th.
 */
const standingsOf = (revisions: SalaryRow[]): PfStanding[] => revisions.map((s) => ({ from: s.effectiveFromKey, inFund: inFund(s), pension: s.pfPension as PfPension | null, shares: (["PF_EMPLOYEE", "PF_EMPLOYER"] as const).filter((code) => s.structure.components.some((c) => c.code === code)) })).reverse();

/**
 * The staff roll for a month: on the roll at some point in it. Today's roll when no month is given.
 *
 * TA-046 (the owner's decision of 14 November 2026): a member of staff whose leaving day falls in the month or after
 * it is on the month's roll, paused or not, and is paid up to that day (`lossOfPay`) — the day recorded (leftAt) or
 * kept for later (their ScheduledDeparture's day, `leaveOnKey`). A paused member with no leaving day stays off it;
 * runView lists them as paused.
 */
async function rollFor(schoolId: string, monthStart?: Date) {
  const firstKey = monthStart ? monthStart.toISOString().slice(0, 10) : "";
  return db.membership.findMany({
    where: {
      schoolId,
      role: { in: [...SCHOOL_STAFF_ROLES] },
      ...(monthStart
        ? { OR: [{ status: "ACTIVE", leftAt: null }, { status: { in: ["ACTIVE", "SUSPENDED"] }, leftAt: { gte: monthStart } }, { status: "SUSPENDED", leftAt: null, scheduledDeparture: { is: { leaveOnKey: { gte: firstKey } } } }] }
        : { status: "ACTIVE", leftAt: null }),
    },
    select: { id: true, role: true, leftAt: true, user: { select: { name: true, preferredName: true, birthdate: true } }, staffRecord: { select: { designation: true, gender: true, joinedOn: true, birthdate: true } }, facultyRecord: { select: { joinedOn: true } }, scheduledDeparture: { select: { leaveOnKey: true } } },
    orderBy: [{ user: { name: "asc" } }],
  });
}
/** The day of birth the pension share ends by: the staff record's, or the account's own where the office has none. */
const birthKeyOf = (m: { user: { birthdate: Date | null }; staffRecord: { birthdate: Date | null } | null }): string | null => (m.staffRecord?.birthdate ?? m.user.birthdate)?.toISOString().slice(0, 10) ?? null;

/** The roles whose cost is their teaching department's; everybody else's is their desk's. */
const TEACHES: readonly string[] = ["FACULTY", "HOD", "TEACHER"];
/**
 * What a slip keeps as its department: the role, and for a teacher who belongs to a college department that department's
 * name behind it, under one role, so that a head of department stands with their teachers. A school has no such
 * departments and its slips keep the role alone.
 */
async function departmentsOf(schoolId: string, people: { id: string; role: string }[]): Promise<Map<string, string>> {
  const ids = people.filter((p) => TEACHES.includes(p.role)).map((p) => p.id);
  const [links, heads] = await Promise.all([
    db.departmentFaculty.findMany({ where: { schoolId, membershipId: { in: ids } }, select: { membershipId: true, department: { select: { name: true } } } }),
    db.department.findMany({ where: { schoolId, hodMembershipId: { in: ids } }, orderBy: { code: "desc" }, select: { hodMembershipId: true, name: true } }),
  ]);
  const own = new Map([...heads.map((h) => [h.hodMembershipId!, h.name] as const), ...links.map((l) => [l.membershipId, l.department.name] as const)]);
  return new Map(people.map((p) => [p.id, own.has(p.id) ? `FACULTY/${own.get(p.id)}` : p.role]));
}
/** The two halves of it, as the answers give them. */
const departmentParts = (kept: string): { department: string; departmentName?: string } => {
  const at = kept.indexOf("/");
  return at < 0 ? { department: kept } : { department: kept.slice(0, at), departmentName: kept.slice(at + 1) };
};

/** Whether the law's limit on a month's deductions reaches the employer: not a Government establishment (Code on Wages 2019, s. 25), by the management type the office gives under Filings. */
async function halfRuleAt(schoolId: string): Promise<boolean> {
  const s = await db.school.findUnique({ where: { id: schoolId }, select: { managementType: true } });
  return s?.managementType !== "GOVT" && s?.managementType !== "CENTRAL_GOVT";
}

/** TA-046: whether a slip carries figures the office typed by hand, which a redraw never drops silently. */
const handTyped = (s: { arrearsPaise: number; tdsOverridePaise: number | null; lopOverrideHalfDays: number | null; notes: string }) => s.arrearsPaise !== 0 || s.tdsOverridePaise !== null || s.lopOverrideHalfDays !== null || s.notes.trim() !== "";

function salaryView(s: SalaryRow | undefined): StaffSalaryView["salary"] {
  if (!s) return null;
  return {
    structureId: s.structureId,
    structureName: s.structure.name,
    effectiveFrom: s.effectiveFromKey,
    basicPaise: s.basicPaise,
    overrides: overridesOf(s) as Record<string, number>,
    pfUan: s.pfUan,
    esiNumber: s.esiNumber,
    panLast4: s.panLast4,
    bankLast4: s.bankLast4,
    bankIfsc: s.bankIfsc,
    bankName: s.bankName,
    upiMasked: s.upiMasked,
    paymentMode: s.paymentMode as PaymentMode,
    pfPension: s.pfPension as PfPension | null,
    ptNotDue: s.ptNotDue,
    monthlyGrossPaise: monthlyGross(s.basicPaise, componentsOf(s), overridesOf(s)),
  };
}

/**
 * One member of staff's salary as the salaries page reads it — the revision in force today, or the next one when
 * the first starts later, `salary` null when they have none; null when no such member of staff is at the school
 * (qb-B, QB-06 of the QA pass of 31 October 2026: what a second "Add support staff" press answers with).
 */
export async function salaryViewOf(schoolId: string, membershipId: string): Promise<StaffSalaryView | null> {
  const member = await db.membership.findFirst({ where: { id: membershipId, schoolId }, select: { id: true, role: true, user: { select: { name: true, preferredName: true } }, staffRecord: { select: { designation: true } } } });
  if (!member) return null;
  const tz = await zoneOf(schoolId);
  const thisMonth = dateKeyInZone(new Date(), tz).slice(0, 7);
  const row = (await salariesFor(schoolId, [member.id], thisMonth)).get(member.id) ?? (await salariesFor(schoolId, [member.id], "9999-12")).get(member.id);
  return { membershipId: member.id, name: nameOf(member.user), role: member.role, designation: member.staffRecord?.designation ?? null, salary: salaryView(row) };
}

export async function listSalaries(ctx: ActiveContext): Promise<{ staff: StaffSalaryView[]; structures: { id: string; name: string }[]; sealingAvailable: boolean; canEdit: boolean }> {
  const caller = await office(ctx, true);
  const tz = await zoneOf(caller.schoolId);
  const thisMonth = dateKeyInZone(new Date(), tz).slice(0, 7);
  const [roll, structures] = await Promise.all([rollFor(caller.schoolId), db.salaryStructure.findMany({ where: { schoolId: caller.schoolId, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  // The salary in force today, or the next one when the first starts later.
  const now = await salariesFor(caller.schoolId, roll.map((r) => r.id), "9999-12");
  const begun = await revisionsFor(caller.schoolId, roll.map((r) => r.id), thisMonth);
  return {
    staff: roll.map((m) => ({ membershipId: m.id, name: nameOf(m.user), role: m.role, designation: m.staffRecord?.designation ?? null, ...(begun.get(m.id)?.slice(1).some((s) => s.pfPension === null && inFund(s)) ? { pensionUnsaidEarlier: true } : {}), salary: salaryView(begun.get(m.id)?.[0] ?? now.get(m.id)) })),
    structures,
    sealingAvailable: sealingAvailable(),
    canEdit: true,
  };
}

/** TA-407: whether a sealed account or UPI id is the one typed (a value that will not open counts as another). */
function opensTo(sealed: string | null, bound: string, typed: string): boolean {
  if (!sealed) return false;
  try {
    return open(sealed, bound) === typed;
  } catch {
    return false;
  }
}
/** TA-407: the same overrides, whatever order their codes were written in. */
function sameOverrides(a: Partial<Record<SalaryComponentCode, number>>, b: Partial<Record<SalaryComponentCode, number>>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as SalaryComponentCode[]);
  return [...keys].every((k) => a[k] === b[k]);
}

/**
 * One person's salary from a date: a new revision, or the same date
 * rewritten. A blank PAN or account keeps the sealed one already held (the
 * office never sees it again to type it back); the numbers are sealed
 * before they reach the row, and only their last four are kept beside. A
 * place in the pension scheme left unsaid by the caller stays as the salary
 * before it had it; null says that the office does not know. With
 * `pfPensionEarlier` the answer also goes on the earlier salaries in the fund
 * that have none (MON-12): each month is asked of its own salary, and typing
 * an old one again to answer it would write today's basic over that month's.
 */
export async function saveSalary(ctx: ActiveContext, input: Omit<StaffSalarySave, "upiId"> & { upiId?: string }): Promise<StaffSalaryView> {
  const caller = await office(ctx, true);
  const member = await db.membership.findFirst({ where: { id: input.membershipId, schoolId: caller.schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, status: "ACTIVE" }, select: { id: true, role: true, userId: true, user: { select: { name: true, preferredName: true } }, staffRecord: { select: { designation: true } } } });
  if (!member) throw new RuleRefusal("payroll.refuseNotStaff", 422, undefined, "membershipId");
  const own = await ownPay(caller, member.userId);
  const structure = await db.salaryStructure.findFirst({ where: { id: input.structureId, schoolId: caller.schoolId, archivedAt: null }, select: { id: true, components: SALARY_SELECT.structure.select.components } });
  if (!structure) throw new RuleRefusal("payroll.refuseUnknownStructure", 422, undefined, "structureId");
  if (input.upiId) input = { ...input, upiId: input.upiId.trim().toLowerCase() };
  if (input.upiId && !VPA_PATTERN.test(input.upiId)) throw new RuleRefusal("salaryPay.refuseVpa", 422, undefined, "upiId");
  if ((input.pan || input.bankAccount || input.upiId) && !sealingAvailable()) throw new RuleRefusal("payroll.refuseNoSealing", 409);
  if (input.paymentMode === "BANK" && input.bankAccount && !input.bankIfsc) throw new RuleRefusal("payroll.refuseNoIfsc", 422, undefined, "bankIfsc");
  if (input.pfPensionEarlier && !input.pfPension) throw new RuleRefusal("refusal.required", 422, undefined, "pfPension");
  // What the latest revision holds sealed, carried into a new one when the form left it blank.
  const previous = await db.staffSalary.findFirst({ where: { membershipId: member.id }, orderBy: { effectiveFromKey: "desc" }, select: { panSealed: true, panLast4: true, bankAccountSealed: true, bankLast4: true, bankIfsc: true, bankName: true, upiSealed: true, upiMasked: true } });
  // A new PAN is written below by the one writer (G4-14), to every revision and the faculty record; a blank keeps the held copy.
  const pan = { panSealed: previous?.panSealed ?? null, panLast4: previous?.panLast4 ?? null };
  const bank = input.bankAccount ? { bankAccountSealed: seal(input.bankAccount, bankBound(caller.schoolId, member.id)), bankLast4: input.bankAccount.slice(-4) } : { bankAccountSealed: previous?.bankAccountSealed ?? null, bankLast4: previous?.bankLast4 ?? null };
  // The UPI id sealed as the bank account is (owner-batch-item2b); only its mask is kept in the clear.
  const upi = input.upiId ? { upiSealed: seal(input.upiId, upiBound(caller.schoolId, member.id)), upiMasked: maskVpa(input.upiId) } : { upiSealed: previous?.upiSealed ?? null, upiMasked: previous?.upiMasked ?? null };
  // TA-407: the revision in force on the day this one starts (the one it rewrites, on the same day), for the amounts
  // before; and whether the account or the UPI id the money goes to is really another (the same one typed again is not).
  const replaced = await db.staffSalary.findFirst({ where: { schoolId: caller.schoolId, membershipId: member.id, effectiveFromKey: { lte: input.effectiveFrom } }, orderBy: { effectiveFromKey: "desc" }, select: SALARY_SELECT });
  const data = {
    structureId: structure.id,
    basicPaise: input.basicPaise,
    overridesJson: JSON.stringify(input.overrides ?? {}),
    pfUan: input.pfUan || null,
    esiNumber: input.esiNumber || null,
    ...pan,
    ...bank,
    ...upi,
    bankIfsc: input.bankIfsc || previous?.bankIfsc || null,
    bankName: input.bankName || previous?.bankName || null,
    paymentMode: input.paymentMode,
    pfPension: input.pfPension === undefined ? (replaced?.pfPension ?? null) : input.pfPension,
    // As the pension is dated; kept out of the audit line below, which more people read than the pay desk.
    ptNotDue: input.ptNotDue === undefined ? (replaced?.ptNotDue ?? null) : input.ptNotDue,
    updatedByUserId: caller.user.id,
  };
  const grossAfter = monthlyGross(input.basicPaise, structure.components.map((c) => ({ code: c.code as SalaryComponentCode, label: c.label, formula: c.formula as SalaryFormula, value: c.value })), (input.overrides ?? {}) as Partial<Record<SalaryComponentCode, number>>);
  const grossBefore = replaced ? monthlyGross(replaced.basicPaise, componentsOf(replaced), overridesOf(replaced)) : null;
  const salaryChanged = !replaced || replaced.basicPaise !== input.basicPaise || replaced.structureId !== structure.id || grossBefore !== grossAfter || !sameOverrides(overridesOf(replaced), (input.overrides ?? {}) as Partial<Record<SalaryComponentCode, number>>);
  const bankChanged = (Boolean(input.bankAccount) && !opensTo(previous?.bankAccountSealed ?? null, bankBound(caller.schoolId, member.id), input.bankAccount)) || data.bankIfsc !== (previous?.bankIfsc ?? null);
  const upiChanged = Boolean(input.upiId) && !opensTo(previous?.upiSealed ?? null, upiBound(caller.schoolId, member.id), input.upiId!);
  // What changed: the amounts before and after (TA-407), never the PAN, the account or the UPI id. In the same transaction as the write.
  let row = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const saved = await tx.staffSalary.upsert({ where: { membershipId_effectiveFromKey: { membershipId: member.id, effectiveFromKey: input.effectiveFrom } }, create: { schoolId: caller.schoolId, membershipId: member.id, effectiveFromKey: input.effectiveFrom, ...data }, update: data, select: SALARY_SELECT });
    const unsaid = input.pfPensionEarlier ? (await tx.staffSalary.findMany({ where: { schoolId: caller.schoolId, membershipId: member.id, pfPension: null, effectiveFromKey: { lt: input.effectiveFrom } }, orderBy: { effectiveFromKey: "asc" }, select: SALARY_SELECT })).filter(inFund) : [];
    if (unsaid.length) await tx.staffSalary.updateMany({ where: { id: { in: unsaid.map((u) => u.id) }, pfPension: null }, data: { pfPension: input.pfPension, updatedByUserId: caller.user.id } });
    await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "payroll.salary.save", targetType: "Membership", targetId: member.id, meta: { effectiveFrom: input.effectiveFrom, structureId: structure.id, panChanged: Boolean(input.pan), bankChanged: Boolean(input.bankAccount), upiChanged: Boolean(input.upiId), mode: input.paymentMode, basicBeforePaise: replaced?.basicPaise ?? null, basicAfterPaise: input.basicPaise, grossBeforePaise: grossBefore, grossAfterPaise: grossAfter, pensionBefore: replaced?.pfPension ?? null, pensionAfter: data.pfPension, ...(unsaid.length ? { pensionAlsoFrom: unsaid.map((u) => u.effectiveFromKey) } : {}), ownPay: own } }, tx);
    return saved;
  });
  if (input.pan) {
    await writePan({ kind: "STAFF", schoolId: caller.schoolId, membershipId: member.id }, input.pan);
    row = await db.staffSalary.findUniqueOrThrow({ where: { id: row.id }, select: SALARY_SELECT });
  } else if (!row.panSealed && (await spreadHeldPan({ kind: "STAFF", schoolId: caller.schoolId, membershipId: member.id }))) {
    // TA-290: a first revision saved with the box blank takes the PAN the faculty record already holds.
    row = await db.staffSalary.findUniqueOrThrow({ where: { id: row.id }, select: SALARY_SELECT });
  }
  // TA-407: the member of staff hears of a new account or UPI id (masked) and of a salary revision; the head of a write to one's own pay.
  const from = noticeDate(input.effectiveFrom, "long");
  if (bankChanged && row.bankLast4) await tellPayee(caller, member.userId, "payroll.notifyPayBankBody", { last4: row.bankLast4 });
  if (upiChanged && row.upiMasked) await tellPayee(caller, member.userId, "payroll.notifyPayUpiBody", { upi: row.upiMasked });
  if (salaryChanged) await tellPayee(caller, member.userId, grossBefore === null ? "payroll.notifyPaySalaryNewBody" : "payroll.notifyPaySalaryBody", { from, before: inr(grossBefore ?? 0), after: inr(grossAfter) });
  if (own) await tellHead(caller, "payroll.notifyOwnPayTitle", "payroll.notifyOwnSalaryBody", { name: nameOf(caller.user), from, before: inr(grossBefore ?? 0), after: inr(grossAfter) }, "/admin/payroll");
  return { membershipId: member.id, name: nameOf(member.user), role: member.role, designation: member.staffRecord?.designation ?? null, salary: salaryView(row) };
}

/* -------------------------------------------------------------- the run */

export async function zoneOf(schoolId: string): Promise<string> {
  const s = await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } });
  return s?.timezone ?? "Asia/Kolkata";
}

/** What a recorded advance has had back: the ADVANCE lines of LOCKED runs that name it. Read, never stored. */
async function recoveredByAdvance(schoolId: string, membershipIds: string[], client: Tx = db): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!membershipIds.length) return out;
  const slips = await client.payslip.findMany({ where: { schoolId, membershipId: { in: membershipIds }, run: { status: { in: FROZEN } } }, select: { linesJson: true } });
  for (const s of slips) for (const l of readJsonArray<PayslipLine>(s.linesJson)) if (l.code === "ADVANCE" && l.advanceId) out.set(l.advanceId, (out.get(l.advanceId) ?? 0) + l.paise);
  return out;
}

/** `salaries`: the month's own first, then the earlier ones; `days`: the month's days as the provident fund reads them; `roll`: what an earlier month's days are read by; `insured`: covered by State insurance on a locked slip of the same contribution period. */
type DraftPerson = { roll: RollFacts; tz: string; membershipId: string; name: string; department: string; designation: string | null; gender: string | null; birthKey: string | null; salaries: SalaryRow[]; insured: boolean; lopHalfDays: number; days: PfDay[] };

type RollFacts = { id: string; leftAt: Date | null; joinedOn: string | null; leaveOnKey?: string | null };

/** Each person's loss of pay for the month, whole and day by day, from the register, approved leave, the calendar and the days they were on the roll. */
async function lossOfPay(schoolId: string, month: string, people: RollFacts[], tz: string, client: Tx = db): Promise<Map<string, { halfDays: number; days: PfDay[] }>> {
  const days = dayKeysOf(month);
  const from = days[0]!;
  const to = days[days.length - 1]!;
  const ids = people.map((p) => p.id);
  const [school, spans, marks, leave] = await Promise.all([
    client.school.findUnique({ where: { id: schoolId }, select: { teachingDays: true } }),
    listHolidays(schoolId, { fromKey: from, toKey: to }, client),
    client.staffAttendance.findMany({ where: { schoolId, membershipId: { in: ids }, dateKey: { gte: from, lte: to } }, select: { membershipId: true, dateKey: true, status: true } }),
    client.leaveRequest.findMany({ where: { schoolId, teacherMembershipId: { in: ids }, status: "APPROVED", fromDateKey: { lte: to }, toDateKey: { gte: from } }, select: { teacherMembershipId: true, kind: true, fromDateKey: true, toDateKey: true } }),
  ]);
  const week = parseTeachingDays(school?.teachingDays);
  const closed = closedDayKeys(spans);
  const status = new Map(marks.map((m) => [`${m.membershipId}|${m.dateKey}`, m.status as DayFacts["status"]]));
  const leaveOn = new Map<string, string>();
  for (const l of leave) for (const d of days) if (d >= l.fromDateKey && d <= l.toDateKey) {
    const k = `${l.teacherMembershipId}|${d}`;
    // Two approvals on one day: unpaid wins only if it is all there is.
    if (!leaveOn.has(k) || leaveOn.get(k) === "UNPAID") leaveOn.set(k, l.kind);
  }
  const out = new Map<string, { halfDays: number; days: PfDay[] }>();
  for (const p of people) {
    const joined = p.joinedOn;
    // TA-046: the leaving day recorded, or the one kept for later (the night job writes it the morning after).
    const left = p.leftAt ? dateKeyInZone(p.leftAt, tz) : (p.leaveOnKey ?? null);
    const facts: DayFacts[] = days.map((d) => ({
      employed: (!joined || d >= joined) && (!left || d <= left),
      working: isTeachingDay(d, week) && !closed.has(d),
      status: status.get(`${p.id}|${d}`) ?? null,
      leaveKind: leaveOn.get(`${p.id}|${d}`) ?? null,
    }));
    out.set(p.id, { halfDays: lopHalfDaysFor(facts), days: facts.map((f) => ({ onRoll: f.employed, lostHalves: lopHalfDaysFor([f]) })) });
  }
  return out;
}

/** What the office sets on a slip by hand, kept when the run is drawn again. */
type SlipCarry = { arrearsPaise: number; arrearsPfPaise: number | null; arrearsFromMonth: string | null; arrearsToMonth: string | null; tdsOverridePaise: number | null; lopOverrideHalfDays: number | null; notes: string };
const NOTHING_CARRIED: SlipCarry = { arrearsPaise: 0, arrearsPfPaise: null, arrearsFromMonth: null, arrearsToMonth: null, tdsOverridePaise: null, lopOverrideHalfDays: null, notes: "" };
const CARRY_SELECT = { arrearsPaise: true, arrearsPfPaise: true, arrearsFromMonth: true, arrearsToMonth: true, tdsOverridePaise: true, lopOverrideHalfDays: true, notes: true } as const;

/** The salary that paid a month: the latest begun by its last day, or the first there is. */
const salaryIn = (salaries: SalaryRow[], month: string): SalaryRow => salaries.find((r) => r.effectiveFromKey <= lastDayOf(month)) ?? salaries.at(-1)!;

/** A month's pay with no day lost, as the provident fund reads it, on the salaries that paid that month (or the first there is). */
function payOnRecord(salaries: SalaryRow[], month: string): PayBase {
  const begun = salaries.filter((r) => r.effectiveFromKey <= lastDayOf(month));
  return payBaseOf(computeSlip({ month, daysInMonth: daysInMonthOf(month), lopHalfDays: 0, ...payOf(begun[0] ?? salaries.at(-1)!), earlier: earlierPay(begun, month), settings: { ...DEFAULT_SETTINGS, pfEnabled: false }, gender: null, arrearsPaise: 0, tdsOverridePaise: null, advances: [] }).lines);
}

/** A full month's pay on each day's own salary, as `salaries` have it (the latest first); the first there is speaks for the days before it. */
const dailyOnRecord = (salaries: SalaryRow[], month: string): PayBase[] => {
  const full = salaries.map((s) => fullPayOf(payOf(s)));
  return dayKeysOf(month).map((key) => full[salaries.findIndex((s) => s.effectiveFromKey <= key)] ?? full.at(-1)!);
};

const plus = (a: PayBase, b: PayBase): PayBase => ({ counted: a.counted + b.counted, total: a.total + b.total });
const less = (a: PayBase, b: PayBase): PayBase => ({ counted: Math.max(0, a.counted - b.counted), total: Math.max(0, a.total - b.total) });

/**
 * The days a locked slip counted, as its own month's fund read them. The slip keeps their number, not which they
 * were: the register says which, and where it has moved since, or the office set the number itself, the pay is spread
 * evenly over the days on the roll.
 */
async function daysOfSlip(client: Tx, schoolId: string, p: DraftPerson, month: string, slip: { lopHalfDays: number; lopOverrideHalfDays: number | null }): Promise<PfDay[] | undefined> {
  if (slip.lopOverrideHalfDays === null && slip.lopHalfDays === 0) return undefined;
  const read = (await lossOfPay(schoolId, month, [p.roll], p.tz, client)).get(p.membershipId)!;
  const asCounted = slip.lopOverrideHalfDays === null && read.halfDays === slip.lopHalfDays;
  const days = asCounted ? read.days : read.days.map((d) => ({ ...d, lostHalves: 0 }));
  return days.some((d) => d.onRoll) ? days : undefined;
}

/**
 * THE MONTHS THE ARREARS BELONG TO, as the provident fund reads them: each month's pay as it was counted, and with its
 * part of the arrears, after the arrears other locked slips have paid for it. Where the salary on record now pays more
 * for every one of them than was paid, a month's part goes by how much more, over the days its slip paid and less what
 * other slips have paid for it since: a raise that began inside the first month owes it less than the next. Where the
 * record does not say so, the parts are even. A split that is not even is kept on the slip's arrears line, so that later
 * slips read what this one paid.
 *
 * A month with a locked slip stood as the slip has it, on its own days and on the setting it was worked out with; one
 * whose slip took no fund, because the school or the person was not in it then, takes none on its arrears either. A
 * slip on the rules before 22 December 2026 paid the fund on basic and dearness allowance alone, so its month starts
 * from the wages its own fund line names, and not from what today's rules would count in its earnings.
 *
 * The arrears are shared evenly over a month's days, but where the salary on record now pays only some of the days more
 * than they were paid, as for a raise dated inside the month, they are those days' (`daily`), and so is their ceiling.
 *
 * For a month with no slip here the salary on record is read, and what was taken is said on the arrears line. The
 * raise the arrears are for is the first one dated in their months or later: a month it covers is on record as it was
 * due in the end, and the arrears are part of it; a month before it is on record as it was paid.
 */
async function arrearsOf(client: Tx, schoolId: string, p: DraftPerson, carry: SlipCarry, settings: PayrollSettings): Promise<PfArrears | null> {
  const { arrearsPfPaise, arrearsFromMonth: from, arrearsToMonth: to } = carry;
  if (carry.arrearsPaise <= 0 || arrearsPfPaise === null || !from || !to) return null;
  const months = monthsFromTo(from, to);
  const mine = { schoolId, membershipId: p.membershipId };
  const [slips, since] = await Promise.all([
    client.payslip.findMany({ where: { ...mine, run: { status: { in: FROZEN }, month: { in: months } } }, select: { linesJson: true, lopHalfDays: true, lopOverrideHalfDays: true, run: { select: { month: true } } } }),
    client.payslip.findMany({ where: { ...mine, run: { status: { in: FROZEN } }, arrearsPfPaise: { not: null }, arrearsFromMonth: { lte: to }, arrearsToMonth: { gte: from } }, orderBy: { run: { month: "asc" } }, select: { ...CARRY_SELECT, linesJson: true } }),
  ]);
  const slipOf = new Map(slips.map((s) => [s.run.month, s]));
  const paid = new Map<string, PayBase[]>();
  for (const s of since) {
    const paidFor = monthsFromTo(s.arrearsFromMonth!, s.arrearsToMonth!);
    const kept = line(readJsonArray<PayslipLine>(s.linesJson), "ARREARS")?.months;
    const part = kept ? kept.map((m) => ({ counted: m.basePaise, total: m.paise })) : splitOver({ counted: s.arrearsPfPaise!, total: s.arrearsPaise }, paidFor.length);
    for (const [i, m] of paidFor.entries()) paid.set(m, [...(paid.get(m) ?? []), part[i]!]);
  }
  const standings = standingsOf(p.salaries);
  const oldestFirst = [...p.salaries].reverse();
  const raise = oldestFirst.find((s, i) => i > 0 && s.effectiveFromKey >= `${from}-01` && payOnRecord([s], from).total > payOnRecord([oldestFirst[i - 1]!], from).total);
  // What each month was paid on each of its days, by its slip or by the salary before the raise, and what is on record now.
  const known: { month: string; slip: (typeof slips)[number] | undefined; lines: PayslipLine[]; days: PfDay[] | undefined; now: PayBase[]; was: PayBase[]; settled: boolean; owed: number }[] = [];
  for (const month of months) {
    const slip = slipOf.get(month);
    const days = slip ? await daysOfSlip(client, schoolId, p, month, slip) : undefined;
    // A slip on the older rules does not say which earnings are not wages; the salary that paid the month does.
    const notWages = new Set(salaryIn(p.salaries, month).structure.components.filter((c) => c.notWages).map((c) => c.code));
    const has = readJsonArray<PayslipLine>(slip?.linesJson);
    const lines = onOldFundRules(has) ? has.map((l) => (notWages.has(l.code) ? { ...l, notWages: true as const } : l)) : has;
    const now = dailyOnRecord(p.salaries, month);
    const was = slip
      ? (dailyPayOf(month, lines) ?? now.map(() => payBaseOf(lines, "fullPaise")))
      : raise && raise.effectiveFromKey <= lastDayOf(month)
        ? dailyOnRecord(p.salaries.slice(p.salaries.indexOf(raise) + 1), month)
        : now;
    const paidHalves = 2 * now.length - (slip ? (slip.lopOverrideHalfDays ?? slip.lopHalfDays) : 0);
    const weights = paidWeights(days, now.length, paidHalves);
    const all = weights.reduce((a, w) => a + w, 0);
    const raised = all ? Math.round(now.reduce((a, n, d) => a + Math.max(0, n.total - was[d]!.total) * weights[d]!, 0) * (paidHalves / all / (2 * now.length))) : 0;
    // A month with no paid day is owed nothing, and one that was owed something may have been paid since; any other says that the record does not explain these arrears.
    known.push({ month, slip, lines, days, now, was, settled: raised > 0 || paidHalves === 0, owed: Math.max(0, raised - (paid.get(month) ?? []).reduce((a, e) => a + e.total, 0)) });
  }
  const uneven = known.every((k) => k.settled) && known.some((k) => k.owed !== known[0]!.owed);
  const parts = splitOver({ counted: arrearsPfPaise, total: carry.arrearsPaise }, months.length, uneven ? known.map((k) => k.owed) : undefined);
  const out: PfArrears["months"] = [];
  const taken: NonNullable<PfArrears["taken"]> = [];
  for (const [i, { month, slip, lines, days, now, was }] of known.entries()) {
    const part = parts[i]!;
    const earlier = paid.get(month) ?? [];
    const fundOn = (wagesPaise: WagePart[], onWhole: boolean) => providentFund({ month, wagesPaise, onWhole, days, standings, birthKey: p.birthKey }).epfWage;
    const more = now.map((n, d) => Math.max(0, fundWages(month, n) - fundWages(month, was[d]!)));
    let before: PayBase;
    let after: PayBase;
    let onWhole: boolean | undefined;
    // The pay as it stood, by the days it was paid for.
    let stood: WagePart[];
    if (slip) {
      const ee = line(lines, "PF_EMPLOYEE");
      if (!ee && !line(lines, "PF_EMPLOYER")) continue;
      if (onOldFundRules(lines)) {
        let pay = payBaseOf(lines);
        let wages = ee!.basePaise ?? 0;
        const add = (more: PayBase) => {
          const next = plus(pay, more);
          wages += Math.max(more.counted, fundWages(month, next) - fundWages(month, pay));
          pay = next;
          return { counted: wages, total: wages };
        };
        before = { counted: wages, total: wages };
        stood = [{ paise: wages }];
        const earned = lines.reduce((a, l) => a + (l.code === "BASIC" || l.code === "DA" ? l.paise : 0), 0);
        onWhole = wages > PF_RATES[0].wageCeilingPaise ? true : earned > wages ? false : undefined;
        for (const e of earlier) before = add(e);
        after = add(part);
      } else {
        const pay = payBaseOf(lines);
        stood = wagePartsOf(month, pay, was);
        if (ee?.basePaise !== undefined && fundOn(stood, true) !== fundOn(stood, false)) onWhole = ee.basePaise > fundOn(stood, false);
        before = earlier.reduce(plus, pay);
        after = plus(before, part);
      }
    } else {
      const onRecord = payOnRecord(p.salaries, month);
      const others = earlier.reduce(plus, { counted: 0, total: 0 });
      if (raise && raise.effectiveFromKey > lastDayOf(month)) {
        before = plus(onRecord, others);
        after = plus(before, part);
      } else {
        const due = less(onRecord, others);
        after = { counted: Math.max(due.counted, part.counted), total: Math.max(due.total, part.total) };
        before = less(after, part);
      }
      stood = wagePartsOf(month, before, was);
    }
    // What other locked slips have paid for the month already lies on the same days as these arrears.
    const paidLater = fundWages(month, before) - stood.reduce((a, w) => a + w.paise, 0);
    const onDays = more.some((d) => d > 0) ? { daily: more } : {};
    if (paidLater > 0) stood.push({ paise: paidLater, ...onDays });
    out.push({ month, before, after, parts: stood, ...onDays, ...(days ? { days } : {}), ...(onWhole === undefined ? {} : { onWhole }) });
    const withThem = [...stood, { paise: fundWages(month, after) - fundWages(month, before), ...onDays }];
    const bySetting = onWhole === undefined && fundOn(withThem, true) !== fundOn(withThem, false);
    if ((!slip && fundOn(withThem, true) > 0) || bySetting) taken.push({ month, ...(slip ? {} : { basePaise: fundWages(month, before) }), ...(bySetting ? { onWhole: settings.pfOnFullBasic } : {}) });
  }
  return { from, to, months: out, ...(taken.length ? { taken } : {}), ...(uneven ? { split: months.map((month, i) => ({ month, paise: parts[i]!.total, basePaise: parts[i]!.counted })) } : {}) };
}

/** The figures of one slip from its person, the month and what the office set by hand. */
async function figuresFor(client: Tx, schoolId: string, p: DraftPerson, month: string, settings: PayrollSettings, halfRule: boolean, carry: SlipCarry, advances: { id: string; instalmentPaise: number }[]) {
  const salary = p.salaries[0]!;
  // The office's own loss-of-pay figure names no days: the pay it leaves is spread evenly over the days on the roll, or
  // over the whole month where the record has none, as for somebody paid before the joining day recorded for them.
  const days = carry.lopOverrideHalfDays === null ? p.days : p.days.map((d) => ({ ...d, lostHalves: 0 }));
  return computeSlip({
    month,
    daysInMonth: daysInMonthOf(month),
    lopHalfDays: carry.lopOverrideHalfDays ?? p.lopHalfDays,
    ...payOf(salary),
    earlier: earlierPay(p.salaries, month),
    settings: salary.ptNotDue ? { ...settings, ptState: "NONE" } : settings,
    gender: p.gender,
    arrearsPaise: carry.arrearsPaise,
    arrearsWagesPaise: carry.arrearsPfPaise,
    insuredEarlier: p.insured || withinLimitEarlier(p.salaries, month, p.roll.joinedOn),
    halfRule,
    tdsOverridePaise: carry.tdsOverridePaise,
    advances,
    pf: {
      days: days.some((d) => d.onRoll) ? days : undefined,
      standings: standingsOf(p.salaries),
      birthKey: p.birthKey,
      arrears: settings.pfEnabled ? await arrearsOf(client, schoolId, p, carry, settings) : null,
    },
  });
}

/** Advances each person still owes, and this month's instalment of each, oldest first. */
async function instalmentsFor(schoolId: string, membershipIds: string[], month: string): Promise<Map<string, { id: string; instalmentPaise: number }[]>> {
  const last = new Date(`${month}-${String(daysInMonthOf(month)).padStart(2, "0")}T23:59:59Z`);
  const [advances, recovered] = await Promise.all([
    db.staffAdvance.findMany({ where: { schoolId, membershipId: { in: membershipIds }, status: "RECORDED", decidedAt: { lte: last } }, orderBy: { decidedAt: "asc" }, select: { id: true, membershipId: true, amountPaise: true, monthlyRecoveryPaise: true } }),
    recoveredByAdvance(schoolId, membershipIds),
  ]);
  const out = new Map<string, { id: string; instalmentPaise: number }[]>();
  for (const a of advances) {
    const owed = a.amountPaise - (recovered.get(a.id) ?? 0);
    if (owed <= 0) continue;
    const list = out.get(a.membershipId) ?? [];
    list.push({ id: a.id, instalmentPaise: Math.min(a.monthlyRecoveryPaise ?? owed, owed) });
    out.set(a.membershipId, list);
  }
  return out;
}

/** Who was on the roll and from when: the staff record's joining day, or the faculty record's where that one is blank (joining-day.ts). */
const rollFacts = (m: { id: string; leftAt: Date | null; staffRecord: { joinedOn: Date | null } | null; facultyRecord: { joinedOn: string | null } | null; scheduledDeparture: { leaveOnKey: string } | null }): RollFacts => ({ id: m.id, leftAt: m.leftAt, joinedOn: dayKeyOf(m.staffRecord?.joinedOn) ?? m.facultyRecord?.joinedOn ?? null, leaveOnKey: m.scheduledDeparture?.leaveOnKey ?? null });

/** The people behind slips already drawn, on today's salaries and birth dates and on the days the slip has. Somebody with no salary is left out: nothing can be worked out for them. */
async function personsOf(client: Tx, schoolId: string, month: string, tz: string, slips: SlipRow[]): Promise<{ slip: SlipRow; person: DraftPerson }[]> {
  if (!slips.length) return [];
  const ids = slips.map((s) => s.membershipId);
  const members = await client.membership.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, role: true, leftAt: true, user: { select: { name: true, birthdate: true } }, staffRecord: { select: { designation: true, gender: true, joinedOn: true, birthdate: true } }, facultyRecord: { select: { joinedOn: true } }, scheduledDeparture: { select: { leaveOnKey: true } } } });
  const salaries = await revisionsFor(schoolId, ids, month, client);
  const lop = await lossOfPay(schoolId, month, members.map(rollFacts), tz, client);
  const insured = await insuredOnSlips(schoolId, ids, month, client);
  const byId = new Map(members.map((m) => [m.id, m]));
  return slips.flatMap((slip) => {
    const m = byId.get(slip.membershipId);
    const own = salaries.get(slip.membershipId);
    if (!m || !own) return [];
    return [{ slip, person: { roll: rollFacts(m), tz, membershipId: m.id, name: m.user.name, department: slip.department, designation: designationOnPaper(m.staffRecord?.designation), gender: m.staffRecord?.gender ?? null, birthKey: birthKeyOf(m), salaries: own, insured: insured.has(m.id), lopHalfDays: slip.lopHalfDays, days: lop.get(m.id)!.days } }];
  });
}

const ARREARS_CODES: PayslipLine["code"][] = ["ARREARS", "PF_EMPLOYEE_ARREARS", "PF_EMPLOYER_ARREARS"];
const kindOf = (l: PayslipLine) => (l.code === "ADVANCE" ? "advances" : ARREARS_CODES.includes(l.code) ? "arrears" : "month");
/** A slip's figures, whatever order its lines and their fields are in. */
const figuresIn = (lines: PayslipLine[], kind: ReturnType<typeof kindOf>) =>
  JSON.stringify(lines.filter((l) => kindOf(l) === kind).map((l) => JSON.stringify(Object.entries({ ...l, label: "" }).sort(([a], [b]) => (a < b ? -1 : 1)))).sort());

/**
 * THE SLIPS OF A DRAFT THAT NO LONGER SAY WHAT THEY SHOULD, each worked out again on the days it has: PAY_REDRAW where
 * the salary, the structure, a setting, the place in the pension scheme or the date of birth has changed since the run
 * was drawn, ARREARS_REDRAW where only the fund on the arrears has: another month was locked since, or a setting or a
 * salary says something else of the earlier months. The run page
 * marks them and the lock refuses them; to draw the run again puts both right. Its advances are asked for the
 * instalments it has, so that only the limit on them is read again; whether an advance still owes them is
 * refuseAdvanceOverTaken's to check. The number of days a slip counts is not
 * asked again here: a register changed since is taken in by a redraw, and the office reviews the days itself.
 */
async function redrawsOf(client: Tx, schoolId: string, month: string, settings: PayrollSettings, halfRule: boolean, tz: string, slips: SlipRow[]): Promise<Map<string, "PAY_REDRAW" | "ARREARS_REDRAW">> {
  const out = new Map<string, "PAY_REDRAW" | "ARREARS_REDRAW">();
  for (const { slip, person } of await personsOf(client, schoolId, month, tz, slips)) {
    const has = readJsonArray<PayslipLine>(slip.linesJson);
    const instalments = has.flatMap((l) => (l.code === "ADVANCE" && l.advanceId ? [{ id: l.advanceId, instalmentPaise: l.fullPaise }] : []));
    const now = (await figuresFor(client, schoolId, person, month, settings, halfRule, slip, instalments)).lines;
    const moved = (kind: ReturnType<typeof kindOf>) => figuresIn(has, kind) !== figuresIn(now, kind);
    if (moved("month")) out.set(slip.membershipId, "PAY_REDRAW");
    else if (moved("arrears")) out.set(slip.membershipId, "ARREARS_REDRAW");
    else if (moved("advances")) out.set(slip.membershipId, "PAY_REDRAW");
  }
  return out;
}

export async function lockRunRow(tx: Tx, schoolId: string, month: string): Promise<{ id: string; status: string } | null> {
  const [row] = await tx.$queryRaw<{ id: string; status: string }[]>`SELECT "id", "status" FROM "PayrollRun" WHERE "schoolId" = ${schoolId} AND "month" = ${month} FOR UPDATE`;
  return row ?? null;
}

async function writeTotals(tx: Tx, runId: string): Promise<void> {
  const slips = await tx.payslip.findMany({ where: { runId }, select: { grossPaise: true, deductionsPaise: true, employerPaise: true, netPaise: true } });
  // The run's totals are 64-bit columns (TA-114): a sum of 32-bit slips passes 2,147,483,647 paise at about 2.147 crore
  // rupees. The sum is checked on its way in, so nothing is stored that could not be read back as a number.
  const sum = (k: "grossPaise" | "deductionsPaise" | "employerPaise" | "netPaise") => safePaise(slips.reduce((a, s) => a + s[k], 0));
  await tx.payrollRun.update({ where: { id: runId }, data: { headcount: slips.length, grossPaise: sum("grossPaise"), deductionsPaise: sum("deductionsPaise"), employerPaise: sum("employerPaise"), netPaise: sum("netPaise") } });
}

/**
 * Makes the month's DRAFT run, or draws an existing DRAFT afresh from the
 * register, the leave and today's salaries — keeping what the office set by
 * hand on each slip. A LOCKED or PAID month is refused; a month that has not begun
 * is refused too (there is no register to read).
 */
export async function draftRun(ctx: ActiveContext, month: string): Promise<PayrollRunView> {
  const caller = await office(ctx, true);
  assertMonth(month);
  const tz = await zoneOf(caller.schoolId);
  if (month > dateKeyInZone(new Date(), tz).slice(0, 7)) throw new RuleRefusal("payroll.refuseFutureMonth", 422, undefined, "month");
  const settings = await settingsOf(caller.schoolId);
  const monthStart = new Date(`${month}-01T00:00:00Z`);
  const roll = await rollFor(caller.schoolId, monthStart);
  const salaries = await revisionsFor(caller.schoolId, roll.map((r) => r.id), month);
  const paid = roll.filter((m) => salaries.has(m.id));
  const drawn = await db.payslip.findMany({ where: { schoolId: caller.schoolId, run: { month, status: "DRAFT" } }, select: { membershipId: true } });
  const [insured, departments, halfRule, lop, instalments] = await Promise.all([
    insuredOnSlips(caller.schoolId, paid.map((m) => m.id), month),
    departmentsOf(caller.schoolId, paid),
    halfRuleAt(caller.schoolId),
    lossOfPay(caller.schoolId, month, paid.map(rollFacts), tz),
    instalmentsFor(caller.schoolId, [...new Set([...paid, ...drawn.map((d) => ({ id: d.membershipId }))].map((m) => m.id))], month),
  ]);
  // TA-047: the slip freezes the account's own name (User.name), as every paper prints it (HANDOFF §5 item 4): the
  // ECR, the ESI sheet, the bank and UPI advice, the TDS summary and the PDF read it, never a name chosen for screens.
  const people: DraftPerson[] = paid.map((m) => ({ roll: rollFacts(m), tz, membershipId: m.id, name: m.user.name, department: departments.get(m.id)!, designation: designationOnPaper(m.staffRecord?.designation), gender: m.staffRecord?.gender ?? null, birthKey: birthKeyOf(m), salaries: salaries.get(m.id)!, insured: insured.has(m.id), lopHalfDays: lop.get(m.id)!.halfDays, days: lop.get(m.id)!.days }));
  const keptOffRoll = await db.$tenantTransaction(
    async (raw) => {
      const tx = raw as Tx;
      await tx.payrollRun.upsert({ where: { schoolId_month: { schoolId: caller.schoolId, month } }, create: { schoolId: caller.schoolId, month, createdByUserId: caller.user.id }, update: {}, select: { id: true } });
      const run = (await lockRunRow(tx, caller.schoolId, month))!;
      if (isFrozen(run.status)) throw new RuleRefusal("payroll.refuseLocked", 409, { month });
      const existing = await tx.payslip.findMany({ where: { runId: run.id }, select: { membershipId: true, ...CARRY_SELECT } });
      const carry = new Map(existing.map((e) => [e.membershipId, e]));
      const keep = new Set(people.map((p) => p.membershipId));
      // TA-046: a slip of somebody no longer on the month's roll is dropped, unless it carries figures typed by hand:
      // that one is kept, and the run page marks it (OFF_ROLL_KEPT) so the office is told. Its days and what was
      // typed stay as they are; the rest is worked out again, or what refuses the lock could never be put right.
      const kept = existing.filter((e) => !keep.has(e.membershipId) && handTyped(e)).map((e) => e.membershipId);
      await tx.payslip.deleteMany({ where: { runId: run.id, membershipId: { notIn: [...keep, ...kept] } } });
      for (const p of people) {
        const f = await figuresFor(tx, caller.schoolId, p, month, settings, halfRule, carry.get(p.membershipId) ?? NOTHING_CARRIED, instalments.get(p.membershipId) ?? []);
        const data = {
          staffName: p.name,
          department: p.department,
          designation: p.designation,
          daysInMonth: daysInMonthOf(month),
          lopHalfDays: p.lopHalfDays,
          linesJson: JSON.stringify(f.lines),
          grossPaise: f.grossPaise,
          deductionsPaise: f.deductionsPaise,
          employerPaise: f.employerPaise,
          netPaise: f.netPaise,
          paymentMode: p.salaries[0]!.paymentMode,
          bankLast4: p.salaries[0]!.bankLast4,
        };
        await tx.payslip.upsert({ where: { runId_membershipId: { runId: run.id, membershipId: p.membershipId } }, create: { schoolId: caller.schoolId, runId: run.id, membershipId: p.membershipId, ...data }, update: data });
      }
      for (const { slip, person } of await personsOf(tx, caller.schoolId, month, tz, await tx.payslip.findMany({ where: { runId: run.id, membershipId: { in: kept } }, select: SLIP_SELECT }))) {
        const f = await figuresFor(tx, caller.schoolId, person, month, settings, halfRule, slip, instalments.get(slip.membershipId) ?? []);
        await tx.payslip.update({ where: { id: slip.id }, data: { linesJson: JSON.stringify(f.lines), grossPaise: f.grossPaise, deductionsPaise: f.deductionsPaise, employerPaise: f.employerPaise, netPaise: f.netPaise } });
      }
      await writeTotals(tx, run.id);
      return kept.length;
    },
    { timeout: 30_000 },
  );
  await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "payroll.run.draft", targetType: "PayrollRun", targetId: month, meta: { month, slips: people.length, missingSalary: roll.length - people.length, keptOffRoll } });
  return runView(ctx, month);
}

const SLIP_SELECT = { id: true, membershipId: true, staffName: true, department: true, designation: true, daysInMonth: true, lopHalfDays: true, lopOverrideHalfDays: true, linesJson: true, grossPaise: true, deductionsPaise: true, employerPaise: true, netPaise: true, arrearsPaise: true, arrearsPfPaise: true, arrearsFromMonth: true, arrearsToMonth: true, tdsOverridePaise: true, notes: true, paymentMode: true, bankLast4: true } as const;
type SlipRow = { id: string; membershipId: string; staffName: string; department: string; designation: string | null; daysInMonth: number; lopHalfDays: number; lopOverrideHalfDays: number | null; linesJson: string; grossPaise: number; deductionsPaise: number; employerPaise: number; netPaise: number; arrearsPaise: number; arrearsPfPaise: number | null; arrearsFromMonth: string | null; arrearsToMonth: string | null; tdsOverridePaise: number | null; notes: string; paymentMode: string; bankLast4: string | null };

/** What slipView needs beside the slip: its month, its reference in the run and its live payment (owner-batch-item2b); in a DRAFT, what its provident fund and its taxes are checked by, or null where the reader is not the one to put it right. */
type DraftCheck = { enabled: boolean; birthKey: string | null; salaries: SalaryRow[]; redraw?: string; gender?: string | null; ptState: PtState; halfRule: boolean; insurance: { enabled: boolean; earlier: boolean; joinedOn: string | null } };
type SlipExtras = { month: string; slipRef: string; payment: SalaryPaymentView | null; offRoll?: boolean; draftFund?: DraftCheck | null };

/** A slip whose provident fund was worked out before 22 December 2026, on the old limit throughout and to the paisa: its line names no insurance wages. */
const onOldFundRules = (lines: PayslipLine[]) => lines.some((l) => l.code === "PF_EMPLOYEE" && l.edliBasePaise === undefined);
const ceilingAtEndOf = (month: string) => ratesOn(PF_RATES, lastDayOf(month))!.wageCeilingPaise;
const ceilingAtStartOf = (month: string) => ratesOn(PF_RATES, `${month}-01`)!.wageCeilingPaise;

/** The salaries in the fund that speak for a day of these months and leave the place in the pension scheme unsaid; given the latest first. */
const placeUnsaid = (salaries: SalaryRow[], from: string, to: string) =>
  salaries.filter((s, i) => s.pfPension === null && inFund(s) && (s.effectiveFromKey <= lastDayOf(to) || i === salaries.length - 1) && !(i > 0 && salaries[i - 1]!.effectiveFromKey <= `${from}-01`));

/** What the office should look at in a slip's provident fund, a missing UAN aside. The salaries that lack the pension answer go into `pensionUnsaidFrom`, by their first day. */
function fundWarnings(s: SlipRow, lines: PayslipLine[], { month, draftFund }: SlipExtras, pensionUnsaidFrom: string[]): string[] {
  const ee = line(lines, "PF_EMPLOYEE");
  const er = line(lines, "PF_EMPLOYER");
  if (draftFund === null) return [];
  if (!draftFund) {
    // A frozen slip the old limit held down in a month of the new one: it stays as it is, and is marked.
    const old = PF_RATES[0].wageCeilingPaise;
    return onOldFundRules(lines) && ceilingAtEndOf(month) > old && Math.max(ee?.basePaise ?? 0, er?.epsBasePaise ?? 0) >= old ? ["PF_OLD_LIMIT"] : [];
  }
  if (onOldFundRules(lines)) return ["PF_REDRAW"];
  if (!onPayRules(lines)) return ["RULES_REDRAW"];
  if (draftFund.redraw) return [draftFund.redraw];
  // Each salary of the month is asked by its own full pay and by the limit of its own days: a month of two of them is
  // paid something between the two, which nobody's salary ever was.
  const covering = coveringOf(draftFund.salaries, month).map((c) => ({ ...c, wages: fundWages(month, fullPayOf(payOf(c.salary))) }));
  const withinLimit = (c: (typeof covering)[number]) => c.wages > 0 && c.wages <= ratesOn(PF_RATES, c.last)!.wageCeilingPaise;
  const fullWages = Math.max(0, ...covering.map((c) => c.wages));
  const out: string[] = [];
  // Somebody brought in by the month's end has been put right; what is asked is whether they had to join on any day outside.
  const outside = (c: (typeof covering)[number]) => !c.salary.structure.components.some((x) => x.code === "PF_EMPLOYEE");
  if (draftFund.enabled && covering.slice(0, 1).some(outside) && covering.some((c) => outside(c) && withinLimit(c))) out.push("PF_MUST_JOIN");
  const lateEr = line(lines, "PF_EMPLOYER_ARREARS");
  if (line(lines, "ARREARS")?.pfTaken?.length) out.push("ARREARS_TAKEN");
  const arrearsUnsaid = s.arrearsPaise > 0 && (s.arrearsPfPaise === null || !s.arrearsFromMonth);
  // Somebody who has left the fund may still be paid arrears for a month they were in it.
  if (!ee && !lateEr) return arrearsUnsaid && draftFund.enabled && draftFund.salaries.some(inFund) ? [...out, "ARREARS_PF_UNSAID"] : out;
  const past58 = draftFund.birthKey !== null && pensionEndsOn(draftFund.birthKey) <= lastDayOf(month);
  // By the ceiling of the first day the pension is taken for: in September 2026 it was the old one to the 16th.
  const unsaidFor = (first: string, share: number | undefined) => Boolean(share) && fullWages > ceilingAtStartOf(first);
  const late = lateEr?.months?.map((m) => m.month) ?? [];
  const unsaid = [...(unsaidFor(month, er?.epsPaise) ? placeUnsaid(draftFund.salaries, month, month) : []), ...(late.length && unsaidFor(late[0]!, lateEr?.epsPaise) ? placeUnsaid(draftFund.salaries, late[0]!, late.at(-1)!) : [])];
  if (unsaid.length) out.push("PENSION_UNSAID");
  pensionUnsaidFrom.push(...[...new Set(unsaid.map((u) => u.effectiveFromKey))].sort());
  const latest = covering.find((c) => inFund(c.salary)) ?? covering[0];
  if (latest?.salary.pfPension === "OUT" && withinLimit(latest) && !past58) out.push("PENSION_WITHIN_LIMIT");
  if (arrearsUnsaid) out.push("ARREARS_PF_UNSAID");
  return out;
}

/** What the office should look at in a draft's other deductions. */
function deductionWarnings(s: SlipRow, lines: PayslipLine[], salary: SalaryRow | undefined, { month, draftFund: check }: SlipExtras): string[] {
  if (!check || !onPayRules(lines)) return [];
  const out: string[] = [];
  // Covered by the law, on any day of the month or from earlier in the period (computeSlip's own test), on a salary whose
  // structure has no State insurance line: nothing is taken for them, so the office is told.
  const { insurance } = check;
  const covering = coveringOf(check.salaries, month).filter((c, i) => i === 0 || !insurance.joinedOn || c.last >= insurance.joinedOn);
  const untaken = (c: SalaryRow | undefined) => Boolean(c) && !c!.structure.components.some((x) => x.code === "ESI_EMPLOYEE" || x.code === "ESI_EMPLOYER");
  const within = (c: SalaryRow) => ((pay) => pay.total > 0 && withinInsurance(month, pay))(fullPayOf(payOf(c)));
  if (insurance.enabled && s.grossPaise > 0 && untaken(covering[0]?.salary) && (insurance.earlier || covering.some((c) => within(c.salary)))) out.push("ESI_MUST_JOIN");
  // "Not due" said or taken back since the draft was drawn: the slip still has the tax, or still lacks it.
  const taken = (line(lines, "PT")?.paise ?? 0) > 0;
  const due = !salary?.ptNotDue && Boolean(salary?.structure.components.some((c) => c.code === "PT")) && professionalTax(s.grossPaise, check.ptState, check.gender ?? null, month) > 0;
  if (salary?.ptNotDue ? taken : !taken && due) out.push("PT_REDRAW");
  // Nobody guesses a gender: the men's table stands until the record says, and the office is told where that costs money.
  if (!salary?.ptNotDue && check.gender === null && (line(lines, "PT")?.paise ?? 0) > professionalTax(s.grossPaise, check.ptState, "F", month)) out.push("NO_GENDER");
  const limit = check.halfRule ? deductionLimit(month, lines, s.arrearsPaise, s.arrearsPfPaise) : null;
  if (limit !== null && line(lines, "OTHER_DEDUCTION") && s.deductionsPaise > limit) out.push("OVER_HALF");
  return out;
}

function slipView(s: SlipRow, salary: SalaryRow | undefined, extras: SlipExtras): PayslipView {
  const lines = readJsonArray<PayslipLine>(s.linesJson);
  const lop = s.lopOverrideHalfDays ?? s.lopHalfDays;
  const warnings: string[] = [];
  if (s.netPaise < 0) warnings.push("NEGATIVE_NET");
  if (s.paymentMode === "BANK" && !(salary?.bankAccountSealed && salary.bankIfsc)) warnings.push("NO_BANK");
  if (s.paymentMode === "UPI" && !salary?.upiSealed) warnings.push("NO_UPI");
  if (lines.some((l) => l.code === "PF_EMPLOYEE") && !salary?.pfUan) warnings.push("NO_UAN");
  if (lines.some((l) => l.code === "ESI_EMPLOYEE") && !salary?.esiNumber) warnings.push("NO_ESI_NUMBER");
  const pensionUnsaidFrom: string[] = [];
  warnings.push(...fundWarnings(s, lines, extras, pensionUnsaidFrom), ...deductionWarnings(s, lines, salary, extras));
  if (extras.offRoll) warnings.push("OFF_ROLL_KEPT");
  return {
    membershipId: s.membershipId,
    name: s.staffName,
    ...departmentParts(s.department),
    designation: s.designation,
    daysInMonth: s.daysInMonth,
    lopDays: lop / 2,
    paidDays: (2 * s.daysInMonth - lop) / 2,
    lines,
    grossPaise: s.grossPaise,
    deductionsPaise: s.deductionsPaise,
    employerPaise: s.employerPaise,
    netPaise: s.netPaise,
    arrearsPaise: s.arrearsPaise,
    arrearsPfPaise: s.arrearsPfPaise,
    arrearsFromMonth: s.arrearsFromMonth,
    arrearsToMonth: s.arrearsToMonth,
    tdsOverridePaise: s.tdsOverridePaise,
    lopOverrideDays: s.lopOverrideHalfDays === null ? null : s.lopOverrideHalfDays / 2,
    notes: s.notes,
    paymentMode: s.paymentMode as PaymentMode,
    bankLast4: s.bankLast4,
    upiMasked: s.paymentMode === "UPI" ? (salary?.upiMasked ?? null) : null,
    slipRef: extras.slipRef,
    payment: extras.payment,
    warnings,
    ...(pensionUnsaidFrom.length ? { pensionUnsaidFrom } : {}),
  };
}

/**
 * The live payment of each slip of a run, as the run page and the person's
 * own page show it (who recorded it, by name). Never the UPI id: a payment
 * row holds none.
 */
export async function livePayments(schoolId: string, runIds: string[]): Promise<Map<string, SalaryPaymentView>> {
  const out = new Map<string, SalaryPaymentView>();
  if (!runIds.length) return out;
  const rows = await db.salaryPayment.findMany({ where: { schoolId, runId: { in: runIds }, voidedAt: null }, select: { id: true, payslipId: true, mode: true, amountPaise: true, paidOnKey: true, reference: true, note: true, recordedByMembershipId: true, createdAt: true } });
  const who = new Map((await db.membership.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.recordedByMembershipId))] } }, select: { id: true, user: { select: { name: true, preferredName: true } } } })).map((m) => [m.id, nameOf(m.user)]));
  for (const r of rows) out.set(r.payslipId, { id: r.id, mode: r.mode as PaymentMode, amountPaise: r.amountPaise, paidOn: r.paidOnKey, reference: r.reference, note: r.note, recordedByName: who.get(r.recordedByMembershipId) ?? "", createdAt: r.createdAt.toISOString() });
  return out;
}

/** Each slip of a run with its reference and payment, for slipView. */
async function extrasFor(schoolId: string, runId: string, month: string): Promise<{ refs: Map<string, string>; payments: Map<string, SalaryPaymentView> }> {
  const [all, payments] = await Promise.all([db.payslip.findMany({ where: { runId }, select: { membershipId: true, staffName: true } }), livePayments(schoolId, [runId])]);
  return { refs: slipRefsOf(month, all), payments };
}

type StoredTotals = { grossPaise: bigint; deductionsPaise: bigint; employerPaise: bigint; netPaise: bigint };

/** The four totals of a run row as numbers (TA-114): stored 64-bit, and one no number holds exactly is refused, never rounded. */
function runTotals<R extends StoredTotals>(r: R): Omit<R, keyof StoredTotals> & Record<keyof StoredTotals, number> {
  const { grossPaise, deductionsPaise, employerPaise, netPaise, ...rest } = r;
  return { ...rest, grossPaise: safePaise(grossPaise), deductionsPaise: safePaise(deductionsPaise), employerPaise: safePaise(employerPaise), netPaise: safePaise(netPaise) };
}

export async function runRow(schoolId: string, month: string) {
  const row = await db.payrollRun.findUnique({ where: { schoolId_month: { schoolId, month } }, select: { id: true, month: true, status: true, createdAt: true, lockedAt: true, lockedByUserId: true, paidAt: true, sharedWithPrincipal: true, headcount: true, grossPaise: true, deductionsPaise: true, employerPaise: true, netPaise: true } });
  return row ? runTotals(row) : null;
}

export async function runView(ctx: ActiveContext, month: string): Promise<PayrollRunView> {
  const caller = await office(ctx, false);
  assertMonth(month);
  const run = await runRow(caller.schoolId, month);
  if (!run) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const mayReadSlips = keeps(caller.role) || run.sharedWithPrincipal;
  const monthStart = new Date(`${month}-01T00:00:00Z`);
  const [slips, exports, lockedBy, roll] = await Promise.all([
    // In the run's one order (QB-09), the order the slip references are numbered in.
    mayReadSlips ? db.payslip.findMany({ where: { runId: run.id }, select: SLIP_SELECT }).then(inSlipOrder) : Promise.resolve([] as SlipRow[]),
    db.payrollExport.findMany({ where: { runId: run.id }, orderBy: { createdAt: "desc" }, take: 50, select: { kind: true, fileName: true, rows: true, totalPaise: true, createdAt: true, createdByUserId: true } }),
    run.lockedByUserId ? db.user.findUnique({ where: { id: run.lockedByUserId }, select: { name: true, preferredName: true } }) : Promise.resolve(null),
    keeps(caller.role) ? rollFor(caller.schoolId, monthStart) : Promise.resolve([]),
  ]);
  const salaries = mayReadSlips ? await salariesFor(caller.schoolId, slips.map((s) => s.membershipId), month) : new Map<string, SalaryRow>();
  const refs = slipRefsOf(month, slips);
  const payments = mayReadSlips && isFrozen(run.status) ? await livePayments(caller.schoolId, [run.id]) : new Map<string, SalaryPaymentView>();
  const due = slips.filter((s) => s.netPaise > 0);
  const exporters = new Map((await db.user.findMany({ where: { id: { in: [...new Set(exports.map((e) => e.createdByUserId).filter((x): x is string => Boolean(x)))] } }, select: { id: true, name: true, preferredName: true } })).map((u) => [u.id, nameOf(u)]));
  const inRun = new Set(slips.map((s) => s.membershipId));
  const withSalary = keeps(caller.role) ? await salariesFor(caller.schoolId, roll.map((r) => r.id), month) : new Map<string, SalaryRow>();
  // TA-046: while the run is a DRAFT the office is told of a slip kept off the roll for its hand-typed figures, and
  // of the paused staff (no leaving day, a salary for the month) who are not on this run.
  const draftForOffice = keeps(caller.role) && run.status === "DRAFT";
  const paidOnRoll = new Set(roll.filter((r) => withSalary.has(r.id)).map((r) => r.id));
  const onRoll = new Set(roll.map((r) => r.id));
  const pausedRows = draftForOffice
    ? (await db.membership.findMany({ where: { schoolId: caller.schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, status: "SUSPENDED", leftAt: null }, select: { id: true, user: { select: { name: true, preferredName: true } } }, orderBy: [{ user: { name: "asc" } }] })).filter((r) => !onRoll.has(r.id) && !inRun.has(r.id))
    : [];
  const pausedPaid = await salariesFor(caller.schoolId, pausedRows.map((r) => r.id), month);
  const born = new Map(roll.map((r) => [r.id, birthKeyOf(r)]));
  const genders = new Map(roll.map((r) => [r.id, r.staffRecord?.gender ?? null]));
  const [settings, halfRule] = draftForOffice ? await Promise.all([settingsOf(caller.schoolId), halfRuleAt(caller.schoolId)]) : [null, true];
  const redraws = settings ? await redrawsOf(db, caller.schoolId, month, settings, halfRule, await zoneOf(caller.schoolId), slips) : new Map<string, string>();
  const revisions = settings ? await revisionsFor(caller.schoolId, slips.map((s) => s.membershipId), month) : new Map<string, SalaryRow[]>();
  const insured = settings?.esiEnabled ? await insuredOnSlips(caller.schoolId, slips.map((s) => s.membershipId), month) : new Set<string>();
  const joined = new Map(roll.map((r) => [r.id, rollFacts(r).joinedOn]));
  const insuranceOf = (id: string, joinedOn: string | null) => ({ enabled: Boolean(settings?.esiEnabled), earlier: insured.has(id) || withinLimitEarlier(revisions.get(id) ?? [], month, joinedOn), joinedOn });
  const views = slips.map((s) =>
    slipView(s, salaries.get(s.membershipId), { month, slipRef: refs.get(s.membershipId) ?? "", payment: payments.get(s.id) ?? null, offRoll: draftForOffice && !paidOnRoll.has(s.membershipId), draftFund: settings ? { enabled: settings.pfEnabled, birthKey: born.get(s.membershipId) ?? null, salaries: revisions.get(s.membershipId) ?? [], redraw: redraws.get(s.membershipId), gender: genders.get(s.membershipId), ptState: settings.ptState, halfRule, insurance: insuranceOf(s.membershipId, joined.get(s.membershipId) ?? null) } : isFrozen(run.status) ? undefined : null }),
  );
  return {
    month: run.month,
    status: run.status as PayrollRunView["status"],
    createdAt: run.createdAt.toISOString(),
    lockedAt: run.lockedAt?.toISOString() ?? null,
    lockedByName: lockedBy ? nameOf(lockedBy) : null,
    paidAt: run.paidAt?.toISOString() ?? null,
    payments: mayReadSlips ? { due: due.length, paid: due.filter((s) => payments.has(s.id)).length, paidPaise: [...payments.values()].reduce((a, p) => a + p.amountPaise, 0) } : null,
    sharedWithPrincipal: run.sharedWithPrincipal,
    totals: { headcount: run.headcount, grossPaise: run.grossPaise, deductionsPaise: run.deductionsPaise, employerPaise: run.employerPaise, netPaise: run.netPaise },
    slips: mayReadSlips ? views : null,
    exports: exports.map((e) => ({ kind: e.kind as PayrollExportKind, fileName: e.fileName, rows: e.rows, totalPaise: safePaise(e.totalPaise), createdAt: e.createdAt.toISOString(), byName: e.createdByUserId ? (exporters.get(e.createdByUserId) ?? "") : "" })),
    missingSalary: keeps(caller.role) && run.status === "DRAFT" ? roll.filter((r) => !withSalary.has(r.id) && !inRun.has(r.id)).map((r) => ({ membershipId: r.id, name: nameOf(r.user) })) : [],
    paused: pausedRows.filter((r) => pausedPaid.has(r.id)).map((r) => ({ membershipId: r.id, name: nameOf(r.user) })),
    noBirthdate: draftForOffice ? views.filter((v) => onRoll.has(v.membershipId) && !born.get(v.membershipId) && line(v.lines, "PF_EMPLOYER")?.epsPaise).map((v) => ({ membershipId: v.membershipId, name: v.name })) : [],
    canEdit: keeps(caller.role) && run.status === "DRAFT",
  };
}

/** One slip as the run page shows it, with its reference and live payment: what a payment door answers (owner-batch-item2b). */
export async function slipViewOf(schoolId: string, month: string, membershipId: string): Promise<PayslipView> {
  const row = await db.payslip.findFirst({ where: { membershipId, run: { schoolId, month } }, select: { ...SLIP_SELECT, runId: true } });
  if (!row) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const [salary, extras] = await Promise.all([salariesFor(schoolId, [membershipId], month).then((m) => m.get(membershipId)), extrasFor(schoolId, row.runId, month)]);
  return slipView(row, salary, { month, slipRef: extras.refs.get(membershipId) ?? "", payment: extras.payments.get(row.id) ?? null });
}

/**
 * The arrears as the office left them on a slip: with none, nothing about them is kept, and a part or months typed for
 * none are refused. Once their part that is wages is said, 0 included, somebody in the fund needs their months too, all
 * before this one: house rent alone can raise a month's PF wages by the half of the pay.
 */
function checkedArrears(carry: SlipCarry, month: string, before: SlipCarry, pfMember: boolean): SlipCarry {
  if (carry.arrearsPaise === 0 && ((carry.arrearsPfPaise && carry.arrearsPfPaise !== before.arrearsPfPaise) || (carry.arrearsFromMonth && carry.arrearsFromMonth !== before.arrearsFromMonth) || (carry.arrearsToMonth && carry.arrearsToMonth !== before.arrearsToMonth))) throw new RuleRefusal("payroll.refuseArrearsNone", 422, undefined, "arrearsPaise");
  if (carry.arrearsPaise === 0) return { ...carry, arrearsPfPaise: null, arrearsFromMonth: null, arrearsToMonth: null };
  if (carry.arrearsPfPaise !== null && carry.arrearsPfPaise > carry.arrearsPaise) throw new RuleRefusal("payroll.refuseArrearsPart", 422, undefined, "arrearsPfPaise");
  const { arrearsFromMonth: from, arrearsToMonth: to } = carry;
  const none = from === null && to === null;
  if (none ? Boolean(carry.arrearsPfPaise) || (pfMember && carry.arrearsPfPaise === 0) : !from || !to || !MONTH.test(from) || !MONTH.test(to) || from > to || to >= month || from < PF_RATES[0].effectiveFrom.slice(0, 7)) throw new RuleRefusal("payroll.refuseArrearsMonths", 422, undefined, "arrearsFromMonth");
  return carry;
}

/** The office's review of one slip in a DRAFT run: the figures are worked out again with what it set. */
export async function editSlip(ctx: ActiveContext, month: string, membershipId: string, edit: PayslipEdit): Promise<PayslipView> {
  const caller = await office(ctx, true);
  assertMonth(month);
  const settings = await settingsOf(caller.schoolId);
  const tz = await zoneOf(caller.schoolId);
  const member = await db.membership.findFirst({ where: { id: membershipId, schoolId: caller.schoolId }, select: { id: true, role: true, leftAt: true, userId: true, user: { select: { name: true, preferredName: true, birthdate: true } }, staffRecord: { select: { designation: true, gender: true, joinedOn: true, birthdate: true } }, facultyRecord: { select: { joinedOn: true } }, scheduledDeparture: { select: { leaveOnKey: true } } } });
  if (!member) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const own = await ownPay(caller, member.userId);
  const salaries = (await revisionsFor(caller.schoolId, [member.id], month)).get(member.id);
  if (!salaries) throw new RuleRefusal("payroll.refuseNoSalary", 409);
  if (edit.lopOverrideDays !== undefined && edit.lopOverrideDays !== null && edit.lopOverrideDays > daysInMonthOf(month)) throw new RuleRefusal("payroll.refuseLopDays", 422, undefined, "lopOverrideDays");
  const [insured, departments, halfRule, lop, instalments] = await Promise.all([insuredOnSlips(caller.schoolId, [member.id], month), departmentsOf(caller.schoolId, [member]), halfRuleAt(caller.schoolId), lossOfPay(caller.schoolId, month, [rollFacts(member)], tz), instalmentsFor(caller.schoolId, [member.id], month)]);
  const nets = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const run = await lockRunRow(tx, caller.schoolId, month);
    if (!run) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    if (isFrozen(run.status)) throw new RuleRefusal("payroll.refuseLocked", 409, { month });
    const slip = await tx.payslip.findUnique({ where: { runId_membershipId: { runId: run.id, membershipId } }, select: { ...CARRY_SELECT, grossPaise: true, netPaise: true } });
    if (!slip) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const carry = checkedArrears(
      {
        arrearsPaise: edit.arrearsPaise ?? slip.arrearsPaise,
        // Another sum with no word on its PF part: the part said of the old one is not this one's.
        arrearsPfPaise: edit.arrearsPfPaise !== undefined ? edit.arrearsPfPaise : edit.arrearsPaise === undefined || edit.arrearsPaise === slip.arrearsPaise ? slip.arrearsPfPaise : null,
        arrearsFromMonth: edit.arrearsFromMonth === undefined ? slip.arrearsFromMonth : edit.arrearsFromMonth,
        arrearsToMonth: edit.arrearsToMonth === undefined ? slip.arrearsToMonth : edit.arrearsToMonth,
        tdsOverridePaise: edit.tdsOverridePaise === undefined ? slip.tdsOverridePaise : edit.tdsOverridePaise,
        lopOverrideHalfDays: edit.lopOverrideDays === undefined ? slip.lopOverrideHalfDays : edit.lopOverrideDays === null ? null : Math.round(edit.lopOverrideDays * 2),
        notes: edit.notes ?? slip.notes,
      },
      month,
      slip,
      settings.pfEnabled && salaries.some(inFund),
    );
    const person: DraftPerson = { roll: rollFacts(member), tz, membershipId: member.id, name: member.user.name, department: departments.get(member.id)!, designation: member.staffRecord?.designation ?? null, gender: member.staffRecord?.gender ?? null, birthKey: birthKeyOf(member), salaries, insured: insured.has(member.id), lopHalfDays: lop.get(member.id)!.halfDays, days: lop.get(member.id)!.days };
    const f = await figuresFor(tx, caller.schoolId, person, month, settings, halfRule, carry, instalments.get(member.id) ?? []);
    await tx.payslip.update({
      where: { runId_membershipId: { runId: run.id, membershipId } },
      data: { ...carry, department: person.department, lopHalfDays: person.lopHalfDays, linesJson: JSON.stringify(f.lines), grossPaise: f.grossPaise, deductionsPaise: f.deductionsPaise, employerPaise: f.employerPaise, netPaise: f.netPaise },
    });
    await writeTotals(tx, run.id);
    // TA-407: the figures before and after, in the same transaction as the edit; never the note's words.
    await audit({
      schoolId: caller.schoolId,
      actorUserId: caller.user.id,
      action: "payroll.slip.edit",
      targetType: "Membership",
      targetId: membershipId,
      meta: { month, fields: Object.keys(edit), arrearsBeforePaise: slip.arrearsPaise, arrearsAfterPaise: carry.arrearsPaise, arrearsPfBeforePaise: slip.arrearsPfPaise, arrearsPfAfterPaise: carry.arrearsPfPaise, arrearsFrom: carry.arrearsFromMonth, arrearsTo: carry.arrearsToMonth, tdsOverrideBeforePaise: slip.tdsOverridePaise, tdsOverrideAfterPaise: carry.tdsOverridePaise, lopOverrideBeforeHalfDays: slip.lopOverrideHalfDays, lopOverrideAfterHalfDays: carry.lopOverrideHalfDays, grossBeforePaise: slip.grossPaise, grossAfterPaise: f.grossPaise, netBeforePaise: slip.netPaise, netAfterPaise: f.netPaise, ownPay: own },
    }, tx);
    return { before: slip.netPaise, after: f.netPaise };
  });
  if (own) await tellHead(caller, "payroll.notifyOwnPayTitle", "payroll.notifyOwnSlipBody", { name: nameOf(caller.user), month: `${month.slice(5)}/${month.slice(0, 4)}`, before: inr(nets.before), after: inr(nets.after) }, `/admin/payroll/runs/${month}`);
  const row = await db.payslip.findFirstOrThrow({ where: { membershipId, run: { schoolId: caller.schoolId, month } }, select: { ...SLIP_SELECT, runId: true } });
  const extras = await extrasFor(caller.schoolId, row.runId, month);
  const { joinedOn } = rollFacts(member);
  return slipView(row, salaries[0], { month, slipRef: extras.refs.get(membershipId) ?? "", payment: null, draftFund: { enabled: settings.pfEnabled, birthKey: birthKeyOf(member), salaries, gender: member.staffRecord?.gender ?? null, ptState: settings.ptState, halfRule, insurance: { enabled: settings.esiEnabled, earlier: insured.has(member.id) || withinLimitEarlier(salaries, month, joinedOn), joinedOn } } });
}

/**
 * TA-042: a slip's instalment of an advance was worked out when its run was drawn, from the runs frozen then; two
 * months drafted before either was locked each took the same instalment, and locking both took back more than was
 * lent. At the lock, under the advances' own row locks (so two locks of different months take turns), what each
 * advance is still owed is read again from the frozen runs, and a slip that takes more than that — or takes from an
 * advance no longer RECORDED — refuses the lock until the run is drawn afresh.
 */
async function refuseAdvanceOverTaken(tx: Tx, schoolId: string, slips: { membershipId: string; staffName: string; linesJson: string }[]): Promise<void> {
  const taking = new Map<string, { paise: number; name: string }>();
  for (const s of slips) for (const l of readJsonArray<PayslipLine>(s.linesJson)) {
    if (l.code !== "ADVANCE" || !l.advanceId) continue;
    const t = taking.get(l.advanceId) ?? { paise: 0, name: s.staffName };
    t.paise += l.paise;
    taking.set(l.advanceId, t);
  }
  if (!taking.size) return;
  const ids = [...taking.keys()].sort();
  await tx.$queryRaw`SELECT "id" FROM "StaffAdvance" WHERE "schoolId" = ${schoolId} AND "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`;
  const advances = await tx.staffAdvance.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, membershipId: true, amountPaise: true, status: true } });
  const recovered = await recoveredByAdvance(schoolId, [...new Set(advances.map((a) => a.membershipId))], tx);
  const byId = new Map(advances.map((a) => [a.id, a]));
  for (const [id, t] of taking) {
    const a = byId.get(id);
    const owed = a && a.status === "RECORDED" ? a.amountPaise - (recovered.get(id) ?? 0) : 0;
    if (t.paise > owed) throw new RuleRefusal("payroll.refuseAdvanceRedraw", 409, { name: t.name });
  }
}

/**
 * Locks the run. Refused while a slip's net is below nothing, while a slip is
 * still on older rules, the provident fund's or the pay's (a run drawn before
 * 22 December 2026 and not since), and while a slip is not what its person's
 * salary, birth date or earlier months now make it (redrawsOf); afterwards every write to the run or its
 * slips is refused, the lock's digest is stored, and each person is told
 * their slip is ready.
 */
export async function lockRun(ctx: ActiveContext, month: string): Promise<PayrollRunView> {
  const caller = await office(ctx, true);
  assertMonth(month);
  const [settings, halfRule, tz] = await Promise.all([settingsOf(caller.schoolId), halfRuleAt(caller.schoolId), zoneOf(caller.schoolId)]);
  const people = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const run = await lockRunRow(tx, caller.schoolId, month);
    if (!run) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    if (isFrozen(run.status)) throw new RuleRefusal("payroll.refuseLocked", 409, { month });
    const slips = await tx.payslip.findMany({ where: { runId: run.id }, select: { ...SLIP_SELECT, membership: { select: { userId: true } } } });
    if (!slips.length) throw new RuleRefusal("payroll.refuseEmptyRun", 409);
    const negative = slips.find((s) => s.netPaise < 0);
    if (negative) throw new RuleRefusal("payroll.refuseNegativeNet", 409, { name: negative.staffName });
    if (slips.some((s) => onOldFundRules(readJsonArray<PayslipLine>(s.linesJson)))) throw new RuleRefusal("payroll.refuseFundRedraw", 409);
    const older = slips.find((s) => !onPayRules(readJsonArray<PayslipLine>(s.linesJson)));
    if (older) throw new RuleRefusal("payroll.refuseRulesRedraw", 409, { name: older.staffName });
    await refuseAdvanceOverTaken(tx, caller.schoolId, slips);
    // Two months locked at once take turns on their people, so that the second reads what the first took under an
    // earlier month's ceiling (the fault TA-042 mended for advances).
    await tx.$queryRaw`SELECT "id" FROM "Membership" WHERE "schoolId" = ${caller.schoolId} AND "id" IN (${Prisma.join(slips.map((s) => s.membershipId))}) ORDER BY "id" FOR NO KEY UPDATE`;
    const redraws = await redrawsOf(tx, caller.schoolId, month, settings, halfRule, tz, slips);
    const stale = slips.find((s) => redraws.has(s.membershipId));
    if (stale) throw new RuleRefusal(redraws.get(stale.membershipId) === "PAY_REDRAW" ? "payroll.refusePayRedraw" : "payroll.refuseArrearsRedraw", 409, { name: stale.staffName });
    await writeTotals(tx, run.id);
    await tx.payrollRun.update({ where: { id: run.id }, data: { status: "LOCKED", lockedAt: new Date(), lockedByUserId: caller.user.id, lockDigest: slipDigest(slips) } });
    return slips.map((s) => s.membership.userId);
  }, { timeout: 30_000 });
  await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "payroll.run.lock", targetType: "PayrollRun", targetId: month, meta: { month, slips: people.length } });
  const [y, m] = month.split("-");
  for (const userId of people) {
    await notify({ userId, schoolId: caller.schoolId, kind: "SYSTEM", titleKey: "payroll.notifySlipTitle", bodyKey: "payroll.notifySlipBody", bodyVars: { month: `${m}/${y}` }, url: "/account/payslips" }).catch(() => {});
  }
  // TA-407: the head is told of every lock with the run's totals, shared or not (the slips stay the office's to share).
  const totals = await runRow(caller.schoolId, month);
  if (totals) await tellHead(caller, "payroll.notifyLockTitle", "payroll.notifyLockBody", { month: `${m}/${y}`, name: nameOf(caller.user), headcount: totals.headcount, gross: inr(totals.grossPaise), deductions: inr(totals.deductionsPaise), net: inr(totals.netPaise), employer: inr(totals.employerPaise) }, `/admin/payroll/runs/${month}`);
  return runView(ctx, month);
}

/** Whether the head reads this run's slips. The admin's to decide; the run's figures are not touched, so a locked run may be shared. */
export async function shareRun(ctx: ActiveContext, month: string, shared: boolean): Promise<PayrollRunView> {
  const caller = await office(ctx, true);
  assertMonth(month);
  const run = await runRow(caller.schoolId, month);
  if (!run) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (run.sharedWithPrincipal !== shared) {
    await db.payrollRun.update({ where: { id: run.id }, data: { sharedWithPrincipal: shared } });
    await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: shared ? "payroll.run.share" : "payroll.run.unshare", targetType: "PayrollRun", targetId: month, meta: { month } });
  }
  return runView(ctx, month);
}

/* ---------------------------------------------------------------- exports */

const rupees = (paise: number) => Math.round(paise / 100);
const line = (lines: PayslipLine[], code: PayslipLine["code"]) => lines.find((l) => l.code === code);

/** A provident fund line, or one month of an arrears line: what a return's columns are read from. */
type FundPart = Pick<PayslipLine, "paise" | "basePaise" | "epsBasePaise" | "epsPaise" | "edliBasePaise">;

/**
 * One member's money columns on the ECR, in whole rupees.
 *
 * ⚠ THE DIFFERENCE IS TAKEN AFTER ROUNDING (QA-08, QA campaign of 24 October 2026). EPS on a ₹15,000 wage is
 * ₹1,249.50 and the employer's difference ₹550.50; each was rounded on its own, to ₹1,250 and ₹551, so the two
 * employer columns added to ₹1,801 on a ₹1,800 share and the return remitted ₹1 a member more than its total.
 * EPFO checks that the difference equals the employer's share less EPS: EPS is rounded first and the difference
 * is what is left of the rounded share, so the columns always add up.
 *
 * Since 22 December 2026 the slip holds whole rupees already and names the insurance wages, which are not the pension's:
 * somebody past 58, or never in the pension scheme, has the one and not the other. A slip drawn before that names none,
 * and its return keeps the wages it was filed with, so that an old run cuts the same bytes.
 */
export function ecrShares(ee: FundPart, er: FundPart | undefined): { epfWage: number; epsWage: number; edliWage: number; ee: number; eps: number; diff: number } {
  const epfWagePaise = ee.basePaise ?? 0;
  const erRupees = rupees(er?.paise ?? 0);
  const eps = rupees(er?.epsPaise ?? 0);
  const epsWage = rupees(er?.epsBasePaise ?? (ee.edliBasePaise === undefined ? Math.min(epfWagePaise, PF_RATES[0].wageCeilingPaise) : 0));
  return { epfWage: rupees(epfWagePaise), epsWage, edliWage: ee.edliBasePaise === undefined ? epsWage : rupees(ee.edliBasePaise), ee: rupees(ee.paise), eps, diff: erRupees - eps };
}

/**
 * One file from a LOCKED run, cut afresh from the frozen slips every time
 * (the same bytes; the row keeps its SHA-256). The bank advice and the TDS
 * summary open the sealed numbers INTO THE FILE and nowhere else, and are
 * audited as such; every cut is audited. Formats, as published and NOT YET
 * CHECKED against a live portal or a bank (the report says so):
 *   PF_ECR — EPFO's ECR 2.0 text: one member a line, eleven fields joined by
 *     "#~#" (UAN, name, gross, EPF/EPS/EDLI wages, EE share, EPS share, ER
 *     difference, NCP days, refunds), whole rupees, no header.
 *   PF_ARREARS — EPFO's separate return for arrears: eight fields (UAN, name,
 *     the EPF/EPS/EDLI wages the arrears add, EE share, ER difference, EPS
 *     share), and ⚠ here the employer's difference comes BEFORE the pension,
 *     the other way round from the monthly file ("File format of the ARREAR
 *     ECR File", Introduction to ECR version II, page 3). Whether its screen
 *     takes the payment whole or one earlier month at a time is published
 *     nowhere, so `arrearsOf` cuts one month alone.
 *   ESI — the ESIC monthly contribution sheet's six columns.
 *   BANK_ADVICE — one credit a line: name, account, IFSC, amount, narration, and the slip's reference (QB-07).
 *   PT, TDS_SUMMARY — the accountant's sheets.
 */
export async function payrollExport(ctx: ActiveContext, month: string, kind: PayrollExportKind, only: { arrearsOf?: string } = {}): Promise<PayrollExportFile> {
  const caller = await office(ctx, true);
  assertMonth(month);
  const arrearsOf = kind === "PF_ARREARS" ? only.arrearsOf : undefined;
  if (arrearsOf !== undefined) assertMonth(arrearsOf, "arrearsOf");
  const run = await runRow(caller.schoolId, month);
  if (!run) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (!isFrozen(run.status)) throw new RuleRefusal("payroll.refuseNotLocked", 409, { month });
  const [slips, settings, school] = await Promise.all([
    db.payslip.findMany({ where: { runId: run.id }, select: SLIP_SELECT }).then(inSlipOrder),
    settingsOf(caller.schoolId),
    db.school.findUniqueOrThrow({ where: { id: caller.schoolId }, select: { code: true } }),
  ]);
  const salaries = await salariesFor(caller.schoolId, slips.map((s) => s.membershipId), month);
  const linesOf = (s: SlipRow) => readJsonArray<PayslipLine>(s.linesJson);
  // TA-428: one member a line — the separator and any control character (a line break) in the name become a space.
  const memberName = (s: SlipRow) => s.staffName.toUpperCase().replace(/#~#|[\u0000-\u001f\u007f]/g, " ");
  let content = "";
  let mime = "text/csv";
  let rows = 0;
  let totalPaise = 0;
  let ext = "csv";
  if (kind === "PF_ECR") {
    const out: string[] = [];
    for (const s of slips) {
      const ls = linesOf(s);
      const ee = line(ls, "PF_EMPLOYEE");
      const er = line(ls, "PF_EMPLOYER");
      const uan = salaries.get(s.membershipId)?.pfUan;
      if (!ee || !uan) continue;
      const c = ecrShares(ee, er);
      // Whole days only, and never the whole month beside wages: the portal takes the two together for an error. The days
      // before somebody joined and after they left are among them, as EPFO's own sample of 2012 has it for a joiner; it
      // has not ruled on it since.
      const ncp = Math.min(Math.round((s.lopOverrideHalfDays ?? s.lopHalfDays) / 2), c.epfWage ? s.daysInMonth - 1 : s.daysInMonth);
      out.push([uan, memberName(s), rupees(s.grossPaise), c.epfWage, c.epsWage, c.edliWage, c.ee, c.eps, c.diff, ncp, 0].join("#~#"));
      // What the lines remit, in the rupees they print.
      totalPaise += (c.ee + c.eps + c.diff) * 100;
    }
    content = out.length ? out.join("\n") + "\n" : "";
    rows = out.length;
    mime = "text/plain";
    ext = "txt";
  } else if (kind === "PF_ARREARS") {
    const out: string[] = [];
    for (const s of slips) {
      const ls = linesOf(s);
      const partOf = (code: "PF_EMPLOYEE_ARREARS" | "PF_EMPLOYER_ARREARS"): FundPart | undefined => {
        const whole = line(ls, code);
        return arrearsOf ? whole?.months?.find((m) => m.month === arrearsOf) : whole;
      };
      const ee = partOf("PF_EMPLOYEE_ARREARS");
      const uan = salaries.get(s.membershipId)?.pfUan;
      if (!ee || !uan) continue;
      const c = ecrShares(ee, partOf("PF_EMPLOYER_ARREARS"));
      out.push([uan, memberName(s), c.epfWage, c.epsWage, c.edliWage, c.ee, c.diff, c.eps].join("#~#"));
      totalPaise += (c.ee + c.eps + c.diff) * 100;
    }
    content = out.length ? out.join("\n") + "\n" : "";
    rows = out.length;
    mime = "text/plain";
    ext = "txt";
  } else if (kind === "ESI") {
    const out = [] as Record<string, unknown>[];
    for (const s of slips) {
      const ls = linesOf(s);
      const ee = line(ls, "ESI_EMPLOYEE");
      const er = line(ls, "ESI_EMPLOYER");
      const ip = salaries.get(s.membershipId)?.esiNumber;
      if (!ee || !ip) continue;
      out.push(rowOf(FILE_HEADINGS.ESI, [ip, s.staffName, Math.floor((2 * s.daysInMonth - (s.lopOverrideHalfDays ?? s.lopHalfDays)) / 2), rupees(ee.basePaise ?? s.grossPaise), 0, ""]));
      totalPaise += ee.paise + (er?.paise ?? 0);
    }
    content = toCsv(out, [...FILE_HEADINGS.ESI]);
    rows = out.length;
  } else if (kind === "BANK_ADVICE") {
    // The slip's reference on each credit (qb-B, QB-07): the UTR sheet the bank's return is sent back as matches by it alone.
    const refs = slipRefsOf(month, slips);
    const out = [] as Record<string, unknown>[];
    for (const s of slips) {
      const sal = salaries.get(s.membershipId);
      if (s.paymentMode !== "BANK" || s.netPaise <= 0 || !sal?.bankAccountSealed || !sal.bankIfsc) continue;
      const account = open(sal.bankAccountSealed, bankBound(caller.schoolId, s.membershipId));
      out.push(rowOf(FILE_HEADINGS.BANK_ADVICE, [out.length + 1, s.staffName, account, sal.bankIfsc, (s.netPaise / 100).toFixed(2), salaryNarration(month), refs.get(s.membershipId) ?? ""]));
      totalPaise += s.netPaise;
    }
    content = toCsv(out, [...FILE_HEADINGS.BANK_ADVICE]);
    rows = out.length;
  } else if (kind === "PT") {
    const out = [] as Record<string, unknown>[];
    for (const s of slips) {
      const pt = line(linesOf(s), "PT");
      out.push(rowOf(FILE_HEADINGS.PT, [s.staffName, (s.grossPaise / 100).toFixed(2), ((pt?.paise ?? 0) / 100).toFixed(2), settings.ptState]));
      totalPaise += pt?.paise ?? 0;
    }
    content = toCsv(out, [...FILE_HEADINGS.PT]);
    rows = out.length;
  } else if (kind === "UPI_ADVICE") {
    // owner-batch-item2b: one credit a line for the school's UPI app or its bank's UPI bulk upload — the sealed id opened into the file alone.
    const refs = slipRefsOf(month, slips);
    const out = [] as Record<string, unknown>[];
    for (const s of slips) {
      const sal = salaries.get(s.membershipId);
      if (s.paymentMode !== "UPI" || s.netPaise <= 0 || !sal?.upiSealed) continue;
      out.push(rowOf(FILE_HEADINGS.UPI_ADVICE, [s.staffName, open(sal.upiSealed, upiBound(caller.schoolId, s.membershipId)), (s.netPaise / 100).toFixed(2), refs.get(s.membershipId) ?? ""]));
      totalPaise += s.netPaise;
    }
    content = toCsv(out, [...FILE_HEADINGS.UPI_ADVICE]);
    rows = out.length;
  } else {
    const out = [] as Record<string, unknown>[];
    for (const s of slips) {
      const tds = line(linesOf(s), "TDS");
      if (!tds) continue;
      const sal = salaries.get(s.membershipId);
      const pan = openPan({ kind: "STAFF", schoolId: caller.schoolId, membershipId: s.membershipId }, "SALARY", sal?.panSealed) ?? "";
      out.push(rowOf(FILE_HEADINGS.TDS_SUMMARY, [s.staffName, pan, (s.grossPaise / 100).toFixed(2), (tds.paise / 100).toFixed(2)]));
      totalPaise += tds.paise;
    }
    content = toCsv(out, [...FILE_HEADINGS.TDS_SUMMARY]);
    rows = out.length;
  }
  // The fund's portal takes a name of letters and digits alone (the notice on its upload page).
  const plain = (text: string) => text.replace(/[^A-Za-z0-9]/g, "");
  const filename =
    kind === "PF_ECR" || kind === "PF_ARREARS"
      ? `${plain(school.code)}${plain(PAYROLL_EXPORT_SLUG[kind]).toUpperCase()}${arrearsOf ? `${plain(arrearsOf)}PAID` : ""}${plain(month)}.${ext}`
      : `${school.code}-${PAYROLL_EXPORT_SLUG[kind]}-${month}.${ext}`;
  const sha256 = createHash("sha256").update(content).digest("hex");
  await db.payrollExport.create({ data: { schoolId: caller.schoolId, runId: run.id, kind, fileName: filename, sha256, rows, totalPaise: safePaise(totalPaise), createdByUserId: caller.user.id } });
  await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: kind === "BANK_ADVICE" || kind === "TDS_SUMMARY" || kind === "UPI_ADVICE" ? "payroll.export.sealed" : "payroll.export", targetType: "PayrollRun", targetId: month, meta: { month, kind, ...(arrearsOf ? { arrearsOf } : {}), rows, totalPaise, sha256: sha256.slice(0, 12) } });
  return { kind, filename, mime, content, rows, totalPaise };
}

/* ---------------------------------------------------------- the payslip PDF */

export type PayslipDocument = {
  locale: Locale;
  schoolName: string;
  employerName: string;
  pfEstablishmentCode: string;
  esiEmployerCode: string;
  month: string;
  slip: PayslipView;
  pfUan: string | null;
  esiNumber: string | null;
  panLast4: string | null;
  lockedAt: string | null;
};

/**
 * One locked slip, for its PDF: the admin may read anyone's, the head
 * anyone's in a run shared with them, a member of staff their own. Printed
 * in the language of the person it belongs to, whoever downloads it.
 */
export async function payslipDocument(ctx: ActiveContext, month: string, membershipId: string | "self"): Promise<PayslipDocument> {
  assertMonth(month);
  let schoolId: string;
  let who: string;
  if (membershipId === "self") {
    const caller = await staffMember(ctx);
    schoolId = caller.schoolId;
    who = caller.membershipId;
  } else {
    const caller = await office(ctx, false);
    schoolId = caller.schoolId;
    who = membershipId;
  }
  const run = await runRow(schoolId, month);
  if (!run) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  // The staff member reads a slip once it is locked; the office reads a draft too.
  if (membershipId === "self" && !isFrozen(run.status)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (membershipId !== "self" && ctx.role === "PRINCIPAL" && !run.sharedWithPrincipal) throw new AccessError("payroll.refuseNotShared");
  const slip = await db.payslip.findUnique({ where: { runId_membershipId: { runId: run.id, membershipId: who } }, select: { ...SLIP_SELECT, membership: { select: { user: { select: { prefs: true } } } } } });
  if (!slip) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const [salary, settings, school, extras] = await Promise.all([salariesFor(schoolId, [who], month).then((m) => m.get(who)), settingsOf(schoolId), db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true } }), extrasFor(schoolId, run.id, month)]);
  const prefs = readJson<{ locale?: string }>(slip.membership.user.prefs, {});
  return {
    locale: normaliseLocale(prefs.locale),
    schoolName: school.name,
    employerName: settings.employerName || school.name,
    pfEstablishmentCode: settings.pfEstablishmentCode,
    esiEmployerCode: settings.esiEmployerCode,
    month,
    slip: slipView(slip, salary, { month, slipRef: extras.refs.get(who) ?? "", payment: extras.payments.get(slip.id) ?? null, draftFund: isFrozen(run.status) ? undefined : null }),
    pfUan: salary?.pfUan ?? null,
    esiNumber: salary?.esiNumber ?? null,
    panLast4: salary?.panLast4 ?? null,
    lockedAt: run.lockedAt?.toISOString() ?? null,
  };
}

/* ------------------------------------------------------------- statements */

/** A person's financial year from the LOCKED runs: each month, and each component's year total. */
async function statement(schoolId: string, membershipId: string, year: string | undefined): Promise<PayrollStatement> {
  const member = await db.membership.findFirst({ where: { id: membershipId, schoolId }, select: { id: true, user: { select: { name: true, preferredName: true } } } });
  if (!member) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const slips = await db.payslip.findMany({ where: { schoolId, membershipId, run: { status: { in: FROZEN } } }, select: { linesJson: true, grossPaise: true, deductionsPaise: true, employerPaise: true, netPaise: true, run: { select: { month: true } } } });
  const fy = year && /^\d{4}-\d{2}$/.test(year) ? year : slips.length ? financialYearOf(slips.map((s) => s.run.month).sort().at(-1)!) : financialYearOf(todayKey(await zoneOf(schoolId)).slice(0, 7));
  const months = new Set(monthsOfFinancialYear(fy));
  const inYear = slips.filter((s) => months.has(s.run.month)).sort((a, b) => a.run.month.localeCompare(b.run.month));
  const byCode = new Map<string, { code: string; kind: PayslipLine["kind"]; label: string; paise: number }>();
  for (const s of inYear) for (const l of readJsonArray<PayslipLine>(s.linesJson)) {
    const key = `${l.code}|${l.label}`;
    const row = byCode.get(key) ?? { code: l.code, kind: l.kind, label: l.label, paise: 0 };
    row.paise += l.paise;
    byCode.set(key, row);
  }
  const sum = (k: "grossPaise" | "deductionsPaise" | "employerPaise" | "netPaise") => inYear.reduce((a, s) => a + s[k], 0);
  return {
    membershipId,
    name: nameOf(member.user),
    year: fy,
    months: inYear.map((s) => ({ month: s.run.month, grossPaise: s.grossPaise, deductionsPaise: s.deductionsPaise, employerPaise: s.employerPaise, netPaise: s.netPaise })),
    components: [...byCode.values()],
    grossPaise: sum("grossPaise"),
    deductionsPaise: sum("deductionsPaise"),
    employerPaise: sum("employerPaise"),
    netPaise: sum("netPaise"),
  };
}

export async function statementFor(ctx: ActiveContext, membershipId: string, year?: string): Promise<PayrollStatement> {
  const caller = await office(ctx, true);
  return statement(caller.schoolId, membershipId, year);
}

export async function myStatement(ctx: ActiveContext, year?: string): Promise<PayrollStatement> {
  const caller = await staffMember(ctx);
  return statement(caller.schoolId, caller.membershipId, year);
}

/* ---------------------------------------------------------------- summary */

export async function payrollSummary(ctx: ActiveContext): Promise<PayrollSummary> {
  const caller = await office(ctx, false);
  const [settings, roll, structures, runs, waiting] = await Promise.all([
    settingsOf(caller.schoolId),
    rollFor(caller.schoolId),
    db.salaryStructure.count({ where: { schoolId: caller.schoolId, archivedAt: null } }),
    db.payrollRun.findMany({ where: { schoolId: caller.schoolId }, orderBy: { month: "desc" }, take: 24, select: { id: true, month: true, status: true, lockedAt: true, headcount: true, grossPaise: true, deductionsPaise: true, employerPaise: true, netPaise: true } }).then((rows) => rows.map(runTotals)),
    db.staffAdvance.count({ where: { schoolId: caller.schoolId, status: "REQUESTED" } }),
  ]);
  const salaries = await salariesFor(caller.schoolId, roll.map((r) => r.id), "9999-12");
  const locked = runs.filter((r) => isFrozen(r.status));
  const latest = locked[0] ?? null;
  const byDept = latest ? await db.payslip.groupBy({ by: ["department"], where: { runId: latest.id }, _sum: { grossPaise: true, employerPaise: true }, _count: { _all: true } }) : [];
  return {
    settings,
    staffCount: roll.length,
    withSalary: salaries.size,
    structures,
    runs: runs.map((r) => ({ month: r.month, status: r.status as PayrollRunStatus, lockedAt: r.lockedAt?.toISOString() ?? null, headcount: r.headcount, grossPaise: r.grossPaise, deductionsPaise: r.deductionsPaise, employerPaise: r.employerPaise, netPaise: r.netPaise })),
    costByMonth: locked.slice(0, 12).reverse().map((r) => ({ month: r.month, grossPaise: r.grossPaise, employerPaise: r.employerPaise, netPaise: r.netPaise, headcount: r.headcount })),
    costByDepartment: byDept.map((d) => ({ ...departmentParts(d.department), grossPaise: d._sum.grossPaise ?? 0, employerPaise: d._sum.employerPaise ?? 0, headcount: d._count._all })).sort((a, b) => b.grossPaise - a.grossPaise),
    latestLockedMonth: latest?.month ?? null,
    advancesWaiting: keeps(caller.role) ? waiting : 0,
    canEdit: keeps(caller.role),
  };
}

/* --------------------------------------------------------------- advances */

async function advanceViews(schoolId: string, rows: { id: string; membershipId: string; amountPaise: number; reason: string; status: string; monthlyRecoveryPaise: number | null; decisionNote: string | null; createdAt: Date; decidedAt: Date | null; membership: { user: { name: string; preferredName: string | null } } }[]): Promise<StaffAdvanceView[]> {
  const recovered = await recoveredByAdvance(schoolId, [...new Set(rows.map((r) => r.membershipId))]);
  return rows.map((r) => {
    const back = r.status === "RECORDED" ? (recovered.get(r.id) ?? 0) : 0;
    return {
      id: r.id,
      membershipId: r.membershipId,
      name: nameOf(r.membership.user),
      amountPaise: r.amountPaise,
      reason: r.reason,
      status: r.status as AdvanceStatus,
      monthlyRecoveryPaise: r.monthlyRecoveryPaise,
      recoveredPaise: back,
      outstandingPaise: r.status === "RECORDED" ? Math.max(0, r.amountPaise - back) : 0,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
    };
  });
}
const ADVANCE_SELECT = { id: true, membershipId: true, amountPaise: true, reason: true, status: true, monthlyRecoveryPaise: true, decisionNote: true, createdAt: true, decidedAt: true, membership: { select: { user: { select: { name: true, preferredName: true } } } } } as const;

export async function listAdvances(ctx: ActiveContext): Promise<{ advances: StaffAdvanceView[]; canEdit: boolean }> {
  const caller = await office(ctx, true);
  const rows = await db.staffAdvance.findMany({ where: { schoolId: caller.schoolId }, orderBy: [{ createdAt: "desc" }], take: 300, select: ADVANCE_SELECT });
  const views = await advanceViews(caller.schoolId, rows);
  return { advances: [...views.filter((v) => v.status === "REQUESTED"), ...views.filter((v) => v.status !== "REQUESTED")], canEdit: true };
}

/** The office records an advance it has handed over (outside the app), with what each month takes back. */
export async function recordAdvance(ctx: ActiveContext, input: { membershipId: string; amountPaise: number; monthlyRecoveryPaise: number; reason: string }): Promise<StaffAdvanceView> {
  const caller = await office(ctx, true);
  const member = await db.membership.findFirst({ where: { id: input.membershipId, schoolId: caller.schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, status: "ACTIVE" }, select: { id: true, userId: true } });
  if (!member) throw new RuleRefusal("payroll.refuseNotStaff", 422, undefined, "membershipId");
  const own = await ownPay(caller, member.userId);
  if (input.monthlyRecoveryPaise > input.amountPaise) throw new RuleRefusal("payroll.refuseInstalment", 422, undefined, "monthlyRecoveryPaise");
  // TA-043: a second press of the same form (the same person, amount, instalment and reason, by the same hand within
  // two minutes) answers the first row rather than recording the advance twice; the person's row lock makes two
  // presses landing together take turns.
  const made = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "Membership" WHERE "id" = ${member.id} AND "schoolId" = ${caller.schoolId} FOR UPDATE`;
    const same = await tx.staffAdvance.findFirst({ where: { schoolId: caller.schoolId, membershipId: member.id, status: "RECORDED", amountPaise: input.amountPaise, monthlyRecoveryPaise: input.monthlyRecoveryPaise, reason: input.reason, decidedByUserId: caller.user.id, createdAt: { gte: new Date(Date.now() - REPEAT_PRESS_MS) } }, orderBy: { createdAt: "desc" }, select: ADVANCE_SELECT });
    if (same) return { row: same, repeat: true };
    const row = await tx.staffAdvance.create({ data: { schoolId: caller.schoolId, membershipId: member.id, amountPaise: input.amountPaise, reason: input.reason, status: "RECORDED", monthlyRecoveryPaise: input.monthlyRecoveryPaise, decidedByUserId: caller.user.id, decidedAt: new Date() }, select: ADVANCE_SELECT });
    // In the same transaction as the advance (TA-407).
    await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "payroll.advance.record", targetType: "StaffAdvance", targetId: row.id, meta: { amountPaise: input.amountPaise, monthlyRecoveryPaise: input.monthlyRecoveryPaise, ownPay: own } }, tx);
    return { row, repeat: false };
  });
  const row = made.row;
  if (own && !made.repeat) await tellHead(caller, "payroll.notifyOwnPayTitle", "payroll.notifyOwnAdvanceBody", { name: nameOf(caller.user), amount: inr(input.amountPaise), instalment: inr(input.monthlyRecoveryPaise) }, "/admin/payroll");
  return (await advanceViews(caller.schoolId, [row]))[0]!;
}
/** How long the same advance typed again is taken for a second press of one form (TA-043). */
const REPEAT_PRESS_MS = 2 * 60_000;

/**
 * TA-043: the office cancels a recorded advance it entered by mistake (the wrong person, a slip of the keys): it
 * becomes CANCELLED and no later run takes an instalment of it; a DRAFT slip that already carries one refuses its lock
 * until the run is drawn afresh (refuseAdvanceOverTaken). Only while nothing of it has been taken back on a locked
 * slip: an advance partly recovered is a debt with a history, and closing it at what came back is the owner's call.
 * Under the advance's row lock, so a lock taking its instalment at this moment goes first or sees it cancelled.
 */
export async function cancelAdvance(ctx: ActiveContext, input: { advanceId: string; note: string }): Promise<StaffAdvanceView> {
  const caller = await office(ctx, true);
  // TA-407: cancelling an advance wipes the debt, so it is a write to the payee's advance as recording it is. Whose
  // advance it is never changes, so it is read before the row lock (ownPay reads outside any transaction).
  const payee = await db.staffAdvance.findFirst({ where: { id: input.advanceId, schoolId: caller.schoolId }, select: { membership: { select: { userId: true } } } });
  const own = payee ? await ownPay(caller, payee.membership.userId) : false;
  const cancelled = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const [adv] = await tx.$queryRaw<{ id: string; membershipId: string; status: string; amountPaise: number }[]>`SELECT "id", "membershipId", "status", "amountPaise" FROM "StaffAdvance" WHERE "id" = ${input.advanceId} AND "schoolId" = ${caller.schoolId} FOR UPDATE`;
    if (!adv) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    if (adv.status !== "RECORDED") throw new RuleRefusal("payroll.refuseAdvanceNotRecorded", 409);
    const back = (await recoveredByAdvance(caller.schoolId, [adv.membershipId], tx)).get(adv.id) ?? 0;
    if (back > 0) throw new RuleRefusal("payroll.refuseAdvanceRecovered", 409);
    await tx.staffAdvance.update({ where: { id: adv.id }, data: { status: "CANCELLED", decisionNote: input.note } });
    await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "payroll.advance.cancel", targetType: "StaffAdvance", targetId: adv.id, meta: { amountPaise: adv.amountPaise, ownPay: own } }, tx);
    return { own, amountPaise: adv.amountPaise };
  });
  if (cancelled.own) await tellHead(caller, "payroll.notifyOwnPayTitle", "payroll.notifyOwnAdvanceCancelBody", { name: nameOf(caller.user), amount: inr(cancelled.amountPaise) }, "/admin/payroll");
  const row = await db.staffAdvance.findUniqueOrThrow({ where: { id: input.advanceId }, select: ADVANCE_SELECT });
  return (await advanceViews(caller.schoolId, [row]))[0]!;
}

/** The office answers an ask: recorded (the amount it gave and the instalment) or declined. */
export async function decideAdvance(ctx: ActiveContext, input: { advanceId: string; decision: "RECORD" | "DECLINE"; amountPaise?: number; monthlyRecoveryPaise?: number; note: string }): Promise<StaffAdvanceView> {
  const caller = await office(ctx, true);
  const adv = await db.staffAdvance.findFirst({ where: { id: input.advanceId, schoolId: caller.schoolId }, select: { id: true, status: true, amountPaise: true, membership: { select: { userId: true } } } });
  if (!adv) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (adv.status !== "REQUESTED") throw new RuleRefusal("payroll.refuseAnswered", 409);
  // TA-407: recording one's own ask is saving one's own advance; declining it saves nothing and stays open to the asker.
  const own = input.decision === "RECORD" ? await ownPay(caller, adv.membership.userId) : false;
  const amount = input.amountPaise ?? adv.amountPaise;
  if (input.decision === "RECORD") {
    if (!input.monthlyRecoveryPaise || input.monthlyRecoveryPaise <= 0) throw new RuleRefusal("payroll.refuseNoInstalment", 422, undefined, "monthlyRecoveryPaise");
    if (input.monthlyRecoveryPaise > amount) throw new RuleRefusal("payroll.refuseInstalment", 422, undefined, "monthlyRecoveryPaise");
  }
  // The decision and its audit row (the amount asked and the amount recorded, TA-407) in one transaction.
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const done = await tx.staffAdvance.updateMany({
      where: { id: adv.id, status: "REQUESTED" },
      data: input.decision === "RECORD" ? { status: "RECORDED", amountPaise: amount, monthlyRecoveryPaise: input.monthlyRecoveryPaise, decidedByUserId: caller.user.id, decidedAt: new Date(), decisionNote: input.note || null } : { status: "DECLINED", decidedByUserId: caller.user.id, decidedAt: new Date(), decisionNote: input.note || null },
    });
    if (done.count === 0) throw new RuleRefusal("payroll.refuseAnswered", 409);
    await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: input.decision === "RECORD" ? "payroll.advance.record" : "payroll.advance.decline", targetType: "StaffAdvance", targetId: adv.id, meta: { amountPaise: amount, askedPaise: adv.amountPaise, ...(input.decision === "RECORD" ? { monthlyRecoveryPaise: input.monthlyRecoveryPaise ?? null } : {}), ownPay: own } }, tx);
  });
  if (own) await tellHead(caller, "payroll.notifyOwnPayTitle", "payroll.notifyOwnAdvanceBody", { name: nameOf(caller.user), amount: inr(amount), instalment: inr(input.monthlyRecoveryPaise ?? 0) }, "/admin/payroll");
  await notify({ userId: adv.membership.userId, schoolId: caller.schoolId, kind: "SYSTEM", titleKey: input.decision === "RECORD" ? "payroll.notifyAdvanceRecordedTitle" : "payroll.notifyAdvanceDeclinedTitle", bodyKey: "payroll.notifyAdvanceBody", url: "/account/payslips" }).catch(() => {});
  const row = await db.staffAdvance.findUniqueOrThrow({ where: { id: adv.id }, select: ADVANCE_SELECT });
  return (await advanceViews(caller.schoolId, [row]))[0]!;
}

/** A member of staff asks for an advance. One waiting ask at a time. */
export async function askAdvance(ctx: ActiveContext, input: { amountPaise: number; reason: string }): Promise<StaffAdvanceView> {
  const caller = await staffMember(ctx);
  // owner-batch-item2a: a support worker reads their own slips and nothing else; the office records an advance for them.
  if (caller.role === "SUPPORT") throw new AccessError("access.wrongRoleForThisAction");
  const waiting = await db.staffAdvance.count({ where: { membershipId: caller.membershipId, status: "REQUESTED" } });
  if (waiting > 0) throw new RuleRefusal("payroll.refuseAdvanceWaiting", 409);
  const row = await db.staffAdvance.create({ data: { schoolId: caller.schoolId, membershipId: caller.membershipId, amountPaise: input.amountPaise, reason: input.reason }, select: ADVANCE_SELECT });
  await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "payroll.advance.ask", targetType: "StaffAdvance", targetId: row.id, meta: { amountPaise: input.amountPaise } });
  const admins = await db.membership.findMany({ where: { schoolId: caller.schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null }, select: { userId: true } });
  for (const a of admins) {
    if (a.userId === caller.user.id) continue;
    await notify({ userId: a.userId, schoolId: caller.schoolId, kind: "SYSTEM", titleKey: "payroll.notifyAdvanceAskTitle", bodyKey: "payroll.notifyAdvanceAskBody", bodyVars: { name: nameOf(row.membership.user) }, url: "/admin/payroll/advances" }).catch(() => {});
  }
  return (await advanceViews(caller.schoolId, [row]))[0]!;
}

/* ------------------------------------------------------- the staff's own */

/** My locked slips, the structure I am paid on (not anyone else's), my advances and the years I have statements for. */
export async function myPayslips(ctx: ActiveContext): Promise<MyPayslips> {
  const caller = await staffMember(ctx);
  const tz = await zoneOf(caller.schoolId);
  const thisMonth = dateKeyInZone(new Date(), tz).slice(0, 7);
  const [salary, slips, advances, me] = await Promise.all([
    salariesFor(caller.schoolId, [caller.membershipId], thisMonth).then((m) => m.get(caller.membershipId)),
    db.payslip.findMany({ where: { schoolId: caller.schoolId, membershipId: caller.membershipId, run: { status: { in: FROZEN } } }, select: { id: true, runId: true, grossPaise: true, deductionsPaise: true, netPaise: true, run: { select: { month: true, lockedAt: true } } } }),
    db.staffAdvance.findMany({ where: { membershipId: caller.membershipId }, orderBy: { createdAt: "desc" }, take: 20, select: ADVANCE_SELECT }),
    db.membership.findUniqueOrThrow({ where: { id: caller.membershipId }, select: { user: { select: { name: true, preferredName: true } } } }),
  ]);
  const sorted = slips.sort((a, b) => b.run.month.localeCompare(a.run.month));
  // How each of my slips was paid, as the school recorded it (owner-batch-item2b): the date, the mode and the reference.
  const paid = await livePayments(caller.schoolId, [...new Set(sorted.map((s) => s.runId))]);
  const basic = salary ? (overridesOf(salary).BASIC ?? salary.basicPaise) : 0;
  return {
    name: nameOf(me.user),
    structure: salary
      ? {
          name: salary.structure.name,
          effectiveFrom: salary.effectiveFromKey,
          basicPaise: basic,
          monthlyGrossPaise: monthlyGross(salary.basicPaise, componentsOf(salary), overridesOf(salary)),
          components: componentsOf(salary).map((c) => {
            const ov = overridesOf(salary)[c.code];
            const kind = COMPONENT_KIND[c.code];
            const monthly = c.code === "BASIC" ? basic : isStatutory(c.code) || c.code === "ADVANCE" ? 0 : (ov ?? (c.formula === "PERCENT_OF_BASIC" ? Math.round((basic * c.value) / 10_000) : c.formula === "FIXED" ? c.value : 0));
            return { code: c.code, kind, label: c.label, monthlyPaise: monthly };
          }),
        }
      : null,
    slips: sorted.map((s) => {
      const p = paid.get(s.id);
      return { month: s.run.month, grossPaise: s.grossPaise, deductionsPaise: s.deductionsPaise, netPaise: s.netPaise, lockedAt: (s.run.lockedAt ?? new Date(0)).toISOString(), payment: p ? { mode: p.mode, amountPaise: p.amountPaise, paidOn: p.paidOn, reference: p.reference } : null };
    }),
    advances: await advanceViews(caller.schoolId, advances),
    years: [...new Set(sorted.map((s) => financialYearOf(s.run.month)))],
  };
}

/** For data:audit and the suite: what the stored figures of a slip add up to. */
export { totalsOf };
