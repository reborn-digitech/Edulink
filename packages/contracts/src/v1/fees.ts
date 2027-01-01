import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * fees: the school's ledger of what it asked its families for and what
 * arrived — the office's setup (heads, structures, plans, concessions,
 * settings), the counter (payments, receipts, reversals, refunds), the UPI
 * claims queue, the family's page and its two ways to pay, and the reports.
 *
 * EVERY AMOUNT IS INTEGER PAISE. The field name says so (`…Paise`), and a
 * screen turns it into rupees only at the edge (@edulink/i18n formatPaise).
 * Days are YYYY-MM-DD keys; instants are ISO strings.
 */

const id = z.string().min(1).max(64);
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");
const iso = z.string().datetime();
const isoOrNull = iso.nullable();
const paise = z.number().int().min(0);
/** The largest sum one box takes, ₹2 crore: the database keeps a sum as whole paise up to 2,147,483,647, and more than that was a crash. */
export const FEE_MOST_PAISE = 2_000_000_000;
const OVER = "collegeOffice.refuseAmountOver";
const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
const ok = z.object({ ok: z.literal(true) });

/** A college adds DEVELOPMENT … CAUTION_DEPOSIT (v1/college-office.ts COLLEGE_FEE_HEAD_KINDS, 4 Oct 2026). */
export const feeHeadKindSchema = z.enum(["TUITION", "TRANSPORT", "EXAM", "ACTIVITY", "OTHER", "DEVELOPMENT", "LIBRARY", "LABORATORY", "HOSTEL", "MESS", "CAUTION_DEPOSIT"]);
export const feeMethodSchema = z.enum(["ONLINE", "UPI", "CASH", "CHEQUE", "BANK"]);
export const feeCounterMethodSchema = z.enum(["CASH", "CHEQUE", "BANK", "UPI"]);
export const feeDemandStatusSchema = z.enum(["OPEN", "PART", "PAID", "WAIVED", "CANCELLED", "CARRIED"]);
/** UNALLOCATED: an online capture that arrived with nothing due, held for the office to refund (QA-03, 24 Oct 2026). */
export const feePaymentStatusSchema = z.enum(["INITIATED", "CLAIMED", "PAID", "FAILED", "REVERSED", "REFUNDED", "UNALLOCATED"]);
export const feeConcessionKindSchema = z.enum(["PERCENT", "AMOUNT"]);

/* ---------------------------------------------------------------------- */
/* Pieces                                                                  */
/* ---------------------------------------------------------------------- */

/** A line with `creditOn` asks nothing: it is a concession given on that day, after money was paid on the instalment. */
export const feeDemandLineSchema = z.object({ headId: z.string(), code: z.string(), name: z.string(), grossPaise: paise, concessionPaise: paise, creditOn: dateKey.optional() });

export const feeDemandRowSchema = z.object({
  id: z.string(),
  label: z.string(),
  dueDateKey: dateKey,
  grossPaise: paise,
  concessionPaise: paise,
  netPaise: paise,
  paidPaise: paise,
  outstandingPaise: paise,
  /** At a college: the scholarship the State still owes on this demand, already off `outstandingPaise`. Absent where there is none. */
  awaitedPaise: paise.optional(),
  status: z.string(),
  overdue: z.boolean(),
  lines: z.array(feeDemandLineSchema),
  /** The concessions given after money was paid on it, each with its day; already inside concessionPaise. */
  credits: z.array(z.object({ onKey: dateKey, amountPaise: paise })).optional(),
});
export type FeeDemandRow = z.infer<typeof feeDemandRowSchema>;

const yearRef = z.object({ id: z.string(), name: z.string() }).nullable();

/* ---------------------------------------------------------------------- */
/* Settings                                                                */
/* ---------------------------------------------------------------------- */

export const feeSettingsSchema = z.object({
  upiId: z.string().nullable(),
  upiPayee: z.string().nullable(),
  receiptPrefix: z.string(),
  bankNote: z.string().nullable(),
  gateway: z.object({ provider: z.string(), keyId: z.string(), mode: z.enum(["TEST", "LIVE"]), updatedAt: iso }).nullable(),
  sealingAvailable: z.boolean(),
  transport: z.enum(["devbox", "razorpay", "off"]),
  /** Where the school points its gateway's webhook. */
  webhookUrl: z.string(),
  /** From this age a pupil may read their own dues; null means pupils see no fees. */
  pupilFeeViewAge: z.number().int().nullable().default(null),
});
export type FeeSettings = z.infer<typeof feeSettingsSchema>;

export const feeSettingsSaveSchema = z.object({
  upiId: z.string().trim().max(256).nullable().optional(),
  upiPayee: z.string().trim().max(80).nullable().optional(),
  receiptPrefix: z.string().trim().max(12).optional(),
  bankNote: z.string().trim().max(600).nullable().optional(),
  pupilFeeViewAge: z.number().int().min(5).max(25).nullable().optional(),
});

export const feeGatewaySaveSchema = z.object({
  keyId: trimmed(8, 60),
  secret: trimmed(8, 200),
  webhookSecret: trimmed(8, 200),
  mode: z.enum(["TEST", "LIVE"]).default("TEST"),
});

/* ---------------------------------------------------------------------- */
/* Heads                                                                   */
/* ---------------------------------------------------------------------- */

export const feeHeadSchema = z.object({ id: z.string(), name: z.string(), code: z.string(), kind: feeHeadKindSchema, sortOrder: z.number().int(), retiredAt: isoOrNull, inUse: z.boolean(), /** The money is the university's (a kind of its own at a college); `kind` then reads OTHER, as a phone reads that list strictly. */ forUniversity: z.boolean().optional() });
export const feeHeadsSchema = z.object({ heads: z.array(feeHeadSchema) });
export const feeHeadSaveSchema = z.object({ id: id.optional(), name: trimmed(2, 60), code: trimmed(2, 8), kind: feeHeadKindSchema.default("OTHER"), forUniversity: z.boolean().optional(), sortOrder: z.number().int().min(0).max(999).optional() });
export const feeHeadSavedSchema = z.object({ id: z.string() });
export const feeHeadRetireSchema = z.object({ restore: z.boolean().optional() });

/* ---------------------------------------------------------------------- */
/* Structures                                                              */
/* ---------------------------------------------------------------------- */

export const feeStructureSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  gradeLevel: z.string().nullable(),
  /** A college's structure is for a programme and a year of study, not a grade; absent on a school's. */
  programmeCode: z.string().optional(),
  yearOfStudy: z.number().int().optional(),
  academicYearId: z.string(),
  yearName: z.string(),
  instalments: z.number().int(),
  totalPaise: paise,
  pupils: z.number().int(),
  publishedAt: isoOrNull,
  archivedAt: isoOrNull,
  /** Open to families: a guardian may choose it for their child (family-money.ts). */
  selfEnrol: z.boolean().default(false),
});
/** includeArchived is the word "true" or "false" (TA-333): z.coerce.boolean() read "false" as true; any other word is a 422. */
export const feeStructuresQuerySchema = z.object({ academicYearId: id.optional(), includeArchived: z.enum(["true", "false"]).optional().transform((v) => (v === undefined ? undefined : v === "true")) });
export const feeStructuresSchema = z.object({ structures: z.array(feeStructureSummarySchema), year: yearRef, heads: z.number().int() });

export const feeStructureLineBodySchema = z.object({ headId: id, amountPaise: paise.max(FEE_MOST_PAISE, OVER) });
export const feeStructureInstalmentBodySchema = z.object({ label: trimmed(1, 40), dueDateKey: dateKey, lines: z.array(feeStructureLineBodySchema).min(1).max(30) });
export const feeStructureBodySchema = z.object({
  name: trimmed(2, 80),
  gradeLevel: z.string().trim().max(12).nullable().optional(),
  academicYearId: id.optional(),
  instalments: z.array(feeStructureInstalmentBodySchema).min(1).max(12),
});
export const feeStructureCreatedSchema = z.object({ id: z.string() });

export const feeStructureDetailSchema = feeStructureSummarySchema.extend({
  instalmentRows: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      sortOrder: z.number().int(),
      dueDateKey: dateKey,
      totalPaise: paise,
      lines: z.array(z.object({ id: z.string(), headId: z.string(), headName: z.string(), headCode: z.string(), amountPaise: paise })),
    }),
  ),
  paidDemands: z.number().int(),
  classes: z.array(z.object({ id: z.string(), name: z.string(), gradeLevel: z.string().nullable() })),
});
export type FeeStructureDetail = z.infer<typeof feeStructureDetailSchema>;

/* ---------------------------------------------------------------------- */
/* Plans and concessions                                                   */
/* ---------------------------------------------------------------------- */

// Large cap on purpose (item 16, 2 Nov 2026): a structure may be assigned to a hand-picked roll across the whole school, up to two thousand pupils; a class is named by classId instead.
export const feeAssignBodySchema = z
  .object({ structureId: id, classId: id.optional(), studentMembershipIds: z.array(id).max(2000).optional() })
  .refine((v) => Boolean(v.classId) || Boolean(v.studentMembershipIds?.length), { message: "classId or studentMembershipIds", path: ["classId"] });
export const feeAssignResultSchema = z.object({
  assigned: z.number().int(),
  moved: z.number().int(),
  unchanged: z.number().int(),
  refused: z.array(z.object({ studentMembershipId: z.string(), name: z.string() })),
});
export const feeUnassignBodySchema = z.object({ studentMembershipId: id, academicYearId: id });

export const feeClassRosterQuerySchema = z.object({ classId: id });
export const feeClassRosterSchema = z.object({
  klass: z.object({ id: z.string(), name: z.string(), gradeLevel: z.string().nullable() }),
  year: yearRef,
  pupils: z.array(
    z.object({
      studentMembershipId: z.string(),
      name: z.string(),
      studentCode: z.string().nullable(),
      structureId: z.string().nullable(),
      structureName: z.string().nullable(),
      netPaise: paise,
      paidPaise: paise,
      outstandingPaise: paise,
      overduePaise: paise,
      /** At a college: the scholarship the State still owes on their fees, already off the two sums above. Absent where there is none. */
      awaitedPaise: paise.optional(),
    }),
  ),
});

export const feeConcessionBodySchema = z.object({
  studentMembershipId: id,
  academicYearId: id.optional(),
  headId: id.nullable().optional(),
  kind: feeConcessionKindSchema,
  /** Basis points for PERCENT (1250 = 12.5 %), paise per instalment line for AMOUNT. The server checks the kind's own ceiling. */
  value: z.number().int().min(1).max(FEE_MOST_PAISE, OVER),
  reason: trimmed(3, 200),
});
export const feeConcessionCreatedSchema = z.object({ id: z.string() });

/* ---------------------------------------------------------------------- */
/* One pupil                                                               */
/* ---------------------------------------------------------------------- */

export const feePupilQuerySchema = z.object({ academicYearId: id.optional() });
export const feePupilLedgerSchema = z.object({
  /** At a college: the scholarship the State still owes on the demands below, already off their and the totals' outstanding and overdue (the desk may still take the whole). Absent where there is none. */
  awaitedPaise: paise.optional(),
  pupil: z.object({ studentMembershipId: z.string(), name: z.string(), studentCode: z.string().nullable(), gradeLevel: z.string().nullable(), className: z.string().nullable(), leftAt: isoOrNull }),
  year: yearRef,
  plan: z.object({ structureId: z.string(), structureName: z.string() }).nullable(),
  demands: z.array(feeDemandRowSchema),
  concessions: z.array(
    z.object({ id: z.string(), headId: z.string().nullable(), headName: z.string().nullable(), kind: z.string(), value: z.number().int(), reason: z.string(), grantedBy: z.string(), createdAt: iso, revokedAt: isoOrNull, /** PENDING while a college's principal has yet to decide it, REFUSED once they said no: neither comes off anything. */ approvalStatus: z.string().optional() }),
  ),
  payments: z.array(
    z.object({
      id: z.string(),
      amountPaise: paise,
      method: z.string(),
      status: z.string(),
      reference: z.string().nullable(),
      note: z.string().nullable(),
      paidAt: isoOrNull,
      claimedAt: isoOrNull,
      createdAt: iso,
      collectedBy: z.string().nullable(),
      payer: z.string().nullable(),
      receipt: z.object({ id: z.string(), serial: z.string() }).nullable(),
      reversalReason: z.string().nullable(),
      refundedPaise: paise,
    }),
  ),
  totals: z.object({ netPaise: paise, paidPaise: paise, outstandingPaise: paise, overduePaise: paise }),
  heads: z.array(z.object({ id: z.string(), name: z.string() })),
  structures: z.array(z.object({ id: z.string(), name: z.string(), gradeLevel: z.string().nullable() })),
  todayKey: dateKey,
});
export type FeePupilLedger = z.infer<typeof feePupilLedgerSchema>;

/* ---------------------------------------------------------------------- */
/* The counter                                                             */
/* ---------------------------------------------------------------------- */

export const feeCounterPaymentBodySchema = z.object({
  studentMembershipId: id,
  amountPaise: z.number().int().min(100).max(FEE_MOST_PAISE, OVER),
  method: feeCounterMethodSchema,
  reference: z.string().trim().max(60).nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
  demandIds: z.array(id).max(24).optional(),
  clientId: z.string().trim().min(8).max(80).optional(),
  paidAtKey: dateKey.nullable().optional(),
});
export const feeReceiptIssuedSchema = z.object({ paymentId: z.string(), receiptId: z.string(), serial: z.string(), already: z.boolean() });
export const feeReasonBodySchema = z.object({ reason: trimmed(3, 300) });
export const feeRefundBodySchema = z.object({ amountPaise: z.number().int().min(100).max(FEE_MOST_PAISE, OVER), reason: trimmed(3, 300) });
export const feeRefundResultSchema = z.object({ refundId: z.string(), status: z.string() });

/* ---------------------------------------------------------------------- */
/* UPI claims                                                              */
/* ---------------------------------------------------------------------- */

export const feeClaimsSchema = z.object({
  claims: z.array(
    z.object({
      paymentId: z.string(),
      studentMembershipId: z.string(),
      pupilName: z.string(),
      className: z.string().nullable(),
      amountPaise: paise,
      utr: z.string().nullable(),
      reference: z.string().nullable(),
      claimedAt: isoOrNull,
      createdAt: iso,
      payer: z.string().nullable(),
      stale: z.boolean(),
    }),
  ),
  waitingForUtr: z.number().int(),
  staleAfterDays: z.number().int(),
});
export const feeClaimConfirmedSchema = z.object({ receiptId: z.string(), serial: z.string() });
export const feeBankMatchBodySchema = z.object({ csv: z.string().min(1).max(200_000) });
export const feeBankMatchSchema = z.object({
  matches: z.array(
    z.object({
      row: z.number().int(),
      utr: z.string(),
      amountPaise: paise.nullable(),
      paymentId: z.string().nullable(),
      pupilName: z.string().nullable(),
      problem: z.enum(["no-utr", "no-amount", "no-claim", "amount-differs"]).nullable(),
    }),
  ),
});
export const feeBankApplyBodySchema = z.object({ paymentIds: z.array(id).min(1).max(500) });
export const feeBankApplyResultSchema = z.object({ confirmed: z.number().int(), failed: z.array(z.object({ paymentId: z.string(), error: z.string() })) });

/* ---------------------------------------------------------------------- */
/* Overview, dues, reminders, year end                                     */
/* ---------------------------------------------------------------------- */

export const feeOverviewSchema = z.object({
  year: yearRef,
  todayKey: dateKey,
  totals: z.object({ demandedPaise: paise, collectedPaise: paise, outstandingPaise: paise, overduePaise: paise }),
  /** At a college: the scholarship the State still owes, already off every outstanding, overdue and ageing figure here. Absent where there is none. */
  awaitedPaise: paise.optional(),
  pupils: z.object({ onPlan: z.number().int(), withoutPlan: z.number().int() }),
  byGrade: z.array(z.object({ gradeLevel: z.string(), pupils: z.number().int(), demandedPaise: paise, collectedPaise: paise, outstandingPaise: paise, overduePaise: paise })),
  ageing: z.object({ current: paise, d30: paise, d90: paise, d90plus: paise }),
  methodsThisMonth: z.array(z.object({ method: z.string(), count: z.number().int(), amountPaise: paise })),
  recent: z.array(z.object({ paymentId: z.string(), pupilName: z.string(), amountPaise: paise, method: z.string(), status: z.string(), when: iso, serial: z.string().nullable(), receiptId: z.string().nullable() })),
  claims: z.object({ waiting: z.number().int(), stale: z.number().int() }),
  initiatedOnline: z.number().int(),
  structures: z.number().int(),
  heads: z.number().int(),
  options: z.object({ online: z.boolean(), upi: z.boolean() }),
});
export type FeeOverview = z.infer<typeof feeOverviewSchema>;

export const feeDuesQuerySchema = z.object({
  status: z.enum(["all", "open", "overdue", "paid"]).default("all"),
  classId: id.optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(10).max(200).default(50),
});
export const feeDuesRowSchema = z.object({
  studentMembershipId: z.string(),
  name: z.string(),
  studentCode: z.string().nullable(),
  className: z.string().nullable(),
  gradeLevel: z.string().nullable(),
  netPaise: paise,
  paidPaise: paise,
  outstandingPaise: paise,
  overduePaise: paise,
  /** At a college: the scholarship the State still owes on their fees, already off the two sums above. Absent where there is none. */
  awaitedPaise: paise.optional(),
  nextDueKey: dateKey.nullable(),
  hasPlan: z.boolean(),
  /** Off the roll (left, or no longer ACTIVE) but still owing this year: kept on the list so the office can chase it. */
  /** The pupil has left the roll; their balance stays on the list, flagged. */
  left: z.boolean().default(false),
});
export const feeDuesSchema = z.object({
  rows: z.array(feeDuesRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  year: yearRef,
  todayKey: dateKey,
  classes: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type FeeDues = z.infer<typeof feeDuesSchema>;

// Large cap on purpose: the reminder goes to the defaulter list, which can be most of a big school; left out, it goes to every defaulter.
export const feeRemindBodySchema = z.object({ studentMembershipIds: z.array(id).max(2000).optional() });
/** `families`: the pupils whose reminder went out. `people`, at a college only: the persons it reached, adult students themselves and the guardians who may be told. */
export const feeRemindResultSchema = z.object({ families: z.number().int(), demands: z.number().int(), people: z.number().int().optional() });

export const feeCarryForwardBodySchema = z.object({ fromYearId: id, toYearId: id });
export const feeCarryForwardResultSchema = z.object({ pupils: z.number().int(), carriedPaise: paise });

/** Two days that exist, the first not after the second (QA-55: a backwards window answered an empty sheet). */
export const feeExportQuerySchema = z
  .object({ fromKey: realDateKey, toKey: realDateKey })
  .refine((q) => q.fromKey <= q.toKey, { path: ["toKey"], message: "date" });

/* ---------------------------------------------------------------------- */
/* A receipt                                                               */
/* ---------------------------------------------------------------------- */

export const feeReceiptSchema = z.object({
  id: z.string(),
  serial: z.string(),
  issuedAt: iso,
  reversed: z.boolean(),
  reversalReason: z.string().nullable(),
  refundedPaise: paise,
  snapshot: z.object({
    school: z.object({ name: z.string(), addressLine: z.string().nullable(), city: z.string().nullable(), contactPhone: z.string().nullable(), bankNote: z.string().nullable() }),
    // admissionNumber: the school's own register (GR) number, frozen with the receipt (5 Oct 2026); absent on receipts written before.
    pupil: z.object({ name: z.string(), studentCode: z.string().nullable(), admissionNumber: z.string().nullable().optional(), className: z.string().nullable(), gradeLevel: z.string().nullable() }),
    payment: z.object({ amountPaise: paise, method: z.string(), reference: z.string().nullable(), gatewayMethod: z.string().nullable(), paidAt: iso, collectedBy: z.string().nullable(), note: z.string().nullable() }),
    year: z.string(),
    lines: z.array(z.object({ demandLabel: z.string(), head: z.string(), code: z.string(), amountPaise: paise })),
    allocations: z.array(z.object({ demandLabel: z.string(), amountPaise: paise })),
  }),
});
export type FeeReceipt = z.infer<typeof feeReceiptSchema>;

/* ---------------------------------------------------------------------- */
/* The family                                                              */
/* ---------------------------------------------------------------------- */

export const familyFeesQuerySchema = z.object({ childId: id.optional() });
export const familyFeesSchema = z.object({
  // `leftAt`: a child who has left the school stays in the list, labelled (A3-journeys-15); absent from an older server.
  children: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), schoolId: z.string(), schoolName: z.string(), leftAt: isoOrNull.default(null) })),
  /** Adults at a college who have not shared their money with this guardian: linked, so named, with nothing else of theirs. */
  notShared: z.array(z.object({ studentMembershipId: z.string(), name: z.string() })).optional(),
  child: z
    .object({
      studentMembershipId: z.string(),
      name: z.string(),
      schoolId: z.string(),
      schoolName: z.string(),
      year: yearRef,
      options: z.object({ online: z.boolean(), upi: z.object({ vpa: z.string(), payee: z.string() }).nullable(), bankNote: z.string().nullable() }),
      demands: z.array(feeDemandRowSchema),
      totals: z.object({ outstandingPaise: paise, overduePaise: paise, paidPaise: paise }),
      payments: z.array(
        z.object({
          id: z.string(),
          amountPaise: paise,
          method: z.string(),
          status: z.string(),
          reference: z.string().nullable(),
          paidAt: isoOrNull,
          createdAt: iso,
          receiptId: z.string().nullable(),
          serial: z.string().nullable(),
          failedReason: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
});
export type FamilyFees = z.infer<typeof familyFeesSchema>;

export const familyPayBodySchema = z.object({ studentMembershipId: id, demandIds: z.array(id).min(1).max(24) });
/** `forReference`: the client can show a link opened earlier for its UTR alone; one that does not say so is refused while another payer's payment holds the dues. */
export const familyUpiBodySchema = familyPayBodySchema.extend({ forReference: z.boolean().optional() });
/** What a checkout page needs to open the SCHOOL'S gateway on one order. */
const checkoutShape = {
  paymentId: z.string(),
  orderId: z.string(),
  keyId: z.string(),
  amountPaise: paise,
  currency: z.literal("INR"),
  schoolName: z.string(),
  pupilName: z.string(),
  payerName: z.string(),
  payerEmail: z.string().nullable(),
  transport: z.enum(["devbox", "razorpay", "off"]),
};
export const familyCheckoutSchema = z.object(checkoutShape);
export const familyCheckoutConfirmBodySchema = z.object({ paymentId: id, gatewayPaymentId: trimmed(4, 80), signature: trimmed(16, 200) });
/** "unallocated": the capture arrived with nothing due and is held for the office to refund (QA-03). */
export const familyCheckoutConfirmSchema = z.object({ outcome: z.enum(["settled", "already", "unknown-order", "amount-mismatch", "not-settleable", "unallocated"]), receiptId: z.string().nullable() });
export const familyUpiStartSchema = z.object({
  paymentId: z.string(),
  link: z.string(),
  amountPaise: paise,
  payeeVpa: z.string(),
  payeeName: z.string(),
  reference: z.string(),
  schoolName: z.string(),
  pupilName: z.string(),
  /** Opened earlier, and another payer's payment holds the dues now: the UTR may be given, nothing is to be paid, and `link` is empty. */
  referenceOnly: z.boolean().optional(),
});
export const familyUpiClaimBodySchema = z.object({ paymentId: id, utr: trimmed(12, 22) });
export const familyPaymentStatusSchema = z.object({
  paymentId: z.string(),
  status: z.string(),
  method: z.string(),
  amountPaise: paise,
  receiptId: z.string().nullable(),
  serial: z.string().nullable(),
  failedReason: z.string().nullable(),
  /** For an INITIATED online order: enough to open the gateway's checkout on it again — a payment started on the phone finishes on the web. */
  checkout: z.object(checkoutShape).nullable(),
});

export const feeOkSchema = ok;
