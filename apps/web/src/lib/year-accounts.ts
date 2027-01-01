import "server-only";
import { ACCOUNT_HEADS, ACCOUNT_HEAD_OF_PURCHASE, type AccountHead, type PurchaseHead, type YearAccountSave, type YearAccountView } from "@edulink/contracts";
import { db } from "./db";
import { AccessError, RuleRefusal } from "./access-error";
import { ledgerBetween } from "./accounts";
import { audit } from "./audit";
import { collegeDesk, MONEY_READ, MONEY_WRITE, rupeesCell } from "./college-office";
import { toCsv } from "./csv";
import { todayKey } from "./dates";
import { takeOwnUpload } from "./fresh-file";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import type { ActiveContext } from "./session";
import { mayNote } from "./university-dues";
import { accreditationAmounts, yearLinesOf, type YearLine, type YearLines } from "./year-account-heads";

/**
 * THE YEAR'S ACCOUNTS BY HEAD (MONEY-04, 24 December 2026): for one April to March, the audited amount of every head of
 * income and spending as the accounts office types it, with the auditor's name, day and paper, beside what the records
 * here add up to for the same months. Accreditation, ranking and the fee authority each ask for these figures; the books
 * themselves stay in Tally, so there is no voucher and no balance sheet here.
 *
 * What the platform adds up is worked out on every read and never saved. Only a year that is over can be typed.
 */

const YEARS_OFFERED = 10;
const firstDay = (year: number) => `${year}-04-01`;
const lastDay = (year: number) => `${year + 1}-03-31`;
const zoneOf = async (schoolId: string) => (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
/** The April of the last financial year that is over, by the college's own calendar. */
const lastOver = (today: string) => Number(today.slice(0, 4)) - (today.slice(5) >= "04-01" ? 1 : 2);

/** What the records add up to under each head that they know; a head they say nothing of is not in it. */
async function recorded(schoolId: string, year: number, zone: string): Promise<{ byHead: Map<AccountHead, number>; unheadedPaise: number }> {
  const m = await ledgerBetween(schoolId, firstDay(year), lastDay(year), zone);
  const byHead = new Map<AccountHead, number>();
  const put = (head: AccountHead, paise: number) => {
    if (paise > 0) byHead.set(head, (byHead.get(head) ?? 0) + paise);
  };
  put("FEES", m.feesCollectedPaise + m.scholarshipsDisbursedPaise);
  put("SALARIES", m.salariesPaise);
  for (const [head, paise] of m.purchasesByHead) put(ACCOUNT_HEAD_OF_PURCHASE[head as PurchaseHead], paise);
  return { byHead, unheadedPaise: m.unheadedPaise };
}

/** One year for the accounts office, the office, the principal and the quality cell. */
export async function yearAccount(ctx: ActiveContext, asked?: number): Promise<YearAccountView> {
  const d = await collegeDesk(ctx, [...MONEY_READ, "IQAC"]);
  const zone = await zoneOf(d.schoolId);
  const newest = lastOver(todayKey(zone));
  const year = asked ?? newest;
  if (year > newest) throw new RuleRefusal("collegeOffice.refuseYearNotOver", 422, undefined, "year");
  const [rows, here, canType] = await Promise.all([
    db.yearAccount.findMany({ where: { schoolId: d.schoolId }, select: { year: true, linesJson: true, auditorName: true, auditedOn: true, fileId: true } }),
    recorded(d.schoolId, year, zone),
    mayNote(d),
  ]);
  const row = rows.find((r) => r.year === year);
  const lines = yearLinesOf(row?.linesJson ?? "{}");
  const side = (of: "INCOME" | "SPENDING") => {
    const heads = ACCOUNT_HEADS.filter((h) => h.side === of);
    return { typedPaise: heads.reduce((a, h) => a + (lines[h.code]?.paise ?? 0), 0), empty: heads.filter((h) => !lines[h.code]).length };
  };
  return {
    year,
    years: [...new Set([...Array.from({ length: YEARS_OFFERED }, (_, i) => newest - i), ...rows.map((r) => r.year), year])].sort((a, b) => b - a),
    heads: ACCOUNT_HEADS.map((h) => ({ ...h, paise: lines[h.code]?.paise ?? null, note: lines[h.code]?.note ?? "", platformPaise: here.byHead.get(h.code) ?? null })),
    unheadedBillsPaise: here.unheadedPaise,
    income: side("INCOME"),
    spending: side("SPENDING"),
    accreditation: accreditationAmounts(lines),
    auditorName: row?.auditorName ?? null,
    auditedOn: row?.auditedOn ?? null,
    fileId: row?.fileId ?? null,
    canType,
  };
}

const same = (a: { paise: number | null; note: string }, b: { paise: number | null; note: string }) => a.paise === b.paise && a.note === b.note;

/**
 * Saves the heads that were changed, and the auditor with their paper. Each head is held to what the page showed when it
 * was opened: two people may type two heads at once, and neither writes over what the other typed under the same one.
 */
export async function saveYearAccount(ctx: ActiveContext, input: YearAccountSave): Promise<{ year: number; changed: number }> {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  if (!(await mayNote(d))) throw new AccessError("collegeOffice.refuseYearAccounts");
  const { year } = input;
  const today = todayKey(await zoneOf(d.schoolId));
  if (year > lastOver(today)) throw new RuleRefusal("collegeOffice.refuseYearNotOver", 422, undefined, "year");
  const { auditor } = input;
  if (auditor && !auditor.name !== !auditor.auditedOn) throw new RuleRefusal("collegeOffice.refuseAuditorHalf", 422, undefined, auditor.name ? "auditedOn" : "auditorName");
  if (auditor?.auditedOn && (auditor.auditedOn > today || auditor.auditedOn <= lastDay(year))) throw new RuleRefusal("collegeOffice.refuseAuditedOn", 422, undefined, "auditedOn");
  if (!Object.keys(input.lines).length && !auditor && input.fileId === undefined) return { year, changed: 0 };
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.yearAccount.createMany({ data: [{ schoolId: d.schoolId, year }], skipDuplicates: true });
    await tx.$queryRaw`SELECT "id" FROM "YearAccount" WHERE "schoolId" = ${d.schoolId} AND "year" = ${year} FOR UPDATE`;
    const row = await tx.yearAccount.findUniqueOrThrow({ where: { schoolId_year: { schoolId: d.schoolId, year } }, select: { id: true, linesJson: true, auditorName: true, auditedOn: true, fileId: true } });
    const lines: YearLines = yearLinesOf(row.linesJson);
    const heads: Partial<Record<AccountHead, [number | null, number | null]>> = {};
    for (const { code } of ACCOUNT_HEADS) {
      const l = input.lines[code];
      if (!l) continue;
      const stands = { paise: lines[code]?.paise ?? null, note: lines[code]?.note ?? "" };
      // A note says something about an amount; with the amount emptied nothing is left to say it about.
      const wanted = { paise: l.paise, note: l.paise === null ? "" : l.note };
      if (same(stands, wanted)) {
        if (l.paise === null && l.note) throw new RuleRefusal("collegeOffice.refuseYearNoteAlone", 422, undefined, code);
        continue;
      }
      if (!same(stands, l.was)) throw new RuleRefusal("collegeOffice.refuseYearChanged", 409, undefined, code);
      if (wanted.paise === null) delete lines[code];
      else lines[code] = wanted as YearLine;
      heads[code] = [stands.paise, wanted.paise];
    }
    const by = { name: row.auditorName ?? "", auditedOn: row.auditedOn };
    const newAuditor = auditor && (auditor.name !== by.name || auditor.auditedOn !== by.auditedOn) ? auditor : null;
    if (newAuditor && (newAuditor.was.name !== by.name || newAuditor.was.auditedOn !== by.auditedOn)) throw new RuleRefusal("collegeOffice.refuseYearChanged", 409, undefined, "auditorName");
    const newFile = input.fileId !== undefined && input.fileId !== row.fileId;
    if (newFile && (input.fileWas ?? null) !== row.fileId) throw new RuleRefusal("collegeOffice.refuseYearChanged", 409, undefined, "fileId");
    const n = Object.keys(heads).length + (newAuditor ? 1 : 0) + (newFile ? 1 : 0);
    if (!n) return 0;
    await tx.yearAccount.update({
      where: { id: row.id },
      data: {
        linesJson: JSON.stringify(lines),
        ...(newAuditor ? { auditorName: newAuditor.name || null, auditedOn: newAuditor.auditedOn } : {}),
        // The paper replaced or taken off is thrown away by the nightly clean-up, as no row names it any more (orphans.ts).
        ...(newFile ? { fileId: input.fileId ? await takeOwnUpload(d, input.fileId, null, tx) : null } : {}),
        updatedByUserId: d.userId,
      },
    });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.accounts.year", targetType: "YearAccount", targetId: row.id, meta: { year, heads, auditor: newAuditor !== null, file: newFile ? (input.fileId ? "new" : "taken off") : null } }, tx);
    return n;
  });
  return { year, changed };
}

/** Every year that was typed side by side, a head to a line, for the returns that ask three or five years at once. */
export async function yearHeadsSheet(ctx: ActiveContext, t: Translate): Promise<{ filename: string; csv: string }> {
  const d = await collegeDesk(ctx, [...MONEY_READ, "IQAC"]);
  const rows = (await db.yearAccount.findMany({ where: { schoolId: d.schoolId }, orderBy: { year: "desc" }, select: { year: true, linesJson: true, auditorName: true, auditedOn: true } }))
    .map((r) => ({ ...r, lines: yearLinesOf(r.linesJson) }))
    .filter((r) => Object.keys(r.lines).length > 0);
  const [head, side] = [t("collegeOffice.sheetHead"), t("collegeOffice.yearSheetKind")];
  const column = (year: number) => t("collegeOffice.yearSheetColumn", { from: year, to: year + 1 });
  const headers = [head, side, ...rows.map((r) => column(r.year))];
  const over = (cell: (r: (typeof rows)[number]) => string) => Object.fromEntries(rows.map((r) => [column(r.year), cell(r)]));
  return {
    filename: "year-accounts-by-head.csv",
    csv: toCsv([
      ...ACCOUNT_HEADS.map((h) => ({ [head]: t(`collegeOffice.yearHead_${h.code}` as TranslationKey), [side]: t(`collegeOffice.yearGroup_${h.side}_${h.kind}` as TranslationKey), ...over((r) => (r.lines[h.code] ? rupeesCell(r.lines[h.code]!.paise) : t("collegeOffice.sheetNotRecorded"))) })),
      { [head]: t("collegeOffice.yearAuditor"), [side]: "", ...over((r) => r.auditorName ?? t("collegeOffice.sheetNotRecorded")) },
      { [head]: t("collegeOffice.yearAuditedOn"), [side]: "", ...over((r) => r.auditedOn ?? t("collegeOffice.sheetNotRecorded")) },
    ], headers),
  };
}
