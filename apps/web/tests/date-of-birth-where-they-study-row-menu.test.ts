/**
 * THE ROW MENU OF THE OFFICE'S PEOPLE PAGE AND A DATE OF BIRTH (decision 0012's amendment to point 32, clause (h)). The
 * office of a school a person has left does not add, change or clear their date of birth while they are a student at
 * another school or college; at a school Shalaghar has checked, the People page marks such a former pupil's row
 * (birthdateElsewhere), and on a row that carries it the menu offers no "Date of birth…". On a row that does not, and
 * has not left, it offers it.
 *
 * What runs here is the real component (src/app/(app)/admin/people/directory-menu.tsx), drawn by this app's own
 * react-dom into a DOM and opened by a click on its button. Its panels and the page's actions are stood in for, so that
 * no case here reads the database. The DOM is jsdom, reached through the phone app's jest as tests/ta-date-field.test.ts
 * reaches it; no package is added for this file.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }) }));
vi.mock("@/app/(app)/admin/people/actions", () => ({ cancelLeavingAction: async () => ({ ok: true }), reinstate: async () => ({ ok: true }), undoLeaving: async () => ({ ok: true }) }));
vi.mock("@/app/(app)/admin/people/row-actions", () => ({ PausePanel: () => null }));
vi.mock("@/app/(app)/admin/people/leaving-actions", () => ({ LeavingPanel: () => null }));
vi.mock("@/app/(app)/admin/people/staff-leaving-panel", () => ({ StaffLeavingPanel: () => null }));
vi.mock("@/app/(app)/admin/people/remove-actions", () => ({ RemovePanel: () => null }));
vi.mock("@/app/(app)/admin/people/subjects-panel", () => ({ SubjectsPanel: () => null }));
vi.mock("@/app/(app)/admin/people/parent-link-panel", () => ({ ParentLinkPanel: () => null }));
vi.mock("@/app/(app)/admin/people/family-links-panel", () => ({ FamilyLinksPanel: () => null }));
vi.mock("@/app/(app)/admin/people/birthdate-panel", () => ({ BirthdatePanel: () => null }));
vi.mock("@/app/(app)/admin/people/legal-name-panel", () => ({ LegalNamePanel: () => null }));
vi.mock("@/app/(app)/admin/people/first-signin-panel", () => ({ FirstSignInPanel: () => null }));
vi.mock("@/app/(app)/admin/people/office-reset-panel", () => ({ OfficeResetPanel: () => null }));
vi.mock("@/app/(app)/admin/people/staff-record-panel", () => ({ StaffRecordPanel: () => null }));
vi.mock("@/app/(app)/admin/people/duties-panel", () => ({ DutiesPanel: () => null }));

type DomWindow = Window & typeof globalThis;
type Jsdom = { JSDOM: new (html: string, options?: { url?: string; pretendToBeVisual?: boolean }) => { window: DomWindow } };

/** jsdom, through the phone app's jest (jest-expo, then jest-environment-jsdom), as tests/ta-date-field.test.ts loads it. */
function loadJsdom(): Jsdom {
  const here = dirname(fileURLToPath(import.meta.url));
  const mobile = createRequire(resolve(here, "../../mobile/package.json"));
  const jestExpo = createRequire(mobile.resolve("jest-expo/package.json"));
  const environment = createRequire(jestExpo.resolve("jest-environment-jsdom/package.json"));
  return environment("jsdom") as Jsdom;
}

type ReactModule = typeof import("react");
type Root = { render(node: unknown): void; unmount(): void };
type Menu = (typeof import("@/app/(app)/admin/people/directory-menu"))["DirectoryMenu"];
type Provider = (typeof import("@/lib/i18n/provider"))["I18nProvider"];
type Toasts = (typeof import("@/components/ui/toast"))["ToastProvider"];

/** The address the English dictionary is handed to the provider's own loader under, before the first render. */
const HREF = "/i18n/en.row-menu-date-of-birth.json";
const NAME = "ZZ Row Menu Person";

let dom: { window: DomWindow };
let React: ReactModule;
let createRoot: (container: Element) => Root;
let DirectoryMenu: Menu;
let I18nProvider: Provider;
let ToastProvider: Toasts;
const mounted: { root: Root; host: HTMLElement }[] = [];

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/admin/people", pretendToBeVisual: true });
  const win = dom.window;
  // What react-dom reads off the global scope when it loads and while it works.
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLIFrameElement", "Element", "Node", "Event", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // After the globals: react-dom decides whether it has a DOM when it is first loaded.
  React = await import("react");
  // The component's file is compiled to calls of React by its name.
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  const provider = await import("@/lib/i18n/provider");
  const { en } = await import("@/lib/i18n/en");
  await provider.loadDictionary(HREF, async () => ({ ok: true, json: async () => en }));
  I18nProvider = provider.I18nProvider;
  ToastProvider = (await import("@/components/ui/toast")).ToastProvider;
  DirectoryMenu = (await import("@/app/(app)/admin/people/directory-menu")).DirectoryMenu;
}, 120_000);

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await React.act(async () => root.unmount());
    host.remove();
  }
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

/** The menu of a row that has not left and is not a pupil's, opened: the words of each of its items, in their order. */
async function itemsOf(handed: { birthdateElsewhere?: boolean }): Promise<string[]> {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  const menu = React.createElement(DirectoryMenu, { membershipId: "zz-row-menu-place", name: NAME, isStudent: false, birthdate: "", suspended: false, hasLeft: false, zone: "Asia/Kolkata", ...handed });
  const page = React.createElement(I18nProvider, { locale: "en", href: HREF } as Parameters<Provider>[0], React.createElement(ToastProvider, null, menu));
  await React.act(async () => root.render(page));
  const button = host.querySelector<HTMLElement>(`button[aria-label="Actions for ${NAME}"]`);
  if (!button) return ["the menu's button was not drawn"];
  await React.act(async () => button.click());
  return [...host.querySelectorAll("button")].map((item) => item.textContent ?? "").filter((words) => words !== "");
}

describe("the row menu of the office's People page and a date of birth", () => {
  it("the People page's row menu offers no date of birth on a row that carries birthdateElsewhere, and offers it on a row that does not", async () => {
    expect(await itemsOf({ birthdateElsewhere: true }), "a row that carries it").toEqual(["Pause access"]);
    expect(await itemsOf({ birthdateElsewhere: false }), "a row that does not").toEqual(["Pause access", "Date of birth…"]);
    expect(await itemsOf({}), "a row handed nothing of it").toEqual(["Pause access", "Date of birth…"]);
  }, 60_000);
});
