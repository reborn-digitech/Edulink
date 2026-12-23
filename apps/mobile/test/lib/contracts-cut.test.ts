import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";

type Cut = { files: Map<string, { source: string; text: string }>; exports: Set<string>; key: string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const cutter = require("../../scripts/contracts-cut.cjs") as {
  contractsCut: () => Cut;
  cutFile: (file: string, data: Buffer, key: string) => Buffer;
  cutPackage: (index: string, wanted: Iterable<string>, emptied?: Set<string>) => Cut;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const subset = require("../../scripts/contracts-subset.cjs") as { CONTRACTS: string; INDEX: string; contractsSubset: () => { wanted: Set<string>; dropped: string[] } };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const babel = require(require.resolve("@babel/core", { paths: [path.dirname(require.resolve("expo/package.json"))] }));

/**
 * The contracts files a release cuts (scripts/contracts-cut.cjs, 23 Dec 2026):
 * a statement nothing the phone imports needs is not bundled. The other tests
 * import the whole package, so a value the cut changed would show nowhere in
 * them; this runs the package twice, whole and cut, and compares every value
 * the phone imports, a schema through its whole definition.
 */
type Values = Record<string, unknown>;

/** zod for the two packages alone, with what `refine` is given kept beside the schema, as zod hides it in a function of its own. */
const REFINED = Symbol("what refine was given");
let zod: Values = {};
jest.isolateModules(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  zod = require("zod") as Values;
});
const prototype = (zod.ZodType as { prototype: { refine: (...args: unknown[]) => object } }).prototype;
const refine = prototype.refine;
prototype.refine = function refined(this: unknown, ...args: unknown[]) {
  return Object.assign(refine.apply(this, args), { [REFINED]: args });
};

const js = (text: string, module: ts.ModuleKind) => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module } }).outputText;

/** The package run from the text each file is given: every file's exports, by its path. */
function run(textOf: (file: string) => string, index = subset.INDEX) {
  const ran = new Map<string, Values>();
  const load = (file: string): Values => {
    const before = ran.get(file);
    if (before) return before;
    const exports: Values = {};
    ran.set(file, exports);
    const request = (name: string): unknown => {
      if (name === "zod") return zod;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      if (name === "@edulink/i18n") return require("@edulink/i18n");
      if (!name.startsWith(".")) throw new Error(`${file} imports ${name}`);
      return load(`${path.resolve(path.dirname(file), name)}.ts`);
    };
    new Function("exports", "require", js(textOf(file), ts.ModuleKind.CommonJS))(exports, request);
    return exports;
  };
  load(index);
  return ran;
}

/** Where two values differ, by content: functions by their source, a zod schema by its kind and its definition, all the way down. */
function differences(one: unknown, other: unknown, own: string): string[] {
  const found: string[] = [];
  const met = new Map<object, object>();
  const compare = (a: unknown, b: unknown, at: string): void => {
    if (Object.is(a, b)) return;
    if (typeof a !== typeof b || a === null || b === null || (typeof a !== "object" && typeof a !== "function")) return void found.push(`${at}: ${String(a)} and ${String(b)}`);
    if (typeof a === "function") {
      if (String(a) !== String(b)) found.push(`${at}: the functions differ`);
      return;
    }
    const [x, y] = [a as object, b as object];
    if (met.get(x) === y) return;
    met.set(x, y);
    if (x.constructor?.name !== y.constructor?.name) return void found.push(`${at}: ${x.constructor?.name} and ${y.constructor?.name}`);
    if (x instanceof RegExp || x instanceof Date) return String(x) === String(y) ? undefined : void found.push(`${at}: ${String(x)} and ${String(y)}`);
    if (x instanceof Map || x instanceof Set) return compare([...x], [...(y as Set<unknown>)], at);
    if ("_def" in x && "_def" in y) return definition(x as Schema, y as Schema, at);
    const [left, right] = [Reflect.ownKeys(x), Reflect.ownKeys(y)];
    if (left.map(String).join() !== right.map(String).join()) return void found.push(`${at}: the keys ${left.map(String).join()} and ${right.map(String).join()}`);
    for (const key of left) compare((x as Record<PropertyKey, unknown>)[key], (y as Record<PropertyKey, unknown>)[key], `${at}.${String(key)}`);
  };
  type Schema = { _def: Record<string, unknown>; [REFINED]?: unknown[] };
  const definition = (x: Schema, y: Schema, at: string) => {
    compare(x[REFINED], y[REFINED], `${at}(refine)`);
    compare(Object.keys(x._def), Object.keys(y._def), `${at}(definition)`);
    for (const key of Object.keys(x._def)) {
      const [a, b] = [x._def[key], y._def[key]];
      const where = `${at}<${key}>`;
      if (typeof a === "function" && typeof b === "function") {
        // zod's own functions, which hide a value: what they answer is compared.
        if (key === "shape" || key === "defaultValue") compare((a as () => unknown)(), (b as () => unknown)(), where);
        else if (key === "errorMap") {
          for (const code of ["invalid_type", "invalid_enum_value", "invalid_literal", "custom", "too_small"]) for (const data of [undefined, 1]) compare((a as (...args: unknown[]) => unknown)({ code }, { data, defaultError: "zod's own" }), (b as (...args: unknown[]) => unknown)({ code }, { data, defaultError: "zod's own" }), where);
        } else if (!own.includes(String(a))) found.push(`${where}: a function of zod's this comparison cannot see into`);
        else compare(a, b, where);
      } else {
        const effect = key === "effect" ? (a as { refinement?: unknown; transform?: unknown }) : null;
        const inner = effect?.refinement ?? effect?.transform;
        if (inner && !x[REFINED] && !own.includes(String(inner))) found.push(`${where}: a function of zod's this comparison cannot see into`);
        compare(a, b, where);
      }
    }
  };
  compare(one, other, "");
  return found;
}

describe("the contracts package as a release bundles it", () => {
  const { wanted, dropped } = subset.contractsSubset();
  const cut = cutter.contractsCut();
  const rel = (file: string) => path.relative(subset.CONTRACTS, file).split(path.sep).join("/");
  const whole = run((file) => fs.readFileSync(file, "utf8"));
  // As Metro bundles it: an empty module where the index re-exports a file left out, and a file nothing needs is refused.
  const release = run((file) => {
    const text = cut.files.get(file)?.text;
    if (text === undefined) throw new Error(`${rel(file)} is bundled and was not cut`);
    return file === subset.INDEX ? dropped.reduce((index, left) => index.replace(`export * from "./${rel(left).replace(/\.ts$/, "")}";`, ""), text) : text;
  });
  const own = [...cut.files.values()].map(({ source }) => js(source, ts.ModuleKind.CommonJS)).join("\n");

  it("leaves out a good part, and holds the names it says", () => {
    const names = Object.keys(whole.get(subset.INDEX)!);
    expect(names.length).toBeGreaterThan(2000);
    expect(Object.keys(release.get(subset.INDEX)!).sort()).toEqual([...cut.exports].sort());
    expect(cut.exports.size).toBeLessThan(names.length * 0.7);
    expect([...wanted].filter((name) => !cut.exports.has(name))).toEqual([]);
  });

  it("gives every value the phone imports as the whole package gives it, through and through", () => {
    const [all, some] = [whole.get(subset.INDEX)!, release.get(subset.INDEX)!];
    const schemas = [...wanted].filter((name) => all[name] instanceof (zod.ZodType as new () => object));
    expect(schemas.length).toBeGreaterThan(200);
    const wrong = [...wanted].flatMap((name) => (some[name] === undefined ? [`${name} is undefined`] : differences(all[name], some[name], own).map((at) => `${name}${at}`)));
    expect(wrong).toEqual([]);
  });

  it("keeps each statement as it is written, and every name a kept one uses, a function's body included", () => {
    // A function names its helpers only when it is called, so a helper left out would show in no comparison above.
    const wrong: string[] = [];
    const statements = (text: string) => {
      const source = ts.createSourceFile("a.js", js(text, ts.ModuleKind.ESNext), ts.ScriptTarget.Latest, true);
      return source.statements.filter((node) => !ts.isImportDeclaration(node) && !ts.isExportDeclaration(node) && !ts.isEmptyStatement(node)).map((node) => node.getText());
    };
    for (const [file, { source, text }] of cut.files) {
      const written = new Set(statements(source));
      for (const statement of statements(text)) if (!written.has(statement)) wrong.push(`${rel(file)}: ${statement.slice(0, 80)}`);
      expect(text.split("\n").length).toBe(source.split("\n").length);
      babel.traverse(babel.parseSync(js(text, ts.ModuleKind.ESNext), { configFile: false, babelrc: false, sourceType: "module" }), {
        Program(program: { scope: { globals: object } }) {
          for (const name of Object.keys(program.scope.globals)) if (!(name in globalThis)) wrong.push(`${rel(file)} uses ${name}, which is not in it`);
        },
        ImportDeclaration({ node }: { node: { source: { value: string }; specifiers: { imported: { name: string } }[] } }) {
          if (!node.source.value.startsWith(".")) return;
          const from = release.get(`${path.resolve(path.dirname(file), node.source.value)}.ts`);
          for (const { imported } of node.specifiers) if (from?.[imported.name] === undefined) wrong.push(`${rel(file)} imports ${imported.name} from ${node.source.value}, which lacks it`);
        },
      });
    }
    expect(wrong).toEqual([]);
  });

  it("sees a bound, a message, a refinement, a default and a list that differ", () => {
    const z = zod.z as typeof import("zod").z;
    const base = () => z.object({ a: z.string().min(2, "short").default("ab"), b: z.enum(["x", "y"]), c: z.number({ required_error: "none" }).refine((n) => n > 1, "low") }).strict();
    const none = "";
    expect(differences(base(), base(), none)).toEqual([]);
    expect(differences(z.string().min(2), z.string().min(3), none)).not.toEqual([]);
    expect(differences(z.string().min(2, "short"), z.string().min(2, "too short"), none)).not.toEqual([]);
    expect(differences(z.number().refine((n) => n > 1), z.number().refine((n) => n > 2), none)).not.toEqual([]);
    expect(differences(z.string().default("a"), z.string().default("b"), none)).not.toEqual([]);
    expect(differences(z.number({ required_error: "none" }), z.number(), none)).not.toEqual([]);
    expect(differences(base(), base().extend({ b: z.enum(["x"]) }), none)).not.toEqual([]);
    expect(differences(base(), base().strip(), none)).not.toEqual([]);
    expect(differences(z.object({ a: z.string() }), z.object({ a: z.string().optional() }), none)).not.toEqual([]);
  });

  it("gives Metro the cut text for this cut's key alone, and never a file it did not read", () => {
    const [file, { source, text }] = [...cut.files].find(([, entry]) => entry.source !== entry.text)!;
    expect(cutter.cutFile(file, Buffer.from(source), cut.key).toString()).toBe(text);
    expect(() => cutter.cutFile(file, Buffer.from(source), "another")).toThrow(/what the phone imports changed/);
    expect(() => cutter.cutFile(file, Buffer.from(`${source}\n`), cut.key)).toThrow(/changed while it was being bundled/);
    expect(() => cutter.cutFile(path.join(subset.CONTRACTS, "v1", "quiz-jobs.ts"), Buffer.from(""), cut.key)).toThrow(/nothing the phone imports needs it/);
    // The key is in the transformer's settings, which Metro's cache key reads, and only where a release is bundled.
    const config = fs.readFileSync(path.join(__dirname, "..", "..", "metro.config.js"), "utf8");
    expect(config).toMatch(/^ {2}config\.transformer\.edulinkContractsCut = contractsCut\(\)\.key;$/m);
    expect(cutter.cutPackage(subset.INDEX, [...wanted].slice(1)).key).not.toBe(cut.key);
  });
});

describe("what the cut keeps, leaves out and refuses", () => {
  let dir = "";
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "contracts-cut-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const cutOf = (files: Record<string, string>, wanted: string[]) => {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    const cut = cutter.cutPackage(path.join(dir, "index.ts"), wanted);
    return { ...cut, text: (name: string) => cut.files.get(path.join(dir, name))?.text };
  };

  it("follows a value through functions, other files, renames and lists handed on, and leaves types where they are", () => {
    const { text, exports } = cutOf(
      {
        "index.ts": 'export * from "./a";\nexport { own };\nconst own = 1;\n',
        "a.ts": 'import { z } from "zod";\nimport { helper as h, unused, type T } from "./b";\nexport type Row = { a: T };\nexport const one = (x: Row) => {\n  return h({ LOCAL });\n};\nconst LOCAL = 2;\nexport const web = z.object({\n  a: unused,\n});\nexport { c, d } from "./c";\n',
        "b.ts": "export type T = string;\nexport function helper(x: object) { return [x, DEEP.a]; }\nconst DEEP = { a: 1 }\nconst GONE = 3\nexport const unused = GONE;\n",
        "c.ts": "export const c = 1;\nexport const d = 2;\n",
        "e.ts": "export const e = 1;\n",
      },
      ["one", "c"],
    );
    expect([...exports].sort()).toEqual(["c", "one"]);
    expect(text("index.ts")).toBe('export * from "./a";\n;\n;\n');
    expect(text("a.ts")).toBe(';\nimport { helper as h } from "./b";\nexport type Row = { a: T };\nexport const one = (x: Row) => {\n  return h({ LOCAL });\n};\nconst LOCAL = 2;\n;\n\n\nexport { c } from "./c";\n');
    expect(text("b.ts")).toBe("export type T = string;\nexport function helper(x: object) { return [x, DEEP.a]; }\nconst DEEP = { a: 1 }\n;\n;\n");
    expect(text("c.ts")).toBe("export const c = 1;\n;\n");
    expect(text("e.ts")).toBeUndefined();
  });

  it("keeps what a file does when it runs, with what that names", () => {
    const { text } = cutOf({ "index.ts": 'export * from "./a";\n', "a.ts": "export const one = 1;\nexport const LIST = [1];\nLIST.push(MORE);\nconst MORE = 2;\nconst gone = 3;\n" }, ["one"]);
    expect(text("a.ts")).toBe("export const one = 1;\nexport const LIST = [1];\nLIST.push(MORE);\nconst MORE = 2;\n;\n");
    expect(() => cutOf({ "index.ts": 'export * from "./a";\nexport const x = 1;\n', "a.ts": "export const one = 1;\nconsole.log(one);\n" }, ["x"])).toThrow(/a\.ts:2 does something when the file runs/);
  });

  it.each([
    ["a namespace import", 'import * as z from "zod";\nexport const one = z;\n', 1],
    ["a default import", 'export const one = 1;\nimport z from "zod";\n', 2],
    ["an import for what it does", 'export const one = 1;\nimport "./c";\n', 2],
    ["a namespace export", 'export const one = 1;\nexport * as c from "./c";\n', 2],
    ["an exported let", "export const one = 1;\nexport let two = 2;\n", 2],
    ["a destructured declaration", "export const one = 1;\nexport const { two } = { two: 2 };\n", 2],
    ["an enum", "export const one = 1;\n\nexport enum Two { A }\n", 3],
    ["a class", "export const one = 1;\nexport class Two {}\n", 2],
    ["a default export", "export const one = 1;\nexport default one;\n", 2],
    ["a require", 'export const one = 1;\nexport const two = () => require("./c");\n', 2],
    ["an import while it runs", 'export const one = 1;\nexport const two = () => import("./c");\n', 2],
    ["a list another statement adds to", "export const one = [1];\nexport const two = one.push(2);\n", 2],
    ["a list a function changes", "export const one = [1];\nexport function two() {\n  one[0] = 2;\n}\n", 3],
    ["an object another statement assigns to", "export const one = { a: 1 };\nexport const two = Object.assign(one, { b: 2 });\n", 2],
  ])("refuses %s, with the file and the line", (_what, text, line) => {
    expect(() => cutOf({ "index.ts": 'export * from "./a";\n', "a.ts": text, "c.ts": "export const c = 1;\n" }, ["one"])).toThrow(new RegExp(`a\\.ts:${line} `));
  });

  it("refuses a name the package does not export as a value", () => {
    expect(() => cutOf({ "index.ts": "export type T = 1;\nexport const one = 1;\n" }, ["one", "T"])).toThrow(/imports T from @edulink\/contracts/);
  });
});
