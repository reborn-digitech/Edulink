import fs from "node:fs";
import path from "node:path";
import type { ReactElement } from "react";
import { screen } from "@testing-library/react-native";
import type { RecordChangeView } from "@edulink/contracts";
import { ToastProvider } from "@/components";
import { ChildLeftBanner } from "@/screens/family/shared";
import { RecordChangeCard } from "@/screens/shared/pupil-record";
import { StaffDecisions } from "@/screens/staff/decisions";
import { json, me, mountStaff, type Answers } from "./staff-harness";

/**
 * The day a thing is said to have happened is the day at the institution, as on the web: the first ten letters of an
 * instant are its day by UTC, which in India is the day before for anything done before half past five in the morning.
 */
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }), useLocalSearchParams: () => ({}) }));

const AT = "2026-08-10T20:00:00.000Z";
const PLACES = [
  ["Asia/Kolkata", "11/08/2026"],
  ["America/New_York", "10/08/2026"],
] as const;
const open = (ui: ReactElement, role: "PARENT" | "PRINCIPAL", timeZone: string, answers: Answers = {}) => mountStaff(<ToastProvider>{ui}</ToastProvider>, role, answers, { me: { ...me(role), timeZone } });

describe("the day an instant fell on", () => {
  it.each(PLACES)("is the institution's in %s: a child's leaving, what a family asked to change, a decision", async (zone, day) => {
    let shown = await open(<ChildLeftBanner name="ZZ Asha" leftAt={AT} />, "PARENT", zone);
    expect(await screen.findByText(new RegExp(day))).toBeTruthy();
    await shown.unmount();
    const change: RecordChangeView = { id: "zz", studentMembershipId: "zz", studentName: "ZZ Asha", className: null, requestedByName: "ZZ Guardian", byPupil: false, reason: "ZZ", status: "APPLIED", changes: [], declineReason: null, decidedByName: null, decidedAt: null, can: { decide: false, withdraw: false }, createdAt: AT };
    shown = await open(<RecordChangeCard change={change} />, "PARENT", zone);
    expect(await screen.findByText(new RegExp(day))).toBeTruthy();
    await shown.unmount();
    await open(<StaffDecisions />, "PRINCIPAL", zone, { "GET /api/v1/principal/decisions": () => json({ items: [{ id: "d1", at: AT, kind: "leave", action: "leave.x", approved: true, sentence: "ZZ" }], nextCursor: null, total: 1, own: true }) });
    expect(await screen.findByText(new RegExp(`^${day} · `))).toBeTruthy();
  });

  it("is never the first ten letters of an instant, but where those letters are the day", () => {
    const SRC = path.join(__dirname, "..", "..", "src");
    const cut = (fs.readdirSync(SRC, { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f))
      .flatMap((f) => [...fs.readFileSync(path.join(SRC, f), "utf8").matchAll(/((?:\w+\.)?\w+(?:\(\))?)[?!]?\.slice\(0, ?10\)/g)].map((m) => `${f.split(path.sep).join("/")}: ${m[1]}`))
      .sort();
    expect(cut).toEqual([
      "screens/expert/availability.tsx: slot.startsAt", // An expert's hours are kept and shown by UTC.
      "screens/family/agenda.tsx: toISOString()", // Here and where `toISOString()` stands below: a day key moved by whole days.
      "screens/hostel/warden.tsx: at.toISOString()",
      "screens/shared/assistant.tsx: a.revisedAt", // The day a guide was revised, typed.
      "screens/staff/office-college.tsx: closesAt", // An admission round's days are kept from 00:00 to 23:59:59 UTC of the days typed.
      "screens/staff/office-college.tsx: opensAt",
      "screens/staff/shared.tsx: toISOString()",
      "screens/teacher/timetable.tsx: d.toISOString()",
    ]);
  });
});
