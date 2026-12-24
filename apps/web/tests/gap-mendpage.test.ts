/**
 * What two readers saw on the pages of the college's first wave (24 December 2026), where no other suite covers it:
 *
 *   4   A head of two departments counts in the one they belong to, on every sheet and in every ratio.
 *   6   A certificate and a doctorate are not on the list of NBA reports, as the Board accredits neither.
 *   10  A notice's title may take two lines on a phone.
 *   14  A sheet made early in the morning carries the college's own day in the quality cell's lists.
 *   15  A short row of a filing's PDF is kept on one page.
 *
 * One scratch ZZ college of this suite's own, removed by the ids collected here. The clock stands at 24 December 2026.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { meSchema, NBA_FORMATS } from "@edulink/contracts";
import { GET as meGet } from "@/app/api/v1/me/route";
import { NotificationList } from "@/app/(app)/notifications/list";
import { DisclosureCard } from "@/components/iqac/disclosure-card";
import { FilingList } from "@/components/iqac/filing-list";
import { NbaToSign } from "@/components/iqac/nba-to-sign";
import { ToastProvider } from "@/components/ui/toast";
import { teachingStaff } from "@/lib/academics";
import { hodHome } from "@/lib/academics-homes";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { nbaProgrammeLines, nbaReportView } from "@/lib/nba-report";
import { createSession, type ActiveContext } from "@/lib/session";
import { placedBy, teachersThere } from "@/lib/teachers-there";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
/** Four minutes to four in the morning of 24 December in India, and still the 23rd by Greenwich. */
const NIGHT = "2026-12-23T22:26:00.000Z";
const ZONE = "Asia/Kolkata";
const id = () => `c${randomUUID().replaceAll("-", "").slice(0, 24)}`;
const users: string[] = [];
const member: Record<string, string> = {};
const user: Record<string, string> = {};
const dept: Record<string, string> = {};
const programme: Record<string, string> = {};
let school = "";

const ctxOf = (who: string, role: string) => ({ sessionId: "zz", membershipId: member[who]!, schoolId: school, role, user: { id: user[who]!, name: `ZZ ${who}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false } }) as unknown as ActiveContext;
async function person(who: string, role: string, department: string | null) {
  const u = id();
  await db.user.create({ data: { id: u, name: `ZZ ${who}`, email: `zz-gap-mendpage-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}" } });
  users.push(u);
  user[who] = u;
  member[who] = (await db.membership.create({ data: { userId: u, schoolId: school, role, status: "ACTIVE", joinedAt: new Date("2020-06-01T00:00:00Z") }, select: { id: true } })).id;
  if (department) await db.departmentFaculty.create({ data: { schoolId: school, departmentId: dept[department]!, membershipId: member[who]! } });
}
const drawn = (view: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, view))).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T06:00:00Z") });
  // A test college reads the reports whose formats are not open to every college yet.
  school = (await db.school.create({ data: { name: `ZZ Gap mendpage ${STAMP}`, slug: `zz-gap-mendpage-${STAMP}`, code: `ZMP${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-mendpage-${STAMP}@test.invalid`, timezone: ZONE, kind: "COLLEGE", streamsJson: JSON.stringify(["ENGINEERING"]), isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: school, module })) });
  await db.academicTerm.create({ data: { schoolId: school, name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-01", endsOn: "2026-12-31", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-07-31" } });
  // The head of two belongs to the one whose code comes first: the other once took them.
  for (const code of ["AIML", "COMP", "ZEBR"]) dept[code] = (await db.department.create({ data: { schoolId: school, code, name: `ZZ ${code}` }, select: { id: true } })).id;
  await person("head", "HOD", "AIML");
  await person("guest", "HOD", "COMP");
  await person("teacher", "FACULTY", "AIML");
  await person("iqac", "IQAC", null);
  for (const code of ["AIML", "COMP"]) await db.department.update({ where: { id: dept[code]! }, data: { hodMembershipId: member.head! } });
  await db.department.update({ where: { id: dept.ZEBR! }, data: { hodMembershipId: member.guest! } });
  for (const [code, level, department, years] of [["ZBE", "UG", "COMP", 4], ["ZBAI", "UG", "AIML", 4], ["ZMT", "PG", "COMP", 2], ["ZCRT", "CERTIFICATE", "COMP", 1], ["ZPHD", "DOCTORATE", "COMP", 3]] as const)
    programme[code] = (await db.programme.create({ data: { schoolId: school, departmentId: dept[department]!, code, name: `ZZ ${code}`, level, durationYears: years, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
}, 120_000);

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  if (school) {
    await db.auditLog.deleteMany({ where: { schoolId: school } });
    await db.school.deleteMany({ where: { id: school } });
  }
  if (users.length > 0) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  await db.$disconnect();
}, 120_000);

describe("a head of two departments", () => {
  it("counts in the one they belong to, and the other's ratio shows them nowhere", async () => {
    const home = await hodHome(ctxOf("head", "HOD"));
    const teachers = Object.fromEntries(home.ratio.map((r) => [r.name, r.faculty]));
    // AI: the head and its teacher. Computer: nobody, as its other member heads a third.
    expect(teachers).toEqual({ "ZZ AIML": 2, "ZZ COMP": 0 });
    const there = await teachersThere(school, 2026, ZONE);
    const placed = Object.fromEntries(there.teachers.map((p) => [p.name, there.departmentOf(p)]));
    expect(placed).toMatchObject({ "ZZ head": dept.AIML, "ZZ guest": dept.ZEBR, "ZZ teacher": dept.AIML });
    // The load table beside the ratio places each where the ratio does.
    const staff = await teachingStaff(school);
    expect(Object.fromEntries(staff.map((s) => [s.name, s.departmentId]))).toEqual(placed);
  });

  it("is placed by one rule: their own if they head it, else the first they head, else where they are linked", () => {
    const heads = [{ id: "a", hodMembershipId: "m1" }, { id: "b", hodMembershipId: "m1" }, { id: "c", hodMembershipId: "m2" }];
    const of = (departmentId: string | null, link: string | null, m = "m1") => placedBy(link ? [{ membershipId: m, departmentId: link }] : [], heads)({ ids: [m], departmentId });
    expect([of(null, "b"), of(null, "c"), of(null, null), of("b", null)]).toEqual(["b", "a", "a", "b"]);
    expect([of(null, "a", "m3"), of("b", null, "m3"), of(null, null, "m3")]).toEqual(["a", "b", null]);
  });
});

describe("the courses an NBA report is made for", () => {
  it("leave out a certificate and a doctorate; a postgraduate course keeps its sentence", async () => {
    const lines = (await nbaProgrammeLines(school))!;
    expect(lines.map((l) => l.code).sort()).toEqual(["ZBAI", "ZBE", "ZMT"]);
    expect(lines.find((l) => l.code === "ZMT")!.none).toBe(t("nbaReport.refuseNoFormat"));
  });

  it("asked for by its address, says that the Board accredits none, and not that a format is waited for", async () => {
    expect(NBA_FORMATS.length).toBeGreaterThan(0);
    for (const [code, key] of [["ZCRT", "nbaReport.refuseNotAccredited"], ["ZPHD", "nbaReport.refuseNotAccredited"], ["ZMT", "nbaReport.refuseNoFormat"]] as const)
      await expect(nbaReportView(ctxOf("iqac", "IQAC"), { programmeId: programme[code]!, year: 2025 })).rejects.toMatchObject({ key, status: 422 });
  });
});

describe("a day in the quality cell's lists", () => {
  const filing = { id: "zzf1", kind: "AQAR", year: 2025, format: "PDF", generatedAt: NIGHT, hash: "abcdef0123456789abcdef", status: "FILED", checked: true, principalNote: "", signedOffAt: "2026-12-25T21:00:00.000Z", figures: {}, departmentId: null };
  it("is the college's own: a sheet made at four in the morning, its signing, and the public page", () => {
    const list = drawn(FilingList({ t, locale: "en", zone: ZONE, filings: { items: [filing], canGenerate: false, canSignOff: false } as never, council: { nbaDepartments: [] } as never, points: new Map(), today: "2026-12-26", back: "/iqac/documents" }));
    expect(list).toContain("24 Dec 2026 · PDF");
    expect(list).toContain(t("iqac.signedOn", { date: "26 Dec 2026" }));
    expect(drawn(NbaToSign({ t, locale: "en", zone: ZONE, filing: filing as never }))).toContain("24 Dec 2026");
    expect(drawn(React.createElement(DisclosureCard, { t, locale: "en", zone: ZONE, disclosure: { publishedAt: NIGHT, url: "/x" }, applies: true, canEdit: false }))).toContain("24 Dec 2026");
  });

  it("the phone is told the college's zone, to write the same day", async () => {
    __resetCookies();
    __setHeaders({});
    await createSession(user.iqac!, { schoolId: school, role: "IQAC" });
    expect(meSchema.parse(await (await meGet()).json()).timeZone).toBe(ZONE);
  });
});

describe("the notices", () => {
  it("give a title two lines on a phone and one where there is room", () => {
    const title = "The CIVIL accreditation report for 2023-24 is signed";
    const html = drawn(React.createElement(NotificationList, { items: [{ id: "n1", kind: "SYSTEM", title, body: "ZZ", url: null, read: false, when: "1d" }] } as Parameters<typeof NotificationList>[0]));
    const cls = html.slice(0, html.indexOf(title)).match(/class="([^"]*)"[^>]*>$/)![1]!.split(" ");
    expect(cls).toEqual(expect.arrayContaining(["line-clamp-2", "sm:line-clamp-1"]));
    expect(cls).not.toContain("truncate");
  });
});

describe("a filing's PDF", () => {
  type Sections = { heading: string; rows?: [string, string][]; paragraphs?: string[] }[];
  async function pagesOf(sections: Sections): Promise<string[]> {
    const { renderFilingPdf } = await import("@/lib/iqac-pdf");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await renderFilingPdf({ title: "ZZ", subtitle: "ZZ", school: "ZZ", footer: "ZZ", sections } as Parameters<typeof renderFilingPdf>[0]);
    const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n += 1) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" "));
    return pages;
  }

  it("keeps a short row on one page wherever the page ends", async () => {
    const label = (i: number) => `ZZQ${String(i).padStart(2, "0")} a total number of the college's own whose words take two lines of their column or three`;
    // The rows begin a little lower on each sheet, so that the page's end falls on each line of a row in one of them. The answer once stood alone at the foot of a page.
    for (const above of [0, 1, 2]) {
      const paragraphs = Array.from({ length: above }, () => "ZZ a line above");
      const pages = await pagesOf([{ heading: "ZZ", paragraphs }, { heading: "ZZ", rows: Array.from({ length: 60 }, (_, i): [string, string] => [label(i), `ZZE${String(i).padStart(2, "0")} not recorded`]) }]);
      expect(pages.length).toBeGreaterThan(1);
      const torn = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")).filter((n) => pages.findIndex((x) => x.includes(`ZZQ${n}`)) !== pages.findIndex((x) => x.includes(`ZZE${n}`)));
      expect(torn).toEqual([]);
    }
  }, 60_000);

  it("prints an answer of many short lines whole, over as many pages as it takes", async () => {
    const lines = Array.from({ length: 140 }, (_, i) => `ZZL${String(i).padStart(3, "0")}`);
    expect(lines.join("\n").length).toBeLessThan(1500);
    const pages = await pagesOf([{ heading: "ZZ", rows: [["ZZ first", "ZZ"], ["ZZ journals", lines.join("\n")], ["ZZ last", "ZZEND"]] }]);
    expect(lines.filter((l) => !pages.join(" ").includes(l))).toEqual([]);
    expect(pages.at(-1)).toContain("ZZEND");
  }, 60_000);

  it("never leaves a heading at the foot of a page without its first row", async () => {
    const answer = "word ".repeat(260);
    for (const above of [24, 27, 30, 33, 35]) {
      const pages = await pagesOf([{ heading: "ZZ", paragraphs: Array.from({ length: above }, () => "ZZ line") }, { heading: "ZZHEAD", rows: [["ZZLABEL", answer]] }]);
      expect([above, pages.findIndex((x) => x.includes("ZZHEAD"))]).toEqual([above, pages.findIndex((x) => x.includes("ZZLABEL"))]);
    }
  }, 60_000);
});
