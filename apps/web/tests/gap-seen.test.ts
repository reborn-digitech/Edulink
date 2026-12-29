/**
 * WHAT WAS SEEN IN A BROWSER on the accreditation desk's pages (24 December 2026), drawn as the pages draw them:
 *
 *   a paper's form offered "Not indexed", which the register refuses, and chose a list for the teacher; a teacher correcting
 *   an entry they share did not read whose it is; an activity of the NSS unit stood without a button and without a word why;
 *   a budget that is no amount was refused without saying what is wrong; and the principal who reads a report that waits
 *   for the signature found no way to it. The box for the people added to an activity said to correct it afterwards, on
 *   the form that corrects it; an activity of another year was "recorded" and nowhere on the page; and the research desk
 *   did not say that a retracted paper is in none of its figures.
 *
 * Nothing here opens a database.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

(globalThis as { React?: typeof React }).React = React;
const seen = vi.hoisted(() => ({ added: [] as object[], research: {} as object }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireApiUser: async () => ({ schoolId: "s", role: "ADMIN" }) }));
vi.mock("@/lib/corps", async (original) => ({ ...(await original<object>()), addCorpsActivity: async (_: object, __: string, saved: object) => void seen.added.push(saved) }));
vi.mock("@/lib/duty-desks", async (original) => ({ ...(await original<object>()), researchDesk: async () => seen.research }));
vi.mock("@/components/stream-records/duty-page", async (original) => ({ ...(await original<object>()), dutyPageContext: async () => ({ ctx: { schoolId: "s", role: "ADMIN" }, moduleOn: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { corpsActivityAction } from "@/app/(app)/duties/actions";
import ResearchDeskPage from "@/app/(app)/duties/research/page";
import { ActivityForm } from "@/components/iqac/activity-form";
import { FilingList } from "@/components/iqac/filing-list";
import { ActivityRegister } from "@/components/iqac/registers";
import { ResearchForm, type ResearchEntry } from "@/components/iqac/research-form";
import { moreOf } from "@/lib/activity-form";
import { FORM_IDLE } from "@/lib/form-state";
import { RuleRefusal } from "@/lib/rule-refusal";

const t = translator("en");
const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
const anita = { id: "m-anita", name: "Dr Anita Deo" };
const vikas = { id: "m-vikas", name: "Dr Vikas Phadnis" };

describe("the form of the research register", () => {
  const form = (over: Partial<React.ComponentProps<typeof ResearchForm>> = {}) => draw(React.createElement(ResearchForm, { back: "/faculty/research", today: "2026-12-24", teachers: [anita, vikas], desk: false, me: anita.id, ...over }));
  const indexing = (html: string) => /<select[^>]*name="indexing"[^>]*>(.*?)<\/select>/.exec(html)![1]!;
  const paper: ResearchEntry = { id: "r1", kind: "PUBLICATION", title: "Wear of carbide tips", indexing: "SCOPUS", year: 2026, amountLakhs: null, faculty: [vikas, anita], updatedAt: "2026-12-24T06:00:00.000Z" };

  it("asks where a new paper is indexed, chooses nothing for the teacher, and offers no answer that is refused", () => {
    const asked = indexing(form());
    expect(asked).toMatch(/<option value="" selected="">Choose<\/option>/);
    expect(asked.match(/<option /g)).toHaveLength(5);
    expect(asked).not.toContain("Not indexed");
    expect(indexing(form({ item: paper }))).toMatch(/<option value="SCOPUS" selected="">/);
    // One kept without it, from before it was asked, is asked again when it is corrected.
    expect(indexing(form({ item: { ...paper, indexing: "NONE" } }))).toMatch(/<option value="" selected="">/);
  });

  it("a teacher who shares an entry reads whose it is; its own teacher and the desk do not need the line", () => {
    expect(form({ item: paper })).toContain("Entered for Dr Vikas Phadnis.");
    expect(form({ item: paper, me: vikas.id })).not.toContain("Entered for");
    expect(form({ item: paper, desk: true })).not.toContain("Entered for");
    expect(form({ item: { ...paper, faculty: [] } })).not.toContain("Entered for");
  });
});

describe("the register of activities", () => {
  it("says where the unit's activity is corrected; one of the desk's own has its buttons", () => {
    const row = { id: "a1", title: "Blood donation camp", at: "2026-08-15", endsOn: null, participants: 40, staffParticipants: 0, fileId: null, canEdit: true, version: "v" };
    const list = (rows: object[], canEdit = true) => draw(React.createElement(ActivityRegister, { t, back: "/iqac/registers", items: rows as never, canEdit, staff: [], locale: "en" as never }));
    const units = list([{ ...row, kind: "NSS", hours: 6 }]);
    expect(units).toContain("It is corrected on the NSS unit&#x27;s page.");
    expect(units).not.toContain("activity=a1");
    const own = list([{ ...row, kind: "NSS" }]);
    expect(own).toContain("activity=a1");
    expect(own).not.toContain("unit&#x27;s page");
    expect(list([{ ...row, kind: "NSS", hours: 6 }], false)).not.toContain("unit&#x27;s page");
  });

  it("the box for the part taken says what it does on a new activity and on one being corrected", () => {
    const form = (a?: object) => draw(ActivityForm({ t, back: "/iqac/registers", staff: [anita], agreements: [], a: a as never }));
    const [afterwards, above] = ["To give each their own, correct the activity afterwards.", "each of them has a box of their own above."];
    expect(form()).toContain(afterwards);
    expect(form()).not.toContain(above);
    const correcting = form({ id: "a1", kind: "SEMINAR", title: "ZZ Seminar", at: "2026-08-15", endsOn: null, participants: 40, staffParticipants: 0, fileId: null, canEdit: true, version: "v" });
    expect(correcting).toContain(above);
    expect(correcting).not.toContain(afterwards);
  });

  it("one of the unit's that belongs to another year than the page's is told where it went, on the page", async () => {
    const press = (at: string) => {
      const form = new FormData();
      for (const [k, v] of Object.entries({ corps: "NSS", year: "2026", title: "ZZ Tree day", at, hours: "3" })) form.set(k, v);
      return corpsActivityAction(FORM_IDLE, form);
    };
    expect(await press("2026-08-15")).toEqual({ ok: true, n: 1, message: "The activity is recorded." });
    // The year of records begins in June.
    expect(await press("2026-05-31")).toMatchObject({ ok: true, message: "The activity is recorded.", note: "This activity is under 2025-26, the year of its day, and not in the list shown here." });
    expect(seen.added).toMatchObject([{ at: "2026-08-15" }, { at: "2026-05-31" }]);
  });

  it("a budget that is no amount is refused with words about the amount, at its box", () => {
    const form = new FormData();
    form.set("budget", "abc");
    let refused: unknown;
    try { moreOf(form); } catch (e) { refused = e; }
    expect(refused).toBeInstanceOf(RuleRefusal);
    expect(refused).toMatchObject({ key: "iqac.activityDetail.refuseBudget", field: "budget" });
    form.set("budget", "25,000");
    expect(moreOf(form).detail.budgetPaise).toBe(2_500_000);
  });
});

it("the research desk says that a retracted paper is in no count, only where there is one", async () => {
  const item = { id: "r1", kind: "PUBLICATION", title: "ZZ Wear", indexing: "SCOPUS", year: 2026, amountLakhs: null, facultyName: "Dr Anita Deo", retractedOn: null as string | null };
  const page = async (retractedOn: string | null) => {
    seen.research = { items: [{ ...item, retractedOn }], perFaculty: [], byYear: [], totals: { items: 1, publications: retractedOn ? 0 : 1, projects: 0, amountLakhs: 0, fromYear: 2026, toYear: 2026 } };
    return draw(await ResearchDeskPage());
  };
  const said = "Retracted papers stand in the list below and are in no count.";
  expect(await page("2026-12-01")).toContain(said);
  expect(await page(null)).not.toContain(said);
});

describe("the filings, as the principal reads them", () => {
  const filing = (status: string, over: object = {}) => ({ id: "f1", kind: "AQAR", year: 2025, status, format: "PDF", hash: "0123456789abcdef0123", figures: {}, figureNames: {}, generatedAt: "2026-12-20T05:00:00.000Z", signedOffAt: null, principalNote: null, programmeId: null, departmentId: null, filedOn: null, approvedOn: null, receiptFileId: null, ...over });
  const list = (status: string, over: { signs?: boolean; canGenerate?: boolean } = {}) => draw(FilingList({ t, locale: "en", filings: { items: [filing(status)], canGenerate: over.canGenerate ?? false, recordsDiffer: [] } as never, council: { nbaDepartments: [] } as never, points: new Map(), today: "2026-12-24", zone: "Asia/Kolkata", back: "/iqac/documents", signs: over.signs ?? true }));

  it("a report that waits for the signature leads to the page where it is signed or returned; for nobody else, and in no other state", () => {
    expect(list("AWAITING_SIGNOFF")).toMatch(/<a[^>]*href="\/principal\/accreditation"[^>]*>Sign it off or return it<\/a>/);
    expect(list("AWAITING_SIGNOFF", { signs: false })).not.toContain("/principal/accreditation");
    for (const status of ["DRAFT", "RETURNED", "SIGNED_OFF"]) expect(list(status), status).not.toContain("/principal/accreditation");
  });

  it("the boxes for the day filed stand below the row of buttons, not inside it", () => {
    const html = list("SIGNED_OFF", { signs: false, canGenerate: true });
    const row = html.indexOf("flex flex-wrap items-end gap-2");
    const box = html.indexOf('name="filedOn"');
    expect(row).toBeGreaterThan(0);
    expect(box).toBeGreaterThan(html.indexOf("</div>", html.indexOf("/api/v1/iqac/filings/f1/file")));
    expect(html.slice(row, box)).toContain("</div><form");
  });
});
