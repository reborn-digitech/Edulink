/**
 * THE PROVIDENT FUND BY THE RULES OF 2026 (22 December 2026).
 *
 * The ceiling on the wages it is taken on rose from ₹15,000 to ₹25,000 a month on 17 September 2026 (S.O. 5109(E)),
 * and the platform had gone on taking it on ₹15,000. The figures here are not the platform's own: they are the
 * examples the fund and the ministry published, and each case names which.
 *   - EPFO's answers on the new ceiling: question 7, September 2026 worked in two parts for three members of staff
 *     on ₹20,000; question 13, the months from October by wage.
 *   - The Ministry of Labour's answers on the Codes, question 9: ₹60,000 of pay with ₹20,000 of it basic and
 *     dearness allowance counts as ₹30,000 of wages.
 * EPFO prints September's shares to the paisa; the scheme takes each to the nearest rupee, fifty paise up
 * (EPF Scheme 2026, para 18(5)), and so does a slip.
 */
import { describe, expect, it } from "vitest";
import { PF_RATES, ratesOn } from "@edulink/contracts";
import { computeSlip, dayKeysOf, fundWages, monthsFromTo, payBaseOf, providentFund, providentFundOnArrears, splitOver, type ComponentInput, type PfStanding, type SlipInput } from "@/lib/payroll-rules";

const rs = (rupees: number) => Math.round(rupees * 100);
const FIXED = (code: ComponentInput["code"], rupees = 0): ComponentInput => ({ code, label: "", formula: "FIXED", value: rs(rupees) });
const settings = { pfEnabled: true, pfOnFullBasic: false, esiEnabled: false, ptState: "NONE" as const };
const slip = (over: Partial<SlipInput>): SlipInput => ({
  month: "2026-10",
  daysInMonth: 31,
  lopHalfDays: 0,
  basicPaise: rs(20_000),
  components: [FIXED("BASIC"), FIXED("PF_EMPLOYEE"), FIXED("PF_EMPLOYER")],
  overrides: {},
  settings,
  gender: null,
  arrearsPaise: 0,
  tdsOverridePaise: null,
  advances: [],
  ...over,
});
/** A share's four figures in rupees: the member's, the employer's to the pension, the employer's rest, and the insurance wages. */
const inRupees = (s: ReturnType<typeof providentFund>) => ({ epf: s.epfWage / 100, eps: s.epsWage / 100, edli: s.edliWage / 100, member: s.employee / 100, pension: s.pension / 100, rest: (s.employer - s.pension) / 100 });
const line = (s: ReturnType<typeof computeSlip>, code: string) => s.lines.find((l) => l.code === code);

describe("the ceiling, by the day it took effect", () => {
  it("is ₹15,000 to 16 September 2026 and ₹25,000 from the 17th", () => {
    expect(ratesOn(PF_RATES, "2026-09-16")!.wageCeilingPaise).toBe(rs(15_000));
    expect(ratesOn(PF_RATES, "2026-09-17")!.wageCeilingPaise).toBe(rs(25_000));
  });

  it("August 2026 and the months before stay on ₹15,000", () => {
    expect(inRupees(providentFund({ month: "2026-08", wagesPaise: rs(20_000), onWhole: false }))).toEqual({ epf: 15_000, eps: 15_000, edli: 15_000, member: 1_800, pension: 1_250, rest: 550 });
  });

  // EPFO, question 13: wages, the member's share, the pension's part, the rest of the employer's.
  it.each([
    [10_000, 1_200, 833, 367],
    [15_000, 1_800, 1_250, 550],
    [20_000, 2_400, 1_666, 734],
    [25_000, 3_000, 2_083, 917],
  ])("October 2026 on ₹%i: ₹%i from the member, ₹%i to the pension, ₹%i the rest (EPFO, question 13)", (wages, member, pension, rest) => {
    expect(inRupees(providentFund({ month: "2026-10", wagesPaise: rs(wages), onWhole: false }))).toEqual({ epf: wages, eps: wages, edli: wages, member, pension, rest });
  });

  it("October 2026 on ₹35,000, never in the pension scheme: ₹3,000 and ₹3,000, nothing to the pension (EPFO, question 13)", () => {
    const standings: PfStanding[] = [{ from: "2020-06-01", inFund: true, pension: "OUT" }];
    expect(inRupees(providentFund({ month: "2026-10", wagesPaise: rs(35_000), onWhole: false, standings }))).toEqual({ epf: 25_000, eps: 0, edli: 25_000, member: 3_000, pension: 0, rest: 3_000 });
  });
});

describe("September 2026 in two parts, on ₹20,000 (EPFO, question 7)", () => {
  const september = (onWhole: boolean, standings?: PfStanding[]) => inRupees(providentFund({ month: "2026-09", wagesPaise: rs(20_000), onWhole, standings }));

  it("A, who joins the fund on the 17th: ₹9,333.33 of wages, ₹1,120 from the member, ₹777.47 to the pension, ₹342.53 the rest", () => {
    expect(september(false, [{ from: "2026-04-01", inFund: false, pension: null }, { from: "2026-09-17", inFund: true, pension: "IN" }])).toEqual({ epf: 9_333, eps: 9_333, edli: 9_333, member: 1_120, pension: 777, rest: 343 });
  });

  it("B, in the fund on the whole wages and in the pension scheme only from the 17th: ₹2,400, ₹777.47 and ₹1,622.53", () => {
    expect(september(true, [{ from: "2026-04-01", inFund: true, pension: "OUT" }, { from: "2026-09-17", inFund: true, pension: "IN" }])).toEqual({ epf: 20_000, eps: 9_333, edli: 20_000, member: 2_400, pension: 777, rest: 1_623 });
  });

  it("C, held to ₹15,000 until the 16th: ₹17,333.33 of wages, ₹2,080, ₹1,443.87 and ₹636.13", () => {
    expect(september(false)).toEqual({ epf: 17_333, eps: 17_333, edli: 17_333, member: 2_080, pension: 1_444, rest: 636 });
  });

  it("wages within the old ceiling are not cut in either part", () => {
    expect(inRupees(providentFund({ month: "2026-09", wagesPaise: rs(14_999), onWhole: false }))).toMatchObject({ epf: 14_999, eps: 14_999, member: 1_800, pension: 1_249 });
  });

  it("unpaid days count in the part they fall in: ₹30,000 a month, the 1st to the 15th unpaid", () => {
    // One paid day under the old ceiling earns ₹1,000; fourteen under the new earn ₹14,000 and are held to 14/30 of ₹25,000.
    const days = dayKeysOf("2026-09").map((_, i) => ({ onRoll: true, lostHalves: i < 15 ? 2 : 0 }));
    expect(inRupees(providentFund({ month: "2026-09", wagesPaise: rs(15_000), onWhole: false, days })).epf).toBe(12_667); // 1,000 + 11,666.67
    // The same pay with the last fifteen days unpaid: fifteen paid days under the old ceiling, held to 16/30 of ₹15,000.
    const late = dayKeysOf("2026-09").map((_, i) => ({ onRoll: true, lostHalves: i >= 15 ? 2 : 0 }));
    expect(inRupees(providentFund({ month: "2026-09", wagesPaise: rs(15_000), onWhole: false, days: late })).epf).toBe(8_000);
  });

  it("five unpaid days on ₹20,000 a month lower the member's share by ₹80 before the 17th, and by ₹400 from it", () => {
    // Worked by EPFO's method outside this code: 7,333.33 + 9,333.33, and 8,000 + 6,000.
    const unpaid = (from: number) => dayKeysOf("2026-09").map((_, i) => ({ onRoll: true, lostHalves: i >= from && i < from + 5 ? 2 : 0 }));
    const with5 = (from: number) => inRupees(providentFund({ month: "2026-09", wagesPaise: rs(16_666.67), onWhole: false, days: unpaid(from) }));
    expect(with5(3)).toEqual({ epf: 16_667, eps: 16_667, edli: 16_667, member: 2_000, pension: 1_388, rest: 612 });
    expect(with5(20)).toEqual({ epf: 14_000, eps: 14_000, edli: 14_000, member: 1_680, pension: 1_166, rest: 514 });
  });
});

describe("a month not worked whole", () => {
  it("a ceiling is not cut for somebody who joined inside the month", () => {
    const days = dayKeysOf("2026-10").map((_, i) => ({ onRoll: i >= 15, lostHalves: i >= 15 ? 0 : 2 }));
    expect(inRupees(providentFund({ month: "2026-10", wagesPaise: rs(30_967.74), onWhole: false, days }))).toMatchObject({ epf: 25_000, member: 3_000, pension: 2_083 });
  });

  it("no day paid, nothing taken", () => {
    const days = dayKeysOf("2026-10").map(() => ({ onRoll: true, lostHalves: 2 }));
    expect(inRupees(providentFund({ month: "2026-10", wagesPaise: 0, onWhole: false, days }))).toEqual({ epf: 0, eps: 0, edli: 0, member: 0, pension: 0, rest: 0 });
  });
});

describe("the pension share ends at 58", () => {
  it("a lecturer of 59 on ₹14,000: nothing to the pension, the whole ₹1,680 to the fund, and still insured", () => {
    expect(inRupees(providentFund({ month: "2026-10", wagesPaise: rs(14_000), onWhole: false, birthKey: "1967-06-01" }))).toEqual({ epf: 14_000, eps: 0, edli: 14_000, member: 1_680, pension: 0, rest: 1_680 });
  });

  it("a day before 58 the share is whole, and in the month of the birthday it is for the days before it", () => {
    expect(inRupees(providentFund({ month: "2026-10", wagesPaise: rs(14_000), onWhole: false, birthKey: "1968-11-01" }))).toMatchObject({ eps: 14_000, pension: 1_166 });
    // 58 on 11 October: ten days of thirty-one, 14,000 × 10/31 = 4,516.13.
    expect(inRupees(providentFund({ month: "2026-10", wagesPaise: rs(14_000), onWhole: false, birthKey: "1968-10-11" }))).toEqual({ epf: 14_000, eps: 4_516, edli: 14_000, member: 1_680, pension: 376, rest: 1_304 });
  });

  it("one who has put their pension off goes on contributing until the day they turn 60", () => {
    const standings: PfStanding[] = [{ from: "2026-01-01", inFund: true, pension: "DEFERRED" }];
    const born = (birthKey: string) => inRupees(providentFund({ month: "2026-10", wagesPaise: rs(14_000), onWhole: false, birthKey, standings }));
    expect(born("1967-06-01")).toEqual({ epf: 14_000, eps: 14_000, edli: 14_000, member: 1_680, pension: 1_166, rest: 514 });
    expect(born("1966-10-11")).toMatchObject({ eps: 4_516, pension: 376, rest: 1_304 });
    expect(born("1966-10-01")).toMatchObject({ eps: 0, pension: 0, rest: 1_680 });
  });
});

describe("what counts as wages", () => {
  const october = (components: ComponentInput[], basic: number) => line(computeSlip(slip({ basicPaise: rs(basic), components: [FIXED("BASIC"), ...components, FIXED("PF_EMPLOYEE"), FIXED("PF_EMPLOYER")] })), "PF_EMPLOYEE")!.basePaise! / 100;

  it("₹60,000 of pay with ₹20,000 basic and dearness allowance counts as ₹30,000 (the ministry's question 9)", () => {
    expect(fundWages("2026-10", { counted: rs(20_000), total: rs(60_000) })).toBe(rs(30_000));
  });

  it("house rent and conveyance are left out while they are within half of the pay, and added back past it", () => {
    expect(october([FIXED("HRA", 6_000), FIXED("CONVEYANCE", 1_600)], 12_000)).toBe(12_000);
    expect(october([FIXED("HRA", 12_000), FIXED("CONVEYANCE", 2_000)], 10_000)).toBe(12_000); // half of 24,000
  });

  it("dearness and a special allowance count, unless the office says the special one is not wages", () => {
    expect(october([FIXED("DA", 2_000), FIXED("SPECIAL", 3_000)], 12_000)).toBe(17_000);
    expect(october([FIXED("DA", 2_000), { ...FIXED("SPECIAL", 3_000), notWages: true }], 12_000)).toBe(14_000);
  });

  it("a slip says which earning was left out, so that its wages can be read back from its lines", () => {
    const s = computeSlip(slip({ basicPaise: rs(12_000), components: [FIXED("BASIC"), { ...FIXED("SPECIAL", 3_000), notWages: true }, FIXED("PF_EMPLOYEE"), FIXED("PF_EMPLOYER")] }));
    expect(payBaseOf(s.lines)).toEqual({ counted: rs(12_000), total: rs(15_000) });
  });
});

describe("arrears, by the months they belong to", () => {
  const month = (m: string, before: number, after: number) => ({ month: m, before: { counted: rs(before), total: rs(before) }, after: { counted: rs(after), total: rs(after) } });

  const on = (months: ReturnType<typeof month>[], onWhole = false) => providentFundOnArrears({ arrears: { from: months[0]!.month, to: months.at(-1)!.month, months }, onWhole });

  it("₹2,000 a month more from April, paid in June: ₹480 and ₹480 on the ₹4,000, ₹167 a month of it to the pension", () => {
    const shares = on([month("2026-04", 12_000, 14_000), month("2026-05", 12_000, 14_000)]);
    expect(inRupees(shares)).toEqual({ epf: 4_000, eps: 4_000, edli: 4_000, member: 480, pension: 334, rest: 146 });
  });

  it("each month is a contribution of its own, on its own ceiling and rounded by itself: ₹14,000 raised to ₹16,000 for August, September and October", () => {
    // August holds ₹15,000, so ₹1,000 more; September holds 16/30 of ₹15,000 and 14/30 of ₹25,000, so ₹8,000 and ₹7,466.67; October has room for the whole.
    const shares = on([month("2026-08", 14_000, 16_000), month("2026-09", 14_000, 16_000), month("2026-10", 14_000, 16_000)]);
    expect(shares.months.map((m) => ({ month: m.month, ...inRupees(m) }))).toEqual([
      { month: "2026-08", epf: 1_000, eps: 1_000, edli: 1_000, member: 120, pension: 83, rest: 37 },
      { month: "2026-09", epf: 1_467, eps: 1_467, edli: 1_467, member: 176, pension: 122, rest: 54 },
      { month: "2026-10", epf: 2_000, eps: 2_000, edli: 2_000, member: 240, pension: 167, rest: 73 },
    ]);
    expect(inRupees(shares)).toEqual({ epf: 4_467, eps: 4_467, edli: 4_467, member: 536, pension: 372, rest: 164 });
  });

  it("the half of the pay is asked of each month again: house rent put up can add wages, and basic put up can add less than itself", () => {
    const raised = (before: { counted: number; total: number }, after: { counted: number; total: number }) => {
      const inPaise = (p: { counted: number; total: number }) => ({ counted: rs(p.counted), total: rs(p.total) });
      return inRupees(on([{ month: "2026-10", before: inPaise(before), after: inPaise(after) }])).epf;
    };
    // Basic 10,000 and conveyance 1,000, house rent from 8,000 to 11,000: the pay is 22,000 and half of it is 11,000.
    expect(raised({ counted: 10_000, total: 19_000 }, { counted: 10_000, total: 22_000 })).toBe(1_000);
    // Basic from 10,000 to 12,000 beside 14,000 left out: half of 24,000 was 12,000, half of 26,000 is 13,000.
    expect(raised({ counted: 10_000, total: 24_000 }, { counted: 12_000, total: 26_000 })).toBe(1_000);
  });

  it("a month already at its own ceiling adds nothing: ₹14,000 raised to ₹18,000 for August counts ₹1,000, for October ₹4,000", () => {
    expect(inRupees(on([month("2026-08", 14_000, 18_000)])).epf).toBe(1_000);
    expect(on([month("2026-08", 16_000, 18_000)])).toEqual({ epfWage: 0, epsWage: 0, edliWage: 0, employee: 0, employer: 0, pension: 0, months: [] });
    expect(inRupees(on([month("2026-10", 14_000, 18_000)])).epf).toBe(4_000);
  });

  it("a slip takes them on lines of their own, with their months, and leaves the month's own share as it was", () => {
    const without = computeSlip(slip({ month: "2026-06", daysInMonth: 30, basicPaise: rs(14_000) }));
    const s = computeSlip(slip({ month: "2026-06", daysInMonth: 30, basicPaise: rs(14_000), arrearsPaise: rs(4_000), pf: { arrears: { from: "2026-04", to: "2026-05", months: [month("2026-04", 12_000, 14_000), month("2026-05", 12_000, 14_000)] } } }));
    expect(line(s, "PF_EMPLOYEE")).toEqual(line(without, "PF_EMPLOYEE"));
    expect(line(s, "PF_EMPLOYEE_ARREARS")).toMatchObject({ kind: "DEDUCTION", paise: rs(480), basePaise: rs(4_000), fromMonth: "2026-04", toMonth: "2026-05" });
    expect(line(s, "PF_EMPLOYER_ARREARS")).toMatchObject({ kind: "EMPLOYER_CONTRIBUTION", paise: rs(480), epsPaise: rs(334), fromMonth: "2026-04", toMonth: "2026-05" });
    // The months are kept beside the sum, for a return that takes one of them at a time.
    expect(line(s, "PF_EMPLOYEE_ARREARS")!.months).toEqual(["2026-04", "2026-05"].map((m) => ({ month: m, paise: rs(240), basePaise: rs(2_000), edliBasePaise: rs(2_000) })));
    expect(line(s, "PF_EMPLOYER_ARREARS")!.months).toEqual(["2026-04", "2026-05"].map((m) => ({ month: m, paise: rs(240), basePaise: rs(2_000), epsBasePaise: rs(2_000), epsPaise: rs(167) })));
    expect(s.deductionsPaise - without.deductionsPaise).toBe(rs(480));
    expect(s.employerPaise - without.employerPaise).toBe(rs(480));
  });

  it("months and their parts: every month named once, the parts adding up to the whole to the paisa", () => {
    expect(monthsFromTo("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(monthsFromTo("2026-04", "2026-04")).toEqual(["2026-04"]);
    const parts = splitOver({ counted: 100_001, total: 250_000 }, 3);
    expect(parts.map((p) => p.counted)).toEqual([33_334, 33_333, 33_334]);
    expect(parts.reduce((a, p) => a + p.total, 0)).toBe(250_000);
  });
});

describe("rounding", () => {
  it("every share is a whole rupee, the nearest one with fifty paise up, and the pension's part is never more than the employer's share", () => {
    // Every seventh wage from ₹1 to ₹30,000 (seven steps through every pair of last digits), before and after the new
    // ceiling, against the rule in integers.
    const nearest = (rupees: number, basisPoints: number) => Math.floor((rupees * basisPoints + 5_000) / 10_000);
    for (const [month, ceiling] of [["2026-08", 15_000], ["2026-10", 25_000]] as const) {
      for (let wages = 1; wages <= 30_000; wages += 7) {
        const s = inRupees(providentFund({ month, wagesPaise: rs(wages), onWhole: false }));
        const held = Math.min(wages, ceiling);
        if (s.member !== nearest(held, 1200) || s.pension !== nearest(held, 833) || s.pension + s.rest !== nearest(held, 1200) || s.rest < 0) throw new Error(`${month}, ₹${wages}: ${JSON.stringify(s)}`);
      }
    }
  });
});
