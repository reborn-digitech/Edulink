import type { PayslipLine } from "@edulink/contracts";
import type { Translate } from "./i18n/dictionary";

/**
 * What a slip says beside a line, on the run page and on the payslip alike: the two salaries of a month whose pay
 * changed inside it, why State insurance is taken above its limit, and what an advance leaves for later months. Each is
 * read from a field that a slip drawn before 22 December 2026 does not have, so an old payslip prints as it did.
 */
export function payNotes(t: Translate, l: PayslipLine, say: { money: (paise: number) => string; day: (key: string) => string; month: (key: string) => string }): string[] {
  const notes = (l.parts ?? []).filter((p) => p.fullPaise > 0).map((p) => t("payroll.partOfMonth", { from: say.day(p.from), to: say.day(p.to), amount: say.money(p.paise), full: say.money(p.fullPaise) }));
  if (l.coveredTo) notes.push(t("payroll.esiCoveredTo", { month: say.month(l.coveredTo) }));
  if (l.laterPaise) notes.push(t("payroll.advanceLater", { amount: say.money(l.laterPaise) }));
  return notes;
}
