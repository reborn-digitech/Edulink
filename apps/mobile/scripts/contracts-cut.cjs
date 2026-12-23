/**
 * The parts of the contracts files the phone uses, and the ones it does not.
 *
 * scripts/contracts-subset.cjs leaves out whole files the phone imports no
 * value from. The files that stay were bundled whole: on 23 Dec 2026 the
 * phone imported 564 of the package's values and carried some 2,600, the
 * rest the web's own lists and schemas that happen to stand beside one of the
 * phone's. Metro cannot leave out an export nobody asks for.
 *
 * This goes one step further, inside a file: a release is bundled without the
 * top-level statements that nothing needs. What is needed is
 *   1. every value the phone's source and the api-client import;
 *   2. every value a needed statement names, in its own file or imported from
 *      another contracts file, and so on through the whole package;
 *   3. every top-level statement that is not a plain declaration (one that
 *      does something when the file runs), with what it names.
 * A name counts as used wherever a needed statement holds it outside a type,
 * a local variable of the same name included: that can keep a statement too
 * many and never one too few. What is kept is kept as written; nothing is
 * rewritten but the lists of names in `import { … }` and `export { … }`. A
 * statement left out leaves its line breaks, so the source map's lines hold.
 *
 * WHAT IS REFUSED. A form this does not know is not guessed at: it stops the
 * build with the file and the line (a namespace import, a default export, a
 * `let` or `var` at the top of a file, a destructured or a multi-file
 * namespace export, an enum, a class, a require, an import that is computed).
 * So is a declaration that changes another one's value (`LIST.push(…)` inside
 * a function or an initializer): leaving one out would change the other. Write
 * the value whole where it is declared, or teach this file the form.
 *
 * HOW IT IS USED. metro.config.js works the cut out when a release is bundled
 * and puts its key into the transformer's settings, which Metro's cache reads:
 * a name the phone imports for the first time changes the key, so no cached
 * file cut for the old list is used. The transform (scripts/contracts-exports.cjs)
 * works it out again in each worker and refuses one whose key is another, a
 * file that is not the text it was read from, and a contracts file nothing
 * needs. A development server has the whole package, as with the files left
 * out; EDULINK_CONTRACTS_FULL=1 turns both off. test/lib/contracts-cut.test.ts
 * runs the whole package and the cut one and compares every value the phone
 * imports through and through; scripts/bundle-verify.cjs counts the names in
 * the exported bundle.
 *
 * Plain CommonJS, because metro.config.js and Metro's workers load it.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { INDEX, contractsSubset } = require("./contracts-subset.cjs");

const ROOT = path.join(__dirname, "..", "..", "..");

/** Methods that change what they are called on. */
const CHANGES = new Set(["add", "clear", "copyWithin", "delete", "fill", "pop", "push", "reverse", "set", "shift", "sort", "splice", "unshift"]);
/** Object's and Reflect's own that change their first argument. */
const CHANGES_ARGUMENT = new Set(["assign", "defineProperties", "defineProperty", "deleteProperty", "freeze", "preventExtensions", "seal", "set", "setPrototypeOf"]);
/** Names that reach a module in a way this cannot follow. */
const UNREADABLE = new Set(["eval", "exports", "module", "require"]);

function refuse(source, node, why) {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  throw new Error(`contracts-cut: ${path.relative(ROOT, source.fileName)}:${line + 1} ${why}; a release leaves out what nothing needs, and this form cannot be read for that (scripts/contracts-cut.cjs)`);
}

function resolve(source, node) {
  const specifier = node.moduleSpecifier.text;
  if (!specifier.startsWith(".")) return null; // a package: zod, @edulink/i18n
  const base = path.resolve(path.dirname(source.fileName), specifier);
  const found = [`${base}.ts`, path.join(base, "index.ts")].find((candidate) => fs.existsSync(candidate));
  return found ?? refuse(source, node, `names ${specifier}, which is not a file`);
}

/** The names a statement uses as values, wherever they stand in it. Types are erased and count for nothing. */
function namesUsed(source, statement) {
  const used = new Set();
  const walk = (node) => {
    if (ts.isExpressionWithTypeArguments(node)) return walk(node.expression);
    if (ts.isTypeNode(node) || ts.isTypeParameterDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return;
    if (ts.isIdentifier(node)) {
      if (UNREADABLE.has(node.text)) refuse(source, node, `uses \`${node.text}\``);
      used.add(node.text);
      return;
    }
    if (node.kind === ts.SyntaxKind.ImportKeyword || ts.isMetaProperty(node)) refuse(source, node, "imports while it runs, or reads import.meta");
    if (ts.isPropertyAccessExpression(node)) return walk(node.expression);
    // The name of a property, a parameter or a variable is not a use of it; one that is computed is an expression.
    const named = (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node) || ts.isAccessor(node) || ts.isPropertyDeclaration(node) || ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node) || ts.isFunctionLike(node) || ts.isClassLike(node)) && node.name;
    ts.forEachChild(node, (child) => {
      if (child === named && (ts.isIdentifier(child) || ts.isPrivateIdentifier(child))) return;
      if (ts.isBindingElement(node) && child === node.propertyName && ts.isIdentifier(child)) return;
      walk(child);
    });
  };
  walk(statement);
  return used;
}

/** The identifier an expression starts from: LIST in `LIST[0].items`; none for a value made on the spot. */
function rootOf(node) {
  while (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression;
  return ts.isIdentifier(node) ? node : null;
}

/** Every place in a statement that changes a value, with the identifier it starts from. */
function changesIn(statement) {
  const out = [];
  const walk = (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      // `[LIST[0], x] = …` and `({ a: LIST.a } = …)` too: every name on the left is taken as changed.
      const left = (at) => (ts.isIdentifier(at) ? out.push(at) : ts.forEachChild(at, left));
      const root = rootOf(node.left);
      if (root) out.push(root);
      else left(node.left);
    } else if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) {
      out.push(rootOf(node.operand));
    } else if (ts.isDeleteExpression(node)) {
      out.push(rootOf(node.expression));
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { expression: on, name } = node.expression;
      if (CHANGES.has(name.text)) out.push(rootOf(on));
      if (ts.isIdentifier(on) && (on.text === "Object" || on.text === "Reflect") && CHANGES_ARGUMENT.has(name.text) && node.arguments[0]) out.push(rootOf(node.arguments[0]));
    }
    ts.forEachChild(node, walk);
  };
  walk(statement);
  return out.filter(Boolean);
}

/** One contracts file: its statements, and what its names stand for. */
function read(file) {
  const text = fs.readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const model = { file, text, source, plain: [], effects: [], declared: new Map(), imports: new Map(), exportsAs: new Map(), reexports: new Map(), stars: [], lists: [], exported: new Set() };
  const flag = (node, kind) => (ts.getCombinedModifierFlags(node) & kind) !== 0;
  const declare = (names, node) => {
    const entry = { node, names, uses: namesUsed(source, node) };
    model.plain.push(entry);
    for (const name of names) {
      model.declared.set(name, [...(model.declared.get(name) ?? []), entry]);
      if (flag(node, ts.ModifierFlags.Export)) model.exported.add(name);
    }
  };
  for (const node of source.statements) {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEmptyStatement(node)) continue;
    if (ts.canHaveModifiers(node) && (flag(node, ts.ModifierFlags.Default) || flag(node, ts.ModifierFlags.Ambient))) refuse(source, node, "is a default export or a `declare`");
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (!clause) refuse(source, node, "imports a file for what it does");
      if (clause.isTypeOnly) continue;
      if (clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) refuse(source, node, "is a namespace or a default import");
      const from = resolve(source, node);
      const elements = clause.namedBindings.elements.filter((el) => !el.isTypeOnly);
      for (const el of elements) model.imports.set(el.name.text, { from, name: (el.propertyName ?? el.name).text });
      model.lists.push({ node, elements, kind: "import" });
    } else if (ts.isExportDeclaration(node)) {
      if (node.isTypeOnly) continue;
      const from = node.moduleSpecifier ? resolve(source, node) : undefined;
      if (from === null) refuse(source, node, "hands on another package");
      if (!node.exportClause) model.stars.push(from);
      else if (!ts.isNamedExports(node.exportClause)) refuse(source, node, "is a namespace export");
      else {
        const elements = node.exportClause.elements.filter((el) => !el.isTypeOnly);
        for (const el of elements) {
          const name = (el.propertyName ?? el.name).text;
          if (from) model.reexports.set(el.name.text, { from, name });
          else model.exportsAs.set(el.name.text, name);
          model.exported.add(el.name.text);
        }
        model.lists.push({ node, elements, kind: from ? "reexport" : "export" });
      }
    } else if (ts.isVariableStatement(node)) {
      if ((node.declarationList.flags & ts.NodeFlags.BlockScoped) !== ts.NodeFlags.Const) refuse(source, node, "declares something other than a `const`");
      const names = node.declarationList.declarations.map((d) => (ts.isIdentifier(d.name) ? d.name.text : refuse(source, node, "is a destructured declaration")));
      declare(names, node);
    } else if (ts.isFunctionDeclaration(node)) {
      declare([node.name.text], node);
    } else if (ts.isExportAssignment(node) || ts.isEnumDeclaration(node) || ts.isClassDeclaration(node) || ts.isModuleDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isNamespaceExportDeclaration(node)) {
      refuse(source, node, `is a ${ts.SyntaxKind[node.kind]}`);
    } else {
      model.effects.push({ node, names: [], uses: namesUsed(source, node) });
    }
  }
  for (const { node } of model.plain) {
    for (const at of changesIn(node)) {
      if (model.declared.has(at.text) || model.imports.get(at.text)?.from) refuse(source, at, `changes ${at.text}, which is declared elsewhere`);
    }
  }
  return model;
}

/**
 * What stays of the package for the names `wanted` of `index`: each file that
 * stays with its text as it is bundled, the names the index still hands on
 * (none through a file of `emptied`, which it is given an empty module for),
 * and the key of the whole.
 */
function cutPackage(index, wanted, emptied = new Set()) {
  const models = new Map();
  const model = (file) => {
    if (!models.has(file)) models.set(file, read(file));
    return models.get(file);
  };
  const kept = new Map(); // file → the statements and the names of its lists that stay
  const queue = [];
  const need = (file, entry) => {
    const { statements } = reach(file);
    if (statements.has(entry)) return;
    statements.add(entry);
    queue.push([file, entry]);
  };
  const reach = (file) => {
    if (!kept.has(file)) {
      kept.set(file, { statements: new Set(), import: new Set(), export: new Set(), reexport: new Set() });
      for (const effect of model(file).effects) need(file, effect);
    }
    return kept.get(file);
  };
  /** A name as its own file uses it: declared there, or imported; anything else is a local or one of JavaScript's own. */
  const needName = (file, name) => {
    const m = model(file);
    for (const entry of m.declared.get(name) ?? []) need(file, entry);
    const imported = m.declared.has(name) ? undefined : m.imports.get(name);
    if (!imported) return;
    reach(file).import.add(name);
    if (imported.from && !needExport(imported.from, imported.name)) {
      throw new Error(`contracts-cut: ${path.relative(ROOT, file)} imports ${imported.name} from ${path.relative(ROOT, imported.from)}, which does not export it as a value`);
    }
  };
  /** A name as another file asks for it. */
  const needExport = (file, name) => {
    const m = model(file);
    if (m.exportsAs.has(name)) {
      reach(file).export.add(name);
      needName(file, m.exportsAs.get(name));
      return true;
    }
    if (m.reexports.has(name)) {
      const { from, name: there } = m.reexports.get(name);
      reach(file).reexport.add(name);
      if (!needExport(from, there)) throw new Error(`contracts-cut: ${path.relative(ROOT, file)} hands on ${there} from ${path.relative(ROOT, from)}, which does not export it as a value`);
      return true;
    }
    if (m.exported.has(name)) {
      needName(file, name);
      return true;
    }
    if (!m.stars.some((star) => needExport(star, name))) return false;
    reach(file);
    return true;
  };

  reach(index);
  const missing = [...wanted].filter((name) => !needExport(index, name));
  if (missing.length > 0) throw new Error(`contracts-cut: the phone imports ${missing.join(", ")} from @edulink/contracts, which it does not export as a value`);
  while (queue.length > 0) {
    const [file, entry] = queue.pop();
    for (const name of entry.uses) needName(file, name);
  }

  // A file that does something when it runs is bundled only where a name of it is: one that stays unreached would silently not run.
  const visit = (file, seen) => {
    if (seen.has(file)) return seen;
    seen.add(file);
    const m = model(file);
    for (const from of [...m.stars, ...[...m.imports.values(), ...m.reexports.values()].map((i) => i.from)]) if (from) visit(from, seen);
    return seen;
  };
  for (const file of visit(index, new Set())) {
    const m = model(file);
    if (!kept.has(file) && m.effects.length > 0) refuse(m.source, m.effects[0].node, "does something when the file runs, and the phone uses no value of the file");
  }

  const files = new Map();
  for (const file of [...kept.keys()].sort()) files.set(file, { source: model(file).text, text: textOf(model(file), kept.get(file)) });
  const exportsOf = (file, seen = new Set()) => {
    const names = new Set();
    if (seen.has(file) || !kept.has(file)) return names;
    seen.add(file);
    const m = model(file);
    const { statements, export: own, reexport } = kept.get(file);
    for (const entry of statements) for (const name of entry.names) if (m.exported.has(name) && !m.exportsAs.has(name)) names.add(name);
    for (const name of [...own, ...reexport]) names.add(name);
    for (const star of m.stars) if (!(file === index && emptied.has(star))) for (const name of exportsOf(star, seen)) names.add(name);
    return names;
  };
  const hash = crypto.createHash("sha1").update(fs.readFileSync(__filename));
  for (const [file, { statements, ...lists }] of [...kept].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const m = model(file);
    // Which of the file's statements stay, by their place: the file's own text is in Metro's key already.
    hash.update(JSON.stringify([path.relative(path.dirname(index), file), [...m.plain, ...m.effects].map((entry) => (statements.has(entry) ? 1 : 0)).join(""), ...["import", "export", "reexport"].map((kind) => [...lists[kind]].sort())]));
  }
  return { files, exports: exportsOf(index), key: hash.digest("hex") };
}

/** A file's text with what does not stay taken out, each statement's line breaks left in its place. */
function textOf(m, kept) {
  const edits = [];
  const replace = (node, by) => {
    const start = node.getStart(m.source);
    // A semicolon, so that the statement before never runs on into the one after.
    edits.push({ start, end: node.end, by: by + "\n".repeat(m.text.slice(start, node.end).split("\n").length - 1) });
  };
  for (const entry of [...m.plain, ...m.effects]) if (!kept.statements.has(entry)) replace(entry.node, ";");
  for (const { node, elements, kind } of m.lists) {
    const stay = elements.filter((el) => kept[kind].has(el.name.text));
    if (stay.length === elements.length && elements.length > 0) continue;
    const from = node.moduleSpecifier ? ` from ${node.moduleSpecifier.getText(m.source)}` : "";
    replace(node, stay.length === 0 ? ";" : `${kind === "import" ? "import" : "export"} { ${stay.map((el) => el.getText(m.source)).join(", ")} }${from};`);
  }
  let out = m.text;
  for (const { start, end, by } of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, start) + by + out.slice(end);
  return out;
}

let whole;
/** The package as a release bundles it, worked out once in a process. */
function contractsCut() {
  if (!whole) {
    const { wanted, dropped } = contractsSubset();
    whole = cutPackage(INDEX, wanted, new Set(dropped));
  }
  return whole;
}

/** What Metro is given in place of a contracts file, in the transform; `key` is the one metro.config.js worked out. */
function cutFile(file, data, key) {
  const cut = contractsCut();
  const name = path.relative(ROOT, file);
  if (cut.key !== key) throw new Error(`contracts-cut: ${name}: what the phone imports changed while it was being bundled; start again`);
  const entry = cut.files.get(file);
  if (!entry) throw new Error(`contracts-cut: ${name} is being bundled, and nothing the phone imports needs it`);
  if (entry.source !== data.toString("utf8")) throw new Error(`contracts-cut: ${name} changed while it was being bundled; start again`);
  return Buffer.from(entry.text, "utf8");
}

module.exports = { contractsCut, cutFile, cutPackage };

if (require.main === module) {
  const { files, exports } = contractsCut();
  const kb = (key) => ([...files.values()].reduce((sum, entry) => sum + entry[key].replace(/\n+/g, "\n").length, 0) / 1024).toFixed(0);
  console.log(`the phone is given ${files.size} contracts files, ${kb("text")} KB of source of their ${kb("source")} KB, and the index hands on ${exports.size} names`);
}
