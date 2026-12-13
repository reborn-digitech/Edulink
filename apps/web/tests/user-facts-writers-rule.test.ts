/**
 * WHO WRITES A PERSON'S DATE OF BIRTH, LEGAL NAME AND PEN (decision 0013, rule 1). An update of these facts on an account
 * stands only in the files listed here, each with its reason, so that a writer added later is seen. Read with
 * TypeScript's parser over apps/web/src: an update of User (update, updateMany or upsert, through any client, or nested
 * in another model's write through one of User's relation fields, as its update or upsert) whose data names
 * `birthdate`, `name` or `penNumber`, as a key whole, a shorthand or the key of a spread object,
 * stands only in the files listed here, each with its reason; outside them, no update of User builds its data where this
 * rule cannot read it (a variable, or a spread of anything but an object literal or a constant of the same file declared
 * as one), and an upsert's `create` and `update` are read as its data; and no raw statement updates "User" (a row lock,
 * SELECT … FOR UPDATE, is no update). A PEN reaches an account that exists through assignPen (src/lib/pen.ts) alone,
 * which is called from four files besides its own, each of which asks the limit but the move at the check
 * (src/lib/superuser.ts), which runs only at a school just checked, where the limit never holds, and from no other way
 * in its own file. In the listed files, an update that names one of the three is an updateMany whose where holds that
 * the account has not been joined into another; the invitation's acceptance instead takes the account's row and reads
 * that under the lock before it writes.
 * In birthdate.ts and legal-name.ts such an update is the statement handed to writeUnlessJoinedSince
 * (src/lib/joined-since.ts), and the accounts joined into the account are read before the first of the writer's
 * answers; the invitation's acceptance reads them before its two questions on a typed date and again under the
 * account's lock.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import ts from "typescript";

const FACTS = new Set(["birthdate", "name", "penNumber"]);

/** The files that write these facts onto an account, and why each may. */
const WRITERS: Record<string, string> = {
  "src/lib/birthdate.ts": "the office's writer of a date of birth (setMemberBirthdate) and the person's own (setOwnBirthdate)",
  "src/lib/legal-name.ts": "the office's correction of a legal name (correctLegalName)",
  "src/app/invite/[token]/actions.ts": "the invitation's acceptance",
  "src/lib/pen.ts": "assignPen, the one writer of a PEN onto an account that exists",
};

/** The files that call assignPen besides its own, each with its reason. */
const PEN_CALLERS: Record<string, string> = {
  "src/lib/intake.ts": "the intake's first PEN on an account it links, asking rule 1's limit",
  "src/lib/pen-changes.ts": "a correction of a PEN, its head and guardian having agreed, asking rule 1's limit",
  "src/lib/pupil-records.ts": "the record's first PEN, asking rule 1's limit",
  // Exempt from asking the limit: the move runs only at a school just checked, where the limit never holds.
  "src/lib/superuser.ts": "the move at the check (decision 0013): a school's kept PENs onto its pupils' accounts, made only after the mark is written",
};
/** The callers exempt from asking rule 1's limit, each for the reason its line above gives, and the one function of each whose calls the exemption covers. */
const LIMIT_EXEMPT: Record<string, string> = { "src/lib/superuser.ts": "moveKeptPens" };
/** Rule 1's limit, as a writer asks it: for a person with a life elsewhere, or, for a PEN already on an account, for every pupil (notCheckedRefusal). */
const LIMIT_CALLS = new Set(["uncheckedSchoolRefusal", "uncheckedSchoolLimitHolds", "notCheckedRefusal"]);

/** The invitation's acceptance: its file, and its one function that writes these facts onto an account that exists. */
const INVITATION = "src/app/invite/[token]/actions.ts";
const INVITATION_WRITER = "acceptInvite";
/** In the other listed files, an update of User whose data this rule cannot read: by its function, with its reason. */
const UNREAD_DATA: Record<string, Record<string, string>> = {
  "src/lib/birthdate.ts": { writeDatedMarks: "one direction of the daily check of the stored mark: its data is the mark alone, by its parameter's type" },
};
/** A spread in the where of an update that names one of the three: by file, function and text, with its reason. */
const WHERE_SPREADS: Record<string, string> = {
  "src/lib/pen.ts assignPen ...condition": "the PEN the account must hold when the number is written, where the caller names one",
};

/**
 * The files that write a date of birth or a legal name onto an account that exists: the two writers' own, and the
 * invitation's.
 */
const JOINED_FILES = new Set(["src/lib/birthdate.ts", "src/lib/legal-name.ts", "src/app/invite/[token]/actions.ts"]);
/** The reading of the accounts joined into an account, and what a writer hands its statement to (joined-since.ts). */
const JOINED_READING = "accountsJoinedInto";
const JOINED_HELPER = "writeUnlessJoinedSince";
/** A writer's answers, by the functions that give them; and the acceptance's two questions on a typed date. */
const ANSWERS = new Set(["mayEditOwnBirthdate", "isStudentAnywhere", "studiesAtAnotherSchool", "uncheckedSchoolRefusal", "countsUnderEighteen"]);
const QUESTIONS = new Set(["isStudentAnywhere", "uncheckedSchoolLimitHolds"]);
/** What a writer may call before its reading, each with its reason: a call of any other name there is refused. */
const BEFORE_THE_READING: Record<string, string> = {
  checkBirthdate: "the parse of a typed date",
  safeParse: "the parse of a correction's reason",
  cleanLegalName: "the parse of a typed name",
  findFirst: "the member's read",
  toISOString: "a date as its day, for the answer to a save of the date on file",
  slice: "a date as its day, for the answer to a save of the date on file",
};

/** User's relation fields on every model, read from the schema: a write through one of them is a write of User. */
const USER_RELATIONS = new Set(
  [...readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8").matchAll(/^\s+(\w+)\s+User(?:\[\]|\?)?(?:\s|$)/gm)].map((m) => m[1]!),
);

const ROOT = process.cwd();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [path] : [];
  });
}

type Finding = { file: string; line: number; text: string };
type Call = { file: string; name: string; fn: string | null };
/** A call in a file of JOINED_FILES: its place, its arguments as written, and the const its result is given to. */
type Named = Call & { pos: number; args: string[]; boundTo: string | null };
/** The name of the function a node stands in: a declared function, a method, or an arrow or function expression given to a variable. */
function enclosing(node: ts.Node): string | null {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isFunctionDeclaration(p) && p.name) return p.name.text;
    if (ts.isMethodDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
    if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isVariableDeclaration(p.parent) && ts.isIdentifier(p.parent.name)) return p.parent.name.text;
  }
  return null;
}
/** What an update's where holds at its top level: the account's id, `mergedIntoUserId: null`, and its spreads. */
type Where = { literal: boolean; id: boolean; notJoined: boolean; spreads: string[] };
const NO_WHERE: Where = { literal: false, id: false, notJoined: false, spreads: [] };
/**
 * An update of User: the facts its data names, what of its data the rule cannot read, its verb, whether it is nested
 * in another model's write, its function, its place in the file, and its where; and, where it is the statement handed
 * to writeUnlessJoinedSince, the reading handed with it, as that call's second argument is written.
 */
type Write = Finding & { facts: string[]; unread: string[]; verb: string; nested: boolean; fn: string | null; pos: number; where: Where; handed: string | null };
/** A place in a function: a raw statement that takes an account's row, or a read of whether an account was joined. */
type Spot = { file: string; fn: string | null; pos: number };

const all = (node: ts.Node): ts.Node[] => [node, ...node.getChildren().flatMap(all)];

function keyName(name: ts.PropertyName | undefined): string | null {
  if (!name) return null;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
  return null;
}

/** Reads one file: its updates of User, with the facts each names and what the rule could not read, and its raw updates. */
function read(path: string): { writes: Write[]; raw: Finding[]; calls: Call[]; locks: Spot[]; joinedReads: Spot[]; named: Named[] } {
  const file = relative(ROOT, path);
  const sf = ts.createSourceFile(file, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const at = (node: ts.Node): Finding => ({ file, line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.getText().replace(/\s+/g, " ").slice(0, 100) });
  // The constants of this file declared as an object literal, which a spread may name.
  const constants = new Map<string, ts.ObjectLiteralExpression>();
  for (const n of all(sf)) {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isObjectLiteralExpression(n.initializer) && ts.isVariableDeclarationList(n.parent) && n.parent.flags & ts.NodeFlags.Const) {
      constants.set(n.name.text, n.initializer);
    }
  }
  // The keys an object literal names, read through its spreads; what cannot be read is said so.
  const keysOf = (obj: ts.ObjectLiteralExpression, keys: string[], unread: string[], seen = new Set<ts.Node>()) => {
    if (seen.has(obj)) return;
    seen.add(obj);
    for (const p of obj.properties) {
      if (ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p)) {
        const k = keyName(p.name);
        if (k) keys.push(k);
        else unread.push(`a computed key: ${p.getText().slice(0, 40)}`);
      } else if (ts.isShorthandPropertyAssignment(p)) keys.push(p.name.text);
      else if (ts.isSpreadAssignment(p)) {
        const e = p.expression;
        if (ts.isObjectLiteralExpression(e)) keysOf(e, keys, unread, seen);
        else if (ts.isIdentifier(e) && constants.has(e.text)) keysOf(constants.get(e.text)!, keys, unread, seen);
        else unread.push(`a spread of ${e.getText().replace(/\s+/g, " ").slice(0, 60)}`);
      } else unread.push(`a member it cannot read: ${p.getText().slice(0, 40)}`);
    }
  };
  const dataOf = (arg: ts.ObjectLiteralExpression, key: string) => arg.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && keyName(p.name) === key);
  // What an update's where holds at its top level, where the where is written as an object literal.
  const whereOf = (arg: ts.Expression | undefined): Where => {
    const where = arg && ts.isObjectLiteralExpression(arg) ? dataOf(arg, "where")?.initializer : undefined;
    if (!where || !ts.isObjectLiteralExpression(where)) return NO_WHERE;
    return {
      literal: true,
      id: where.properties.some((p) => (ts.isPropertyAssignment(p) && keyName(p.name) === "id") || (ts.isShorthandPropertyAssignment(p) && p.name.text === "id")),
      notJoined: where.properties.some((p) => ts.isPropertyAssignment(p) && keyName(p.name) === "mergedIntoUserId" && p.initializer.kind === ts.SyntaxKind.NullKeyword),
      spreads: where.properties.filter(ts.isSpreadAssignment).map((p) => p.expression.getText()),
    };
  };

  const writes: Write[] = [];
  const raw: Finding[] = [];
  const calls: Call[] = [];
  const locks: Spot[] = [];
  const joinedReads: Spot[] = [];
  const named: Named[] = [];
  // Where an update is the statement handed to writeUnlessJoinedSince, the body of that call's third argument: the
  // call's second argument as written, the reading handed with it.
  const handedTo = (node: ts.Node): string | null => {
    for (let p = node.parent; p; p = p.parent) {
      if (ts.isCallExpression(p) && ts.isIdentifier(p.expression) && p.expression.text === JOINED_HELPER) {
        const [, reading, statement] = p.arguments;
        return reading && statement && ts.isArrowFunction(statement) && statement.body === node ? reading.getText() : null;
      }
    }
    return null;
  };
  // A write of User nested in another model's write, through one of User's relation fields: its `update` (its own
  // `data`, or the object itself) or its `upsert` (its `create` and `update`), each read as an update of User's data.
  const nested = (obj: ts.ObjectLiteralExpression, seen = new Set<ts.Node>()) => {
    if (seen.has(obj)) return;
    seen.add(obj);
    for (const p of obj.properties) {
      if (!ts.isPropertyAssignment(p) || !ts.isObjectLiteralExpression(p.initializer)) continue;
      const k = keyName(p.name);
      if (k && USER_RELATIONS.has(k)) {
        for (const q of p.initializer.properties) {
          if (!ts.isPropertyAssignment(q)) continue;
          const verb = keyName(q.name);
          if (verb !== "update" && verb !== "upsert") continue;
          const keys: string[] = [];
          const unread: string[] = [];
          const body = q.initializer;
          if (!ts.isObjectLiteralExpression(body)) unread.push(`its nested ${verb} is ${body.getText().replace(/\s+/g, " ").slice(0, 60)}`);
          else {
            const parts = verb === "upsert" ? ["create", "update"] : dataOf(body, "data") ? ["data"] : [];
            if (parts.length === 0) keysOf(body, keys, unread);
            for (const part of parts) {
              const d = dataOf(body, part);
              if (!d) unread.push(`no ${part} it can find in its nested ${verb}`);
              else if (ts.isObjectLiteralExpression(d.initializer)) keysOf(d.initializer, keys, unread);
              else unread.push(`its nested ${verb}'s ${part} is ${d.initializer.getText().replace(/\s+/g, " ").slice(0, 60)}`);
            }
          }
          writes.push({ ...at(q), facts: [...new Set(keys.filter((x) => FACTS.has(x)))], unread, verb, nested: true, fn: enclosing(q), pos: q.getStart(), where: NO_WHERE, handed: null });
        }
      }
      nested(p.initializer, seen);
    }
  };
  for (const n of all(sf)) {
    // A call of assignPen or of the limit, by its name or as a member.
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
      if (name === "assignPen" || (name && LIMIT_CALLS.has(name))) calls.push({ file, name, fn: enclosing(n) });
    }
    // In the files named in JOINED_FILES, every call: its name, function, place and arguments, and the const its result
    // is given to, through an await or without one.
    if (JOINED_FILES.has(file) && ts.isCallExpression(n)) {
      const callee = n.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
      const value = ts.isAwaitExpression(n.parent) ? n.parent : n;
      const decl = value.parent;
      const isConst = ts.isVariableDeclaration(decl) && decl.initializer === value && ts.isIdentifier(decl.name) && ts.isVariableDeclarationList(decl.parent) && (decl.parent.flags & ts.NodeFlags.Const) !== 0;
      if (name) named.push({ file, name, fn: enclosing(n), pos: n.getStart(), args: n.arguments.map((a) => a.getText()), boundTo: isConst && ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name) ? decl.name.text : null });
    }
    // Another model's write, whose data may hold a nested write of User.
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ["create", "createMany", "update", "updateMany", "upsert"].includes(n.expression.name.text)) {
      const on = n.expression.expression;
      const arg = n.arguments[0];
      if (!(ts.isPropertyAccessExpression(on) && on.name.text === "user") && arg && ts.isObjectLiteralExpression(arg)) {
        for (const part of ["data", "create", "update"]) {
          const d = dataOf(arg, part);
          if (d && ts.isObjectLiteralExpression(d.initializer)) nested(d.initializer);
        }
      }
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ["update", "updateMany", "upsert"].includes(n.expression.name.text)) {
      const on = n.expression.expression;
      if (!(ts.isPropertyAccessExpression(on) && on.name.text === "user")) continue;
      const keys: string[] = [];
      const unread: string[] = [];
      const arg = n.arguments[0];
      if (!arg || !ts.isObjectLiteralExpression(arg)) unread.push("its argument is not an object literal");
      else {
        const parts = n.expression.name.text === "upsert" ? ["create", "update"] : ["data"];
        for (const part of parts) {
          const d = dataOf(arg, part);
          if (!d) unread.push(`no ${part} it can find`);
          else if (ts.isObjectLiteralExpression(d.initializer)) keysOf(d.initializer, keys, unread);
          else unread.push(`its ${part} is ${d.initializer.getText().replace(/\s+/g, " ").slice(0, 60)}`);
        }
        if (arg.properties.some((p) => ts.isSpreadAssignment(p) || ts.isShorthandPropertyAssignment(p))) unread.push("its argument spreads or names its parts by shorthand");
      }
      writes.push({ ...at(n), facts: [...new Set(keys.filter((k) => FACTS.has(k)))], unread, verb: n.expression.name.text, nested: false, fn: enclosing(n), pos: n.getStart(), where: whereOf(arg), handed: handedTo(n) });
    }
    // A raw statement: the text of a tagged template or of a string handed to a $…Raw call.
    const rawText =
      ts.isTaggedTemplateExpression(n) && ts.isPropertyAccessExpression(n.tag) && /^\$(execute|query)Raw/.test(n.tag.name.text)
        ? n.template.getText()
        : ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^\$(execute|query)Raw/.test(n.expression.name.text) && n.arguments[0]
          ? n.arguments[0].getText()
          : null;
    if (rawText && /\bUPDATE\s+(("?\w+"?)\.)?"User"/i.test(rawText)) raw.push(at(n));
    // A raw statement that takes an account's row, and a read of whether an account has been joined into another.
    if (rawText && /\bFROM\s+"User"[\s\S]*\bFOR NO KEY UPDATE\b/i.test(rawText)) locks.push({ file, fn: enclosing(n), pos: n.getStart() });
    if (ts.isPropertyAccessExpression(n) && n.name.text === "mergedIntoUserId") joinedReads.push({ file, fn: enclosing(n), pos: n.getStart() });
  }
  return { writes, raw, calls, locks, joinedReads, named };
}

const files = sourceFiles(join(ROOT, "src"));
const read_ = files.map(read);
const writes = read_.flatMap((r) => r.writes);
const raws = read_.flatMap((r) => r.raw);
const calls = read_.flatMap((r) => r.calls);
const locks = read_.flatMap((r) => r.locks);
const joinedReads = read_.flatMap((r) => r.joinedReads);
const named = read_.flatMap((r) => r.named);

describe("who writes a person's date of birth, legal name and PEN (decision 0013, rule 1)", () => {
  it("the rule reads what it holds: it finds the writes of the date of birth and of the legal name in their writers' files", () => {
    expect(writes.length).toBeGreaterThan(20);
    expect(writes.some((w) => w.file === "src/lib/birthdate.ts" && w.facts.includes("birthdate"))).toBe(true);
    expect(writes.some((w) => w.file === "src/lib/legal-name.ts" && w.facts.includes("name"))).toBe(true);
  });

  it("an update of User that names the date of birth or the legal name stands only in a listed writer's file", () => {
    const outside = writes.filter((w) => w.facts.length > 0 && !(w.file in WRITERS));
    expect(outside.map((w) => `${w.file}:${w.line} names ${w.facts.join(", ")}: ${w.text}`)).toEqual([]);
  });

  it("outside the listed files, no update of User builds its data where this rule cannot read it", () => {
    const unread = writes.filter((w) => w.unread.length > 0 && !(w.file in WRITERS));
    expect(unread.map((w) => `${w.file}:${w.line} ${w.unread.join("; ")}: ${w.text}`)).toEqual([]);
  });

  it("no raw statement updates User", () => {
    expect(raws.map((r) => `${r.file}:${r.line} ${r.text}`)).toEqual([]);
  });

  it("a PEN reaches an account that exists through assignPen alone, called from the four listed files besides its own and from no other way in its own", () => {
    expect(writes.some((w) => w.file === "src/lib/pen.ts" && w.facts.includes("penNumber"))).toBe(true);
    const callers = [...new Set(calls.filter((c) => c.name === "assignPen").map((c) => c.file))].sort();
    expect(callers).toEqual(Object.keys(PEN_CALLERS).sort());
    // The one write naming the PEN is assignPen's, in pen.ts.
    expect(writes.filter((w) => w.facts.includes("penNumber")).map((w) => w.file)).toEqual(["src/lib/pen.ts"]);
  });

  it("each file that calls assignPen asks rule 1's limit, but the move at the check", () => {
    const asking = new Set(calls.filter((c) => LIMIT_CALLS.has(c.name)).map((c) => c.file));
    // Exempt only where every call of assignPen in the file stands in the one function its exemption names.
    const exempt = (file: string) => file in LIMIT_EXEMPT && calls.filter((c) => c.file === file && c.name === "assignPen").every((c) => c.fn === LIMIT_EXEMPT[file]);
    expect(Object.keys(PEN_CALLERS).filter((file) => !exempt(file) && !asking.has(file))).toEqual([]);
  });

  it("in the files that write a date of birth, a legal name or a PEN onto an account that exists, each update that names one is an updateMany whose own condition is that the account has not been joined into another, but in the invitation's acceptance, which takes the account's row and reads that under the lock before it writes", () => {
    const place = (w: Write) => `${w.file}:${w.line}`;
    const listed = writes.filter((w) => w.file in WRITERS && w.file !== INVITATION);
    const naming = listed.filter((w) => w.facts.length > 0);
    // The clause reads what it holds: in each of those files it finds an update that names one of the three.
    expect(Object.keys(WRITERS).filter((file) => file !== INVITATION && !naming.some((w) => w.file === file)), "listed files with no update that names one").toEqual([]);
    // Such an update is an updateMany, not nested in another model's write, whose where is an object literal that holds
    // at its top level the account's id and `mergedIntoUserId: null`; a spread in that where is one named above.
    const onCondition = (w: Write) =>
      w.verb === "updateMany" && !w.nested && w.where.literal && w.where.id && w.where.notJoined && w.where.spreads.every((spread) => `${w.file} ${w.fn} ...${spread}` in WHERE_SPREADS);
    const not = naming.filter((w) => !onCondition(w)).map(place);
    expect(not.length, `not an updateMany on that condition: ${not.join(", ")}`).toBe(0);
    // An update whose data the rule cannot read stands only in a function named above with its reason.
    const unread = listed.filter((w) => w.unread.length > 0);
    const unnamed = unread.filter((w) => !(w.fn !== null && w.fn in (UNREAD_DATA[w.file] ?? {}))).map(place);
    const namedFunctions = Object.values(UNREAD_DATA).reduce((n, functions) => n + Object.keys(functions).length, 0);
    expect([unread.length, unnamed.length], `updates whose data the rule cannot read, and those in no named function: ${unnamed.join(", ")}`).toEqual([namedFunctions, 0]);
    // The invitation's acceptance: each of its updates that names one of the three, or whose data the rule cannot read,
    // stands in its one function, after that function's lock of the account's row and after its read, under the lock,
    // of whether the account has been joined into another.
    const invited = writes.filter((w) => w.file === INVITATION && (w.facts.length > 0 || w.unread.length > 0));
    const lock = Math.min(...locks.filter((spot) => spot.file === INVITATION && spot.fn === INVITATION_WRITER).map((spot) => spot.pos));
    const readUnderIt = Math.min(...joinedReads.filter((spot) => spot.file === INVITATION && spot.fn === INVITATION_WRITER && spot.pos > lock).map((spot) => spot.pos));
    const outOfPlace = invited.filter((w) => !(w.fn === INVITATION_WRITER && w.pos > readUnderIt)).map(place);
    expect([invited.length, outOfPlace.length], `the invitation's such updates, and those not after its lock and its read: ${outOfPlace.join(", ")}`).toEqual([2, 0]);
  });

  it("in the files that write a date of birth or a legal name onto an account that exists, each such update is the statement handed to writeUnlessJoinedSince, and the accounts joined into the account are read before the first of the writer's answers; the invitation's acceptance reads them before its two questions on a typed date and again under the account's lock, before it writes", () => {
    const place = (w: Write) => `${w.file}:${w.line}`;
    const naming = writes.filter((w) => w.file !== INVITATION && JOINED_FILES.has(w.file) && w.facts.some((fact) => fact === "birthdate" || fact === "name"));
    // The clause reads what it holds: the three writers' updates, each in its function.
    expect(naming.map((w) => String(w.fn)).sort(), "the functions whose update names a date of birth or a legal name").toEqual(["correctLegalName", "setMemberBirthdate", "setOwnBirthdate"]);
    // Each such update is the statement handed to the helper.
    const notHanded = naming.filter((w) => w.handed === null).map(place);
    expect(notHanded.length, `not the statement handed to ${JOINED_HELPER}: ${notHanded.join(", ")}`).toBe(0);
    // In its function the accounts joined into the account are read once; the reading is given to a const, which is the
    // one handed to the helper; and it stands before each of the function's answers, by its place in the source.
    const inFn = (w: Write) => named.filter((c) => c.file === w.file && c.fn === w.fn);
    const misread = naming
      .filter((w) => {
        const readings = inFn(w).filter((c) => c.name === JOINED_READING);
        const answers = inFn(w).filter((c) => ANSWERS.has(c.name));
        const [reading] = readings;
        return !(readings.length === 1 && reading && reading.boundTo !== null && reading.boundTo === w.handed && answers.length > 0 && answers.every((c) => c.pos > reading.pos));
      })
      .map((w) => String(w.fn));
    expect(misread.length, `not one reading, given to a const, before the first answer and handed to the helper: ${misread.join(", ")}`).toBe(0);
    // Before its reading a writer calls nothing but what BEFORE_THE_READING names with its reason.
    const early = naming.flatMap((w) => {
      const reading = inFn(w).find((c) => c.name === JOINED_READING);
      return inFn(w)
        .filter((c) => reading && c.pos < reading.pos && !(c.name in BEFORE_THE_READING))
        .map((c) => `${w.fn} ${c.name}`);
    });
    expect(early.length, `called before the reading: ${early.join(", ")}`).toBe(0);
    // The invitation's acceptance: two readings, the first before the first of its two questions on a typed date, the
    // second handed the transaction's client after the lock of the account's row and the read under it, and before
    // its updates.
    const inAcceptance = named.filter((c) => c.file === INVITATION && c.fn === INVITATION_WRITER);
    const readings = inAcceptance.filter((c) => c.name === JOINED_READING).sort((a, b) => a.pos - b.pos);
    const questions = inAcceptance.filter((c) => QUESTIONS.has(c.name)).map((c) => c.pos);
    const lock = Math.min(...locks.filter((spot) => spot.file === INVITATION && spot.fn === INVITATION_WRITER).map((spot) => spot.pos));
    const readUnderIt = Math.min(...joinedReads.filter((spot) => spot.file === INVITATION && spot.fn === INVITATION_WRITER && spot.pos > lock).map((spot) => spot.pos));
    const updates = writes.filter((w) => w.file === INVITATION && (w.facts.length > 0 || w.unread.length > 0)).map((w) => w.pos);
    const [first, second] = readings;
    const amiss =
      readings.length !== 2 || !first || !second
        ? ["not two"]
        : [
            ...(questions.length === 2 && first.pos < Math.min(...questions) ? [] : ["the first not before the two questions"]),
            ...(second.pos > readUnderIt && updates.length === 2 && second.pos < Math.min(...updates) ? [] : ["the second not under the lock and before the writes"]),
            ...(second.args[1] === "tx" ? [] : ["the second not handed the transaction's client"]),
          ];
    expect(amiss.length, `the invitation's two readings: ${amiss.join("; ")}`).toBe(0);
  });
});
