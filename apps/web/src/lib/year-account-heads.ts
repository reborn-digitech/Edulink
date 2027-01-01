import "server-only";
import { ACCOUNT_HEADS, type AccountHead } from "@edulink/contracts";
import { db } from "./db";
import { readJson } from "./json";

/**
 * A COLLEGE'S YEARLY ACCOUNTS BY HEAD, AS THEY WERE TYPED (MONEY-04, 24 December 2026), and the three amounts
 * accreditation asks for, added up from them. Apart from the page (year-accounts.ts) so that the quality cell's figures
 * read no ledger.
 */
export type YearLine = { paise: number; note: string };
export type YearLines = Partial<Record<AccountHead, YearLine>>;

/** The stored lines; one of a head that is no longer listed, or with no whole amount, is not read. */
export function yearLinesOf(linesJson: string): YearLines {
  const raw = readJson<Record<string, { paise?: unknown; note?: unknown } | null>>(linesJson, {});
  return Object.fromEntries(ACCOUNT_HEADS.flatMap(({ code }) => {
    const l = raw[code];
    return l && Number.isSafeInteger(l.paise) ? [[code, { paise: l.paise as number, note: typeof l.note === "string" ? l.note : "" }]] : [];
  }));
}

const spending = ACCOUNT_HEADS.filter((h) => h.side === "SPENDING");
/**
 * What each amount is added up from: everything spent but the salaries; what was built or bought to stay, the library's
 * books left out, as NAAC does not count them as infrastructure; and maintenance by itself.
 */
const PARTS = {
  total: spending.filter((h) => h.code !== "SALARIES").map((h) => h.code),
  infra: spending.filter((h) => h.kind === "CAPITAL" && h.code !== "LIBRARY").map((h) => h.code),
  maintenance: ["MAINTENANCE"],
} as const satisfies Record<string, readonly AccountHead[]>;

export type Added = { paise: number | null; empty: AccountHead[] };
/** Each amount, or none while one of its heads is empty: a sum of what happens to be typed would read as the whole. */
export function accreditationAmounts(lines: YearLines): Record<keyof typeof PARTS, Added> {
  const add = (heads: readonly AccountHead[]): Added => {
    const empty = heads.filter((h) => !lines[h]);
    return { paise: empty.length ? null : heads.reduce((a, h) => a + lines[h]!.paise, 0), empty };
  };
  return { total: add(PARTS.total), infra: add(PARTS.infra), maintenance: add(PARTS.maintenance) };
}

const lakhs = (paise: number) => Math.round(paise / 100_000) / 100;
export type OfferedAmounts = { audited: boolean; total: number | null; infra: number | null; maintenance: number | null };

/** The three amounts of each of these years in ₹ lakh, for the quality cell to take; a year with no head typed is not in it. */
export async function offeredAmounts(schoolId: string, years: readonly number[]): Promise<Map<number, OfferedAmounts>> {
  const rows = await db.yearAccount.findMany({ where: { schoolId, year: { in: [...years] } }, select: { year: true, linesJson: true, auditedOn: true } });
  return new Map(rows.flatMap((r): [number, OfferedAmounts][] => {
    const lines = yearLinesOf(r.linesJson);
    if (!Object.keys(lines).length) return [];
    const a = accreditationAmounts(lines);
    const [infra, maintenance] = [a.infra, a.maintenance].map((x) => (x.paise === null ? null : lakhs(x.paise)));
    // Two parts rounded up can pass a whole rounded down by a hundredth of a lakh, and the form refuses parts above their whole.
    const total = a.total.paise === null ? null : Math.max(lakhs(a.total.paise), Math.round(((infra ?? 0) + (maintenance ?? 0)) * 100) / 100);
    return [[r.year, { audited: r.auditedOn !== null, total, infra: infra!, maintenance: maintenance! }]];
  }));
}
