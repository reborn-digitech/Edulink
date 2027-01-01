/**
 * THE CASE DESK HAS ONE DOOR (24 December 2026). The database shows a case only inside forCaseDesk, so whoever calls it
 * holds the key: this suite reads the source and says which files may. A new caller is not added here to turn the suite
 * green. It asks lib/cases/access.ts who may see the case, and only a file of lib/cases reads one.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const source = new Map(files(SRC).map((path) => [relative(SRC, path), readFileSync(path, "utf8")]));

/** Every name in a file as code (never a comment), and every string of it. */
function read(path: string, text: string) {
  const names: string[] = [];
  const strings: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) names.push(node.text);
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) strings.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return { names: new Set(names), strings };
}
/** The files whose code matches, outside lib/cases; the text is searched first, as parsing every file takes a minute. */
const outside = (word: RegExp, takes: (code: ReturnType<typeof read>) => boolean) =>
  [...source].filter(([path, text]) => !path.startsWith("lib/cases/") && word.test(text) && takes(read(path, text))).map(([path]) => path).sort();

/** The outermost named function a piece of code stands in, an arrow kept under a name too. */
function functionOf(node: ts.Node): string {
  let name = "";
  for (let n: ts.Node | undefined = node; n; n = n.parent) if ((ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n) || ts.isMethodDeclaration(n)) && n.name) name = n.name.getText();
  return name;
}
/** The functions, file by file, that hold a piece of code which `takes`. */
function functionsWith(word: RegExp, takes: (node: ts.Node) => boolean): string[] {
  const out = new Set<string>();
  for (const [path, text] of source) {
    if (!word.test(text)) continue;
    const visit = (node: ts.Node): void => {
      if (takes(node)) out.add(`${path} ${functionOf(node)}`);
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  }
  return [...out].sort();
}
/** The method called on the complaints' table, by any client: `db.grievance.findMany(...)` is findMany. */
function onGrievance(node: ts.Node): string | null {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  const table = node.expression.expression;
  return ts.isPropertyAccessExpression(table) && table.name.text === "grievance" ? node.expression.name.text : null;
}
const fieldsOf = (node: ts.Node | undefined) => new Map(node && ts.isObjectLiteralExpression(node) ? node.properties.flatMap((p) => (p.name ? [[p.name.getText(), ts.isPropertyAssignment(p) ? p.initializer : p] as const] : [])) : []);
/** Whether what is asked of a complaint brings its words: they are asked for by name, or everything is, as no field is named. */
function asksForWords(query: ts.Node | undefined): boolean {
  const select = fieldsOf(query).get("select");
  return !select || !ts.isObjectLiteralExpression(select) || fieldsOf(select).has("text");
}

describe("the case desk", () => {
  it("is opened by the case files and by the sweep of stored files alone", () => {
    expect(outside(/forCaseDesk/, (code) => code.names.has("forCaseDesk"))).toEqual(["lib/orphans.ts", "lib/tenant-context.ts"]);
    // The flag itself, raised by hand: the binding of every query (db.ts) and the count before a person is removed (membership.ts).
    expect(outside(/app\.case_desk/, (code) => code.strings.some((s) => s.includes("app.case_desk")))).toEqual(["lib/db.ts", "lib/membership.ts"]);
  });

  it("its five tables are read and written nowhere else, by their delegates, a complaint's relation or a query's text", () => {
    const TABLES = ["caseFile", "caseParty", "caseStep", "caseOrder", "caseRead"];
    expect(outside(/case(File|Party|Step|Order|Read)\b/, (code) => TABLES.some((t) => code.names.has(t)))).toEqual(["lib/orphans.ts"]);
    expect(outside(/Case(File|Party|Step|Order|Read)\b/, (code) => code.strings.some((s) => /"Case(File|Party|Step|Order|Read)"/.test(s)))).toEqual([]);
  });

  it("an opening is only ever added, in one place, and deleted with its case after its years, by the sweep's own connection", () => {
    const uses = [...source].flatMap(([path, text]) => [...text.matchAll(/\.caseRead\.(\w+)/g)].map((m) => `${path} ${m[1]}`)).filter((use) => !/ (findMany|findFirst|count)$/.test(use));
    expect(uses).toEqual(["lib/cases/access.ts create", "lib/cases/purge.ts deleteMany"]);
  });
});

describe("a complaint", () => {
  it("its words are read by the student who wrote them, the desk and the case files alone", () => {
    const readers = functionsWith(/grievance/i, (node) => {
      if (/^find/.test(onGrievance(node) ?? "")) return asksForWords((node as ts.CallExpression).arguments[0]);
      // Through the college, the person or the case it belongs to: everything of it, or a query of its own.
      if (ts.isPropertyAssignment(node) && /^grievances?$/.test(node.name.getText())) {
        if (node.initializer.kind === ts.SyntaxKind.TrueKeyword) return true;
        const keys = [...fieldsOf(node.initializer).keys()];
        return keys.some((k) => ["select", "include", "where", "orderBy", "take"].includes(k)) && asksForWords(node.initializer);
      }
      return (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) && /"Grievance"/.test(node.text);
    });
    // caseOf names the table in a query's text to hold the complaint while its case is made, and reads its id alone.
    // So does write of grievance-steps.ts, to hold an ordinary complaint while a step is written: it refuses harassment and ragging before it.
    // caseDetail hands a case to its reader, after openCase has written the opening down.
    // CASE is what party.ts reads of a person's own case for their own page: it is handed to nobody but the complainant and,
    // once their copy has gone out, the person complained of (ownOf); the desk asks for the words of ordinary grievances alone.
    // readRows hands the ordinary ones, chosen without harassment and ragging, to a confirmed member of the grievance committee whom they are not about.
    // casesExport gives the complainant their own words, in their own download; the CASE of purge.ts is the deletion's, which asks whether there are any left.
    expect(readers).toEqual(["lib/cases/export.ts casesExport", "lib/cases/party.ts CASE", "lib/cases/purge.ts CASE", "lib/cases/state.ts caseOf", "lib/cases/work.ts caseDetail", "lib/grievance-committee.ts readRows", "lib/grievance-steps.ts write", "lib/iqac.ts grievanceDesk", "lib/iqac.ts voiceOf"]);
  });

  it("is written by the voice page, the desk and the case's own state alone", () => {
    const writers = functionsWith(/grievance/, (node) => /^(create|update|upsert|delete)/.test(onGrievance(node) ?? ""));
    // fileGrievance and the steps (grievance-steps.ts, through its one `set`) write the ordinary grievances and leave harassment and ragging to a case: fileComplaint makes one of
    // those in the transaction that makes its case and names its people, and settleComplaint alone changes one from then on.
    // enterCase makes the complaint that came on paper, in the transaction that makes its case, and never changes one;
    // giveAccount puts the account of whoever complained on such a complaint where their name alone was typed, and removePerson
    // takes a wrong one off it; neither writes anything else of it.
    // emptyCase takes its words and its person out, years after the case closed (purge.ts).
    expect(writers).toEqual(["lib/cases/party.ts fileComplaint", "lib/cases/purge.ts emptyCase", "lib/cases/state.ts settleComplaint", "lib/cases/work.ts enterCase", "lib/cases/work.ts giveAccount", "lib/cases/work.ts removePerson", "lib/grievance-steps.ts set", "lib/iqac.ts fileGrievance"]);
  });
});

it("every file door asks about a case before it hands over a link or a file", () => {
  const order = (path: string, first: string, then: string) => {
    const text = source.get(path)!;
    const [a, b] = [text.indexOf(first), text.lastIndexOf(then)];
    expect(a, `${path}: ${first}`).toBeGreaterThan(-1);
    expect(b, `${path}: ${then}`).toBeGreaterThan(a);
  };
  order("app/api/v1/files/[fileId]/link/route.ts", "await caseFileFor(fileId, null)", "authorizeFileRead(fileId, ctx)");
  order("app/api/v1/files/[fileId]/link/route.ts", "await caseFileFor(fileId, null)", "signFileLink(fileId");
  order("app/api/files/[fileId]/route.ts", "caseFileFor(fileId, null)", "authorizeFileRead(fileId, await getSession())");
  order("lib/files.ts", "await caseFileFor(fileId, session)", "db.school.findFirst");
  // The door of a published disclosure's letters is open to anybody and asks no session: publicLetterFile alone names its file.
  order("app/api/v1/public/disclosure/[slug]/letters/[letterId]/route.ts", "await publicLetterFile(slug, letterId)", "readStoredFile(fileId)");
  // Nor does the door of a college's public papers: publicPaperFile alone names its file.
  order("app/api/v1/public/papers/[paperId]/route.ts", "await publicPaperFile(paperId)", "readStoredFile(paper.fileId)");
  order("lib/public-papers.ts", "caseFileFor(row.fileId, null))) !== \"NOT_A_CASE_FILE\") return null", "return { fileId: row.fileId");
  order("lib/iqac-filings.ts", "(await caseFileFor(fileId, null)) !== \"NOT_A_CASE_FILE\") return null", "purpose: APPROVAL_FILE_PURPOSE } })) === 1 ? fileId : null");
  // A page or door that hands over a stored file's bytes is one of these.
  const READERS = ["readStoredFile", "readStoredRange", "streamStoredRange", "readStoredVariant"];
  expect(outside(/StoredFile|StoredRange|StoredVariant/, (code) => READERS.some((name) => code.names.has(name))).filter((path) => path.startsWith("app/"))).toEqual(["app/api/files/[fileId]/route.ts", "app/api/v1/public/disclosure/[slug]/letters/[letterId]/route.ts", "app/api/v1/public/papers/[paperId]/route.ts"]);
});
