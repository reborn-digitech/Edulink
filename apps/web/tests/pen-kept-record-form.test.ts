/**
 * A PEN KEPT ON THE SCHOOL'S OWN RECORD UNTIL THE CHECK IS SAID SO UNDER THE FIELD (decision 0013's added words;
 * src/components/pupil-record-form.tsx): to the admin, in place of the field's hint, and to the head, in place of its
 * locked note; a pupil and a guardian read a sentence of their own, that the school office entered it; at a checked
 * school the field reads as before. And where the school's own record holds another PEN than the one on the pupil's
 * account, the view saying that the copy may be cleared, the admin reads a sentence under the locked number and is given
 * a control that saves a blank PEN alone; the head, and an admin where the view does not say so, are given neither.
 *
 * In jsdom, loaded through the phone's jest-expo, as tests/intake-form-notes.test.ts loads it, where a sentence is drawn
 * as its key; the form's actions and the router are stood in for.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/parent/record/actions", () => ({ fileRecordChangeAction: vi.fn(), savePupilRecordAction: vi.fn() }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: vi.fn(), dismiss: vi.fn() }) }));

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
let PupilRecordForm: (typeof import("@/components/pupil-record-form"))["PupilRecordForm"];
const mounted: { root: Root; host: HTMLElement }[] = [];

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/admin/records/zz", pretendToBeVisual: true });
  const win = dom.window;
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "HTMLButtonElement", "HTMLFormElement", "FormData", "Element", "Node", "Event", "KeyboardEvent", "FocusEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("self", win);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  PupilRecordForm = (await import("@/components/pupil-record-form")).PupilRecordForm;
});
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

const VIEW = { studentMembershipId: "zz-pupil", studentName: "ZZ Riya", className: null, studentCode: null, birthdate: null, record: { penNumber: "50100000001" }, missing: [], missingForFiling: [], complete: true, canEdit: true, canRequest: false, change: null, penEditable: true, penChange: null, penOnRecordOnly: true, penOnRecordAtCollege: false };

async function draw(view: Record<string, unknown>, props: { admin?: boolean; office?: boolean }): Promise<string> {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  await React.act(async () => root.render(React.createElement(PupilRecordForm, { view: view as never, required: ["penNumber"], optional: [], ...props })));
  return host.textContent ?? "";
}

describe("a PEN kept on the school's own record until the check is said so under the field", () => {
  it("to the admin, in place of the field's hint", async () => {
    expect(await draw(VIEW, { admin: true, office: true })).toContain("pupilRecord.penOnRecordOnly");
  });
  it("to the head, in place of the locked note", async () => {
    const text = await draw({ ...VIEW, penEditable: false, canEdit: false }, { office: true });
    expect(text).toContain("pupilRecord.penOnRecordOnly");
    expect(text).not.toContain("pupilRecord.penLocked");
  });
  it("a pupil and a guardian read that the school office entered it", async () => {
    const text = await draw({ ...VIEW, penEditable: false, canEdit: false, canRequest: true }, {});
    expect(text).toContain("pupilRecord.penOnRecordFamily");
    expect(text).not.toContain("pupilRecord.penOnRecordOnly");
    expect(text).not.toContain("pupilRecord.penLocked");
  });
  it("at a checked school the field reads as before", async () => {
    const text = await draw({ ...VIEW, penOnRecordOnly: false, penEditable: false, canEdit: false }, { office: true });
    expect(text).toContain("pupilRecord.penLocked");
    expect(text).not.toContain("pupilRecord.penOnRecordOnly");
  });
});

describe("where the school's own record holds another PEN than the account's, the admin is given the control that clears the school's copy", () => {
  const DIFFERS = { ...VIEW, penEditable: false, penOnRecordOnly: false, penOnRecordAtCollege: false, penCopyClearable: true };
  const control = () => mounted[mounted.length - 1]!.host.querySelector<HTMLButtonElement>('[data-testid="record-pen-copy-clear"]');

  it("the admin reads the sentence under the locked number, and the control sends a save of a blank PEN alone", async () => {
    const save = vi.mocked((await import("@/app/(app)/parent/record/actions")).savePupilRecordAction);
    save.mockReset();
    save.mockResolvedValue({ ok: true } as never);
    const text = await draw(DIFFERS, { admin: true, office: true });
    expect(text).toContain("pupilRecord.penCopyDiffers");
    expect(control()?.textContent).toBe("pupilRecord.penCopyClear");
    await React.act(async () => control()!.click());
    expect(save.mock.calls).toEqual([["zz-pupil", { penNumber: "" }]]);
  });

  it("at a college the sentence and the control are the college's", async () => {
    const text = await draw({ ...DIFFERS, penOnRecordAtCollege: true }, { admin: true, office: true });
    expect(text).toContain("pupilRecord.penCopyDiffersCollege");
    expect(control()?.textContent).toBe("pupilRecord.penCopyClearCollege");
  });

  it("the head, and an admin where the view does not say so, are given neither", async () => {
    expect(await draw(DIFFERS, { office: true })).not.toContain("pupilRecord.penCopyDiffers");
    expect(control()).toBeNull();
    expect(await draw({ ...DIFFERS, penCopyClearable: undefined }, { admin: true, office: true })).not.toContain("pupilRecord.penCopyDiffers");
    expect(control()).toBeNull();
  });
});
