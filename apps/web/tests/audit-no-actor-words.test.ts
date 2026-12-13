/**
 * A ROW WITH NO ACTOR IN A SCHOOL'S LOG IS DRAWN IN THE READER'S LANGUAGE by src/lib/safety.ts listAudit, by the key the
 * operator's log draws it by (root.systemActor), in Hindi and in Marathi: decision 0013, rule 3's row, written with no
 * actor, among them. The web's table and the door's answer, and through it the phone's entries, take that name from
 * listAudit, by reading. "Removed user" stays as it was, by reading.
 *
 * AND IT IS NOT READ AS A PERSON NAMED LIKE THE WORD: listAudit's entry carries `system`, true where the row has no
 * actor, and the door's answer (adminSafety, read through the contract's adminSafetySchema) carries it on; the web's
 * table (audit-table.tsx) draws a flagged row's word as a label and a person's name as a name, whatever the name is.
 * The phone's list is held by apps/mobile/test/screens/admin-safety.test.tsx.
 *
 * As the database's owner; the reader's language is the cookie's (tests/stubs/next-headers), as for a reader signed out.
 * A ZZ school and people of this suite's own, removed afterwards. The table is rendered to markup, the label component
 * stood in for by a recorder of what it is handed.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { adminSafetySchema } from "@edulink/contracts";
import { __resetCookies, __setCookie } from "../tests/stubs/next-headers";
import { listAudit } from "@/lib/safety";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import type { AuditEntry } from "@/lib/safety-labels";

(globalThis as { React?: typeof React }).React = React;
/** What the table hands the label component, in place of the component. */
const handed = vi.hoisted(() => [] as unknown[]);
vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children }: { children: unknown }) => {
    handed.push(children);
    return null;
  },
}));

import { adminSafety } from "@/lib/api-reads/admin";
import { AuditTable } from "@/app/(app)/admin/safety/audit-table";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";

const db = new PrismaClient();
/** The suite's two rows: the one with no actor, and the one of a person whose preferred name is the word. */
const NO_ACTOR = "user.birthdate.changedElsewhere";
const NAMESAKE = "school.profile.update";
const STAMP = Date.now();
const ids: Record<string, string> = {};

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `ZZ No Actor ${STAMP.toString(36)}`, slug: `zz-no-actor-${STAMP}`, code: `ZNA${String(STAMP).slice(-6)}`, contactEmail: `zz-no-actor-${STAMP}@test.invalid`, timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  ids.admin = (await db.user.create({ data: { name: "ZZ No Actor Admin", email: `zz-no-actor-admin-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  ids.seat = (await db.membership.create({ data: { userId: ids.admin, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  await db.auditLog.create({ data: { schoolId: ids.school, actorUserId: null, action: "user.birthdate.changedElsewhere", targetType: "Membership", targetId: ids.seat } });
  ids.namesake = (await db.user.create({ data: { name: "ZZ No Actor Namesake", preferredName: "System", email: `zz-no-actor-namesake-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  await db.auditLog.create({ data: { schoolId: ids.school, actorUserId: ids.namesake, action: NAMESAKE, targetType: "Membership", targetId: ids.seat } });
});

afterAll(async () => {
  __resetCookies();
  if (ids.school) {
    await db.auditLog.deleteMany({ where: { schoolId: ids.school } });
    await db.membership.deleteMany({ where: { schoolId: ids.school } });
    await db.school.deleteMany({ where: { id: ids.school } });
  }
  if (ids.admin) await db.user.deleteMany({ where: { id: ids.admin } });
  if (ids.namesake) await db.user.deleteMany({ where: { id: ids.namesake } });
  await db.$disconnect();
});

const office = () => ({ sessionId: "test", membershipId: ids.seat, schoolId: ids.school, role: "ADMIN", user: { id: ids.admin, prefs: { locale: "en" } } }) as unknown as ActiveContext;

describe("a row with no actor in a school's log is drawn in the reader's language", () => {
  it("in Hindi and in Marathi, by the key the operator's log uses", async () => {
    for (const locale of ["hi", "mr"] as const) {
      __resetCookies();
      __setCookie("edulink_locale", locale);
      const [row] = await listAudit(office(), { action: "user.birthdate.changedElsewhere" });
      expect(row?.actorName).toBe(translator(locale)("root.systemActor"));
      expect(row?.actorName).not.toBe("System");
    }
  });
});

describe("a row with no actor is not read as a person named like the word", () => {
  it("a row with no actor carries the flag, and a row whose actor is a person named like the word does not", async () => {
    __resetCookies();
    const rows = await listAudit(office());
    const of = (action: string) => rows.filter((row) => row.action === action).map((row) => [row.actorName, row.system])[0];
    expect(of(NO_ACTOR)).toEqual(["System", true]);
    expect(of(NAMESAKE)).toEqual(["System", false]);
  });

  it("the door's answer carries the flag", async () => {
    __resetCookies();
    const answer = adminSafetySchema.parse(await adminSafety(office() as Parameters<typeof adminSafety>[0], { tab: "audit" }));
    const flag = (action: string) => answer.audit.find((row) => row.action === action)?.system;
    expect([flag(NO_ACTOR), flag(NAMESAKE)]).toEqual([true, false]);
  });

  it("the web's table draws a row with no actor as a label, and a person named like the word as a name", () => {
    const entry: AuditEntry = { id: "zz-no-actor-entry", action: "zz.noActor", actorName: "System", system: true, targetType: null, targetId: null, meta: {}, ip: null, at: new Date() };
    const drawn = (row: AuditEntry) => {
      handed.length = 0;
      const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(AuditTable, { rows: [row] })));
      return handed.includes(row.actorName) ? "label" : html.includes(`>${row.actorName}</span>`) ? "name" : "neither";
    };
    expect([drawn(entry), drawn({ ...entry, system: false })]).toEqual(["label", "name"]);
  });
});
