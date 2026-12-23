import { createHash } from "node:crypto";
import {
  COMPONENT_KIND,
  ESI_RATES,
  HALF_OF_PAY_FROM,
  PF_RATES,
  PT_SLABS,
  ratesOn,
  STATUTORY_CODES,
  WAGES_BY_THE_CODE_FROM,
  WAGES_LEFT_OUT,
  type PayslipLine,
  type PfPension,
  type PtState,
  type SalaryComponentCode,
  type SalaryFormula,
} from "@edulink/contracts";

/**
 * The payroll's arithmetic, with no database: what a month pays one person,
 * the loss of pay a month's register and leave come to, and the digest a
 * locked run is held to. Pure so the suite can prove each rule against the
 * coded rates, and so data:audit recomputes what payroll.ts stored with the
 * very same functions.
 *
 * ALL MONEY IS INTEGER PAISE, rounded to the paisa at each line (ESI to the
 * rupee upwards, as ESIC rounds, and the provident fund to the nearest rupee,
 * as its scheme says). Proration is by calendar day: a month of
 * thirty days with two days' loss of pay pays 28/30 of each earning, which
 * is how most Indian payrolls count; half days are kept as halves.
 */

/** `notWages`: the office has said that this special or other earning is not wages. */
export type ComponentInput = { code: SalaryComponentCode; label: string; formula: SalaryFormula; value: number; notWages?: boolean };
export type StatutorySettings = { pfEnabled: boolean; pfOnFullBasic: boolean; esiEnabled: boolean; ptState: PtState };
/** A salary that paid the first days of the month, up to the day before `until`: a new one began inside the month. */
export type EarlierPay = { until: string; basicPaise: number; components: ComponentInput[]; overrides: Partial<Record<SalaryComponentCode, number>> };
export type SlipInput = {
  /** "2026-09": the ESI and PT rates in force on its first day apply, and each day's own provident fund ceiling. */
  month: string;
  daysInMonth: number;
  /** Days without pay, in halves. */
  lopHalfDays: number;
  basicPaise: number;
  /** The structure's lines with the person's overrides applied (an override replaces a FIXED value, or a percentage's result). */
  components: ComponentInput[];
  overrides: Partial<Record<SalaryComponentCode, number>>;
  /** The salaries that paid the month's days before this one began, oldest first. */
  earlier?: EarlierPay[];
  settings: StatutorySettings;
  /** "F" takes the women's PT slab; anything else the men's. */
  gender: string | null;
  arrearsPaise: number;
  /** How much of the arrears is wages, once the office has said; until then all of it is taken to be. */
  arrearsWagesPaise?: number | null;
  /** Covered by State insurance earlier in this contribution period, so covered to its end whatever the pay is now. */
  insuredEarlier?: boolean;
  /** False where the law's limit on a month's deductions does not reach: a Government establishment. */
  halfRule?: boolean;
  /** The accountant's TDS for this month, which wins over the structure's. */
  tdsOverridePaise: number | null;
  /** Recorded advances still owed, oldest first, each with what this month may recover. */
  advances: { id: string; instalmentPaise: number }[];
  /** What the provident fund reads beside the wages. Left out, the person is in the fund and in its pension scheme all month. */
  pf?: { days?: PfDay[]; standings?: PfStanding[]; birthKey?: string | null; arrears?: PfArrears | null };
};
export type SlipFigures = { lines: PayslipLine[]; grossPaise: number; deductionsPaise: number; employerPaise: number; netPaise: number };

const bp = (paise: number, basisPoints: number) => Math.round((paise * basisPoints) / 10_000);
/** Up to the next whole rupee, in paise: ESIC's rounding. */
const ceilRupee = (paise: number) => Math.ceil(paise / 100) * 100;

/** Calendar days in "YYYY-MM". */
export function daysInMonthOf(month: string): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Every date key of "YYYY-MM". */
export function dayKeysOf(month: string): string[] {
  const n = daysInMonthOf(month);
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

/** The words a line is printed with when the structure gives none: a dictionary key's tail under `payroll.code*`. */
export const CODE_LABEL_KEY: Record<PayslipLine["code"], string> = {
  BASIC: "payroll.codeBasic",
  HRA: "payroll.codeHra",
  DA: "payroll.codeDa",
  CONVEYANCE: "payroll.codeConveyance",
  SPECIAL: "payroll.codeSpecial",
  OTHER_EARNING: "payroll.codeOtherEarning",
  PF_EMPLOYEE: "payroll.codePfEmployee",
  PF_EMPLOYER: "payroll.codePfEmployer",
  ESI_EMPLOYEE: "payroll.codeEsiEmployee",
  ESI_EMPLOYER: "payroll.codeEsiEmployer",
  PT: "payroll.codePt",
  TDS: "payroll.codeTds",
  ADVANCE: "payroll.codeAdvance",
  OTHER_DEDUCTION: "payroll.codeOtherDeduction",
  ARREARS: "payroll.codeArrears",
  PF_EMPLOYEE_ARREARS: "payroll.codePfEmployeeArrears",
  PF_EMPLOYER_ARREARS: "payroll.codePfEmployerArrears",
};

/** Professional tax on a month's gross under the state's slab. */
export function professionalTax(grossPaise: number, state: PtState, gender: string | null, month: string): number {
  if (state === "NONE") return 0;
  const table = ratesOn(PT_SLABS.filter((s) => s.state === state), `${month}-01`);
  if (!table) return 0;
  const slabs = gender === "F" ? table.women : table.men;
  const february = month.endsWith("-02");
  for (const slab of slabs) if (slab.upToPaise === null || grossPaise <= slab.upToPaise) return february ? slab.februaryPaise : slab.monthlyPaise;
  return 0;
}

/* ------------------------------------------------------ the provident fund */

/** One day of the month as the fund reads it: on the roll or not, and how many of its two halves went unpaid. */
export type PfDay = { onRoll: boolean; lostHalves: number };
/** Some of a month's wages, and what a full month of it came to on each day's own salary; left out, every day was paid alike. */
export type WagePart = { paise: number; daily?: number[] };
/** What a salary says from its own day on: whether it carries provident fund (and which of the two shares; left out, both), and the person's place in the pension scheme (null: the office has not said). */
export type PfStanding = { from: string; inFund: boolean; pension: PfPension | null; shares?: ("PF_EMPLOYEE" | "PF_EMPLOYER")[] };
/** A month's pay as the fund reads it: the part that is wages in itself, and the whole. */
export type PayBase = { counted: number; total: number };
/**
 * Arrears paid in a later month, by the months they belong to: each month's pay as it stood, and with its arrears;
 * the days its slip counted, and whether it was contributed on the whole wages, where the slip says so. Where its days
 * were not paid alike, `parts` is the pay as it stood by its days, and `daily` what the arrears add to each. `taken`:
 * what no slip said and was taken, for the arrears line to say; `split`: what of the arrears is each month's, where they
 * are not all alike, for the line to keep.
 */
export type PfArrears = { from: string; to: string; months: { month: string; before: PayBase; after: PayBase; parts?: WagePart[]; daily?: number[]; days?: PfDay[]; onWhole?: boolean }[]; taken?: NonNullable<PayslipLine["pfTaken"]>; split?: NonNullable<PayslipLine["months"]> };
/** The wages and the shares for one month or one payment of arrears: whole rupees, kept in paise as every figure here is. */
export type PfShares = { epfWage: number; epsWage: number; edliWage: number; employee: number; employer: number; pension: number };
export type PfArrearsShares = PfShares & { months: ({ month: string } & PfShares)[] };

/** `num / den` paise to the nearest whole rupee, fifty paise up, as the scheme rounds. In integers, so that no half is lost to a float. */
const nearestRupee = (num: bigint, den: bigint) => Number((2n * num + 100n * den) / (200n * den)) * 100;

/** The pay the fund reads out of a slip's lines. The month's arrears are left out: they are other months' wages. */
export function payBaseOf(lines: readonly PayslipLine[], which: "paise" | "fullPaise" = "paise"): PayBase {
  const pay = { counted: 0, total: 0 };
  for (const l of lines) {
    if (l.kind !== "EARNING" || l.code === "ARREARS") continue;
    pay.total += l[which];
    if (!l.notWages && !(WAGES_LEFT_OUT as readonly string[]).includes(l.code)) pay.counted += l[which];
  }
  return pay;
}

/**
 * The fund's wages out of a month's pay: basic, dearness allowance and whatever else counts, and never less than half
 * of the whole, because house rent, conveyance and the other payments left out are added back where they pass half
 * (HALF_OF_PAY_FROM in the contracts says from when, and by what law).
 */
export const fundWages = (month: string, pay: PayBase): number => (month < HALF_OF_PAY_FROM ? pay.counted : Math.max(pay.counted, Math.round(pay.total / 2)));

/**
 * A month's wages by the days that earned them, `daily` being a full month's pay on each day's own salary: what counts
 * in itself by what counted on the day, and what the half of the pay adds back by the days whose own pay is left out
 * beyond its half. The half is asked once, of the whole month, so the parts come to fundWages to the paisa.
 */
export function wagePartsOf(month: string, pay: PayBase, daily?: PayBase[]): WagePart[] {
  const added = fundWages(month, pay) - pay.counted;
  return [{ paise: pay.counted, daily: daily?.map((d) => d.counted) }, ...(added > 0 ? [{ paise: added, daily: daily?.map((d) => Math.max(0, d.total - 2 * d.counted)) }] : [])];
}

/** A full month's pay on each day's own salary, read out of a slip's lines; undefined where one salary paid the month. */
export function dailyPayOf(month: string, lines: readonly PayslipLine[]): PayBase[] | undefined {
  if (!lines.some((l) => l.parts)) return undefined;
  return dayKeysOf(month).map((key) => payBaseOf(lines.map((l) => ({ ...l, fullPaise: l.parts?.find((p) => key <= p.to)?.fullPaise ?? l.fullPaise })), "fullPaise"));
}

/**
 * The wages State insurance and the limit on deductions read, from the day the Codes came into force; before that the
 * whole pay. The definition is the fund's own; only the day from which it is counted here differs (HALF_OF_PAY_FROM).
 */
export const wagesByTheCode = (month: string, pay: PayBase): number => (`${month}-01` < WAGES_BY_THE_CODE_FROM ? pay.total : Math.max(pay.counted, Math.round(pay.total / 2)));

/** A slip's pay with its arrears, which are wages of the month they are paid in for State insurance and for the limit on deductions. */
const payWithArrears = (lines: readonly PayslipLine[], arrearsPaise: number, arrearsWagesPaise: number | null | undefined): PayBase => {
  const pay = payBaseOf(lines);
  return { counted: pay.counted + Math.min(arrearsWagesPaise ?? arrearsPaise, arrearsPaise), total: pay.total + arrearsPaise };
};

/** The most a month's deductions may come to, half of its wages (Code on Wages, 2019, section 18(3)); null before the Code. */
export function deductionLimit(month: string, lines: readonly PayslipLine[], arrearsPaise: number, arrearsWagesPaise: number | null | undefined): number | null {
  if (`${month}-01` < WAGES_BY_THE_CODE_FROM) return null;
  return Math.floor(wagesByTheCode(month, payWithArrears(lines, arrearsPaise, arrearsWagesPaise)) / 2);
}

/** The contribution period of State insurance a month falls in: April to September, or October to March. */
export function insurancePeriodOf(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  if (m >= 4 && m <= 9) return { from: `${y}-04`, to: `${y}-09` };
  const start = m >= 10 ? y : y - 1;
  return { from: `${start}-10`, to: `${start + 1}-03` };
}

/** Whether a full month's pay is within State insurance's limit for that month. */
export const withinInsurance = (month: string, pay: PayBase): boolean => wagesByTheCode(month, pay) <= ratesOn(ESI_RATES, `${month}-01`)!.wageLimitPaise;

/** The salary that speaks for a day: the latest from on or before it. The first speaks for the days before it too, as it pays them. */
function standingOn(standings: PfStanding[] | undefined, day: string): PfStanding | null {
  let found = standings?.[0] ?? null;
  for (const s of standings ?? []) if (s.from <= day && s.from >= found!.from) found = s;
  return found;
}

/** Whether a salary that spoke for one of these months' days carries this share of the fund. */
const sharedIn = (standings: PfStanding[] | undefined, months: string[], code: "PF_EMPLOYEE" | "PF_EMPLOYER") =>
  Boolean(standings?.length) &&
  months.some((month) =>
    dayKeysOf(month).some((day) => {
      const s = standingOn(standings, day)!;
      return s.inFund && (!s.shares || s.shares.includes(code));
    }),
  );

/** The day from which the pension scheme takes no more for somebody: the day they turn 58, or 60 where they have put their pension off. */
export const pensionEndsOn = (birthKey: string, place: PfPension | null = null): string => `${Number(birthKey.slice(0, 4)) + (place === "DEFERRED" ? 60 : 58)}${birthKey.slice(4)}`;

function sharesOn(epfWage: number, epsWage: number, edliWage: number, on: string): PfShares {
  const rates = ratesOn(PF_RATES, on)!;
  const of = (wage: number, basisPoints: number) => nearestRupee(BigInt(wage) * BigInt(basisPoints), 10_000n);
  const employer = of(epfWage, rates.employerBp);
  // The pension's part comes out of the employer's share: what is left of it, the difference, is the member's own.
  return { epfWage, epsWage, edliWage, employee: of(epfWage, rates.employeeBp), employer, pension: Math.min(employer, of(epsWage, rates.epsBp)) };
}

/**
 * One month's provident fund on the month's wages.
 *
 * THE MONTH IS READ BY ITS DAYS. The ceiling rose on 17 September 2026, a person may come into the fund on a day
 * inside a month, and the pension share stops on the day they turn 58 (or 60); so the wages are divided over the days on the
 * roll, by the days paid and by what each day's own salary earned, and each part is held to its own ceiling, taken for
 * the same share of the month. EPFO works September 2026 out this way (questions 7 and 9 of its answers on the new
 * ceiling): on Rs 20,000 it counts Rs 8,000 of the first sixteen days, 16/30 of Rs 15,000, and Rs 9,333.33 of the
 * fourteen after. In a month with one ceiling and one standing this is the wages up to the ceiling: a ceiling is the
 * month's, and is cut neither for somebody who joined or left inside the month nor where the salary changed.
 */
export function providentFund(input: { month: string; wagesPaise: number | WagePart[]; onWhole: boolean; days?: PfDay[]; standings?: PfStanding[]; birthKey?: string | null }): PfShares {
  const days = dayKeysOf(input.month)
    .map((key, at) => ({ key, at, onRoll: input.days?.[at]?.onRoll ?? true, paid: 2 - (input.days?.[at]?.lostHalves ?? 0) }))
    .filter((d) => d.onRoll);
  const paid = days.reduce((a, d) => a + d.paid, 0);
  if (!paid) return { epfWage: 0, epsWage: 0, edliWage: 0, employee: 0, employer: 0, pension: 0 };
  const ceilingOn = (key: string) => ratesOn(PF_RATES, key)!.wageCeilingPaise;
  const inFund = (key: string) => standingOn(input.standings, key)?.inFund ?? true;
  const inPension = (key: string) => {
    const place = standingOn(input.standings, key)?.pension ?? null;
    return inFund(key) && place !== "OUT" && !(input.birthKey && key >= pensionEndsOn(input.birthKey, place));
  };
  // Each part of the wages goes over the days that earned it; one that no paid day is said to have earned, over all alike.
  const wages = (typeof input.wagesPaise === "number" ? [{ paise: input.wagesPaise }] : input.wagesPaise).map(({ paise, daily }: WagePart) => {
    const own = days.map((d) => BigInt(d.paid) * BigInt(daily?.[d.at] ?? 1));
    const weights = own.some((w) => w > 0n) ? own : days.map((d) => BigInt(d.paid));
    return { paise: BigInt(paise), weights, all: weights.reduce((a, w) => a + w, 0n) };
  });
  // Everything over one bottom, in integers past what a number holds, so that nothing is rounded before the sum.
  const bottom = wages.reduce((a, w) => a * w.all, BigInt(days.length));
  const earnedOn = (i: number) => wages.reduce((a, w) => a + (w.paise * w.weights[i]! * bottom) / w.all, 0n);
  const wageOver = (counts: (key: string) => boolean, whole: boolean) => {
    const spans = new Map<number, { earned: bigint; days: bigint }>();
    for (const [i, d] of days.entries()) {
      if (!counts(d.key)) continue;
      const span = spans.get(ceilingOn(d.key)) ?? { earned: 0n, days: 0n };
      spans.set(ceilingOn(d.key), { earned: span.earned + earnedOn(i), days: span.days + 1n });
    }
    let sum = 0n;
    for (const [ceiling, span] of spans) {
      const held = (BigInt(ceiling) * span.days * bottom) / BigInt(days.length);
      sum += whole || span.earned < held ? span.earned : held;
    }
    return nearestRupee(sum, bottom);
  };
  const epfWage = wageOver(inFund, input.onWhole);
  const last = days.filter((d) => inFund(d.key)).at(-1)?.key;
  return sharesOn(epfWage, wageOver(inPension, false), last ? Math.min(epfWage, ceilingOn(last)) : 0, days.at(-1)!.key);
}

/**
 * The provident fund on arrears: for each month they belong to, what the fund counts with them less what it had
 * counted without them, each held to that month's own ceiling. Every month is a contribution of its own, rounded by
 * itself, since the fund's portal may ask for one month at a time; the payment is their sum. A month already at its
 * ceiling adds nothing. (EPFO has not said which ceiling arrears take. That it is the ceiling of the month they were
 * earned in is a reading: its answer 15 on the return calls them contributions of those months, and the pension scheme
 * counts wages by the ceiling of their own time.)
 */
export function providentFundOnArrears(input: { arrears: PfArrears; onWhole: boolean; standings?: PfStanding[]; birthKey?: string | null }): PfArrearsShares {
  const months = input.arrears.months.flatMap((m) => {
    const on = (wagesPaise: WagePart[]) => providentFund({ month: m.month, wagesPaise, onWhole: m.onWhole ?? input.onWhole, days: m.days, standings: input.standings, birthKey: input.birthKey });
    const stood = m.parts ?? [{ paise: fundWages(m.month, m.before) }];
    const before = on(stood);
    const after = on([...stood, { paise: fundWages(m.month, m.after) - fundWages(m.month, m.before), daily: m.daily }]);
    const more = (k: "epfWage" | "epsWage" | "edliWage") => Math.max(0, after[k] - before[k]);
    return more("epfWage") ? [{ month: m.month, ...sharesOn(more("epfWage"), more("epsWage"), more("edliWage"), `${m.month}-01`) }] : [];
  });
  const sum = (k: keyof PfShares) => months.reduce((a, m) => a + m[k], 0);
  return { epfWage: sum("epfWage"), epsWage: sum("epsWage"), edliWage: sum("edliWage"), employee: sum("employee"), employer: sum("employer"), pension: sum("pension"), months };
}

/* ------------------------------------------- a salary that begins inside the month */

type Pay = Pick<SlipInput, "basicPaise" | "components" | "overrides">;
/** Some days of the month on one salary: how many, how much of the month's paid halves is theirs, and whether the person was on the roll on any of them. */
type Stretch = { pay: Pay; from: string; to: string; days: number; paidShare: number; onRoll: boolean };

/** A salary's earnings, BASIC first and always there. */
function earningsOf(pay: Pay): ComponentInput[] {
  const earnings = pay.components.filter((c) => COMPONENT_KIND[c.code] === "EARNING").sort((a, b) => (a.code === "BASIC" ? -1 : b.code === "BASIC" ? 1 : 0));
  return earnings.some((c) => c.code === "BASIC") ? earnings : [{ code: "BASIC", label: "", formula: "FIXED", value: 0 }, ...earnings];
}
/** Two salaries' earnings are one line where the slip calls them the same thing. */
const earningKey = (c: ComponentInput) => (c.code === "BASIC" ? "BASIC" : `${c.code}|${c.label}|${c.notWages ? 1 : 0}`);

/** A full month of one earning on a salary; nothing where the salary does not have it. */
function fullOf(pay: Pay, earning: ComponentInput): number {
  const basic = pay.overrides.BASIC ?? pay.basicPaise;
  if (earning.code === "BASIC") return basic;
  const c = pay.components.find((x) => COMPONENT_KIND[x.code] === "EARNING" && earningKey(x) === earningKey(earning));
  if (!c) return 0;
  return pay.overrides[c.code] ?? (c.formula === "PERCENT_OF_BASIC" ? bp(basic, c.value) : c.formula === "FIXED" ? c.value : 0);
}

/** A full month's pay on a salary, as the wages are read out of it. */
export function fullPayOf(pay: Pay): PayBase {
  return payBaseOf(earningsOf(pay).map((c) => ({ code: c.code, kind: "EARNING", label: "", paise: fullOf(pay, c), fullPaise: 0, ...(c.notWages ? { notWages: true as const } : {}) })));
}

/** What the first `n` parts come to, rounded once: a part is the difference between two of these, so the parts add up to the whole. */
const upToOf = (fulls: number[], shares: number[], of: number) => (n: number) => Math.round(fulls.slice(0, n).reduce((a, f, i) => a + f * shares[i]!, 0) / of);

/**
 * How much of a month's paid halves each of its `count` days has, as weights. The days lost are the ones named; where
 * the slip gives them no days (the office's own figure), the paid ones are spread evenly over the days on the roll, and
 * the ones past those, for somebody paid before the joining day on record, over the other days of the month.
 */
export function paidWeights(days: PfDay[] | undefined, count: number, paidHalves: number): number[] {
  const all = Array.from({ length: count }, (_, i) => days?.[i] ?? { onRoll: true, lostHalves: 0 });
  if (all.reduce((a, d) => a + d.lostHalves, 0) === 2 * count - paidHalves) return all.map((d) => 2 - d.lostHalves);
  const off = all.filter((d) => !d.onRoll).length;
  const past = paidHalves - 2 * (count - off);
  return all.map((d) => (past > 0 ? (d.onRoll ? 2 * off : past) : d.onRoll ? 1 : 0));
}

/** The month cut where a new salary began, each stretch with its own days and its share of the paid ones. */
function stretchesOf(input: SlipInput, keys: string[], paidHalves: number): Stretch[] {
  const cuts = (input.earlier ?? []).filter((e) => e.until > keys[0]!);
  const pays: { pay: Pay; until: string }[] = [...cuts.map((e) => ({ pay: e, until: e.until })), { pay: input, until: "9999-12-31" }];
  const weights = paidWeights(input.pf?.days, keys.length, paidHalves);
  const all = weights.reduce((a, w) => a + w, 0);
  let at = 0;
  return pays.map(({ pay, until }) => {
    const from = at;
    while (at < keys.length && keys[at]! < until) at += 1;
    const mine = weights.slice(from, at).reduce((a, w) => a + w, 0);
    return { pay, from: keys[from]!, to: keys[at - 1]!, days: at - from, paidShare: all ? (mine * paidHalves) / all : 0, onRoll: keys.slice(from, at).some((_, i) => input.pf?.days?.[from + i]?.onRoll ?? true) };
  });
}

/**
 * The day of the rules a slip is worked out by, written on its basic pay. A draft that names another day, or none, was
 * worked out by older rules: it is marked, and cannot be locked until it is drawn again.
 */
export const PAY_RULES = "2026-12-22";
export const onPayRules = (lines: readonly PayslipLine[]): boolean => lines.some((l) => l.code === "BASIC" && l.rules === PAY_RULES);

/**
 * One person's month. Earnings are prorated by the days paid; FIXED
 * deductions are not; a percentage deduction is of what was earned. PF is
 * on the month's wages as earned (fundWages), stopped at the ceiling unless
 * the school contributes on the whole, for the days a salary carried it, and
 * on arrears by their own months;
 * ESI applies while the month's wages are within the limit, and to the end of
 * a contribution period it has begun in; PT by the slab. An advance's
 * instalment is cut so that all deductions stay within half of the wages, and
 * its rest waits for later months; what the law itself takes is never cut. A
 * TDS or other deduction can still take the net below nothing, and the run
 * refuses to lock while it does.
 *
 * A SALARY THAT BEGINS INSIDE THE MONTH pays from its own day, and the one
 * before it the days before: each line is one sum rounded once, and its parts
 * are cut from the running total, so that they add up to it to the paisa.
 */
export function computeSlip(input: SlipInput): SlipFigures {
  const on = `${input.month}-01`;
  const esi = ratesOn(ESI_RATES, on)!;
  const keys = dayKeysOf(input.month);
  const fullDays = 2 * input.daysInMonth;
  const lop = Math.min(Math.max(0, input.lopHalfDays), fullDays);
  const prorate = (paise: number) => Math.round((paise * (fullDays - lop)) / fullDays);
  const has = (code: SalaryComponentCode) => input.components.some((c) => c.code === code);
  const label = (c: ComponentInput) => c.label;
  const override = (code: SalaryComponentCode) => input.overrides[code];

  const lines: PayslipLine[] = [];
  // Earnings, BASIC first: each stretch of the month on the salary of its own days, the last on the salary in force at its end.
  const stretches = stretchesOf(input, keys, fullDays - lop);
  const nowEarnings = earningsOf(input);
  const now = new Set(nowEarnings.map(earningKey));
  const gone = new Map(stretches.flatMap((s) => earningsOf(s.pay).filter((c) => !now.has(earningKey(c)))).map((c) => [earningKey(c), c]));
  let basicEarned = 0;
  for (const c of [...nowEarnings, ...gone.values()]) {
    const fulls = stretches.map((s) => fullOf(s.pay, c));
    const full = fulls.at(-1)!;
    const same = fulls.every((f) => f === full);
    // By the calendar for the full month, by the days paid for the month itself.
    const wholeUpTo = upToOf(fulls, stretches.map((s) => s.days), input.daysInMonth);
    const paidUpTo = upToOf(fulls, stretches.map((s) => s.paidShare), fullDays);
    const paise = same ? prorate(full) : paidUpTo(stretches.length);
    if (c.code === "BASIC") basicEarned = paise;
    const parts = same ? null : stretches.map((s, i) => ({ from: s.from, to: s.to, fullPaise: fulls[i]!, paise: paidUpTo(i + 1) - paidUpTo(i) }));
    lines.push({ code: c.code, kind: "EARNING", label: label(c), paise, fullPaise: same ? full : wholeUpTo(stretches.length), ...(c.notWages ? { notWages: true } : {}), ...(c.code === "BASIC" ? { rules: PAY_RULES } : {}), ...(parts ? { parts } : {}) });
  }
  if (input.arrearsPaise > 0) lines.push({ code: "ARREARS", kind: "EARNING", label: "", paise: input.arrearsPaise, fullPaise: input.arrearsPaise, ...(input.pf?.arrears?.taken?.length ? { pfTaken: input.pf.arrears.taken } : {}), ...(input.pf?.arrears?.split ? { months: input.pf.arrears.split } : {}) });
  const grossPaise = lines.reduce((a, l) => a + l.paise, 0);

  // Statutory.
  const deductions: PayslipLine[] = [];
  const employer: PayslipLine[] = [];
  const fundOf = { onWhole: input.settings.pfOnFullBasic, standings: input.pf?.standings, birthKey: input.pf?.birthKey };
  const mine = (s: PfShares) => ({ paise: s.employee, basePaise: s.epfWage, edliBasePaise: s.edliWage });
  const theirs = (s: PfShares) => ({ paise: s.employer, basePaise: s.epfWage, epsBasePaise: s.epsWage, epsPaise: s.pension });
  if (input.settings.pfEnabled) {
    const month = providentFund({ month: input.month, wagesPaise: wagePartsOf(input.month, payBaseOf(lines), dailyPayOf(input.month, lines)), days: input.pf?.days, ...fundOf });
    // The month's last salary may carry no fund while an earlier one of the month did: its days still pay their share.
    const inMonth = (code: "PF_EMPLOYEE" | "PF_EMPLOYER") => has(code) || (month.epfWage > 0 && sharedIn(input.pf?.standings, [input.month], code));
    if (inMonth("PF_EMPLOYEE")) deductions.push({ code: "PF_EMPLOYEE", kind: "DEDUCTION", label: "", fullPaise: month.employee, ...mine(month) });
    if (inMonth("PF_EMPLOYER")) employer.push({ code: "PF_EMPLOYER", kind: "EMPLOYER_CONTRIBUTION", label: "", fullPaise: month.employer, ...theirs(month) });
    const late = input.pf?.arrears;
    const due = late ? providentFundOnArrears({ arrears: late, ...fundOf }) : null;
    if (late && due?.epfWage) {
      const span = { fromMonth: late.from, toMonth: late.to };
      const then = (code: "PF_EMPLOYEE" | "PF_EMPLOYER") => has(code) || sharedIn(input.pf?.standings, due.months.map((m) => m.month), code);
      if (then("PF_EMPLOYEE")) deductions.push({ code: "PF_EMPLOYEE_ARREARS", kind: "DEDUCTION", label: "", fullPaise: due.employee, ...mine(due), ...span, months: due.months.map((m) => ({ month: m.month, ...mine(m) })) });
      if (then("PF_EMPLOYER")) employer.push({ code: "PF_EMPLOYER_ARREARS", kind: "EMPLOYER_CONTRIBUTION", label: "", fullPaise: due.employer, ...theirs(due), ...span, months: due.months.map((m) => ({ month: m.month, ...theirs(m) })) });
    }
  }
  // TA-292: cover is decided on the full month's rate of wages (the earnings before loss of pay, arrears left out), so
  // unpaid days or a month's arrears do not switch it on or off; the contribution is worked on what was earned.
  // A salary that ended before the person joined never paid them, and covers nobody.
  const held = stretches.filter((s) => s.onRoll);
  const inLimit = (held.length ? held : stretches).map((s) => withinInsurance(input.month, fullPayOf(s.pay)));
  const esiCovered = input.settings.esiEnabled && grossPaise > 0 && (inLimit.includes(true) || Boolean(input.insuredEarlier));
  if (esiCovered) {
    const wages = wagesByTheCode(input.month, payWithArrears(lines, input.arrearsPaise, input.arrearsWagesPaise));
    // The pay has passed the limit inside the period: covered to its end all the same.
    const cover = { basePaise: wages, ...(inLimit.at(-1) ? {} : { coveredTo: insurancePeriodOf(input.month).to }) };
    if (has("ESI_EMPLOYEE")) {
      const ee = ceilRupee((wages * esi.employeeBp) / 10_000);
      deductions.push({ code: "ESI_EMPLOYEE", kind: "DEDUCTION", label: "", paise: ee, fullPaise: ee, ...cover });
    }
    if (has("ESI_EMPLOYER")) {
      const er = ceilRupee((wages * esi.employerBp) / 10_000);
      employer.push({ code: "ESI_EMPLOYER", kind: "EMPLOYER_CONTRIBUTION", label: "", paise: er, fullPaise: er, ...cover });
    }
  }
  if (has("PT")) {
    const pt = professionalTax(grossPaise, input.settings.ptState, input.gender, input.month);
    if (pt > 0) deductions.push({ code: "PT", kind: "DEDUCTION", label: "", paise: pt, fullPaise: pt });
  }
  // The structure's own deductions.
  const ownDeduction = (c: ComponentInput) => {
    const set = override(c.code);
    if (set !== undefined) return set;
    if (c.formula === "FIXED") return c.value;
    if (c.formula === "PERCENT_OF_BASIC") return bp(basicEarned, c.value);
    return bp(grossPaise, c.value);
  };
  for (const c of input.components) {
    if (c.code === "TDS") {
      const tds = input.tdsOverridePaise ?? ownDeduction(c);
      if (tds > 0) deductions.push({ code: "TDS", kind: "DEDUCTION", label: label(c), paise: tds, fullPaise: tds });
    } else if (c.code === "OTHER_DEDUCTION") {
      const v = ownDeduction(c);
      if (v > 0) deductions.push({ code: "OTHER_DEDUCTION", kind: "DEDUCTION", label: label(c), paise: v, fullPaise: v });
    }
  }
  // A TDS the accountant gave for a person whose structure has no TDS line still applies.
  if (!has("TDS") && input.tdsOverridePaise && input.tdsOverridePaise > 0) deductions.push({ code: "TDS", kind: "DEDUCTION", label: "", paise: input.tdsOverridePaise, fullPaise: input.tdsOverridePaise });
  // Advances last, never past what is left, and never past half of the wages with everything above them: the rest of an
  // instalment waits for later months.
  const taken = deductions.reduce((a, l) => a + l.paise, 0);
  const limit = input.halfRule === false ? null : deductionLimit(input.month, lines, input.arrearsPaise, input.arrearsWagesPaise);
  let room = Math.min(grossPaise, limit ?? grossPaise) - taken;
  for (const adv of input.advances) {
    const take = Math.max(0, Math.min(adv.instalmentPaise, room));
    const later = limit === null ? 0 : adv.instalmentPaise - take;
    // An instalment put off whole keeps its line, at nothing, so that the slip says so.
    if (take <= 0 && later <= 0) continue;
    deductions.push({ code: "ADVANCE", kind: "DEDUCTION", label: "", paise: take, fullPaise: adv.instalmentPaise, advanceId: adv.id, ...(later ? { laterPaise: later } : {}) });
    room -= take;
  }
  lines.push(...deductions, ...employer);
  const deductionsPaise = deductions.reduce((a, l) => a + l.paise, 0);
  const employerPaise = employer.reduce((a, l) => a + l.paise, 0);
  return { lines, grossPaise, deductionsPaise, employerPaise, netPaise: grossPaise - deductionsPaise };
}

/** What a line list adds up to — the check data:audit runs on every stored slip. */
export function totalsOf(lines: PayslipLine[]): { grossPaise: number; deductionsPaise: number; employerPaise: number; netPaise: number } {
  const sum = (kind: PayslipLine["kind"]) => lines.filter((l) => l.kind === kind).reduce((a, l) => a + l.paise, 0);
  const grossPaise = sum("EARNING");
  const deductionsPaise = sum("DEDUCTION");
  return { grossPaise, deductionsPaise, employerPaise: sum("EMPLOYER_CONTRIBUTION"), netPaise: grossPaise - deductionsPaise };
}

/** A full month's gross for a salary, with no day lost and no arrears: the lists' "monthly gross". */
export function monthlyGross(basicPaise: number, components: ComponentInput[], overrides: Partial<Record<SalaryComponentCode, number>>): number {
  let total = overrides.BASIC ?? basicPaise;
  const basic = total;
  for (const c of components) {
    if (COMPONENT_KIND[c.code] !== "EARNING" || c.code === "BASIC") continue;
    total += overrides[c.code] ?? (c.formula === "PERCENT_OF_BASIC" ? bp(basic, c.value) : c.formula === "FIXED" ? c.value : 0);
  }
  return total;
}

export const isStatutory = (code: SalaryComponentCode) => STATUTORY_CODES.includes(code);

/* --------------------------------------------------------- loss of pay */

export type DayFacts = {
  /** The person was on the roll that day (joined, not yet left). */
  employed: boolean;
  /** A day the school works: not a Sunday or a closing holiday. */
  working: boolean;
  /** What the staff register says, if anything. */
  status: "PRESENT" | "LATE" | "HALF_DAY" | "ABSENT" | "ON_LEAVE" | null;
  /** The kind of approved leave covering the day, if any. */
  leaveKind: string | null;
};

/**
 * Half days without pay, one day at a time. A day off the roll costs the
 * whole day, whatever kind of day it was. On a day the school is shut
 * nothing is lost. Otherwise: present or late, nothing; a half day, half;
 * absent, the day — neither where approved paid leave covers it, so that
 * coming in for part of a day's leave costs nothing; on leave (marked,
 * or only the approved leave), nothing — unless the leave is UNPAID; and a
 * day nobody marked is paid, unless unpaid leave covers it. The office sees
 * every figure and may set its own before the lock.
 */
export function lopHalfDaysFor(days: DayFacts[]): number {
  let half = 0;
  for (const d of days) {
    if (!d.employed) {
      half += 2;
      continue;
    }
    if (!d.working) continue;
    const unpaid = d.leaveKind === "UNPAID";
    if (d.status === "PRESENT" || d.status === "LATE") continue;
    if (d.status === "HALF_DAY") half += d.leaveKind && !unpaid ? 0 : 1;
    else if (d.status === "ABSENT") half += d.leaveKind && !unpaid ? 0 : 2;
    else if (unpaid) half += 2;
  }
  return half;
}

/* ----------------------------------------------------------- the digest */

export type DigestSlip = { membershipId: string; daysInMonth: number; lopHalfDays: number; lopOverrideHalfDays: number | null; linesJson: string; grossPaise: number; deductionsPaise: number; employerPaise: number; netPaise: number; arrearsPaise: number; tdsOverridePaise: number | null; arrearsPfPaise?: number | null; arrearsFromMonth?: string | null; arrearsToMonth?: string | null };

/**
 * SHA-256 of a run's slips as they stand, in membership order: taken at the lock, and recomputed by data:audit to
 * prove nothing moved since. What the office said of the arrears joins a slip's row only where it said something, so
 * that a run locked before those columns came keeps the digest it was locked with.
 */
export function slipDigest(slips: DigestSlip[]): string {
  const rows = [...slips]
    .sort((a, b) => (a.membershipId < b.membershipId ? -1 : a.membershipId > b.membershipId ? 1 : 0))
    .map((s) => [s.membershipId, s.daysInMonth, s.lopHalfDays, s.lopOverrideHalfDays, s.linesJson, s.grossPaise, s.deductionsPaise, s.employerPaise, s.netPaise, s.arrearsPaise, s.tdsOverridePaise, ...((s.arrearsPfPaise ?? s.arrearsFromMonth ?? s.arrearsToMonth ?? null) === null ? [] : [s.arrearsPfPaise ?? null, s.arrearsFromMonth ?? null, s.arrearsToMonth ?? null])]);
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

/** Every month from "2026-04" to "2026-06", both among them. */
export function monthsFromTo(from: string, to: string): string[] {
  const at = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1;
  return Array.from({ length: at(to) - at(from) + 1 }, (_, i) => `${Math.floor((at(from) + i) / 12)}-${String(((at(from) + i) % 12) + 1).padStart(2, "0")}`);
}

/** An amount shared over `months`, evenly or by their `weights`, to the paisa: the parts add up to the whole. */
export function splitOver(pay: PayBase, months: number, weights?: number[]): PayBase[] {
  const until = (i: number) => (weights ? weights.slice(0, i).reduce((a, w) => a + w, 0) : i);
  const upTo = (paise: number, i: number) => (i === months ? paise : Math.round((paise * until(i)) / until(months)));
  return Array.from({ length: months }, (_, i) => ({ counted: upTo(pay.counted, i + 1) - upTo(pay.counted, i), total: upTo(pay.total, i + 1) - upTo(pay.total, i) }));
}

/** "2026-27" for any month from April 2026 to March 2027. */
export function financialYearOf(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** The twelve months of "2026-27", April first. */
export function monthsOfFinancialYear(year: string): string[] {
  const start = Number(year.slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((i + 3) % 12) + 1;
    const y = i < 9 ? start : start + 1;
    return `${y}-${String(m).padStart(2, "0")}`;
  });
}
