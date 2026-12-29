// @vitest-environment jsdom
/**
 * WHAT THE OFFICE KEEPS WHEN PART OF A CLASS IS REFUSED (24 December 2026). A step for the ticked students, refused for
 * one of them, cleared every tick, so the day could not be put right without finding them again; and a sheet saved with a
 * line refused emptied the box, while the answer went on naming the line. Now those refused stay ticked and the lines stay.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { StudentLinesResult, UniversityList } from "@edulink/contracts";

const answers = vi.hoisted(() => ({ step: vi.fn(), sheet: vi.fn() }));
vi.mock("@/app/(app)/admin/records/college-actions", () => ({ universityStepAction: answers.step, universitySheetAction: answers.sheet }));
vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast() {} }) }));
vi.mock("@/lib/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push() {}, replace() {}, refresh() {} }) }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<object>()), useT: () => (key: string) => key, useLocale: () => "en" }));

type Root = { render(node: unknown): void; unmount(): void };
let React: typeof import("react");
let createRoot: (container: Element) => Root;
let UniversityDesk: (typeof import("@/app/(app)/admin/records/university/university-desk"))["UniversityDesk"];
beforeAll(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as typeof createRoot;
  UniversityDesk = (await import("@/app/(app)/admin/records/university/university-desk")).UniversityDesk;
});
afterAll(() => void vi.unstubAllGlobals());
beforeEach(() => void vi.clearAllMocks());

const row = (n: number) => ({ studentMembershipId: `m${n}`, name: `ZZ ${n}`, studentCode: `ZZ${n}`, state: "SENT", sentOn: "2026-09-01", reference: null, objection: null, resultOn: null, prn: null, programmeCode: "ZZB", divisionName: null, rollNumber: null, left: false });
const desk = { counts: {}, rows: [row(1), row(2), row(3)], page: 1, pages: 1, programmes: [], divisions: [], canEdit: true } as unknown as UniversityList;
const answer = (refused: { line: number | null; id: string }[], preview = false): { ok: true; result: StudentLinesResult } => ({ ok: true, result: { preview, changed: 3 - refused.length, unchanged: 0, lines: [], refused: refused.map((r) => ({ line: r.line, studentMembershipId: r.id, name: "ZZ", reason: "no" })) } });

async function drawn(run: (host: HTMLElement) => Promise<void>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await React.act(async () => root.render(React.createElement(UniversityDesk, { desk, division: null })));
  try {
    await run(host);
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
}
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  React.act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
const press = (el: Element) => React.act(async () => void el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const ticks = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>('[data-testid="university-list"] tbody input[type="checkbox"]')].map((x) => x.checked);
const button = (host: Element, words: string) => [...host.querySelectorAll("button")].find((b) => b.textContent!.includes(words))!;

it("the students refused stay ticked, and those written do not", async () => {
  await drawn(async (host) => {
    const step = host.querySelector<HTMLElement>('[data-testid="university-step"]')!;
    await press(host.querySelector('[aria-label="collegeOffice.placingTickAll"]')!);
    expect(ticks(host)).toEqual([true, true, true]);
    const day = step.querySelector<HTMLInputElement>("input")!;
    await type(day, "01/11/2026");
    answers.step.mockResolvedValueOnce(answer([{ line: null, id: "m2" }]));
    await press(button(step, "collegeOffice.uniStepSave"));
    expect(answers.step).toHaveBeenCalledWith(expect.objectContaining({ studentMembershipIds: ["m1", "m2", "m3"] }));
    expect(ticks(host)).toEqual([false, true, false]);
    // Put right and sent again, it goes for that student alone; with nobody refused, nobody stays ticked.
    answers.step.mockResolvedValueOnce(answer([]));
    await press(button(step, "collegeOffice.uniStepSave"));
    expect(answers.step).toHaveBeenLastCalledWith(expect.objectContaining({ studentMembershipIds: ["m2"] }));
    expect(ticks(host)).toEqual([false, false, false]);
  });
});

it("a sheet with a line refused stays in its box, and one written whole leaves it", async () => {
  await drawn(async (host) => {
    const sheet = host.querySelector<HTMLElement>('[data-testid="university-sheet"]')!;
    const box = () => sheet.querySelector("textarea")!;
    const save = async (refused: { line: number; id: string }[]) => {
      answers.sheet.mockResolvedValueOnce(answer(refused, true)).mockResolvedValueOnce(answer(refused));
      await press(button(sheet, "collegeOffice.placingCheck"));
      await press(sheet.querySelector('[data-testid="university-save"]')!);
    };
    const lines = "ZZ1,2026001\nZZ2,2026002\nZZ3,2026003";
    await type(box(), lines);
    await save([{ line: 2, id: "m2" }]);
    expect(answers.sheet).toHaveBeenLastCalledWith(expect.objectContaining({ preview: false }));
    expect(box().value).toBe(lines);
    await save([]);
    expect(box().value).toBe("");
  });
});
