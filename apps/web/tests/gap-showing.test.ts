/**
 * What a college shows the public of its approvals and its committees (24 December 2026): the mandatory disclosure lists
 * AICTE's letters by year with their papers, and the committees from the one member list; the college reads beforehand what
 * goes out; and the public file door opens the letters of the live page and nothing else.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security: a visitor has no session, so a door that only the
 * owner's connection can answer would pass here by mistake otherwise. Two ZZ colleges of this suite's own, removed at the
 * end by their ids.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let appUser: string | null = null;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) appUser = new URL(app).username;
  } catch {
    appUser = null;
  }
  if (appUser) process.env.DATABASE_URL = app;
  for (const key of ["STORAGE_BUCKET", "STORAGE_S3_ENDPOINT", "STORAGE_S3_REGION", "STORAGE_S3_ACCESS_KEY_ID", "STORAGE_S3_SECRET_ACCESS_KEY"]) delete process.env[key];
  const store = join(tmpdir(), `zz-gap-showing-${Date.now()}`);
  process.env.STORAGE_DIR = store;
  return { appUser, admin, store };
});

import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { disclosureSchema, FILING_TEXT as L } from "@edulink/contracts";
import { __resetCookies, __setCookie, __setHeaders } from "./stubs/next-headers";
import { GET as disclosureGet, POST as disclosurePost } from "@/app/api/v1/iqac/disclosure/route";
import { GET as letterGet } from "@/app/api/v1/public/disclosure/[slug]/letters/[letterId]/route";
import DisclosurePage from "@/app/public/disclosure/[slug]/page";
import { DisclosureCard } from "@/components/iqac/disclosure-card";
import { ToastProvider } from "@/components/ui/toast";
import { db } from "@/lib/db";
import { translator } from "@/lib/i18n/dictionary";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import { ROUTE_HEADER } from "@/lib/route-header";
import { LOCALE_COOKIE } from "@/lib/i18n/locales";
import { createSession } from "@/lib/session";
import { nameFor } from "@/lib/storage";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";

(globalThis as { React?: unknown }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const ROLE = { ADMIN: "ADMIN", IQAC: "IQAC", PRINCIPAL: "PRINCIPAL", FACULTY: "FACULTY", STUDENT: "STUDENT", FAR: "IQAC" } as const;
type Who = keyof typeof ROLE;
type Place = "here" | "far";
const people = {} as Record<Who, { user: string; membership: string }>;
const users: string[] = [];
const ids = { here: "", far: "" };
const slug = { here: `zz-gap-showing-here-${STAMP}`, far: `zz-gap-showing-far-${STAMP}` };

const stored = async (words: string, purpose = "APPROVAL", schoolId = ids.here) => {
  const fileId = `${randomUUID()}.pdf`;
  const path = join(ENV.store, nameFor(fileId));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `%PDF-1.4 ${words}`);
  await owner.iqacFile.create({ data: { schoolId, fileId, title: "ZZ", purpose, uploadedByUserId: users[0]! } });
  return fileId;
};
type LetterInput = { schoolId?: string; paper?: string | null; [field: string]: unknown };
/** A yearly letter of AICTE for 2026-27, granted, with its paper, unless the test says otherwise. */
const letter = async ({ schoolId = ids.here, paper = "a letter", ...more }: LetterInput = {}) => {
  const fileId = paper === null ? null : await stored(paper, "APPROVAL", schoolId);
  return owner.collegeApproval.create({ data: { schoolId, kind: "COUNCIL_YEARLY", body: "AICTE", state: "GRANTED", fromSession: 2026, toSession: 2026, fileId, createdByUserId: users[0]!, ...more } as never });
};
const signIn = async (who: Who, route: string) => {
  __resetCookies();
  __setHeaders({ [ROUTE_HEADER]: route });
  await createSession(people[who].user, { schoolId: who === "FAR" ? ids.far : ids.here, role: ROLE[who] as never });
};
const signOut = () => {
  __resetCookies();
  __setHeaders({});
};
const state = async (who: Who = "IQAC") => {
  await signIn(who, "GET /api/v1/iqac/disclosure");
  const res = await disclosureGet();
  return { status: res.status, body: res.status === 200 ? disclosureSchema.parse(await res.json()) : null };
};
const publish = async (yes = true, who: Who = "IQAC") => {
  await signIn(who, "POST /api/v1/iqac/disclosure");
  const res = await disclosurePost(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ publish: yes }) }));
  signOut();
  return res.status;
};
/** The public file door, signed out. */
const open = async (letterId: string, at: string = slug.here) => {
  const res = await letterGet(new Request("http://localhost/x"), { params: Promise.resolve({ slug: at, letterId }) });
  return res.status === 200 ? await res.text() : res.status;
};
const pageHtml = async (place: Place = "here", locale = "en") => {
  signOut();
  __setCookie(LOCALE_COOKIE, locale);
  const html = renderToStaticMarkup(await DisclosurePage({ params: Promise.resolve({ slug: slug[place] }) }));
  signOut();
  return html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
};
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const snapshot = async () => JSON.parse((await owner.disclosurePage.findUniqueOrThrow({ where: { schoolId: ids.here } })).snapshotJson) as FilingDocument;
const link = (letterId: string) => `/api/v1/public/disclosure/${slug.here}/letters/${letterId}`;

beforeAll(async () => {
  for (const place of ["here", "far"] as const) {
    ids[place] = (await owner.school.create({ data: { name: `ZZ Gap showing ${place} ${STAMP}`, slug: slug[place], code: `ZGW${place[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `${slug[place]}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]) }, select: { id: true } })).id;
    await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids[place], module })) });
  }
  for (const who of Object.keys(ROLE) as Who[]) {
    const user = (await owner.user.create({ data: { name: `ZZ Showing ${who}`, email: `zz-gap-showing-${who.toLowerCase()}-${STAMP}@test.invalid`, phone: null, prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
    users.push(user);
    people[who] = { user, membership: (await owner.membership.create({ data: { userId: user, schoolId: who === "FAR" ? ids.far : ids.here, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
}, 60_000);
beforeEach(async () => {
  signOut();
  const schoolId = { in: [ids.here, ids.far] };
  await owner.disclosurePage.deleteMany({ where: { schoolId } });
  await owner.collegeApproval.deleteMany({ where: { schoolId } });
  await owner.committee.deleteMany({ where: { schoolId } });
});
afterAll(async () => {
  const schools = [ids.here, ids.far].filter(Boolean);
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
  await rm(ENV.store, { recursive: true, force: true });
});

it("connects as the application's role, under row security", () => {
  expect(ENV.appUser).toBeTruthy();
});

describe("AICTE's letters on the page", () => {
  it("lists the granted ones by year, the newest first, and no other paper of the college", async () => {
    await letter({ kind: "COUNCIL_FIRST", fromSession: null, toSession: null, letterNumber: "ZZ/FIRST/2009", letterDate: "2009-06-30", paper: null });
    await letter({ fromSession: 2024, toSession: 2025, letterNumber: "ZZ/EOA/2024", letterDate: "2024-04-20" });
    await letter({ letterNumber: "ZZ/EOA/2026", letterDate: "2026-04-10", note: "ZZ a word of the office's own", title: "ZZ a title", applicationNumber: "ZZAPP1" });
    for (const [n, more] of Object.entries({ APPLIED: { state: "APPLIED" }, PLANNED: { state: "PLANNED" }, REFUSED: { state: "REFUSED" }, WITHDRAWN: { state: "WITHDRAWN", withdrawnReason: "ZZ wrong scan" }, UGC: { body: "UGC" }, FIRE: { kind: "FIRE_SAFETY", body: "FIRE_SERVICE" }, SHOWCAUSE: { kind: "OTHER", title: "ZZ show cause" }, NBA: { kind: "NBA_AWARD", body: "NBA" } })) await letter({ letterNumber: `ZZ/NOT/${n}`, ...more });
    expect(await publish()).toBe(200);
    const html = await pageHtml();
    const text = words(html);
    expect(text).toContain("AICTE's letters of approval");
    const at = ["ZZ/EOA/2026", "ZZ/EOA/2024", "ZZ/FIRST/2009"].map((x) => text.indexOf(x));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(text).toContain("Session 2026-27");
    expect(text).toContain("Sessions 2024-25 to 2025-26");
    expect(text).not.toContain("ZZ/NOT/");
    // Nothing the office wrote for itself, and no stored file's own name.
    expect(html).not.toMatch(/ZZ a word|ZZ a title|ZZAPP1|wrong scan|\.pdf/);
  });

  it("lists the newest two hundred and says so where there are more", async () => {
    await owner.collegeApproval.createMany({ data: Array.from({ length: 201 }, (_, i) => ({ schoolId: ids.here, kind: "COUNCIL_YEARLY", body: "AICTE", state: "GRANTED", fromSession: 1800 + i, toSession: 1800 + i, letterNumber: `ZZ/N/${1800 + i}`, createdByUserId: users[0]! })) });
    await publish();
    const text = words(await pageHtml());
    expect(text).toContain("The newest 200 of 201 letters are listed.");
    expect([text.includes("ZZ/N/2000"), text.includes("ZZ/N/1801"), text.includes("ZZ/N/1800")]).toEqual([true, true, false]);
    const { body } = await state();
    expect([body!.goesOut!.letters.length, body!.goesOut!.lettersFound, body!.goesOut!.behind]).toEqual([200, 201, false]);
  });

  it("the council's filing of a year is as it was: it lists no letter and opens no paper", async () => {
    await letter({ letterNumber: "ZZ/EOA/2026" });
    const filed = JSON.parse((await forTenant({ ...NO_TENANT, schoolIds: [ids.here] }, () => buildFiling(ids.here, "AICTE_DISCLOSURE", 2025, null))).body) as FilingDocument;
    expect(JSON.stringify(filed)).not.toContain("ZZ/EOA/2026");
    expect(filed.sections.map((s) => s.heading)).toEqual([L.institution, L.programmes, L.faculty, L.results, L.placement, L.committees, L.finance, L.whoIsCounted]);
  });

  it("a college with no such letter has no section of them, and the lines of finance and results stand as they were", async () => {
    await publish();
    expect(words(await pageHtml())).not.toContain("AICTE's letters of approval");
    const doc = await snapshot();
    expect(doc.sections.map((s) => s.heading)).toEqual([L.institution, L.programmes, L.faculty, L.results, L.placement, L.committees, L.finance, L.whoIsCounted]);
    expect(doc.sections.find((s) => s.heading === L.finance)!.paragraphs).toEqual([L.financeNotAttached]);
  });
});

describe("what the college reads before it publishes", () => {
  it("the office, the coordinator and the principal see the letters and the names; until then nothing is public", async () => {
    const l = await letter({ letterNumber: "ZZ/EOA/2026", letterDate: "2026-04-10" });
    const bare = await letter({ fromSession: 2025, toSession: 2025, letterNumber: "ZZ/EOA/2025", paper: null });
    await owner.committee.create({ data: { schoolId: ids.here, kind: "ICC", name: "ZZ Internal Committee", members: { create: [{ schoolId: ids.here, name: "ZZ Dr Kale", seat: "PRESIDING" }] } } });
    for (const who of ["ADMIN", "IQAC", "PRINCIPAL"] as const) {
      const { body } = await state(who);
      expect(body!.publishedAt).toBeNull();
      expect(body!.goesOut).toEqual({
        letters: [
          { id: l.id, kind: "COUNCIL_YEARLY", fromSession: 2026, toSession: 2026, letterNumber: "ZZ/EOA/2026", letterDate: "2026-04-10", fileId: l.fileId },
          { id: bare.id, kind: "COUNCIL_YEARLY", fromSession: 2025, toSession: 2025, letterNumber: "ZZ/EOA/2025", letterDate: null, fileId: null },
        ],
        lettersFound: 2,
        committees: [{ kind: "ICC", name: "ZZ Internal Committee", members: [{ name: "ZZ Dr Kale", seat: "PRESIDING", role: "" }] }],
        behind: false,
      });
    }
    signOut();
    expect(await open(l.id)).toBe(404);
    expect(words(await pageHtml())).toContain("No disclosure here");
  });

  it("a teacher and a student are refused it, and neither they nor the principal can publish", async () => {
    for (const who of ["FACULTY", "STUDENT"] as const) expect((await state(who)).status).not.toBe(200);
    for (const who of ["FACULTY", "STUDENT", "PRINCIPAL"] as const) expect(await publish(true, who)).not.toBe(200);
    expect(await owner.disclosurePage.count({ where: { schoolId: ids.here } })).toBe(0);
  });

  it("the card shows both, says where the page now up differs, and says that there is no letter", async () => {
    const l = await letter({ letterNumber: "ZZ/EOA/2026" });
    const t = translator("en");
    const card = async () => {
      const { body } = await state();
      signOut();
      return renderToStaticMarkup(createElement(ToastProvider, null, createElement(DisclosureCard, { t, locale: "en", zone: "Asia/Kolkata", disclosure: body!, applies: true, canEdit: true }))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
    };
    expect(await card()).toContain(`href="/api/files/${l.fileId}"`);
    await publish();
    expect(words(await card())).not.toContain(t("iqac.disclosureBehind"));
    await owner.collegeApproval.update({ where: { id: l.id }, data: { state: "WITHDRAWN" } });
    const after = words(await card());
    expect(after).toContain(t("iqac.disclosureBehind"));
    expect(after).toContain(t("iqac.disclosureNoLetters"));
    await publish();
    expect(words(await card())).not.toContain(t("iqac.disclosureBehind"));
  });
});

describe("the public file door", () => {
  it("opens a letter of the live page to a visitor, and keeps no copy anywhere", async () => {
    const l = await letter({ paper: "ZZ letter of 2026" });
    await publish();
    expect(await pageHtml()).toContain(`href="${link(l.id)}"`);
    const res = await letterGet(new Request("http://localhost/x"), { params: Promise.resolve({ slug: slug.here, letterId: l.id }) });
    expect([res.status, res.headers.get("content-type"), res.headers.get("cache-control"), res.headers.get("x-content-type-options"), res.headers.get("x-robots-tag")]).toEqual([200, "application/pdf", "no-store", "nosniff", "noindex"]);
    expect(await res.text()).toBe("%PDF-1.4 ZZ letter of 2026");
    // Somebody signed in at another college is a visitor like any other.
    await signIn("FAR", "GET /x");
    expect(await open(l.id)).toBe("%PDF-1.4 ZZ letter of 2026");
  });

  it("does not open it before the page is published, nor after it is taken down", async () => {
    const l = await letter();
    expect(await open(l.id)).toBe(404);
    await publish();
    expect(await open(l.id)).toBe("%PDF-1.4 a letter");
    await publish(false);
    expect(await open(l.id)).toBe(404);
    // The college's own people read the row of a page taken down, and the door is shut to them too.
    await signIn("IQAC", "GET /x");
    expect(await open(l.id)).toBe(404);
  });

  it("a letter withdrawn since then is not found, while the page keeps its words and loses the link", async () => {
    const l = await letter({ letterNumber: "ZZ/EOA/2026" });
    await publish();
    for (const data of [{ state: "WITHDRAWN" }, { state: "REFUSED" }, { state: "GRANTED", body: "UGC" }, { state: "GRANTED", body: "AICTE", kind: "OTHER" }]) {
      await owner.collegeApproval.update({ where: { id: l.id }, data });
      expect(await open(l.id), JSON.stringify(data)).toBe(404);
      const html = await pageHtml();
      expect(html).toContain("ZZ/EOA/2026");
      expect(html).not.toContain(link(l.id));
    }
    await owner.collegeApproval.update({ where: { id: l.id }, data: { kind: "COUNCIL_YEARLY" } });
    expect(await open(l.id)).toBe("%PDF-1.4 a letter");
    await owner.collegeApproval.delete({ where: { id: l.id } });
    expect(await open(l.id)).toBe(404);
  });

  it("a letter or a paper that came after the publishing waits for the next one, as the college has not read it on the card", async () => {
    const l = await letter({ paper: "the first scan" });
    await publish();
    const later = await letter({ fromSession: 2027, toSession: 2027 });
    expect(await open(later.id)).toBe(404);
    await owner.collegeApproval.update({ where: { id: l.id }, data: { fileId: await stored("another scan") } });
    expect(await open(l.id)).toBe(404);
    await publish();
    expect([await open(l.id), await open(later.id)]).toEqual(["%PDF-1.4 another scan", "%PDF-1.4 a letter"]);
  });

  it("a fire certificate, a letter only applied for, a reply, a stored file by its own name and another college's letter are not found", async () => {
    const shown = await letter();
    const fire = await letter({ kind: "FIRE_SAFETY", body: "FIRE_SERVICE" });
    const applied = await letter({ state: "APPLIED" });
    const reply = await stored("a reply to the council");
    const point = await owner.collegeApprovalPoint.create({ data: { schoolId: ids.here, approvalId: shown.id, kind: "DEFICIENCY", text: "ZZ", receivedOn: "2026-05-01", replyFileId: reply, createdByUserId: users[0]! } });
    const theirs = await letter({ schoolId: ids.far });
    await publish();
    expect(await publish(true, "FAR")).toBe(200);
    for (const [what, id] of Object.entries({ fire: fire.id, applied: applied.id, reply, point: point.id, file: shown.fileId!, theirs: theirs.id, none: "" })) expect(await open(id, slug.here), what).toBe(404);
    expect(await open(theirs.id, slug.far)).toBe("%PDF-1.4 a letter");
    expect(await open(shown.id, slug.far)).toBe(404);
    expect(await open(shown.id, "no-such-college")).toBe(404);
    expect(await open(shown.id, "../here")).toBe(404);
  });

  it("a page whose stored words name another college's letter or a fire certificate still opens neither", async () => {
    const [shown, fire, theirs] = [await letter(), await letter({ kind: "FIRE_SAFETY", body: "FIRE_SERVICE" }), await letter({ schoolId: ids.far })];
    await publish();
    const doc = await snapshot();
    doc.sections.find((s) => s.letters)!.letters!.list.push(...[fire, theirs].map(({ id, kind, fileId }) => ({ id, kind, fileId, fromSession: 2026, toSession: 2026, letterNumber: null, letterDate: null })));
    await owner.disclosurePage.update({ where: { schoolId: ids.here }, data: { snapshotJson: JSON.stringify(doc) } });
    expect([await open(shown.id), await open(fire.id), await open(theirs.id)]).toEqual(["%PDF-1.4 a letter", 404, 404]);
  });

  it("a paper of a case, of a complaint or of the committees' minutes is never served, also where a letter names its file", async () => {
    const l = await letter();
    const icc = await owner.committee.create({ data: { schoolId: ids.here, kind: "ICC", name: "ZZ ICC" }, select: { id: true } });
    const cases = {
      step: async (fileId: string) => void (await owner.caseFile.create({ data: { schoolId: ids.here, kind: "HARASSMENT", reference: "ZZSHOW01", receivedAt: new Date(), receivedHow: "PAPER", steps: { create: [{ schoolId: ids.here, code: "REPLY", at: new Date(), fileId }] } } as never })),
      minutes: async (fileId: string) => void (await owner.committeeMeeting.create({ data: { schoolId: ids.here, committeeId: icc.id, at: "2026-07-01", minutesFileId: fileId } })),
      complaint: async (fileId: string) => {
        await owner.iqacFile.update({ where: { fileId }, data: { purpose: "GRIEVANCE", uploadedByUserId: people.STUDENT.user } });
        await owner.grievance.create({ data: { schoolId: ids.here, byMembershipId: people.STUDENT.membership, kind: "HARASSMENT", committeeKind: "ICC", text: "ZZ", dueOn: "2026-09-29", fileId } });
      },
      // An ordinary paper of the quality desk, which is no paper of the register.
      evidence: async (fileId: string) => void (await owner.iqacFile.update({ where: { fileId }, data: { purpose: "EVIDENCE" } })),
    };
    for (const [what, make] of Object.entries(cases)) {
      const fileId = await stored(`ZZ secret of ${what}`);
      await owner.collegeApproval.update({ where: { id: l.id }, data: { fileId } });
      await publish();
      expect(await open(l.id), what).toBe(`%PDF-1.4 ZZ secret of ${what}`);
      await make(fileId);
      expect(await open(l.id), what).toBe(404);
    }
    await owner.caseFile.deleteMany({ where: { schoolId: ids.here } });
    await owner.grievance.deleteMany({ where: { schoolId: ids.here } });
  });
});

describe("the committees on the page", () => {
  const icc = async (members: Record<string, unknown>[]) => owner.committee.create({ data: { schoolId: ids.here, kind: "ICC", name: "ZZ Internal Committee", members: { create: members.map((m, i) => ({ schoolId: ids.here, createdAt: new Date(STAMP + i), ...m })) as never } } });

  it("gives names and seats, whether or not a member is confirmed, and no account, phone or email", async () => {
    await icc([
      { name: "ZZ Dr Kale", seat: "PRESIDING", membershipId: people.FACULTY.membership, confirmedAt: new Date(), confirmedByUserId: people.PRINCIPAL.user },
      { name: "ZZ Mr Pawar", seat: "NON_TEACHING", membershipId: people.IQAC.membership },
      { name: "ZZ Adv Rao (98765 43210)", seat: "OUTSIDE", role: "Lawyer, rao@test.invalid" },
      { name: "ZZ Ms Gone", seat: "TEACHER", leftAt: new Date() },
      { name: "ZZ Ms Over", seat: "TEACHER", termEndsOn: "2020-01-01" },
      { name: "ZZ Ms Later", seat: "TEACHER", joinedOn: "2099-01-01" },
    ]);
    await publish();
    const html = await pageHtml();
    const text = words(html);
    for (const line of ["ZZ Dr Kale · Presiding officer", "ZZ Mr Pawar · Other staff", "ZZ Adv Rao · From outside the college · Lawyer"]) expect(text).toContain(line);
    for (const hidden of ["ZZ Ms Gone", "ZZ Ms Over", "ZZ Ms Later", "98765", "@test.invalid", "onfirmed", people.FACULTY.membership, people.FACULTY.user]) expect(html, hidden).not.toContain(hidden);
    const kept = JSON.stringify(await snapshot());
    for (const hidden of ["98765", "@test.invalid", "onfirmed", people.FACULTY.membership, people.PRINCIPAL.user]) expect(kept, hidden).not.toContain(hidden);
    // The same words in the document's own English, for the paper.
    expect((await snapshot()).sections.find((s) => s.heading === L.committees)!.table!.rows).toEqual([["ZZ Internal Committee", "ZZ Dr Kale (Presiding officer); ZZ Mr Pawar (Other staff); ZZ Adv Rao (From outside the college, Lawyer)"]]);
  });

  it("a number or an address typed beside a name in any form stays with the college, and an ordinary word stands", async () => {
    await icc([
      { name: "ZZ One, Mob. 98765-43210", seat: "OUTSIDE" },
      { name: "ZZ Two (०९८७६५ ४३२१०)", seat: "OUTSIDE" },
      { name: "ZZ Three", seat: "OUTSIDE", role: "NGO, Ph: (020) 20000000" },
      { name: "ZZ Four", seat: "PARENT", role: "Parent (2026-27)" },
      { name: "9876543210", seat: "OUTSIDE" },
      // A landline without its code, an en dash, two numbers, and what is no number at all.
      { name: "ZZ Five 25712345", seat: "OUTSIDE", role: "Prof, Ph.D., 98765–43210 / 257 1234" },
      { name: "ZZ Six (फोन २५७१२३४)", seat: "OUTSIDE", role: "M.Com, Mob. No. 9876543210, Lawyer" },
      { name: "ZZ Seven", seat: "OUTSIDE", role: "Reg. MAH/1234/2010, 2024-2026, 01.07.2024" },
    ]);
    await publish();
    expect((await snapshot()).sections.find((s) => s.committees)!.committees![0]!.members).toEqual([
      { name: "ZZ One", seat: "OUTSIDE", role: "" },
      { name: "ZZ Two", seat: "OUTSIDE", role: "" },
      { name: "ZZ Three", seat: "OUTSIDE", role: "NGO" },
      { name: "ZZ Four", seat: "PARENT", role: "Parent (2026-27)" },
      { name: "ZZ Five", seat: "OUTSIDE", role: "Prof, Ph.D." },
      { name: "ZZ Six", seat: "OUTSIDE", role: "M.Com, Lawyer" },
      { name: "ZZ Seven", seat: "OUTSIDE", role: "Reg. MAH/1234/2010, 2024-2026, 01.07.2024" },
    ]);
  });

  it("says how to reach the two committees and never how many complaints there were", async () => {
    await owner.committee.create({ data: { schoolId: ids.here, kind: "GRIEVANCE", name: "ZZ Grievance cell" } });
    await publish();
    expect(words(await pageHtml())).not.toContain("Feedback and grievances");
    await icc([]);
    await publish();
    const before = words(await pageHtml());
    expect(before).toContain('signing in and opening "Feedback and grievances"');
    expect(before).toContain("1800-180-5522");
    await owner.grievance.createMany({ data: ["HARASSMENT", "RAGGING", "RAGGING"].map((kind) => ({ schoolId: ids.here, kind, committeeKind: "ICC", text: "ZZ words", dueOn: "2026-09-29" })) });
    await publish();
    expect(words(await pageHtml())).toBe(before);
    await owner.grievance.deleteMany({ where: { schoolId: ids.here } });
  });

  it("a page already published keeps its names until it is published again", async () => {
    const c = await icc([{ name: "ZZ Dr Kale", seat: "PRESIDING" }]);
    await publish();
    await owner.committeeMember.updateMany({ where: { committeeId: c.id }, data: { leftAt: new Date() } });
    expect(await pageHtml()).toContain("ZZ Dr Kale");
    await publish();
    expect(await pageHtml()).not.toContain("ZZ Dr Kale");
    expect(words(await pageHtml())).toContain("Nobody is entered.");
  });

  it("a page published before this change is drawn as it was", async () => {
    await publish();
    const old = await snapshot();
    old.sections = old.sections.map((s) => (s.heading === L.committees ? { heading: s.heading, table: { head: [L.committee, L.members], rows: [["ZZ Old committee", "ZZ Old name (Member)"]] } } : s));
    await owner.disclosurePage.update({ where: { schoolId: ids.here }, data: { snapshotJson: JSON.stringify(old) } });
    expect(words(await pageHtml())).toContain("ZZ Old committee ZZ Old name (Member)");
    expect((await state()).body!.goesOut!.behind).toBe(true);
  });

  it("the letters and the committees are said in Hindi and in Marathi", async () => {
    await letter({ letterNumber: "ZZ/EOA/2026" });
    await icc([{ name: "ZZ Dr Kale", seat: "PRESIDING" }]);
    await publish();
    for (const locale of ["hi", "mr"] as const) {
      const t = translator(locale);
      const text = words(await pageHtml("here", locale));
      for (const key of ["iqac.publicLettersTitle", "iqac.publicCommitteesTitle", "iqac.publicReach", "iqac.committeeSeat.PRESIDING", "approvals.openPaper", "approvals.kind.COUNCIL_YEARLY"] as const) expect(text, `${locale} ${key}`).toContain(words(t(key)));
      expect(text).not.toContain("Presiding officer");
    }
  });
});
