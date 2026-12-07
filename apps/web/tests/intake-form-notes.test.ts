/**
 * AN ADMITTED ROW SAYS ITS NOTES IN WORDS ON THE WEB'S INTAKE PAGE (src/app/(app)/admin/intake/form.tsx): the class's,
 * where its cohort has already moved up, and what became of the row's PEN where it was not written onto the account
 * (decision 0013, rule 1: at a school the operator has not checked, a row's PEN is left off for a returning pupil who is
 * or was at another school or college here, or who has a child at one), each under the pupil's name and not only as a
 * badge's tooltip, and both in the result's download. A row from a server that sends the PEN's note in `warnKey` alone
 * says it in words too. A row that was not taken in says its reason beside its name, and the download's reason column
 * holds it.
 *
 * In jsdom, loaded through the phone's jest-expo, as tests/terms-controls-plans-open.test.ts loads it, where a sentence is
 * drawn as its key; the intake's action is stood in for, and the download's rows are read where the form hands them to toCsv.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { runIntake, refresh, toast, downloaded } = vi.hoisted(() => ({ runIntake: vi.fn(), refresh: vi.fn(), toast: vi.fn(), downloaded: { rows: null as Record<string, unknown>[] | null } }));
vi.mock("@/app/(app)/admin/intake/actions", () => ({ runIntake }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast, dismiss: vi.fn() }) }));
vi.mock("@/lib/spreadsheet-client", () => ({ readSpreadsheet: vi.fn(), saveXlsx: vi.fn(), SPREADSHEET_ACCEPT: ".csv" }));
vi.mock("@/lib/csv", async (importOriginal) => {
  const original = (await importOriginal()) as typeof import("@/lib/csv");
  return { ...original, toCsv: (rows: Record<string, unknown>[]) => ((downloaded.rows = rows), original.toCsv(rows as never)) };
});

type DomWindow = Window & typeof globalThis;
type Jsdom = { JSDOM: new (html: string, options?: { url?: string; pretendToBeVisual?: boolean }) => { window: DomWindow } };

function loadJsdom(): Jsdom {
  const here = dirname(fileURLToPath(import.meta.url));
  const mobile = createRequire(resolve(here, "../../mobile/package.json"));
  const jestExpo = createRequire(mobile.resolve("jest-expo/package.json"));
  const environment = createRequire(jestExpo.resolve("jest-environment-jsdom/package.json"));
  return environment("jsdom") as Jsdom;
}

type ReactModule = typeof import("react");
type Root = { render(node: unknown): void; unmount(): void };

let dom: { window: DomWindow };
let React: ReactModule;
let createRoot: (container: Element) => Root;
let IntakeForm: (typeof import("@/app/(app)/admin/intake/form"))["IntakeForm"];
const mounted: { root: Root; host: HTMLElement }[] = [];

const PROMOTED = "intake.classWasPromoted";
const PEN_NOT_CHECKED = "intake.penNotChecked";
const PEN_TAKEN = "intake.penTaken";
const LIST = "name,date of birth,class,student code\nZZ Gita,13/03/2013,ZZ Class A,STU-7K2M-9QDX";

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/admin/intake", pretendToBeVisual: true });
  const win = dom.window;
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLButtonElement", "HTMLAnchorElement", "Element", "Node", "Event", "KeyboardEvent", "FocusEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("self", win);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // The download hands its file to an anchor; nothing here follows it.
  win.HTMLAnchorElement.prototype.click = () => undefined;
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  IntakeForm = (await import("@/app/(app)/admin/intake/form")).IntakeForm;
});

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await React.act(async () => root.unmount());
    host.remove();
  }
  runIntake.mockReset();
  downloaded.rows = null;
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

/** The form, a list typed into it and admitted, the action answering with one admitted row carrying `notes`. */
const admitted = (notes: { warnKey?: string; penNoteKey?: string }) => answered({ admitted: 1, outcome: { line: 2, name: "ZZ Gita", status: "admitted", studentCode: "STU-7K2M-9QDX", className: "ZZ Class A", guardian: "none", linked: true, ...notes } });

/** The form, a list typed into it and sent, the action answering with the one row `outcome`. */
async function answered(answer: { admitted: number; outcome: Record<string, unknown> }): Promise<HTMLElement> {
  runIntake.mockResolvedValue({ ok: true, problems: [], result: { admitted: answer.admitted, guardiansInvited: 0, withoutAdmissionDate: 0, problems: [], outcomes: [answer.outcome] } });
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  await React.act(async () => root.render(React.createElement(IntakeForm, { classNames: ["ZZ Class A"], today: "2026-12-05" })));
  const list = host.querySelector<HTMLTextAreaElement>('[data-testid="intake-list"]')!;
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!;
  await React.act(async () => {
    setter.call(list, LIST);
    list.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await React.act(async () => {
    host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
  });
  await React.act(async () => {
    await Promise.all(runIntake.mock.results.map((r) => Promise.resolve(r.value)));
  });
  return host;
}

async function download(host: HTMLElement): Promise<Record<string, unknown>> {
  const button = [...host.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes("intake.downloadResult"))!;
  await React.act(async () => button.click());
  return downloaded.rows![0]!;
}

describe("an admitted row says its notes in words on the web's intake page", () => {
  it("a row whose class was moved up and whose PEN was left off says both under the pupil's name, and the download's note holds both", async () => {
    const host = await admitted({ warnKey: "intake.classWasPromoted", penNoteKey: "intake.penNotChecked" });
    const row = host.querySelector("tbody tr")!;
    expect(row.textContent).toContain(PROMOTED);
    expect(row.textContent).toContain(PEN_NOT_CHECKED);
    expect((await download(host)).note).toBe(`${PROMOTED} ${PEN_NOT_CHECKED}`);
  });

  it("a row from a server that sends the PEN's note in warnKey alone says it in words too, and the download holds it", async () => {
    const host = await admitted({ warnKey: "intake.penTaken" });
    expect(host.querySelector("tbody tr")!.textContent).toContain(PEN_TAKEN);
    expect((await download(host)).note).toBe(PEN_TAKEN);
  });

  it("a row that was not taken in says its reason beside its name, and the download's reason column holds it (a guard)", async () => {
    const host = await answered({ admitted: 0, outcome: { line: 2, name: "ZZ Gita", status: "failed", reasonKey: "intake.accountChangedMeanwhile" } });
    expect(host.textContent).toContain("intake.accountChangedMeanwhile");
    expect(await download(host)).toMatchObject({ outcome: "intake.failed", reason: "intake.accountChangedMeanwhile" });
  });
});
