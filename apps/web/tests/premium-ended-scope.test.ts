/**
 * THE NOTICE'S SCOPE, REFUSED BEFORE ANYTHING IS READ (decision 0012, point 24; src/lib/premium-ended.ts). A scope that is
 * not one, as a caller or a set-up that failed might pass it, throws from the filter, from a run and from a preview, and
 * reaches no database: here the app's database client is a stand-in that records every call through it and refuses it,
 * so that no case of this file can read or write a school, whatever the code under it does. Its control case shows the
 * stand-in sees a call when a scope is one.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { reached } = vi.hoisted(() => ({ reached: [] as string[] }));
vi.mock("@/lib/db", () => {
  /** A call through the client: recorded, and refused. */
  const refuse = (path: string) => () => {
    reached.push(path);
    return Promise.reject(new Error(`the database was reached: ${path}`));
  };
  const model = (name: string) => new Proxy({}, { get: (_target, method) => (typeof method === "string" && method !== "then" ? refuse(`${name}.${method}`) : undefined) });
  return { db: new Proxy({}, { get: (_target, name) => (typeof name !== "string" || name === "then" ? undefined : name.startsWith("$") ? refuse(name) : model(name)) }) };
});

import { EVERY_SCHOOL, premiumEndedWhere, previewPremiumEnded, tellPremiumEnded, type PremiumEndedScope } from "@/lib/premium-ended";

const REFUSED = "tellPremiumEnded needs a scope: a non-empty list of school ids with fixturesOnly, or the all-schools marker the command passes. Nothing was told.";
/** Scopes a caller might pass by mistake, each named. */
const BAD: [string, unknown][] = [
  ["no scope", undefined],
  ["null", null],
  ["an object with no ids", {}],
  ["ids not given", { schoolIds: undefined, fixturesOnly: true }],
  ["an empty list", { schoolIds: [], fixturesOnly: true }],
  ["an empty id", { schoolIds: [""], fixturesOnly: true }],
  ["an id that is no string", { schoolIds: [7], fixturesOnly: true }],
  ["no fixturesOnly", { schoolIds: ["s1"] }],
  ["a fixturesOnly that is not yes or no", { schoolIds: ["s1"], fixturesOnly: "yes" }],
  ["another marker", Symbol("every school")],
  ["the marker's words", "every school"],
];

beforeEach(() => {
  reached.length = 0;
});

describe("a scope that is not one is refused before anything is read (decision 0012, point 24)", () => {
  it("each throws from the filter, from a run and from a preview, and nothing reaches the database", async () => {
    const answers: string[] = [];
    for (const [what, scope] of BAD) {
      const s = scope as PremiumEndedScope;
      let built: string;
      try {
        premiumEndedWhere(s);
        built = "built";
      } catch (error) {
        built = (error as Error).message;
      }
      answers.push(`${what}, the filter: ${built}`);
      answers.push(`${what}, a run: ${await tellPremiumEnded(new Date(), s).then(() => "resolved", (error: Error) => error.message)}`);
      answers.push(`${what}, a preview: ${await previewPremiumEnded(s).then(() => "resolved", (error: Error) => error.message)}`);
    }
    expect({ answers, reached }).toEqual({ answers: BAD.flatMap(([what]) => [`${what}, the filter: ${REFUSED}`, `${what}, a run: ${REFUSED}`, `${what}, a preview: ${REFUSED}`]), reached: [] });
  });

  it("a scope that is one goes to the database, the stand-in seeing it (the control)", async () => {
    await expect(tellPremiumEnded(new Date(), { schoolIds: ["s1"], fixturesOnly: true })).rejects.toThrow("the database was reached: school.findMany");
    await expect(previewPremiumEnded(EVERY_SCHOOL)).rejects.toThrow("the database was reached: school.findMany");
    expect(reached).toEqual(["school.findMany", "school.findMany"]);
  });
});
