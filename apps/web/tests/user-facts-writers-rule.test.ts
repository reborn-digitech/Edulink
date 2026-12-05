/**
 * WHO WRITES A PERSON'S DATE OF BIRTH AND LEGAL NAME (decision 0013, rule 1). An update of these facts on an account
 * stands only in the files listed here, each with its reason, so that a writer added later is seen. Read with
 * TypeScript's parser over apps/web/src: an update of User (update, updateMany or upsert,
 * through any client) whose data names `birthdate` or `name`, as a key whole, a shorthand or the key of a spread object,
 * stands only in the files listed here, each with its reason; outside them, no update of User builds its data where this
 * rule cannot read it (a variable, or a spread of anything but an object literal or a constant of the same file declared
 * as one), and an upsert's `create` and `update` are read as its data; and no raw statement updates "User" (a row lock,
 * SELECT … FOR UPDATE, is no update).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import ts from "typescript";

const FACTS = new Set(["birthdate", "name"]);

/** The files that write these facts onto an account, and why each may. */
const WRITERS: Record<string, string> = {
  "src/lib/birthdate.ts": "the office's writer of a date of birth (setMemberBirthdate) and the person's own (setOwnBirthdate)",
  "src/lib/legal-name.ts": "the office's correction of a legal name (correctLegalName)",
  "src/app/invite/[token]/actions.ts": "the invitation's acceptance",
};

const ROOT = process.cwd();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [path] : [];
  });
}

type Finding = { file: string; line: number; text: string };
type Write = Finding & { facts: string[]; unread: string[] };

const all = (node: ts.Node): ts.Node[] => [node, ...node.getChildren().flatMap(all)];

function keyName(name: ts.PropertyName | undefined): string | null {
  if (!name) return null;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
  return null;
}

/** Reads one file: its updates of User, with the facts each names and what the rule could not read, and its raw updates. */
function read(path: string): { writes: Write[]; raw: Finding[] } {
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

  const writes: Write[] = [];
  const raw: Finding[] = [];
  for (const n of all(sf)) {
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
      writes.push({ ...at(n), facts: [...new Set(keys.filter((k) => FACTS.has(k)))], unread });
    }
    // A raw statement: the text of a tagged template or of a string handed to a $…Raw call.
    const rawText =
      ts.isTaggedTemplateExpression(n) && ts.isPropertyAccessExpression(n.tag) && /^\$(execute|query)Raw/.test(n.tag.name.text)
        ? n.template.getText()
        : ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^\$(execute|query)Raw/.test(n.expression.name.text) && n.arguments[0]
          ? n.arguments[0].getText()
          : null;
    if (rawText && /\bUPDATE\s+(("?\w+"?)\.)?"User"/i.test(rawText)) raw.push(at(n));
  }
  return { writes, raw };
}

const files = sourceFiles(join(ROOT, "src"));
const read_ = files.map(read);
const writes = read_.flatMap((r) => r.writes);
const raws = read_.flatMap((r) => r.raw);

describe("who writes a person's date of birth and legal name (decision 0013, rule 1)", () => {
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
});
