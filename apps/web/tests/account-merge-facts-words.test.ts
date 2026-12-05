/**
 * WHAT THE PERSON IS TOLD OF DECISION 0013'S RULE 2 ON THE PAGE THAT JOINS TWO ACCOUNTS (src/app/account/merge). The page
 * says the rule before a password is typed; and a refusal for facts that do not match is said at the action's boundary in
 * the reader's words: that the two cannot be joined yet, each fact that does not match with what each account holds, the
 * dates in the reader's form, and what can be done; never a PEN's digits.
 *
 * As the database's owner, under a session of the suite's own (the cookies stood in for, tests/stubs/next-headers). The
 * page is rendered whole, as tests/subscriptions-pages.test.ts renders the operator's pages. @test.invalid accounts of
 * this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
(globalThis as { React?: typeof React }).React = React;
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/account/merge",
  useSearchParams: () => new URLSearchParams(),
}));
import { hashPassword } from "@/lib/crypto";
import { createSession } from "@/lib/session";
import { en } from "@/lib/i18n/en";
import { check } from "@/app/account/merge/actions";
import MergeAccountsPage from "@/app/account/merge/page";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";

const db = new PrismaClient();
const STAMP = Date.now();
const MAIL = (who: string) => `zz-merge-words-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Zz-merge-words-${STAMP}-Ibis`;
const PEN = `67${String(STAMP).slice(-9)}`;
const ids: Record<string, string> = {};

async function shell(child: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, child)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}
const fill = (sentence: string, vars: Record<string, string>) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, v), sentence);

beforeAll(async () => {
  const hash = await hashPassword(PASSWORD);
  ids.kept = (await db.user.create({ data: { name: "ZZ Words Asha Rao", email: MAIL("kept"), passwordHash: hash, prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  ids.other = (await db.user.create({ data: { name: "ZZ Words Esha Rao", email: MAIL("other"), passwordHash: hash, prefs: "{}", isTestFixture: true, birthdate: new Date("2013-03-13T00:00:00.000Z"), penNumber: PEN }, select: { id: true } })).id;
  __resetCookies();
  __setHeaders({});
  await createSession(ids.kept, {});
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const people = [ids.kept, ids.other].filter((x): x is string => Boolean(x));
  await db.rateLimit.deleteMany({ where: { OR: [{ bucket: { contains: `-${STAMP}@test.invalid` } }, ...people.map((id) => ({ bucket: `merge:${id}` }))] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("the page that joins two accounts says decision 0013's rule 2, and each fact that stops a joining", () => {
  it("the page says the rule above the form, before a password is typed, beside its opening sentences", async () => {
    const html = await shell(await MergeAccountsPage());
    expect(html).toContain(en.merge.rule);
    expect(html.indexOf("<form"), "the form is drawn").toBeGreaterThan(-1);
    expect(html.indexOf(en.merge.rule), "the rule stands above the form").toBeLessThan(html.indexOf("<form"));
    expect(html).toContain(fill(en.merge.introNamed, { name: "ZZ Words Asha Rao", login: MAIL("kept") }));
    expect(html).toContain(en.merge.whatComesDescription);
  });

  it("a refusal says that the two cannot be joined yet, each fact that does not match with what each account holds, the date in the reader's form, and what can be done, never a PEN's digits", async () => {
    const answered = await check({ identifier: MAIL("other"), password: PASSWORD });
    expect(answered).toEqual({
      ok: false,
      error: [
        en.refusal.mergeFactsDiffer,
        fill(en.refusal.mergeNamesDiffer, { kept: "ZZ Words Asha Rao", other: "ZZ Words Esha Rao" }),
        fill(en.refusal.mergeDateOnOtherOnly, { other: "13/03/2013" }),
        en.refusal.mergePenOnOther,
        en.refusal.mergePenOtherBringOver,
      ].join(" "),
    });
    expect(JSON.stringify(answered)).not.toContain(PEN);
  });
});
