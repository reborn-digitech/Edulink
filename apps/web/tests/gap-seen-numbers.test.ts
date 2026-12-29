/**
 * WHAT WAS SEEN IN A BROWSER of the university's answer (24 December 2026), drawn as the pages draw it: a student who was
 * eligible for now, and was objected to afterwards, stood under "Objection to answer" with the objection and "Answered on"
 * the day of the decision before it, as if the objection had been answered before it was made; and the decision was said
 * nowhere. Nothing here opens a database.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { CollegeNumbers, UniversityList } from "@edulink/contracts";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { UniversityDesk } from "@/app/(app)/admin/records/university/university-desk";
import { CollegeNumbersCard } from "@/components/college-numbers";
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";

const draw = (node: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)))
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
const objection = { on: "2026-11-05", text: "The migration certificate has not come", repliedOn: null, reply: "" };
/** Eligible for now on 20 October, objected to on 5 November; and one whose decision stands. */
const objected = { state: "OBJECTION", result: "PROVISIONAL", resultOn: "2026-10-20" } as const;
const decided = { state: "ELIGIBLE", result: "ELIGIBLE", resultOn: "2026-10-20" } as const;

it("the office's list names a decision that an objection came after, in the order of the two", () => {
  const row = (over: object) => ({ studentMembershipId: "m1", name: "ZZ Asha", studentCode: "ZZ1", sentOn: "2026-08-10", reference: null, objection: null, prn: null, programmeCode: "ZZB", divisionName: null, rollNumber: null, left: false, ...over });
  const list = (over: object) => draw(React.createElement(UniversityDesk, { desk: { counts: {}, rows: [row(over)], page: 1, pages: 1, programmes: [], divisions: [], canEdit: false } as unknown as UniversityList, division: null }));
  const words = list({ ...objected, objection });
  expect(words).toMatch(/Objection to answer .*The university's decision: Eligible for now, 20\/10\/2026 .*05\/11\/2026: The migration certificate has not come/);
  expect(words).not.toContain("Answered on");
  expect(list(decided)).toMatch(/Eligible .*Answered on: 20\/10\/2026/);
  expect(list(decided)).not.toContain("The university's decision");
});

it("so does the student's own page", () => {
  const card = (over: object, objections: object[] = []) => draw(CollegeNumbersCard({ numbers: { prn: null, apaarId: null, abcId: null, otherProgramme: null, canEdit: false, university: { sentOn: "2026-08-10", reference: null, objections, updatedAt: null, ...over } } as unknown as CollegeNumbers, t: translator("en", "COLLEGE"), locale: "en" }));
  const words = card(objected, [objection]);
  expect(words).toMatch(/Objection to answer .*The university's decision Eligible for now, 20\/10\/2026 /);
  expect(words).toContain("Not answered yet");
  expect(words).not.toContain("Answered on");
  expect(card(decided)).toMatch(/Eligible .*Answered on 20\/10\/2026/);
});
