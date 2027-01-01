/**
 * WHAT THE LAST LOOK AT THE PAGES OF 24 TO 29 DECEMBER 2026 FOUND (31 December 2026): one's own data at a college and a
 * notice's button open to whoever is shown them; a guardian is offered a copy of a child's data only where its door gives
 * one; a concession that waits or was refused is not read as given; a book's last day in the reader's own words, and an
 * amount left empty refused at its box; the blanks a certificate really prints, its number with the template's own
 * prefix, and a form that goes to the box it refuses; a box that keeps its width while the typing chip stands in it; and a
 * button under its box on a phone.
 *
 * A ZZ college of this suite's own, removed by its id. The clock stands on 4 January 2027.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import * as React from "react";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import * as c from "@edulink/contracts";
import { ENDPOINTS } from "@/lib/api-catalog";
import { permits } from "@/lib/api-catalog/types";
import { familySettings } from "@/lib/api-reads/family";
import { acknowledgePost, getPost } from "@/lib/bulletin";
import { PLACEHOLDER_KEYS, REQUIRED_RECORD_FIELDS } from "@/lib/certificate-rules";
import { pupilLedger } from "@/lib/fees";
import { answerForm } from "@/lib/form-action";
import { FORM_IDLE, refusalOf } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { gateRequest } from "@/lib/role-gate";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { AttachmentError } from "@/lib/uploads";
import { AttendanceTable, projectionText } from "@/components/academics/parts";
import { TeacherHistoryPanel } from "@/components/iqac/teacher-history";
import { CardHeader } from "@/components/ui/card";
import { ConcessionsPanel, type ConcessionRow } from "@/app/(app)/admin/fees/pupils/[studentMembershipId]/concessions-panel";
import { GuidingLine } from "@/app/(app)/admin/people/guiding-line";
import BulletinPage from "@/app/(app)/bulletin/page";
import { issueAction, raiseFineAction } from "@/app/(app)/library/actions";
import ParentSettingsPage from "@/app/(app)/parent/settings/page";
import { GET as copyDoor } from "@/app/api/v1/family/export/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { setUpDom } from "./ta-web-shell-ui-dom";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (real) => ({ ...(await real<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, replace() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en", "COLLEGE");
const STAMP = process.hrtime.bigint().toString(36);
const NOW = new Date("2027-01-04T06:00:00Z");
const MAIL = (who: string) => `zz-gap-mend5-${who.toLowerCase()}-${STAMP}@test.invalid`;
const user: Record<string, string> = {};
const member: Record<string, string> = {};
let schoolId = "";

async function as(who: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(user[who]!, { schoolId: role === "PARENT" ? null : schoolId, role: role as never });
  const session = await getSession();
  if (!session) throw new Error(`no session for ${who}`);
  return session;
}
const draw = async (page: Promise<React.ReactNode>): Promise<string> => {
  const node = await page;
  return new Promise((done, failed) => {
    const into = new PassThrough();
    text(into).then((html) => done(html.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'").replaceAll("&quot;", '"')), failed);
    const { pipe } = renderToPipeableStream(React.createElement(React.Fragment, null, node), { onAllReady: () => pipe(into), onError: failed });
  });
};
const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  schoolId = (await db.school.create({ data: { name: `ZZ Mend five ${STAMP}`, slug: `zz-gap-mend5-${STAMP}`, code: `ZM5${STAMP.slice(-7).toUpperCase()}`, contactEmail: MAIL("college"), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "LIBRARY", "ALUMNI"].map((module) => ({ schoolId, module })) });
  const yearId = (await db.academicYear.create({ data: { schoolId, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  for (const [who, role, born] of [["Office", "ADMIN", 1985], ["Lecturer", "FACULTY", 1985], ["Librarian", "LIBRARIAN", 1985], ["Alumna", "ALUMNUS", 2000], ["Grown", "STUDENT", 2006], ["Young", "STUDENT", 2010], ["Father", null, 1980]] as const) {
    user[who] = (await db.user.create({ data: { name: `ZZ ${who}`, email: MAIL(who), prefs: "{}", isMinor: born > 2009, birthdate: new Date(`${born}-01-01T00:00:00Z`), isTestFixture: true }, select: { id: true } })).id;
    if (role) member[who] = (await db.membership.create({ data: { userId: user[who]!, schoolId, role, status: "ACTIVE", studentCode: role === "STUDENT" ? `ZM5${who}` : null }, select: { id: true } })).id;
  }
  for (const who of ["Grown", "Young"]) await db.guardianship.create({ data: { parentUserId: user.Father!, studentMembershipId: member[who]!, studentSchoolId: schoolId, relation: "PARENT", status: "ACTIVE" } });
  const given = { schoolId, studentMembershipId: member.Young!, academicYearId: yearId, kind: "AMOUNT", value: 50_000, grantedByUserId: user.Office! };
  for (const approvalStatus of ["APPROVED", "PENDING", "REFUSED"]) await db.feeConcession.create({ data: { ...given, reason: `ZZ ${approvalStatus}`, approvalStatus } });
  const titleId = (await db.libraryTitle.create({ data: { schoolId, title: "ZZ Statics" }, select: { id: true } })).id;
  await db.libraryCopy.create({ data: { schoolId, titleId, accession: "ZZ-M5-1" } });
}, 120_000);

afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  __resetCookies();
  __setHeaders({});
  const users = Object.values(user);
  if (!schoolId || users.length === 0) return;
  await db.rateLimit.deleteMany({ where: { bucket: `family-export:${user.Father}` } });
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  await db.school.deleteMany({ where: { id: schoolId } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("a door opens to whoever is shown what it is for", () => {
  it("one's own data at the college: every role, and one whose module is off", async () => {
    const doors = ENDPOINTS.filter((e) => e.path.startsWith("/api/v1/privacy/") && e.path !== "/api/v1/privacy/copy");
    expect(doors).toHaveLength(4);
    for (const e of doors) for (const role of c.ALL_LIMITED_ROLES) expect([e.path, role, permits(e, role)]).toEqual([e.path, role, true]);
    // The college keeps no hostel: its warden's own doors stand, and the hostel's do not.
    const warden = { role: "WARDEN", schoolId, duties: [] } as const;
    expect(await gateRequest("GET /api/v1/privacy/mine", warden)).toBe("pass");
    await expect(gateRequest("GET /api/v1/hostel", warden)).rejects.toThrow();
  });

  it("a notice to be acknowledged: a college's staff press its button, a module's are offered none", async () => {
    const postId = (await db.post.create({ data: { schoolId, authorUserId: user.Office!, authorMembershipId: member.Office!, scope: "SCHOOL", title: "ZZ Exam duty", body: "ZZ", audience: "ALL", requiresAck: true, status: "APPROVED", reviewedAt: NOW }, select: { id: true } })).id;
    const offered = async (who: string, role: string) => (await getPost(await as(who, role), postId))?.canAck;
    expect([await offered("Lecturer", "FACULTY"), await offered("Librarian", "LIBRARIAN"), await offered("Alumna", "ALUMNUS")]).toEqual([true, false, false]);
    // The feed's own card, where outside a provider each sentence stands as its key.
    const onTheFeed = async (who: string, role: string) => {
      await as(who, role);
      const html = await draw(BulletinPage({ searchParams: Promise.resolve({}) }));
      return [html.includes("ZZ Exam duty"), html.includes("bulletin.ackButton")];
    };
    expect([await onTheFeed("Lecturer", "FACULTY"), await onTheFeed("Alumna", "ALUMNUS")]).toEqual([[true, true], [true, false]]);
    const press = (role: "FACULTY" | "LIBRARIAN") => gateRequest(`POST /api/v1/shared/bulletin/${postId}/ack`, { role, schoolId, duties: [] });
    expect(await press("FACULTY")).toBe("pass");
    await expect(press("LIBRARIAN")).rejects.toThrow();
    await acknowledgePost(await as("Lecturer", "FACULTY"), postId);
    expect(await db.postAck.findMany({ where: { postId }, select: { userId: true } })).toEqual([{ userId: user.Lecturer }]);
  });

  it("a guardian is offered a copy of a child's data only where the door gives one", async () => {
    const ctx = await as("Father", "PARENT");
    const { children } = c.familySettingsSchema.parse(await familySettings(ctx));
    expect(Object.fromEntries(children.map((x) => [x.name, x.ownCopyOnly ?? false]))).toEqual({ "ZZ Grown": true, "ZZ Young": false });
    const door = async (who: string) => (await copyDoor(new Request(`http://localhost/api/v1/family/export?student=${member[who]}`))).status;
    expect([await door("Young"), await door("Grown")]).toEqual([200, 403]);
    const html = await draw(ParentSettingsPage());
    expect(html).toContain(`/api/v1/family/export?student=${member.Young}`);
    expect(html).not.toContain(`/api/v1/family/export?student=${member.Grown}`);
    expect(html).toContain("ZZ Grown is 18 or over: only they can take this copy, from their own page.");
    expect(html).not.toContain("ZZ Young is 18 or over");
  });
});

describe("money and books", () => {
  it("a concession that waits for the principal says so, and a refused one is no concession to take back", async () => {
    const ledger = await pupilLedger(schoolId, member.Young!, { todayKey: "2027-01-04" });
    const concessions: ConcessionRow[] = ledger.concessions.map((x) => ({ ...x, revoked: x.revokedAt !== null, standing: x.approvalStatus }));
    const html = renderToStaticMarkup(React.createElement(ConcessionsPanel, { studentMembershipId: member.Young!, concessions, heads: [], office: true }));
    const line = (reason: string) => html.split("<li").find((x) => x.includes(reason))!;
    const keys = ["collegeOffice.waitsForPrincipal", "collegeOffice.refusedByPrincipal", "fees.concessionRevoke<"];
    expect(["APPROVED", "PENDING", "REFUSED"].map((s) => keys.map((k) => line(`ZZ ${s}`).includes(k)))).toEqual([[false, false, true], [true, false, true], [false, true, false]]);
  });

  it("the desk says the last day of a loan as its lists do, and an amount left empty or nothing is refused at its box", async () => {
    await as("Librarian", "LIBRARIAN");
    const lent = await issueAction(FORM_IDLE, form({ accession: "ZZ-M5-1", membershipId: member.Young!, back: "/library" }));
    expect(lent).toMatchObject({ ok: true, message: expect.stringMatching(/due back on \d\d\/01\/2027\.$/) });
    const loan = await db.libraryIssue.findFirstOrThrow({ where: { schoolId, returnedAt: null }, select: { id: true } });
    for (const amount of ["", "0"]) expect(await raiseFineAction(FORM_IDLE, form({ issueId: loan.id, reason: "DAMAGE", amount, back: "/library" })), amount).toMatchObject({ ok: false, field: "amount", message: t("library.refuseAmount") });
    expect(await raiseFineAction(FORM_IDLE, form({ issueId: loan.id, reason: "DAMAGE", amount: "450", back: "/library" }))).toMatchObject({ ok: true });
  });

  it("a card named by a department or a day is read whole; any other title is one line, as before", () => {
    const head = (wrap?: boolean) => renderToStaticMarkup(React.createElement(CardHeader, { title: "ZZ Computer Engineering", ...(wrap ? { wrap } : {}) }));
    expect([head().includes("truncate"), head(true).includes("truncate"), head(true).includes("break-words")]).toEqual([true, false, true]);
  });
});

describe("words", () => {
  it("who guides another: each kind of work with who names a new guide, and the link only where it leads to something", () => {
    const said = (guiding: { internships: number; projects: number }) => renderToStaticMarkup(React.createElement(GuidingLine, { guiding }));
    const parts = (html: string) => ["people.guidingNextInternships", "/placement/internships", "people.guidingNextProjects"].map((x) => html.includes(x));
    expect(parts(said({ internships: 0, projects: 1 }))).toEqual([false, false, true]);
    expect(parts(said({ internships: 2, projects: 0 }))).toEqual([true, true, false]);
  });

  it("a shortage that is excused is not told to ask for it", () => {
    const row = { offeringId: "o", courseCode: "ZZ1", courseName: "ZZ", held: 10, attended: 4, percent: 40, remaining: 0, canMiss: -4, threshold: 75, eligible: true, condoned: true } as unknown as c.CourseAttendance;
    expect([projectionText(t, row), projectionText(t, row, true)]).toEqual(["4 short even attending every one left: ask for condonation", "4 short; the shortage is excused"]);
    const html = (condoned: boolean) => renderToStaticMarkup(React.createElement(AttendanceTable, { t, rows: [{ ...row, condoned }] }));
    expect([html(true).includes("ask for condonation"), html(false).includes("ask for condonation")]).toEqual([false, true]);
  });

  it("a degree that ends in a full stop is not given another, in any language", () => {
    const h = { membershipId: "m", name: "ZZ", hasRecord: true, mayWrite: false, mayDecide: false, mayWriteTeaches: false, degrees: [], posts: [], waiting: 0, subjects: [], eligibility: [], teachesVersion: "v", record: { highestQualification: "PHD" } } as unknown as c.TeacherHistory;
    for (const locale of ["en", "hi", "mr"] as const) {
      for (const hasRecord of [true, false]) expect(renderToStaticMarkup(React.createElement(TeacherHistoryPanel, { t: translator(locale, "COLLEGE"), locale, h: { ...h, hasRecord } })), locale).not.toContain("..");
    }
    expect(renderToStaticMarkup(React.createElement(TeacherHistoryPanel, { t, locale: "en", h }))).toContain("the returns read: Ph.D.<");
  });

  it("a department's part sent empty is refused in words; a short one is a part", () => {
    const sent = (text: string) => c.annualPartSaveSchema.safeParse({ year: 2026, departmentId: "zz-department", text, send: true, version: "" });
    expect(refusalOf(sent(" ").error, t)).toEqual({ message: "Write the department's part before you send it.", field: "text" });
    expect(sent("Nil").success).toBe(true);
  });

  it("a file the store refuses is refused at the box it came from, whatever that is called; of two it is not known which", async () => {
    const refused = async (...boxes: string[]) => {
      const sent = form({ note: "ZZ" });
      for (const box of boxes) sent.append(box, new File(["ZZ"], "zz.txt", { type: "text/plain" }));
      // An empty file box is sent too, with no name.
      sent.append("other", new File([], ""));
      return (await answerForm(FORM_IDLE, sent, async () => { throw new AttachmentError("ui.upToFilesOne", { max: 1 }); })).field;
    };
    expect([await refused("paper"), await refused("file"), await refused("orderFileId", "interimFileId")]).toEqual(["paper", "file", "file"]);
  });
});

describe("a certificate", () => {
  it("is warned of the blanks its own words print, and of no other", () => {
    const paper = { title: "BONAFIDE", intro: "[[pupil.name]] is a student of [[class.name]].", rows: [], outro: "" };
    expect(c.missingOnPaper(REQUIRED_RECORD_FIELDS, paper)).toEqual([]);
    expect(c.missingOnPaper(REQUIRED_RECORD_FIELDS, { ...paper, intro: "Child of [[ pupil.parentage ]]", rows: [{ label: "Address", value: "[[pupil.address]]" }] })).toEqual(["fatherName", "motherName", "addressLine", "city"]);
    // Every blank a record is asked about is printed by some detail, so none is named on a paper that prints none.
    expect(c.missingOnPaper(REQUIRED_RECORD_FIELDS, { ...paper, outro: PLACEHOLDER_KEYS.map((k) => `[[${k}]]`).join(" ") })).toEqual([...REQUIRED_RECORD_FIELDS]);
  });

  it("the template's number carries the prefix in its box, and a save that is refused goes to the first box it is about", async () => {
    const dom = await setUpDom("http://localhost/");
    try {
      const { TemplateEditor } = await import("@/app/(app)/admin/certificates/template-editor");
      const each = (x: string) => ({ en: x, hi: x, mr: x });
      const palette = [{ key: "issue.serial", group: "ISSUE" as const, labels: each("Number"), samples: each("TC/2026–27/0001") }];
      const layout: c.CertificateLayout = { font: "default", introFont: "default", outroFont: "default", signerLeft: "NONE", signerRight: "NONE", showSeal: false, showLogo: true, showAddress: true, useBrandColour: true, signatureLeft: "", signatureRight: "", footerNote: null, paper: "A4" };
      const preset = { key: "zz", kind: "BONAFIDE" as const, name: "ZZ Bonafide", locale: "en" as const, title: "ZZ", intro: "", rows: [], outro: "", layout, serialPrefix: "bc" };
      const { host } = await dom.mount(dom.React.createElement(TemplateEditor, { view: { templates: [], presets: [preset], placeholders: [] }, palette }));
      expect(host.querySelector('[data-testid="preview-paper"]')!.textContent).toContain("BC/2026–27/0001");
      const name = host.querySelector<HTMLInputElement>('input[data-testid="template-name"], [data-testid="template-name"] input')!;
      await dom.act(() => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(name, "");
        name.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      await dom.act(() => void host.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
      // Outside a provider each sentence stands as its key.
      expect(dom.window.document.activeElement).toBe(name);
      expect(host.textContent).toContain("refusal.required");
      expect(host.textContent).toContain("common.checkField");
      expect(host.textContent).not.toContain("common.checkTheForm");
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
      (globalThis as { React?: typeof React }).React = React;
    }
  });
});

describe("how a box and its button stand", () => {
  it("a box as wide as its words keeps its width while the typing chip stands in it, so its button is not pushed away", async () => {
    const dom = await setUpDom("http://localhost/");
    try {
      const { TypingSwitch } = await import("@/components/typing-switch");
      const h = dom.React.createElement;
      const { host } = await dom.mount(h("div", null, h(TypingSwitch), h("input", { name: "zzOwn", type: "text" }), h("input", { name: "zzLine", type: "text" })));
      const [own, line] = [...host.querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
      const at = (width: number) => ({ left: 0, right: width, top: 80, bottom: 128, width, height: 48, x: 0, y: 80, toJSON: () => null });
      // One with no width of its own is as wide as its words and its padding; the other has the line, whatever its padding.
      own.getBoundingClientRect = () => at(own.style.width ? parseFloat(own.style.width) : 284 + (parseFloat(own.style.paddingRight) || 16));
      line.getBoundingClientRect = () => at(300);
      for (const [box, kept] of [[own, "300px"], [line, ""]] as const) {
        await dom.act(() => box.focus());
        expect(parseFloat(box.style.paddingRight)).toBeGreaterThan(16);
        expect([box.style.width, box.getBoundingClientRect().width]).toEqual([kept, 300]);
        await dom.act(() => void box.dispatchEvent(new dom.window.FocusEvent("focusout", { bubbles: true })));
        // Its own again (jsdom keeps the padding that a browser lets go of with an empty one).
        expect(box.style.width).toBe("");
      }
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
      (globalThis as { React?: typeof React }).React = React;
    }
  });

  it("in a row that wraps, the box before a button takes the line on a phone, and the button stands under it", () => {
    const SRC = join(process.cwd(), "src");
    const pages = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? pages(join(dir, name)) : name.endsWith(".tsx") ? [join(dir, name)] : []));
    const rows = pages(SRC).flatMap((path) => {
      const page = readFileSync(path, "utf8");
      return [...page.matchAll(/<(ActionForm|form)\b(?:[^<>]|=>)*?className="[^"]*\bflex-wrap\b[^"]*"(?:[^<>]|=>)*?>([\s\S]*?)<\/\1>/g)].filter((m) => m[2]!.includes("BESIDE_BOX")).map((m) => ({ at: `${relative(SRC, path)}:${page.slice(0, m.index).split("\n").length}`, ok: m[2]!.includes("BESIDE_BUTTON") }));
    });
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.filter((r) => !r.ok).map((r) => r.at)).toEqual([]);
  });
});
