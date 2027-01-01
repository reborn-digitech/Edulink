/**
 * WHAT THE OFFICE MET WALKING THE PAGES OF 24 TO 29 DECEMBER 2026 (30 December 2026): a sheet with a refused line does not
 * say that nothing is wrong; a number of AICTE's and a council's registration are asked for in their own words; the
 * address of a paper taken down is a page to a browser and says nothing of whose it was; a file of the wrong kind is
 * refused in words, by its box; a round's days the wrong way round, a new hostel check, a committee's seats and of one
 * member, and the week on paper each say what is so; and two rules of the source, on what chooses a file and what folds.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security; the fixtures are the owner's. The clock stands on
 * 10 March 2027. A ZZ college with public papers and one with none, of this suite's own, removed by their ids.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) process.env.DATABASE_URL = app;
  } catch {
    // One role alone: the cases run without row security.
  }
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  for (const key of ["STORAGE_BUCKET", "STORAGE_S3_ENDPOINT", "STORAGE_S3_REGION", "STORAGE_S3_ACCESS_KEY_ID", "STORAGE_S3_SECRET_ACCESS_KEY"]) delete process.env[key];
  const store = mkdtempSync(join(tmpdir(), "zz-gap-mend4-"));
  process.env.STORAGE_DIR = store;
  return { admin, store };
});
const sheet = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (real) => ({ ...(await real<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, replace() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/(app)/admin/academics/actions", async (real) => ({ ...(await real<typeof import("@/app/(app)/admin/academics/actions")>()), weekSheetAction: async () => ({ ok: true, result: sheet.answer }) }));

import * as React from "react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join, relative } from "node:path";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { translator } from "@/lib/i18n/dictionary";
import { en } from "@edulink/i18n/en";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { ruleOf } from "@/lib/committee-rules";
import { pickMember, saveCommittee } from "@/lib/iqac";
import { saveTeacherCredential } from "@/lib/teacher-credentials";
import { putUpPaperAction, standPaperAction } from "@/app/(app)/admin/public-papers/actions";
import { saveRoomFactsAction } from "@/app/(app)/admin/academics/actions";
import { signatureAction } from "@/app/(app)/exam-cell/actions";
import { saveRoundAction } from "@/components/appraisal/actions";
import { safetyEventAction } from "@/app/(app)/admin/safety-register/actions";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { setUpDom } from "./ta-web-shell-ui-dom";

(globalThis as { React?: typeof React }).React = React;
vi.setConfig({ testTimeout: 120_000 });
const t = translator("en", "COLLEGE");
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const NOW = new Date("2027-03-10T06:00:00Z");
const MAIL = (who: string) => `zz-gap-mend4-${who.toLowerCase()}-${STAMP}@test.invalid`;
const SLUG = (key: string) => `zz-gap-mend4-${key}-${STAMP}`;
const people: Record<string, { user: string; membership: string; school: string; role: string }> = {};
const users: string[] = [];
const schools: string[] = [];
const ids: Record<string, string> = {};

async function person(who: string, role: string, school = "college") {
  const user = await owner.user.create({ data: { name: `ZZ Mend Four ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true } });
  users.push(user.id);
  const m = await owner.membership.create({ data: { userId: user.id, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
  people[who] = { user: user.id, membership: m.id, school: ids[school]!, role };
}
async function as(who: string): Promise<ActiveContext> {
  const p = people[who]!;
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  const session = await getSession();
  if (!session) throw new Error(`no session for ${who}`);
  return session;
}
const signedOut = () => {
  __resetCookies();
  __setHeaders({});
};
const draw = async (page: Promise<React.ReactNode>): Promise<string> => {
  const node = await page;
  return new Promise((done, failed) => {
    const into = new PassThrough();
    text(into).then((html) => done(html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')), failed);
    const { pipe } = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => pipe(into), onError: failed });
  });
};
const form = (values: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
};
const pdf = () => new File(["%PDF-1.4\nZZ paper\n%%EOF"], "report.pdf", { type: "application/pdf" });
const letter = () => new File(["ZZ words of a letter"], "report.txt", { type: "text/plain" });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const key of ["college", "bare"]) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Mend four ${key} ${STAMP}`, slug: SLUG(key), code: `ZM4${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
    for (const name of ["ACADEMICS", "IQAC", "HOSTEL"]) await owner.schoolModule.create({ data: { schoolId: ids[key]!, module: name } });
  }
  await person("ADMIN", "ADMIN");
  await person("PRINCIPAL", "PRINCIPAL");
  await person("FACULTY", "FACULTY");
  await person("bareOffice", "ADMIN", "bare");
  ids.hostel = (await owner.hostel.create({ data: { schoolId: ids.college!, name: "ZZ Mend hostel", kind: "GIRLS" }, select: { id: true } })).id;
}, 120_000);

beforeEach(() => vi.setSystemTime(NOW));

afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  signedOut();
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await rm(ENV.store, { recursive: true, force: true });
}, 60_000);

describe("the address of a public paper that is not there", () => {
  const PAGE = { accept: "text/html,application/xhtml+xml,*/*;q=0.8" };
  const open = async (paperId: string, query = "", headers: Record<string, string> = PAGE) => {
    signedOut();
    const { GET } = await import("@/app/api/v1/public/papers/[paperId]/route");
    const answer = await GET(new Request(`http://localhost/api/v1/public/papers/${paperId}${query}`, { headers }), { params: Promise.resolve({ paperId }) });
    return { status: answer.status, type: answer.headers.get("content-type"), body: await answer.text() };
  };
  const putUp = async (who: string, title: string) => {
    await as(who);
    expect(await putUpPaperAction(FORM_IDLE, form({ heading: "SSR", year: "2025", title, file: pdf() }))).toMatchObject({ ok: true });
    return (await owner.publicPaper.findFirstOrThrow({ where: { schoolId: people[who]!.school, title } })).id;
  };

  it("is a page to a browser, one for taken down and never there, with the way to the papers only where there are any", async () => {
    const down = await putUp("ADMIN", "ZZ Taken down");
    await putUp("ADMIN", "ZZ Stands");
    // The addresses the college gives out name its list.
    signedOut();
    const { default: Shelf } = await import("@/app/public/papers/[slug]/page");
    expect(await draw(Shelf({ params: Promise.resolve({ slug: SLUG("college") }) }))).toContain(`/api/v1/public/papers/${down}?of=${SLUG("college")}"`);
    await as("ADMIN");
    expect(await standPaperAction(FORM_IDLE, form({ paperId: down, to: "down" }))).toMatchObject({ ok: true });
    const gone = await open(down, `?of=${SLUG("college")}`);
    expect([gone.status, gone.type]).toEqual([404, "text/html; charset=utf-8"]);
    expect(gone.body).toContain(t("publicPapers.goneTitle"));
    expect(gone.body).toContain(`href="/public/papers/${SLUG("college")}"`);
    expect(gone.body).not.toContain("ZZ Mend four");
    expect((await open("never-was", `?of=${SLUG("college")}`)).body).toBe(gone.body);
    // Named by nobody, or a college whose papers are not public: the same words, no link and no name.
    const plain = await open(down);
    expect(plain.body).toContain("ask the college&#39;s office");
    expect(plain.body).not.toMatch(/<a |ZZ /);
    expect((await open(down, `?of=${SLUG("bare")}`)).body).toBe(plain.body);
    expect((await open(down, "?of=%22%3E%3Cb%3E")).body).toBe(plain.body);
    // A program reads what it read before.
    const json = await open(down, "", { accept: "application/json" });
    expect([json.status, json.type?.includes("json")]).toEqual([404, true]);
  });
});

describe("a file of the wrong kind", () => {
  it("is refused by its box, in the words of the one kind that is taken", async () => {
    await as("ADMIN");
    expect(await putUpPaperAction(FORM_IDLE, form({ heading: "SSR", year: "2025", title: "ZZ Letter", file: letter() }))).toMatchObject({ ok: false, field: "file", message: t("publicPapers.refuseNotPdf") });
    expect(await saveRoomFactsAction(FORM_IDLE, form({ name: "ZZ Room 9", capacity: "40", photo: letter() }))).toMatchObject({ ok: false, field: "photo", message: t("academics.refuseRoomPhoto") });
    expect(await signatureAction(FORM_IDLE, form({ image: letter() }))).toMatchObject({ ok: false, field: "image", message: t("examCell.refuseSignatureFile") });
  });
});

describe("what a page says is so", () => {
  it("a round of appraisals whose last day is before its first is refused in a sentence, at the last day", async () => {
    await as("PRINCIPAL");
    expect(await saveRoundAction(FORM_IDLE, form({ year: "2026", form: "UGC_TEACHER", opensOn: "2027-04-10", closesOn: "2027-04-01" }))).toMatchObject({ ok: false, field: "closesOn", message: "The last day is before the first day." });
  });

  it("the office's own box for what somebody asks about their data does not speak to that person", async () => {
    await as("ADMIN");
    const { default: Page } = await import("@/app/(app)/admin/privacy/page");
    const html = await draw(Page({ searchParams: Promise.resolve({}) } as never));
    expect(html).toContain("What they ask for");
    expect(html).not.toContain(t("dataPrivacy.fieldKind"));
  });

  it("a hostel check that is saved opens, says so and has more lines", async () => {
    await as("ADMIN");
    const answer = await safetyEventAction(FORM_IDLE, form({ kind: "HOSTEL_CHECK", hostelId: ids.hostel!, at: "2027-03-09T07:30", what: "ZZ round of the rooms", faultLines: "1", item0: "WINDOW", where0: "ZZ 21" })).then((s: FormState) => s, (e: { digest?: string }) => e);
    const kept = await owner.safetyEvent.findFirstOrThrow({ where: { schoolId: ids.college!, what: "ZZ round of the rooms" } });
    expect((answer as { digest?: string }).digest).toContain(`/admin/safety-register/${kept.id}?saved=1`);
    const { default: Page } = await import("@/app/(app)/admin/safety-register/[eventId]/page");
    const page = (saved?: string) => draw(Page({ params: Promise.resolve({ eventId: kept.id }), searchParams: Promise.resolve({ saved }) }));
    expect(await page("1")).toContain(t("safetyRegister.savedCheck"));
    expect(await page()).not.toContain(t("safetyRegister.savedCheck"));
  });

  it("a committee names whom the rule means, and one member is one", async () => {
    const office = await as("ADMIN");
    const id = (await saveCommittee(office, { kind: "ANTI_RAGGING", name: "ZZ Anti-ragging", members: [], orderedOn: null })).items[0]!.id;
    await pickMember(office, id, { membershipId: null, name: "ZZ One", seat: "OUTSIDE", role: "", joinedOn: "2027-01-01", termEndsOn: null });
    const { default: Page } = await import("@/app/(app)/admin/committees/page");
    const html = await draw(Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("· 1 member<");
    // By the member who has it and in the choice of a seat; no seat here is "From outside the college".
    expect(html.split("From an NGO that works with young people").length).toBeGreaterThan(2);
    expect(html).not.toContain(`>${t("iqac.committeeSeat.OUTSIDE")}</option>`);
    expect(html).toContain("Students, first-year and senior");
    // The note on who is missing says it too, of a committee with nobody of that kind.
    const bare = await as("bareOffice");
    const other = (await saveCommittee(bare, { kind: "ANTI_RAGGING", name: "ZZ Bare", members: [], orderedOn: null })).items[0]!.id;
    await pickMember(bare, other, { membershipId: null, name: "ZZ Press", seat: "PRESS", role: "", joinedOn: "2027-01-01", termEndsOn: null });
    expect(await draw(Page({ searchParams: Promise.resolve({}) }))).toMatch(/From an NGO that works with young people: 0 of 1/);
    // Every name a rule gives has its words.
    const dictionary = en.iqac.ruledSeat as Record<string, string>;
    const at = { region: "Maharashtra", departments: 0 };
    const named = (["COLLEGE", "AUTONOMOUS_COLLEGE"] as const).flatMap((kind) => ["GOVERNMENT", "STATE", "TRUST"].flatMap((ownership) => (["CDC", "GOVERNING_BODY", "BOARD_OF_STUDIES", "FINANCE", "ANTI_RAGGING"] as const).flatMap((k) => { const rule = ruleOf(k, { ...at, kind, ownership } as never); return rule ? [...Object.values(rule.names ?? {}), ...rule.needs.flatMap((n) => n.called ?? [])] : []; })));
    expect(new Set(named).size).toBe(Object.keys(dictionary).length);
    expect(named.filter((k) => !dictionary[k!])).toEqual([]);
  });

  it("a number of AICTE's and a council's registration are asked for in the words of their own paper", async () => {
    const add = (more: object) => ({ add: { membershipId: people.FACULTY!.membership, body: "", subject: "", approvalType: null, number: "ZZ-1", issuedOn: null, validUntil: null, proposalSentOn: null, portalJoinedOn: null, fileId: null, ...more } }) as never;
    await saveTeacherCredential(await as("ADMIN"), add({ kind: "AICTE_FACULTY_ID", number: "1-1234567890" }));
    await saveTeacherCredential(await as("ADMIN"), add({ kind: "COUNCIL_REGISTRATION", body: "ZZ Pharmacy Council", number: "ZZ-77", issuedOn: "2025-01-02" }));
    await expect(saveTeacherCredential(await as("ADMIN"), add({ kind: "COUNCIL_REGISTRATION", body: "ZZ Nursing Council", number: null }))).rejects.toMatchObject({ key: "teacherCredential.refuseNoNumber", field: "number" });
    await as("ADMIN");
    const { default: Page } = await import("@/app/(app)/admin/faculty-records/credentials/page");
    const html = await draw(Page({ searchParams: Promise.resolve({}) }));
    const forms = html.split("<form").slice(1).map((f) => f.slice(0, f.indexOf("</form>")));
    const of = (kind: string) => forms.filter((f) => f.includes(`name="kind" value="${kind}"`));
    const [aicte, council, approval] = [of("AICTE_FACULTY_ID"), of("COUNCIL_REGISTRATION"), of("UNIVERSITY_APPROVAL")];
    expect([aicte.length, council.length, approval.length].every((n) => n > 0)).toBe(true);
    for (const f of [...aicte, ...council]) expect(f).not.toMatch(/letter|name="proposalSentOn"|name="subject"/i);
    for (const f of aicte) expect(f).not.toMatch(/name="(issuedOn|validUntil)"/);
    expect(council[0]).toContain("Registration number");
    expect(council[0]).toContain("Date on the certificate");
    expect(approval[0]).toContain("Number on the letter");
    expect(html).toContain("certificate of 02/01/2025");
    expect(html).toContain("Renewed: write the new certificate");
  });

  it("a page of the week on paper names the college, the term and the day, each for itself", async () => {
    const schoolId = ids.college!;
    const term = await owner.academicTerm.create({ data: { schoolId, name: "ZZ Even 2027", academicYear: "2026–27", startsOn: "2027-01-01", endsOn: "2027-05-31", registrationOpensOn: "2026-12-01", registrationClosesOn: "2026-12-20" }, select: { id: true } });
    const { WeekPaperTable } = await import("@/components/academics/week-paper");
    const { default: Print } = await import("@/app/(app)/admin/academics/timetable/print/page");
    const paper = (name: string) => ({ id: name, name, cells: [], courses: [] });
    const sheets = ["ZZ A", "ZZ B", "ZZ C"].map((name) => React.createElement(WeekPaperTable, { key: name, t, locale: "en", by: "division", paper: paper(name), of: ["ZZ College", "ZZ Even 2027", "Printed on 10/03/2027"], weekdays: [1], periods: [], streams: false } as never));
    const html = await draw(Promise.resolve(React.createElement(React.Fragment, null, ...sheets)));
    expect(html.split("ZZ College · ZZ Even 2027 · Printed on 10/03/2027").length).toBe(4);
    await as("ADMIN");
    expect(await draw(Print({ searchParams: Promise.resolve({ termId: term.id }) }))).toContain("ZZ Even 2027");
  });

  it("a week's sheet with a refused line does not say that every line fits", async () => {
    const dom = await setUpDom("http://localhost/");
    try {
      const { WeekSheetForm } = await import("@/components/academics/week-tools");
      sheet.answer = { saved: false, fresh: 0, changed: 0, same: 0, refused: 1, lines: [{ line: 1, text: "ZZ line", state: "REFUSED", reason: "ZZ no such course" }] };
      const { host } = await dom.mount(dom.React.createElement(WeekSheetForm, { termId: "zz" }));
      const box = host.querySelector("textarea")!;
      await dom.act(() => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(box, "ZZ line");
        box.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      await dom.act(() => void host.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
      const said = host.querySelector('[role="status"]')!.textContent!;
      // Outside a provider each sentence stands as its key.
      expect(said).toContain("academics.weekSheetRefusedOne");
      expect(said).not.toContain("academics.weekSheetNothing");
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
      (globalThis as { React?: typeof React }).React = React;
    }
  });

  it("the chip of the box typed in stays inside the box, clear of its words and of its own button", async () => {
    const { typingPlace } = await import("@/lib/typing-place");
    const box = (left: number, right: number, top = 100, high = 46) => ({ left, right, top, bottom: top + high });
    for (const [b, width, own] of [[box(20, 370), 390, 0], [box(300, 700), 1280, 44], [box(20, 370, 100, 120), 390, 0]] as const) {
      const p = typingPlace(b, width, own);
      const chip = p.short ? 60 : 126;
      expect(p.top).toBeGreaterThanOrEqual(b.top - 1);
      expect(p.top + 46).toBeLessThanOrEqual(b.bottom + 1);
      const right = width - p.right;
      expect(right).toBeLessThanOrEqual(b.right - own);
      expect(b.right - p.keep!).toBeLessThanOrEqual(right - chip);
    }
    // A box of a few letters has it beside, never over it.
    const narrow = typingPlace(box(20, 100), 390, 0);
    expect(narrow.keep).toBeNull();
    expect(390 - narrow.right - 60).toBeGreaterThanOrEqual(100);
    // A magnifying glass takes room from the words too: the chip is then the language alone.
    expect([typingPlace(box(0, 300), 390, 44).short, typingPlace(box(0, 300), 390, 44, 44).short]).toEqual([false, true]);
  });

  it("the chip is measured from where a scroll bar begins, as what is fixed to the right is drawn from there", async () => {
    const dom = await setUpDom("http://localhost/");
    try {
      Object.defineProperty(dom.window.document.documentElement, "clientWidth", { value: 985, configurable: true });
      Object.defineProperty(dom.window, "innerWidth", { value: 1000, configurable: true });
      const { TypingSwitch } = await import("@/components/typing-switch");
      const { host } = await dom.mount(dom.React.createElement("div", null, dom.React.createElement(TypingSwitch), dom.React.createElement("input", { name: "zz", type: "text" })));
      const box = host.querySelector("input")!;
      box.getBoundingClientRect = () => ({ left: 0, right: 600, top: 80, bottom: 128, width: 600, height: 48, x: 0, y: 80, toJSON: () => null });
      await dom.act(() => box.focus());
      expect(dom.window.document.querySelector<HTMLElement>("[data-typing-chip]")!.style.right).toBe("386px");
      expect(box.style.paddingRight).toBe("131px");
      // Placed again on each key: the room it keeps itself is not taken for the box's own.
      await dom.act(() => void box.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "a", bubbles: true })));
      expect(box.style.paddingRight).toBe("131px");
      await dom.act(() => void box.dispatchEvent(new dom.window.FocusEvent("focusout", { bubbles: true })));
      expect(dom.window.document.querySelector<HTMLElement>("[data-typing-chip]")!.hidden).toBe(true);
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
      (globalThis as { React?: typeof React }).React = React;
    }
  });

  it("a file box says no name once its form has been emptied, as the file is gone with it", async () => {
    const dom = await setUpDom("http://localhost/");
    try {
      const { FileField } = await import("@/components/ui/file-field");
      const { host } = await dom.mount(dom.React.createElement("form", null, dom.React.createElement(FileField, { label: "ZZ paper", name: "file" })));
      const input = host.querySelector("input")!;
      Object.defineProperty(input, "files", { value: [{ name: "report.pdf" }], configurable: true });
      await dom.act(() => void input.dispatchEvent(new dom.window.Event("change", { bubbles: true })));
      expect(host.textContent).toContain("report.pdf");
      await dom.act(() => host.querySelector("form")!.reset());
      expect(host.textContent).not.toContain("report.pdf");
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
      (globalThis as { React?: typeof React }).React = React;
    }
  });
});

describe("how the pages are written", () => {
  const SRC = join(process.cwd(), "src");
  const sources = (dir = SRC): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? sources(path) : path.endsWith(".tsx") ? [path] : []; });
  const files = sources().map((path) => ({ at: relative(SRC, path), text: readFileSync(path, "utf8") }));
  const OPERATOR = /^app\/(root|appadmin)\//;

  it("a file is chosen with the house's own box, never the browser's in the browser's language", () => {
    const bare = files.filter((f) => !OPERATOR.test(f.at)).flatMap((f) => [...f.text.matchAll(/<(TextField|input)\b((?:[^<>]|=>|<[^<>]*>)*?)\/>/g)].filter((m) => /type="file"/.test(m[2]!) && !/sr-only|className="hidden"|\bhidden\b/.test(m[2]!)).map((m) => `${f.at}:${f.text.slice(0, m.index).split("\n").length}`));
    expect(bare).toEqual([]);
  });

  it("what opens a form shows an arrow: a summary set as a row has the house's own, as the browser's goes with it", () => {
    // Pages of a school's own, or of money, whose rows have another mark.
    const OTHERS = ["app/(app)/admin/fees/pupils/[studentMembershipId]/page.tsx", "app/(app)/admin/payroll/runs/[month]/page.tsx", "app/(app)/admin/payroll/salaries/page.tsx", "app/(app)/admin/payroll/structures/page.tsx", "components/previous-schools-panel.tsx", "components/health-card-reads.tsx", "components/pupil-record-pen-change.tsx", "components/quiz-review/chapter-items.tsx"];
    const bare = files.filter((f) => !OPERATOR.test(f.at) && !OTHERS.includes(f.at)).flatMap((f) =>
      [...f.text.matchAll(/<summary\b[\s\S]*?<\/summary>/g)].filter((m) => {
        const named = /^<summary[^>]*className=\{([A-Z_]+)\}/.exec(m[0])?.[1];
        const look = named ? (new RegExp(`const ${named} = "([^"]*)"`).exec(f.text)?.[1] ?? "") : m[0].slice(0, m[0].indexOf(">"));
        return /\b(inline-)?flex\b/.test(look) && !/Caret\w*Icon/.test(m[0]);
      }).map((m) => `${f.at}:${f.text.slice(0, m.index).split("\n").length}`),
    );
    expect(bare).toEqual([]);
  });
});
