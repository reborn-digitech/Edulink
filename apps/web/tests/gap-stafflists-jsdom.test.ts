// @vitest-environment jsdom
/**
 * A10 (29 December 2026): the registration form in a browser. Refused, every tick, the choice of a minor beside a course
 * and the office's "passed before" stay as they were left, and the sentence stands under the course it is about; another
 * student's form begins clean. What the two actions answer is held by gap-stafflists.test.ts.
 */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { RegistrationView } from "@edulink/contracts";
import type { FormState } from "@/lib/form-state";
import { en } from "@edulink/i18n/en";
import { translatorFor } from "@edulink/i18n";

vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast() {} }) }));

type Root = { render(node: unknown): void; unmount(): void };
let React: typeof import("react");
let createRoot: (container: Element) => Root;
let RegistrationForm: (typeof import("@/components/academics/registration-form"))["RegistrationForm"];
beforeAll(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as typeof createRoot;
  RegistrationForm = (await import("@/components/academics/registration-form")).RegistrationForm;
});
afterAll(() => void vi.unstubAllGlobals());

const t = translatorFor(en as never, true);
const course = (id: string, more: object = {}) => ({ offeringId: id, courseCode: `ZZ-${id}`, courseName: `ZZ ${id}`, kind: "ELECTIVE", credits: 3, facultyName: null, divisionName: null, seatsLeft: null, required: false, chosen: false, mayWithdraw: false, ...more });
const view = (studentMembershipId: string) =>
  ({
    studentMembershipId, name: "ZZ", open: true, lateUntil: null, minCredits: 0, maxCredits: 30, chosenCredits: 0, creditsEarned: 0, exitPoints: [], withdrawn: [],
    programme: { code: "ZZ", name: "ZZ", schemeName: "ZZ", semester: 2, yearOfStudy: 1, divisionName: null, rollNumber: null, prn: null },
    term: { id: "term", name: "ZZ", registrationOpensOn: "2027-01-20", registrationClosesOn: "2027-02-20", withdrawBy: null },
    tracks: [{ id: "minor", kind: "MINOR", name: "ZZ Data" }],
    offerings: [course("core", { kind: "CORE", required: true, chosen: true }), course("full"), course("free"), course("held", { chosen: true }), course("next", { needs: { code: "ZZ1", name: "ZZ First", passed: false } })],
  }) as unknown as RegistrationView;

it("a refusal leaves every tick and choice, and stands under the course it is about; another student's form begins clean", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const got: string[][] = [];
  const action = async (_: FormState, form: FormData): Promise<FormState> => {
    got.push([...form.keys()].filter((k) => k.startsWith("course-")));
    return { ok: false, field: "course-full", message: "ZZ-full is full.", values: Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])) };
  };
  const draw = (student: string) => React.act(async () => root.render(React.createElement(RegistrationForm, { t, view: view(student), action, office: true })));
  const box = (name: string) => host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  await draw("one");
  await React.act(async () => {
    for (const name of ["course-full", "course-free", "course-held", "neededPassed"]) box(name).click();
    host.querySelector<HTMLSelectElement>('select[name="track-free"]')!.value = "minor";
  });
  const form = host.querySelector("form")!;
  await React.act(async () => void form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(got).toEqual([["course-full", "course-free"]]);
  const ticked = () => [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].filter((x) => x.checked).map((x) => x.name);
  expect(ticked()).toEqual(["course-core", "course-full", "course-free", "neededPassed"]);
  expect(host.querySelector<HTMLSelectElement>('select[name="track-free"]')!.value).toBe("minor");
  // Said once, under the course, and the box has the focus.
  const said = [...host.querySelectorAll('[role="alert"]')];
  expect(said.map((x) => x.textContent)).toEqual(["ZZ-full is full."]);
  expect(said[0]!.closest("li")!.textContent).toContain("ZZ full");
  expect([box("course-full").getAttribute("aria-describedby"), document.activeElement]).toEqual([said[0]!.id, box("course-full")]);

  await draw("two");
  expect(ticked()).toEqual(["course-core", "course-held"]);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await React.act(async () => root.unmount());
});
