import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * HR and payroll (module PAYROLL, the owner's decision of 3 October 2026):
 * salary structures, each member of staff's salary, the monthly run drafted
 * from the staff register and approved leave, payslips, and the files the
 * school takes to EPFO, ESIC and its bank. NOTHING HERE MOVES MONEY
 * (decision 0003): the bank advice is a file the school uploads to its own
 * bank, the ECR a file it uploads to the EPFO portal.
 */
const cuid = z.string().regex(/^c[a-z0-9]{20,}$/, "id");
const iso = z.string().datetime();
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");
const monthKey = z.string().regex(/^\d{4}-\d{2}$/, "month");
const count = z.number().int().min(0);
const paise = z.number().int().min(0).max(2_000_000_000);

/* ------------------------------------------------------------------ codes */

export const SALARY_COMPONENT_CODES = [
  "BASIC",
  "HRA",
  "DA",
  "CONVEYANCE",
  "SPECIAL",
  "OTHER_EARNING",
  "PF_EMPLOYEE",
  "PF_EMPLOYER",
  "ESI_EMPLOYEE",
  "ESI_EMPLOYER",
  "PT",
  "TDS",
  "ADVANCE",
  "OTHER_DEDUCTION",
] as const;
export const salaryComponentCodeSchema = z.enum(SALARY_COMPONENT_CODES);
export type SalaryComponentCode = z.infer<typeof salaryComponentCodeSchema>;

export const SALARY_COMPONENT_KINDS = ["EARNING", "DEDUCTION", "EMPLOYER_CONTRIBUTION"] as const;
export type SalaryComponentKind = (typeof SALARY_COMPONENT_KINDS)[number];

/** What each code is, fixed: a structure cannot call PF an earning. */
export const COMPONENT_KIND: Record<SalaryComponentCode, SalaryComponentKind> = {
  BASIC: "EARNING",
  HRA: "EARNING",
  DA: "EARNING",
  CONVEYANCE: "EARNING",
  SPECIAL: "EARNING",
  OTHER_EARNING: "EARNING",
  PF_EMPLOYEE: "DEDUCTION",
  ESI_EMPLOYEE: "DEDUCTION",
  PT: "DEDUCTION",
  TDS: "DEDUCTION",
  ADVANCE: "DEDUCTION",
  OTHER_DEDUCTION: "DEDUCTION",
  PF_EMPLOYER: "EMPLOYER_CONTRIBUTION",
  ESI_EMPLOYER: "EMPLOYER_CONTRIBUTION",
};

/** Worked out by the statutory rules below, never by a value typed into a structure. */
export const STATUTORY_CODES: readonly SalaryComponentCode[] = ["PF_EMPLOYEE", "PF_EMPLOYER", "ESI_EMPLOYEE", "ESI_EMPLOYER", "PT"];

/**
 * How a non-statutory component is worked out. BASIC is the salary's own
 * figure; ADVANCE is the recorded advances' instalment; TDS is a fixed
 * figure the accountant gives (the platform does not compute income tax);
 * PERCENT_OF_GROSS is for a deduction only — an earning that is a share of
 * the gross it is part of has no answer.
 */
export const SALARY_FORMULAS = ["FIXED", "PERCENT_OF_BASIC", "PERCENT_OF_GROSS"] as const;
export const salaryFormulaSchema = z.enum(SALARY_FORMULAS);
export type SalaryFormula = z.infer<typeof salaryFormulaSchema>;

/** UPI joined on 27 October 2026 (owner-batch-item2b): to the member of staff's own UPI id (VPA), sealed like the bank account. */
export const PAYMENT_MODES = ["BANK", "CASH", "CHEQUE", "UPI"] as const;
export const paymentModeSchema = z.enum(PAYMENT_MODES);
export type PaymentMode = z.infer<typeof paymentModeSchema>;

/**
 * DRAFT while the office reviews, LOCKED once frozen, PAID once every slip with
 * money due carries a recorded payment (owner-batch-item2b, 27 October 2026).
 * PAID is LOCKED and more: nothing in the slips changes; voiding a payment
 * takes the run back to LOCKED. Neither move is typed: it follows the payments.
 */
export const PAYROLL_RUN_STATUSES = ["DRAFT", "LOCKED", "PAID"] as const;
/** The states whose slips are frozen: every reader of "the locked runs" means these. */
export const PAYROLL_FROZEN_STATUSES = ["LOCKED", "PAID"] as const;
export type PayrollRunStatus = (typeof PAYROLL_RUN_STATUSES)[number];

export const PAYROLL_EXPORT_KINDS = ["PF_ECR", "PF_ARREARS", "ESI", "BANK_ADVICE", "PT", "TDS_SUMMARY", "UPI_ADVICE"] as const;
export const payrollExportKindSchema = z.enum(PAYROLL_EXPORT_KINDS);
export type PayrollExportKind = z.infer<typeof payrollExportKindSchema>;
/** The URL segment of each file, as the routes name them. */
export const PAYROLL_EXPORT_SLUG: Record<PayrollExportKind, string> = { PF_ECR: "pf-ecr", PF_ARREARS: "pf-arrears", ESI: "esi", BANK_ADVICE: "bank-advice", PT: "pt", TDS_SUMMARY: "tds", UPI_ADVICE: "upi-advice" };

export const ADVANCE_STATUSES = ["REQUESTED", "RECORDED", "DECLINED", "CANCELLED"] as const;
export type AdvanceStatus = (typeof ADVANCE_STATUSES)[number];

/** The states whose professional-tax slabs are coded below; NONE switches PT off. */
export const PT_STATES = ["MH", "NONE"] as const;
export const ptStateSchema = z.enum(PT_STATES);
export type PtState = z.infer<typeof ptStateSchema>;

/* ------------------------------------------------- the statutory table */

/**
 * THE STATUTORY RATES, with the day each took effect. A change is a new row
 * here with its date, never an edit of an old one: a locked run keeps the
 * figures it was locked with whatever this table says later. ESI and PT take
 * the row in force on the first day of the run's month; PF takes each day's
 * own row, because its ceiling rose inside a month (below).
 *
 * PF as read on 22 December 2026, ESI and PT as read on 3 October 2026, from
 * the published schemes — THE SCHOOL'S ACCOUNTANT CONFIRMS THEM before the
 * first run is filed:
 *   PF  — the EPF Scheme 2026 (G.S.R. 525(E), 29 June 2026, para 18; before
 *         it the EPF Scheme 1952, para 29): 12 % of the wages from the member
 *         and 12 % from the employer, each to the nearest rupee, fifty paise
 *         up. Of the employer's, 8.33 % of the wages goes to the pension
 *         scheme (EPS 2026, para 4) for its members only. Wages count up to
 *         the ceiling: ₹15,000 a month from 1 September 2014, and ₹25,000
 *         from 17 SEPTEMBER 2026 (S.O. 5109(E)), so September 2026 has two
 *         parts in one return, sixteen days under the old ceiling and
 *         fourteen under the new (EPFO's questions and answers, 7 to 9).
 *         Contributions above the ceiling are optional
 *         (PayrollSettings.pfOnFullBasic). Administrative charges and EDLI
 *         are the employer's, outside the payslip, and not computed here.
 *   ESI — 0.75 % from the employee and 3.25 % from the employer (from
 *         1 July 2019) for an employee whose wages are within ₹21,000 a
 *         month (from 1 January 2017), each rounded UP to the next rupee as
 *         ESIC does. Wages are the Code's (WAGES_BY_THE_CODE_FROM), and
 *         somebody whose pay passes the limit after a contribution period
 *         has begun (April–September, October–March) is covered to its end,
 *         both shares on the higher pay (section 2(26), proviso).
 *   PT  — Maharashtra (the Maharashtra State Tax on Professions, Trades,
 *         Callings and Employments Act 1975, Schedule I entry 1, as amended
 *         from 1 July 2023): men — up to ₹7,500 nil, ₹7,501–₹10,000 ₹175,
 *         above ₹10,000 ₹200 a month and ₹300 in February; women — up to
 *         ₹25,000 nil, above ₹25,000 ₹200 and ₹300 in February. Anyone the
 *         staff record does not name as a woman is charged on the men's slab,
 *         and nobody whose salary says that the tax is not due.
 */
export const PF_RATES = [
  { effectiveFrom: "2014-09-01", employeeBp: 1200, employerBp: 1200, epsBp: 833, wageCeilingPaise: 1_500_000 },
  { effectiveFrom: "2026-09-17", employeeBp: 1200, employerBp: 1200, epsBp: 833, wageCeilingPaise: 2_500_000 },
] as const;
/** The limit for a person with a disability (notified on 20 November 2026 with the ₹21,000). Told to the office and never applied: the platform asks nobody about a disability. */
export const ESI_DISABILITY_LIMIT_PAISE = 2_500_000;
export const ESI_RATES = [{ effectiveFrom: "2019-07-01", employeeBp: 75, employerBp: 325, wageLimitPaise: 2_100_000 }] as const;
export type PtSlab = { upToPaise: number | null; monthlyPaise: number; februaryPaise: number };
export const PT_SLABS: { state: Exclude<PtState, "NONE">; effectiveFrom: string; men: PtSlab[]; women: PtSlab[] }[] = [
  {
    state: "MH",
    effectiveFrom: "2023-07-01",
    men: [
      { upToPaise: 750_000, monthlyPaise: 0, februaryPaise: 0 },
      { upToPaise: 1_000_000, monthlyPaise: 17_500, februaryPaise: 17_500 },
      { upToPaise: null, monthlyPaise: 20_000, februaryPaise: 30_000 },
    ],
    women: [
      { upToPaise: 2_500_000, monthlyPaise: 0, februaryPaise: 0 },
      { upToPaise: null, monthlyPaise: 20_000, februaryPaise: 30_000 },
    ],
  },
];

/**
 * WHAT COUNTS AS WAGES for the provident fund and State insurance: the Code on Social Security 2020, s. 2(88). Every payment counts but
 * the ones the section names, of which a structure here can hold two, house rent and conveyance; a special or another
 * earning counts unless the office says on the structure that it is one of them. What is left out beyond half of the
 * whole pay is added back, so the wages are never less than half of the pay.
 */
export const WAGES_LEFT_OUT = ["HRA", "CONVEYANCE"] as const satisfies readonly SalaryComponentCode[];
/** The earnings the office may say are not wages; basic and dearness allowance always are. */
export const WAGES_OFFICE_SAYS = ["SPECIAL", "OTHER_EARNING"] as const satisfies readonly SalaryComponentCode[];
/**
 * The first month the half is counted for: the first whole month under the fund's own scheme of 2026 (G.S.R. 525(E) of
 * 29 June 2026), from which the Ministry and EPFO both read wages by the Code. For the months between 21 November 2025,
 * when the Code came into force, and then they differ, and those months keep the wages they had. Whether the employer's
 * own share is part of the pay that is halved is not settled either: the Ministry said so once, in March 2026, but the
 * example it works out (pay of ₹60,000 with ₹20,000 of basic and dearness allowance makes wages of ₹30,000) leaves it
 * out, and so does this.
 */
export const HALF_OF_PAY_FROM = "2026-07";
/**
 * The day the same definition began for State insurance (the Labour Ministry's answers of 16 March 2026, question 12) and
 * for the limit on a month's deductions, half of its wages (Code on Wages 2019, s. 18(3)): the day the Codes came into
 * force. As with the rates, a month takes what is in force on its first day, so December 2025 is the first.
 */
export const WAGES_BY_THE_CODE_FROM = "2025-11-21";

/**
 * A person's place in the pension scheme (EPS), as the office says it on the salary: IN it, or OUT, when the
 * employer's whole share goes to the member's own fund. Not said, the person is taken to be in it. A member leaves it
 * on the day they turn 58; DEFERRED is a member who has put their pension off and goes on contributing, as they may to
 * 60 at the latest (the scheme of 2026, paragraph 12(9)), and whom the college has marked so on the fund's portal.
 */
export const PF_PENSION_PLACES = ["IN", "OUT", "DEFERRED"] as const;
export const pfPensionSchema = z.enum(PF_PENSION_PLACES);
export type PfPension = z.infer<typeof pfPensionSchema>;

/** The row of a dated table in force on `on` (YYYY-MM-DD): the latest that began on or before it. */
export function ratesOn<T extends { effectiveFrom: string }>(table: readonly T[], on: string): T | null {
  let best: T | null = null;
  for (const row of table) if (row.effectiveFrom <= on && (!best || row.effectiveFrom > best.effectiveFrom)) best = row;
  return best;
}

/* -------------------------------------------------------------- settings */

export const payrollSettingsSchema = z.object({
  pfEnabled: z.boolean(),
  /** Contribute on the whole basic + DA rather than stopping at the wage ceiling. */
  pfOnFullBasic: z.boolean(),
  esiEnabled: z.boolean(),
  ptState: ptStateSchema,
  /** The establishment's codes as the portals know it; printed on the payslip and the files. */
  employerName: z.string().max(160),
  pfEstablishmentCode: z.string().max(40),
  esiEmployerCode: z.string().max(40),
});
export type PayrollSettings = z.infer<typeof payrollSettingsSchema>;
export const payrollSettingsSaveSchema = payrollSettingsSchema;

/* ------------------------------------------------------------- structures */

export const salaryComponentSchema = z.object({
  code: salaryComponentCodeSchema,
  /** What the payslip calls an OTHER_* line; blank uses the code's own words. */
  label: z.string().max(60),
  kind: z.enum(SALARY_COMPONENT_KINDS),
  formula: salaryFormulaSchema,
  /** Paise for FIXED, basis points (1/100 of a per cent) for a percentage; ignored for BASIC, ADVANCE and the statutory codes. */
  value: z.number().int().min(0).max(2_000_000_000),
  statutory: z.boolean(),
  /** The office's word that a special or another earning is not wages for the provident fund and State insurance (WAGES_OFFICE_SAYS); false on every other line. */
  notWages: z.boolean(),
});
export type SalaryComponentView = z.infer<typeof salaryComponentSchema>;

export const salaryStructureSchema = z.object({
  id: z.string(),
  name: z.string(),
  components: z.array(salaryComponentSchema),
  staffCount: count,
  archived: z.boolean(),
});
export type SalaryStructureView = z.infer<typeof salaryStructureSchema>;
export const salaryStructuresSchema = z.object({ structures: z.array(salaryStructureSchema), canEdit: z.boolean() });

/** POST /api/v1/admin/payroll/structures — a structure whole: with an id it is rewritten, without one it is made. BASIC must be among its components; each code once. */
export const salaryStructureSaveSchema = z.object({
  id: cuid.optional(),
  name: z.string().trim().min(1).max(80),
  components: z
    .array(z.object({ code: salaryComponentCodeSchema, label: z.string().trim().max(60).default(""), formula: salaryFormulaSchema.default("FIXED"), value: z.number().int().min(0).max(2_000_000_000).default(0), /** Left out on a rewrite, the structure keeps what it had for the code. */ notWages: z.boolean().optional() }))
    .min(1)
    .max(SALARY_COMPONENT_CODES.length),
  archived: z.boolean().optional(),
});
export type SalaryStructureSave = z.infer<typeof salaryStructureSaveSchema>;

/* --------------------------------------------------------------- salaries */

export const staffSalarySchema = z.object({
  membershipId: z.string(),
  name: z.string(),
  role: z.string(),
  designation: z.string().nullable(),
  /** An earlier salary of theirs that carries provident fund does not say their place in the pension scheme. */
  pensionUnsaidEarlier: z.boolean().optional(),
  salary: z
    .object({
      structureId: z.string(),
      structureName: z.string(),
      effectiveFrom: dateKey,
      basicPaise: paise,
      /** Per-component figures that replace the structure's for this person, by code. */
      overrides: z.record(z.string(), z.number().int().min(0)),
      pfUan: z.string().nullable(),
      esiNumber: z.string().nullable(),
      /** The sealed numbers are never answered: the last four only. */
      panLast4: z.string().nullable(),
      bankLast4: z.string().nullable(),
      bankIfsc: z.string().nullable(),
      bankName: z.string().nullable(),
      /** The UPI id masked ("ra•••@okaxis"); the sealed id itself is never answered. */
      upiMasked: z.string().nullable(),
      paymentMode: paymentModeSchema,
      /** In the pension scheme or out of it, as the office has said; null when it has not. */
      pfPension: pfPensionSchema.nullable(),
      /** The office has said that professional tax is not due from this person; no reason is asked or kept. */
      ptNotDue: z.boolean().nullable().optional(),
      /** A full month's gross with no day lost, for the list. */
      monthlyGrossPaise: count,
    })
    .nullable(),
});
export type StaffSalaryView = z.infer<typeof staffSalarySchema>;
export const staffSalariesSchema = z.object({ staff: z.array(staffSalarySchema), structures: z.array(z.object({ id: z.string(), name: z.string() })), sealingAvailable: z.boolean(), canEdit: z.boolean() });

/** POST /api/v1/admin/payroll/salaries — one person's salary from a date. A blank PAN or bank account keeps the sealed one. */
export const staffSalarySaveSchema = z.object({
  membershipId: cuid,
  structureId: cuid,
  effectiveFrom: dateKey,
  basicPaise: paise.refine((n) => n > 0, "basic"),
  overrides: z.record(salaryComponentCodeSchema, z.number().int().min(0).max(2_000_000_000)).default({}),
  pfUan: z.string().trim().regex(/^(\d{12})?$/, "uan").default(""),
  esiNumber: z.string().trim().regex(/^(\d{10}|\d{17})?$/, "esi").default(""),
  pan: z.string().trim().toUpperCase().regex(/^([A-Z]{5}[0-9]{4}[A-Z])?$/, "pan").default(""),
  bankAccount: z.string().trim().regex(/^(\d{6,20})?$/, "account").default(""),
  bankIfsc: z.string().trim().toUpperCase().regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, "ifsc").default(""),
  bankName: z.string().trim().max(80).default(""),
  /** The member of staff's own UPI id, `local@handle`; sealed on arrival, a blank keeps the sealed one. */
  upiId: z.string().trim().toLowerCase().regex(/^([a-z0-9][a-z0-9._-]{1,63}@[a-z][a-z0-9]{1,31})?$/, "vpa").default(""),
  paymentMode: paymentModeSchema.default("BANK"),
  /** In the pension scheme or out of it; null, the office does not know; left out, as the salary before had it. */
  pfPension: pfPensionSchema.nullable().optional(),
  /** The same answer goes on this person's earlier salaries that carry provident fund and have none; one given before is never written over. */
  pfPensionEarlier: z.boolean().optional(),
  /** Professional tax is not due; left out, as the salary before had it. */
  ptNotDue: z.boolean().nullable().optional(),
});
export type StaffSalarySave = z.infer<typeof staffSalarySaveSchema>;

/* ------------------------------------------------------------ runs, slips */

export const payslipLineSchema = z.object({
  /** A structure's code, or one the month alone brings: arrears, and the provident fund taken on them. */
  code: salaryComponentCodeSchema.or(z.enum(["ARREARS", "PF_EMPLOYEE_ARREARS", "PF_EMPLOYER_ARREARS"])),
  kind: z.enum(SALARY_COMPONENT_KINDS),
  label: z.string(),
  /** What this month pays or takes, after the days lost. */
  paise: count,
  /** The full month's figure before the days lost (equal to `paise` for a deduction). */
  fullPaise: count,
  /** For an ADVANCE line: the advance it recovers. */
  advanceId: z.string().optional(),
  /** For a PF or ESI line: the wages it was worked out on (EPF wages; ESI wages). */
  basePaise: count.optional(),
  /** For the employer's PF line: the pension (EPS) wages and share; the rest of the employer's 12 % is the EPF difference. */
  epsBasePaise: count.optional(),
  epsPaise: count.optional(),
  /** For the employee's PF line: the wages the insurance (EDLI) is on. Not there on a slip drawn before 22 December 2026, whose return gave the pension wages in its place. */
  edliBasePaise: count.optional(),
  /** For an earning the office has said is not wages for the provident fund and State insurance. */
  notWages: z.literal(true).optional(),
  /** For an earning whose monthly figure changed inside the month: each stretch of days, its figure for a full month, and what it comes to. The parts add up to `paise`. */
  parts: z.array(z.object({ from: dateKey, to: dateKey, fullPaise: count, paise: count })).optional(),
  /** For an ESI line of somebody whose pay has passed the limit: the last month of the contribution period they stay covered for. */
  coveredTo: monthKey.optional(),
  /** For an ADVANCE line cut so that the month's deductions stay within half of the wages: the part of the instalment left for later months. */
  laterPaise: count.optional(),
  /** On the basic pay: the day of the rules the slip was worked out by. Not there on a slip drawn before 22 December 2026. */
  rules: dateKey.optional(),
  /**
   * For a PF line on arrears: the months they belong to, and what was worked out for each, a month already at its ceiling left out.
   * For the ARREARS line: what of them is each month's (`basePaise`: its PF wages), where the months are not owed alike.
   */
  fromMonth: monthKey.optional(),
  toMonth: monthKey.optional(),
  months: z.array(z.object({ month: monthKey, paise: count, basePaise: count, epsBasePaise: count.optional(), epsPaise: count.optional(), edliBasePaise: count.optional() })).optional(),
  /**
   * For the ARREARS line: what no payslip here could say of an earlier month, and was taken for the provident fund.
   * `basePaise`: the month has no payslip here, and these PF wages were taken as paid for it before the arrears.
   * `onWhole`: nothing says whether the month was contributed on the whole wages, and today's setting was used.
   */
  pfTaken: z.array(z.object({ month: monthKey, basePaise: count.optional(), onWhole: z.boolean().optional() })).optional(),
});
export type PayslipLine = z.infer<typeof payslipLineSchema>;

/* --------------------------------------- salary payments (owner-batch-item2b) */

/**
 * THE SCHOOL'S RECORD OF HOW ONE SLIP WAS PAID (27 October 2026). The platform
 * pays nobody (decisions 0003 and 0004): the school pays from its own bank, its
 * own UPI app, a cheque or cash, and records it here afterwards — one live
 * payment per slip, for the slip's whole net (a partial is refused); a mistake
 * is voided with a reason and recorded again. `reference` is the UTR for a bank
 * transfer or UPI, the cheque's number, and null for cash.
 */
export const salaryPaymentSchema = z.object({
  id: z.string(),
  mode: paymentModeSchema,
  amountPaise: count,
  paidOn: dateKey,
  reference: z.string().nullable(),
  note: z.string(),
  recordedByName: z.string(),
  createdAt: iso,
});
export type SalaryPaymentView = z.infer<typeof salaryPaymentSchema>;

/** A UTR as banks and UPI apps print it: 12 to 22 letters and digits. */
export const UTR_PATTERN = /^[A-Z0-9]{12,22}$/;
/** A cheque's number: the six digits printed on its MICR line. */
export const CHEQUE_NUMBER_PATTERN = /^\d{6}$/;

/** POST /api/v1/admin/payroll/runs/{month}/payments/{membershipId} — the school records how it paid one slip of a LOCKED run. */
export const salaryPaymentRecordSchema = z.object({
  /** The slip's whole net, in paise: anything else is refused (no partial payments). */
  amountPaise: paise.refine((n) => n > 0, "amount"),
  mode: paymentModeSchema,
  paidOn: realDateKey,
  /** The UTR (BANK, UPI) or the cheque's number (CHEQUE); ignored for CASH. */
  reference: z.string().trim().toUpperCase().max(22).default(""),
  note: z.string().trim().max(300).default(""),
});
export type SalaryPaymentRecord = z.infer<typeof salaryPaymentRecordSchema>;
/** POST /api/v1/admin/payroll/runs/{month}/payments/{membershipId}/void — a recorded payment set aside, with why; the slip is unpaid again. */
export const salaryPaymentVoidSchema = z.object({ reason: z.string().trim().min(1).max(300) });

/** Why one line of a UTR sheet was refused. */
export const UTR_SHEET_REFUSALS = ["UNKNOWN_REF", "DUPLICATE_LINE", "NOTHING_DUE", "AMOUNT", "DATE", "REFERENCE", "MODE", "PAID_OTHERWISE", "UTR_TAKEN"] as const;
export type UtrSheetRefusal = (typeof UTR_SHEET_REFUSALS)[number];
/** POST /api/v1/admin/payroll/runs/{month}/payments/sheet — the bank's or the UPI app's sheet of UTRs: slip_ref, utr, date (YYYY-MM-DD or DD-MM-YYYY), and an optional amount. */
export const utrSheetSchema = z.object({ csv: z.string().min(1).max(200_000) });
export const utrSheetAnswerSchema = z.object({
  /** True when every line was recorded or already stood; false when any line was refused, and then NOTHING was recorded. */
  accepted: z.boolean(),
  recorded: count,
  already: count,
  refused: count,
  /**
   * Each line's outcome. A line that would have been recorded on a sheet refused whole is WOULD_RECORD, never
   * RECORDED: nothing of a refused sheet is written (qb-B, QB-08 of the QA pass of 31 October 2026).
   */
  lines: z.array(z.object({ line: count, slipRef: z.string(), outcome: z.enum(["RECORDED", "WOULD_RECORD", "ALREADY", "REFUSED"]), reason: z.enum(UTR_SHEET_REFUSALS).nullable() })),
  status: z.enum(PAYROLL_RUN_STATUSES),
});
export type UtrSheetAnswer = z.infer<typeof utrSheetAnswerSchema>;

export const payslipSchema = z.object({
  membershipId: z.string(),
  name: z.string(),
  /** The role the person is paid in. */
  department: z.string(),
  /** The college department a teacher belonged to when the slip was drawn. Not there for anybody else, nor on a slip drawn before 22 December 2026. */
  departmentName: z.string().optional(),
  designation: z.string().nullable(),
  daysInMonth: count,
  /** Loss-of-pay days, in halves (a half day is 0.5). */
  lopDays: z.number().min(0),
  paidDays: z.number().min(0),
  lines: z.array(payslipLineSchema),
  grossPaise: count,
  deductionsPaise: count,
  employerPaise: count,
  netPaise: z.number().int(),
  arrearsPaise: count,
  /** How much of the arrears is basic pay, dearness allowance or another payment that counts as wages; null when the office has not said. */
  arrearsPfPaise: count.nullable(),
  /** The months the arrears belong to, both among them. */
  arrearsFromMonth: monthKey.nullable(),
  arrearsToMonth: monthKey.nullable(),
  tdsOverridePaise: count.nullable(),
  lopOverrideDays: z.number().min(0).nullable(),
  notes: z.string(),
  paymentMode: paymentModeSchema,
  bankLast4: z.string().nullable(),
  /** The UPI id masked, for a slip paid by UPI; never the id itself. */
  upiMasked: z.string().nullable(),
  /** The slip's reference on the advices and the UTR sheet: "SAL-202608-003", by the run's order of names. */
  slipRef: z.string(),
  /** How the school paid it, once recorded; null while unpaid (and always in a DRAFT run). */
  payment: salaryPaymentSchema.nullable(),
  /**
   * Codes of what the office should look at before locking: NEGATIVE_NET, NO_BANK, NO_UPI, NO_UAN, NO_ESI_NUMBER, and
   * OFF_ROLL_KEPT (TA-046: not on the month's roll, kept by a redraw because it carries figures typed by hand). Of the
   * provident fund: PF_MUST_JOIN (pay within the limit, no fund on the salary), PENSION_UNSAID (pay above it, and the
   * office has not said whether the pension scheme covers the person), PENSION_WITHIN_LIMIT (said to be out of the
   * pension scheme on pay within the limit), ARREARS_PF_UNSAID (arrears with no word on how much of them is wages, or for which months),
   * ARREARS_TAKEN (arrears for a month whose payslip is not here or does not say enough: the ARREARS line says what was taken),
   * PAY_REDRAW (the salary, or another fact the pay is worked out from, has changed since the draft was drawn; the lock is refused),
   * ARREARS_REDRAW (another run locked since, a setting or a salary has changed what the arrears' provident fund comes to; the lock is refused),
   * PF_REDRAW (a draft from before the rules of September 2026 came in here), and on a frozen slip PF_OLD_LIMIT (the
   * old limit held it down in a month of the new one). Of the rest, on a draft: RULES_REDRAW (drawn on older pay rules),
   * ESI_MUST_JOIN (State insurance covers the person, and the salary's structure has no line for it), NO_GENDER (professional tax on the men's table, more than the women's, because no gender is recorded),
   * PT_REDRAW (whether professional tax is due was changed after the draft was drawn), and
   * OVER_HALF (with a deduction the office typed, all of them pass half of the wages).
   */
  warnings: z.array(z.string()),
  /** With PENSION_UNSAID: the first day of each salary the answer is missing on, the latest salary not always being the one. */
  pensionUnsaidFrom: z.array(dateKey).optional(),
});
export type PayslipView = z.infer<typeof payslipSchema>;

export const payrollTotalsSchema = z.object({ headcount: count, grossPaise: count, deductionsPaise: count, employerPaise: count, netPaise: z.number().int() });

export const payrollExportRowSchema = z.object({ kind: payrollExportKindSchema, fileName: z.string(), rows: count, totalPaise: count, createdAt: iso, byName: z.string() });

export const payrollRunSchema = z.object({
  month: monthKey,
  status: z.enum(PAYROLL_RUN_STATUSES),
  createdAt: iso,
  lockedAt: iso.nullable(),
  lockedByName: z.string().nullable(),
  /** When the last slip was recorded paid; null unless PAID. */
  paidAt: iso.nullable(),
  /** Slips with money due, and how many of them carry a recorded payment (null for the head before the run is shared). */
  payments: z.object({ due: count, paid: count, paidPaise: count }).nullable(),
  sharedWithPrincipal: z.boolean(),
  totals: payrollTotalsSchema,
  /** Null for the head unless the office shared the run's slips. */
  slips: z.array(payslipSchema).nullable(),
  exports: z.array(payrollExportRowSchema),
  /** Staff on the roll with no salary for this month: not in the run. */
  missingSalary: z.array(z.object({ membershipId: z.string(), name: z.string() })),
  /** TA-046: staff whose access is paused, with no leaving day, and a salary for this month: off the roll, not in this run. */
  paused: z.array(z.object({ membershipId: z.string(), name: z.string() })),
  /** Staff in a DRAFT whose employer's share pays into the pension and who have no day of birth here: nothing says when it ends. */
  noBirthdate: z.array(z.object({ membershipId: z.string(), name: z.string() })),
  canEdit: z.boolean(),
});
export type PayrollRunView = z.infer<typeof payrollRunSchema>;
/** What a payment door answers (owner-batch-item2b): the slip with its payment as it now stands, and the run's state (PAID once the last is in). */
export const salaryPaymentAnswerSchema = z.object({ slip: payslipSchema, status: z.enum(PAYROLL_RUN_STATUSES) });
export type SalaryPaymentAnswer = z.infer<typeof salaryPaymentAnswerSchema>;

/** POST /api/v1/admin/payroll/runs — draft the month's run, or draw a DRAFT afresh from the register; a LOCKED month is refused. */
export const payrollRunDraftSchema = z.object({ month: monthKey });
/** POST /api/v1/admin/payroll/runs/{month}/slips/{membershipId} — the office's review of one slip; null clears an override. */
export const payslipEditSchema = z
  .object({
    /** Changed with nothing said of its PF part, the part goes back to unsaid; 0 takes the part and the months off with it. */
    arrearsPaise: count.max(2_000_000_000).optional(),
    /** 0 where none of it is PF wages; the months are asked for all the same where the person is in the fund. */
    arrearsPfPaise: count.max(2_000_000_000).nullable().optional(),
    arrearsFromMonth: monthKey.nullable().optional(),
    arrearsToMonth: monthKey.nullable().optional(),
    tdsOverridePaise: count.max(2_000_000_000).nullable().optional(),
    lopOverrideDays: z.number().min(0).max(31).multipleOf(0.5).nullable().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, "empty");
export type PayslipEdit = z.infer<typeof payslipEditSchema>;
/** POST /api/v1/admin/payroll/runs/{month}/lock — freezes the run; nothing in it changes afterwards. */
export const payrollRunLockSchema = z.object({ confirm: z.literal(true) });
/** POST /api/v1/admin/payroll/runs/{month}/share — whether the head reads the run's slips. */
export const payrollRunShareSchema = z.object({ shared: z.boolean() });

/** GET /api/v1/admin/payroll/runs/{month}/export/{kind} — one statutory, bank or UPI file, cut from a LOCKED (or PAID) run. Audited. */
export const payrollExportQuerySchema = z.object({
  /** For pf-arrears alone: one of the months the arrears belong to. Left out, the file holds the whole of what the run paid. */
  arrearsOf: monthKey.optional(),
});
export const payrollExportFileSchema = z.object({ kind: payrollExportKindSchema, filename: z.string(), mime: z.string(), content: z.string(), rows: count, totalPaise: count });
export type PayrollExportFile = z.infer<typeof payrollExportFileSchema>;

/* -------------------------------------------------------------- summary */

export const payrollSummarySchema = z.object({
  settings: payrollSettingsSchema,
  staffCount: count,
  withSalary: count,
  structures: count,
  runs: z.array(z.object({ month: monthKey, status: z.enum(PAYROLL_RUN_STATUSES), lockedAt: iso.nullable(), ...payrollTotalsSchema.shape })),
  /** The last twelve LOCKED months, oldest first. */
  costByMonth: z.array(z.object({ month: monthKey, grossPaise: count, employerPaise: count, netPaise: z.number().int(), headcount: count })),
  /** The latest LOCKED run, by department: a college teacher's own (`departmentName`), and for everybody else the role the person is paid in. */
  costByDepartment: z.array(z.object({ department: z.string(), departmentName: z.string().optional(), grossPaise: count, employerPaise: count, headcount: count })),
  latestLockedMonth: monthKey.nullable(),
  advancesWaiting: count,
  canEdit: z.boolean(),
});
export type PayrollSummary = z.infer<typeof payrollSummarySchema>;

/* -------------------------------------------------------------- advances */

export const staffAdvanceSchema = z.object({
  id: z.string(),
  membershipId: z.string(),
  name: z.string(),
  amountPaise: count,
  reason: z.string(),
  status: z.enum(ADVANCE_STATUSES),
  monthlyRecoveryPaise: count.nullable(),
  /** From the LOCKED runs' ADVANCE lines, worked out on every read. */
  recoveredPaise: count,
  outstandingPaise: count,
  decisionNote: z.string().nullable(),
  createdAt: iso,
  decidedAt: iso.nullable(),
});
export type StaffAdvanceView = z.infer<typeof staffAdvanceSchema>;
export const staffAdvancesSchema = z.object({ advances: z.array(staffAdvanceSchema), canEdit: z.boolean() });
/** POST /api/v1/account/advances — a member of staff asks the office for an advance. */
export const advanceAskSchema = z.object({ amountPaise: paise.refine((n) => n > 0, "amount"), reason: z.string().trim().min(1).max(300) });
/** POST /api/v1/admin/payroll/advances — the office records an advance it has given (outside the app), recovered in instalments. */
export const advanceRecordSchema = z.object({ membershipId: cuid, amountPaise: paise.refine((n) => n > 0, "amount"), monthlyRecoveryPaise: paise.refine((n) => n > 0, "instalment"), reason: z.string().trim().min(1).max(300) });
/** POST /api/v1/admin/payroll/advances/decide — the office answers an ask: recorded (with its instalment) or declined. */
export const advanceDecideSchema = z.object({
  advanceId: cuid,
  decision: z.enum(["RECORD", "DECLINE"]),
  amountPaise: paise.optional(),
  monthlyRecoveryPaise: paise.optional(),
  note: z.string().trim().max(300).default(""),
});
/** POST /api/v1/admin/payroll/advances/cancel — the office cancels a recorded advance nothing has yet been taken back for (TA-043). */
export const advanceCancelSchema = z.object({ advanceId: cuid, note: z.string().trim().min(1).max(300) });

/* ------------------------------------------------------ the staff's own */

export const myPayslipsSchema = z.object({
  name: z.string(),
  structure: z
    .object({ name: z.string(), effectiveFrom: dateKey, basicPaise: count, monthlyGrossPaise: count, components: z.array(z.object({ code: salaryComponentCodeSchema, kind: z.enum(SALARY_COMPONENT_KINDS), label: z.string(), monthlyPaise: count })) })
    .nullable(),
  slips: z.array(z.object({ month: monthKey, grossPaise: count, deductionsPaise: count, netPaise: z.number().int(), lockedAt: iso, payment: salaryPaymentSchema.omit({ id: true, recordedByName: true, note: true, createdAt: true }).nullable() })),
  advances: z.array(staffAdvanceSchema),
  /** Financial years ("2026-27") the person has a locked slip in, newest first. */
  years: z.array(z.string()),
});
export type MyPayslips = z.infer<typeof myPayslipsSchema>;

/** A financial year April–March: "2026-27". */
export const financialYearSchema = z.string().regex(/^\d{4}-\d{2}$/, "year");
export const payrollStatementQuerySchema = z.object({ year: financialYearSchema.optional() });
export const payrollStatementSchema = z.object({
  membershipId: z.string(),
  name: z.string(),
  year: z.string(),
  months: z.array(z.object({ month: monthKey, grossPaise: count, deductionsPaise: count, employerPaise: count, netPaise: z.number().int() })),
  components: z.array(z.object({ code: z.string(), kind: z.enum(SALARY_COMPONENT_KINDS), label: z.string(), paise: count })),
  grossPaise: count,
  deductionsPaise: count,
  employerPaise: count,
  netPaise: z.number().int(),
});
export type PayrollStatement = z.infer<typeof payrollStatementSchema>;
