/**
 * What an installed phone is sent of the college at a glance while a correction of an internal mark waits for the
 * principal, and the words of the student numbers, the analysis and the internships (24 December 2026). A ZZ college of
 * this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { principalCollegeSchema } from "@edulink/contracts";
import { LOCALES } from "@edulink/i18n";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import CollegePage from "@/app/(app)/principal/college/page";
import { GET } from "@/app/api/v1/principal/college/route";
import { translator } from "@/lib/i18n/dictionary";
import { createSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { db, makeCollege, type College } from "./ta-college-exam-cell-fixture";

vi.stubGlobal("React", React);
const drawn = async (): Promise<string> => {
  const { prelude } = await prerenderToNodeStream(await CollegePage());
  const parts: Buffer[] = [];
  for await (const part of prelude) parts.push(Buffer.from(part as Uint8Array));
  return Buffer.concat(parts).toString("utf8").replaceAll("<!-- -->", "").replaceAll("&#x27;", "'");
};
const waiting = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/lib/internal-corrections", async (original) => ({ ...(await original<object>()), correctionsForPrincipal: async () => waiting.count }));

/** The words a phone of the version before knows; it reads the list strictly. */
const KNOWN = ["leave", "condonation", "concession", "grace", "lateRegistration", "signoff", "payroll", "refundException", "expulsion"];
let c: College;
beforeAll(async () => {
  c = await makeCollege("Mend2People", { students: 0 });
  __resetCookies();
  __setHeaders({});
  await createSession(c.user.principal!, { schoolId: c.id, role: "PRINCIPAL" });
}, 60_000);
afterAll(async () => {
  __resetCookies();
  if (c) {
    await db.session.deleteMany({ where: { userId: { in: Object.values(c.user) } } });
    await c.drop();
  }
  await db.$disconnect();
}, 60_000);

describe("a correction that waits for the principal", () => {
  it("is sent beside the approvals, whose list an installed phone can still read, and stands on the page", async () => {
    waiting.count = 2;
    const body = principalCollegeSchema.parse(await (await GET()).json());
    expect(body.approvals.map((a) => a.key).filter((k) => !KNOWN.includes(k))).toEqual([]);
    expect(body.approvals.length).toBeGreaterThan(5);
    expect(body.correctionsWaiting).toBe(2);
    expect(await drawn()).toContain("Corrections of closed internal marks: 2");
    waiting.count = 0;
    expect(await drawn()).not.toContain("Corrections of closed internal marks");
  }, 60_000);
});

describe("the same said in the three languages", () => {
  const say = (key: string, vars?: Record<string, string | number>) => Object.fromEntries(LOCALES.map((l) => [l.code, translator(l.code, "COLLEGE")(key as never, vars)]));
  it("the filter names who lacks one of the two numbers", () => {
    expect(say("collegeOffice.numbersShowMISSING")).toEqual({ en: "Who lacks a number", hi: "जिनका कोई एक क्रमांक नहीं है", mr: "ज्यांचा एखादा क्रमांक नाही" });
  });
  it("the file's hint names what it does not hold", () => {
    const hint = say("examCell.exportAnalysisHint");
    expect(hint.en).toContain("the list over sessions, the first-year figures and one programme's own tables are not in it");
    expect(hint.hi).toContain("इसमें नहीं हैं");
    expect(hint.mr).toContain("यात नाहीत");
  });
  it("the note on what is left out speaks of the lists below, not of the reader's own", () => {
    const note = say("examCell.smallNotListed", { least: 5, count: 2 });
    expect([note.en, note.hi, note.mr].map((x) => /lists below|नीचे की सूचियों|खालील याद्यांत/.test(x!))).toEqual([true, true, true]);
  });
  it("Marathi has one word for credits", async () => {
    expect(JSON.stringify((await import("../../../packages/i18n/src/mr")).mr)).not.toContain("क्रेडिट");
  });
  it("Marathi has one word for accreditation in the hints of the final year and of the statutory papers", () => {
    expect(say("examCell.finalYearHint").mr).toContain("मानांकनाचे अहवाल");
    expect(say("papers.affiliationHint").mr).toContain("मानांकन देणाऱ्या संस्था");
  });
  it("no key is left that nothing shows", async () => {
    expect((await import("../../../packages/i18n/src/mr")).mr.placement).not.toHaveProperty("fieldVisit");
  });
});
