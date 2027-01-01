/**
 * The day a thing is said to have happened is the day at the institution it happened at. What is done between midnight
 * and half past five in the morning in India was printed with the day before, as `formatDate` with no zone reads UTC.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const HOISTED = vi.hoisted(() => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) process.env.DATABASE_URL = app;
  } catch {
    // One role alone: the cases run without row security.
  }
  return { admin };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RecordChangeView } from "@edulink/contracts";
import { db } from "@/lib/db";
import { dateKeyInZone } from "@/lib/dates";
import { recordCounterPayment } from "@/lib/fees-payments";
import { recordOrScheduleLeaving } from "@/lib/leaving";
import { requireApiRole } from "@/lib/tenancy";
import { createSession } from "@/lib/session";
import { ROUTE_HEADER } from "@/lib/route-header";
import { forTenant } from "@/lib/tenant-context";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { RecordChangePanel } from "@/components/record-change-panel";
import { DocumentList } from "@/components/admissions/document-upload";
import { ChildLeftBanner } from "@/app/(app)/parent/child-left";
import ExamsPage from "@/app/(app)/exams/page";
import ConsentPage from "@/app/(app)/student/consent/page";
import { GET as directoryFile } from "@/app/(app)/admin/people/export/route";
import PrincipalCollegePage from "@/app/(app)/principal/college/page";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

// The page is compiled here with the classic JSX call, which reads React from the global scope.
(globalThis as { React?: typeof React }).React = React;

const SRC = path.join(__dirname, "..", "src");
const FILES = (fs.readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => f.split(path.sep).join("/"));

/** Every call of `formatDate` in a file, as its arguments stand; a comma inside brackets is not a second argument. */
function formatDateCalls(source: string): { all: string; only: boolean }[] {
  return [...source.matchAll(/(?<![\w.]|function )formatDate\(/g)].map((m) => {
    const from = m.index + m[0].length;
    let depth = 1;
    let commas = 0;
    let i = from;
    for (; depth > 0 && i < source.length; i += 1) {
      const c = source[i]!;
      if ("([{".includes(c)) depth += 1;
      else if (")]}".includes(c)) depth -= 1;
      else if (c === "," && depth === 1) commas += 1;
    }
    return { all: source.slice(from, i - 1).trim(), only: commas === 0 };
  });
}

describe("the source", () => {
  /** A calendar day, typed as one and kept at midnight UTC: its UTC day is the day, wherever it is read. */
  const DAYS = [
    "app/(app)/admin/people/page.tsx: member.staffRecord.joinedOn", // StaffRecord.joinedOn, the joining day the office typed.
    "app/(app)/principal/staff/page.tsx: record.joinedOn", // The same column, on the head's page.
    "app/certificate/[recordId]/page.tsx: tc.birthdate", // SchoolRecord.birthdate, a date of birth.
    "components/competitions-desk/suggestion-card.tsx: new Date(value)", // CompetitionCrawl's days, read off an organiser's page and kept inside that same UTC day.
  ];

  it("prints a day with no zone only where the column is a calendar day", () => {
    const bare = FILES.flatMap((f) => formatDateCalls(fs.readFileSync(path.join(SRC, f), "utf8")).filter((c) => c.only).map((c) => `${f}: ${c.all}`));
    expect(bare.sort()).toEqual([...DAYS].sort());
  });

  /** `somethingAt` cut at its tenth letter is its day by UTC: right only for a column that holds a day, or a rule kept by UTC. */
  const CUT = [
    "app/(app)/admin/college-admissions/page.tsx: closesAt", // AdmissionRound's days are kept from 00:00 to 23:59:59 UTC of the days typed.
    "app/(app)/admin/college-admissions/page.tsx: opensAt",
    "app/(app)/admin/college-admissions/page.tsx: iso", // The same two.
    "components/competitions-desk/suggestion-card.tsx: iso", // The organiser's days again, as DAYS says.
    "components/previous-schools-panel.tsx: iso", // Given days: a day typed, or a leaving already read by its school's clock.
    "lib/iqac-rules.ts: at", // A working day counted on from a day key, at midnight UTC.
    "lib/college-admissions.ts: closesAt",
    "lib/college-admissions.ts: opensAt",
    "components/assistant/model.ts: revisedAt", // The day a guide says it was revised, typed.
    "lib/council-filings.ts: leftAt", // The old figures of a paper filed before, as it was filed.
    "lib/placement-analytics.ts: joinedAt", // Offer.joinedAt, the joining day typed.
    "lib/placement-internships.ts: facultyVisitAt", // Internship.facultyVisitAt, the visit's day typed.
    "lib/site-host-routes.ts: renderedAt", // A site map's lastmod, read by a machine.
    "lib/subscriptions.ts: dueAt", // The operator's due day, typed.
  ];

  it("cuts an instant at its tenth letter only where that is the day", () => {
    const cut = FILES.flatMap((f) => [...fs.readFileSync(path.join(SRC, f), "utf8").matchAll(/\b(\w*At|at|when|iso)[?!]?\.(?:toISOString\(\)\.)?slice\(0, ?10\)/g)].map((m) => `${f}: ${m[1]}`));
    expect([...new Set(cut)].sort()).toEqual([...CUT].sort());
  });
});

const owner = new PrismaClient(HOISTED.admin ? { datasourceUrl: HOISTED.admin } : undefined);
const STAMP = Date.now();
/** 01:30 of the next day in India; four in the afternoon of the same day in New York. */
const AT = new Date("2026-08-10T20:00:00.000Z");
const PLACES = {
  schoolIn: { kind: "SCHOOL", timezone: "Asia/Kolkata", day: "11/08/2026", key: "2026-08-11" },
  schoolUs: { kind: "SCHOOL", timezone: "America/New_York", day: "10/08/2026", key: "2026-08-10" },
  collegeIn: { kind: "COLLEGE", timezone: "Asia/Kolkata", day: "11/08/2026", key: "2026-08-11" },
  collegeUs: { kind: "COLLEGE", timezone: "America/New_York", day: "10/08/2026", key: "2026-08-10" },
} as const;
type Place = keyof typeof PLACES;
const ALL = Object.keys(PLACES) as Place[];
const schools = {} as Record<Place, string>;
const pupils = {} as Record<Place, { user: string; membership: string }>;
const users: string[] = [];
let guardian = "";
let office = "";

const person = async (who: string, data: { isMinor?: boolean; birthdate?: Date } = {}) => {
  const { id } = await owner.user.create({ data: { name: `ZZ ${who}`, email: `zz-gap-mend4-days-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, isMinor: false, ...data }, select: { id: true } });
  users.push(id);
  return id;
};
const signIn = async (userId: string, role: string, schoolId: string, route: string) => {
  __resetCookies();
  __setHeaders({ [ROUTE_HEADER]: route });
  await createSession(userId, { schoolId, role: role as never });
};
const drawn = (el: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el))).replaceAll("<!-- -->", "");
const days = (html: string) => html.match(/\d{2}\/\d{2}\/\d{4}/g) ?? [];

beforeAll(async () => {
  office = await person("Office");
  guardian = await person("Guardian");
  for (const [i, place] of ALL.entries()) {
    const { kind, timezone } = PLACES[place];
    const schoolId = (await owner.school.create({ data: { name: `ZZ Gap mend4 days ${place} ${STAMP}`, slug: `zz-gap-mend4-days-${place.toLowerCase()}-${STAMP}`, code: `ZM4D${i}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-mend4-days-${i}-${STAMP}@test.invalid`, kind, timezone }, select: { id: true } })).id;
    schools[place] = schoolId;
    const college = kind === "COLLEGE";
    const user = await person(`Pupil-${place}`, college ? { birthdate: new Date("2004-01-05T00:00:00Z") } : { isMinor: true, birthdate: new Date("2014-01-05T00:00:00Z") });
    await owner.membership.create({ data: { userId: office, schoolId, role: "ADMIN", status: "ACTIVE", joinedAt: AT } });
    pupils[place] = { user, membership: (await owner.membership.create({ data: { userId: user, schoolId, role: "STUDENT", status: "ACTIVE", joinedAt: AT, studentCode: `ZZ-${i}`, gradeLevel: college ? null : "5" }, select: { id: true } })).id };
    await owner.guardianship.create({ data: { parentUserId: guardian, studentMembershipId: pupils[place].membership, studentSchoolId: schoolId, relation: "PARENT", status: "ACTIVE", createdAt: AT } });
    if (college) continue;
    const classId = (await owner.class.create({ data: { schoolId, name: "ZZ 5A", gradeLevel: "5", joinCode: `ZM4D${i}${STAMP}` }, select: { id: true } })).id;
    await owner.reportCard.create({ data: { schoolId, classId, studentMembershipId: pupils[place].membership, title: `ZZ Term 1 ${place}`, status: "PUBLISHED", fromDateKey: "2026-06-01", toDateKey: "2026-07-31", publishedAt: AT } });
  }
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await owner.session.deleteMany({ where: { userId: { in: users } } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  }
  const made = Object.values(schools);
  if (made.length) await owner.school.deleteMany({ where: { id: { in: made } } });
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("a page drawn by the server", () => {
  it("gives each child's report card the day at that child's own school", async () => {
    await signIn(guardian, "PARENT", schools.schoolIn, "/exams");
    const html = drawn(await ExamsPage({ searchParams: Promise.resolve({ tab: "cards" }) } as never));
    for (const place of ["schoolIn", "schoolUs"] as const) expect(days(html.slice(html.indexOf(`ZZ Term 1 ${place}`)))[0], place).toBe(PLACES[place].day);
  });

  it("tells a college student since when a guardian is linked by the college's clock", async () => {
    for (const place of ["collegeIn", "collegeUs"] as const) {
      await signIn(pupils[place].user, "STUDENT", schools[place], "/student/consent");
      const html = drawn(await ConsentPage());
      expect(days(html.slice(html.indexOf('data-testid="consent-guardian"')))[0], place).toBe(PLACES[place].day);
    }
  });

  it("tells a guardian the day a child left by the clock of the institution left, whichever the guardian is signed in to", async () => {
    await signIn(guardian, "PARENT", schools.schoolIn, "/parent");
    for (const place of ALL) {
      const child = { studentMembershipId: pupils[place].membership, studentUserId: pupils[place].user, name: "ZZ Child", schoolName: "ZZ", leftAt: AT };
      expect(days(drawn(await ChildLeftBanner({ child }))), place).toEqual([PLACES[place].day]);
    }
  });
});

describe("a day kept as a day", () => {
  it("is not read by a clock: the head's page says a committee last met on the day its minutes give, in India and in New York", async () => {
    for (const place of ["collegeIn", "collegeUs"] as const) {
      const schoolId = schools[place];
      await owner.schoolModule.create({ data: { schoolId, module: "IQAC" } });
      const committeeId = (await owner.committee.create({ data: { schoolId, kind: "IQAC", name: "ZZ Quality cell" }, select: { id: true } })).id;
      await owner.committeeMeeting.create({ data: { schoolId, committeeId, at: "2026-08-05" } });
      await signIn(office, "ADMIN", schoolId, "/principal/college");
      const html = drawn(await PrincipalCollegePage());
      expect(days(html.slice(html.indexOf("ZZ Quality cell")))[0], place).toBe("05/08/2026");
    }
  });
});

describe("a part drawn in the browser", () => {
  it("reads the day by the zone its page gives it: what was asked to change, what was handed in and checked", () => {
    const change: RecordChangeView = { id: "zz", studentMembershipId: "zz", studentName: "ZZ Child", className: null, requestedByName: "ZZ Guardian", byPupil: false, reason: "ZZ", status: "APPLIED", changes: [], declineReason: null, decidedByName: null, decidedAt: null, can: { decide: false, withdraw: false }, createdAt: AT.toISOString() };
    for (const { timezone, day } of [PLACES.schoolIn, PLACES.collegeUs]) {
      expect(days(drawn(React.createElement(RecordChangePanel, { change, zone: timezone }))), timezone).toEqual([day]);
      const papers = React.createElement(DocumentList, { applicationId: "zz", documents: [{ key: "zz", name: "ZZ Paper", required: true }], attached: [{ key: "zz", name: "zz.pdf", fileId: "zz", size: 10, uploadedAt: AT.toISOString() }] as never, missing: [], canUpload: false, verifiedAt: AT.toISOString(), zone: timezone });
      expect(days(drawn(papers)), timezone).toEqual([day, day]);
    }
  });
});

describe("a file for download", () => {
  it("lists each person of the directory with the day they joined there", async () => {
    for (const place of ALL) {
      await signIn(office, "ADMIN", schools[place], "GET /admin/people/export");
      const text = await forTenant({ schoolIds: [schools[place]], userId: office, joinCode: null, isSuperuser: false }, async () => (await directoryFile(new Request("http://localhost/admin/people/export"))).text());
      const row = text.split("\n").find((line) => line.includes(`ZZ-${ALL.indexOf(place)}`));
      expect(row, place).toContain(PLACES[place].key);
    }
  });
});

describe("a day the office types", () => {
  it("is that day again wherever it is read by the institution's clock: a pupil's last day, a payment entered later", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-09-20T15:00:00.000Z") });
    try {
      for (const place of ["schoolIn", "schoolUs"] as const) {
        const [schoolId, studentMembershipId] = [schools[place], pupils[place].membership];
        const year = await owner.academicYear.create({ data: { schoolId, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true }, select: { id: true } });
        await owner.feeDemand.create({ data: { schoolId, studentMembershipId, academicYearId: year.id, label: "ZZ Term 1", dueDate: new Date("2026-08-15T00:00:00Z"), grossPaise: 100_00, netPaise: 100_00 } });
        await signIn(office, "ADMIN", schoolId, "/admin/people");
        await forTenant({ schoolIds: [schoolId], userId: office, joinCode: null, isSuperuser: false }, async () => {
          const ctx = await requireApiRole("ADMIN");
          await recordCounterPayment(ctx, { studentMembershipId, amountPaise: 100_00, method: "CASH", paidAtKey: "2026-09-10", clientId: `zz-days-${place}-${STAMP}` });
          expect(await recordOrScheduleLeaving(ctx, studentMembershipId, { reason: "TRANSFERRED", destination: "", note: "", leftOn: "2026-09-15" }), place).toMatchObject({ ok: true, scheduledFor: null });
        });
        const paid = await owner.feePayment.findFirstOrThrow({ where: { schoolId, studentMembershipId }, select: { paidAt: true } });
        expect(dateKeyInZone(paid.paidAt!, PLACES[place].timezone), place).toBe("2026-09-10");
        // Signed in at the Indian school: the other child has left another one, and its clock is still the one that counts.
        await signIn(guardian, "PARENT", schools.schoolIn, "/parent");
        const { leftAt } = await owner.membership.findUniqueOrThrow({ where: { id: studentMembershipId }, select: { leftAt: true } });
        const child = { studentMembershipId, studentUserId: pupils[place].user, name: "ZZ Child", schoolName: "ZZ", leftAt: leftAt! };
        expect(days(drawn(await ChildLeftBanner({ child }))), place).toEqual(["15/09/2026"]);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
