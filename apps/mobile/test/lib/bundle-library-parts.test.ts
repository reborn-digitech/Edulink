import fs from "node:fs";
import path from "node:path";

type Resolved = { type: string; filePath?: string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const parts = require("../../scripts/library-parts.cjs") as { TOOLBAR_FILE: RegExp; leaveOut: (resolved: Resolved, context: { originModulePath: string; dev?: boolean }) => Resolved };

/**
 * The two parts of the libraries a bundle leaves out (scripts/library-parts.cjs,
 * 23 Dec 2026): expo-router's Compose toolbar on Android, with @expo/ui and
 * react-native-worklets behind it, and Expo's devtools client in a release.
 * This holds the app to using neither and the libraries to being as the
 * script tells, so that leaving them out can never take away what a screen draws.
 */
const root = path.join(__dirname, "..", "..");
const router = path.join(path.dirname(require.resolve("expo-router/package.json")), "build");
const sqlite = path.join(path.dirname(require.resolve("expo-sqlite/package.json")), "build");

function files(dir: string, wanted: RegExp): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full, wanted);
    return wanted.test(entry.name) ? [full] : [];
  });
}
const read = (file: string) => fs.readFileSync(file, "utf8");

describe("the parts of the libraries no screen uses, left out of the bundle", () => {
  it("cost nothing: no screen draws a Stack.Toolbar, or uses @expo/ui, worklets or the devtools client", () => {
    const uses = /\bToolbar\b|@expo\/ui|react-native-(?:worklets|reanimated)|expo\/devtools|@expo\/devtools/;
    expect(files(path.join(root, "src"), /\.tsx?$/).filter((file) => uses.test(read(file))).map((file) => path.relative(root, file))).toEqual([]);
  });

  it("give Android expo-router's own file for where there is no native toolbar, with the same names in it", () => {
    const own = files(router, /\.android\.js$/).filter((file) => parts.TOOLBAR_FILE.test(file));
    expect(own.length).toBeGreaterThan(7);
    for (const file of own) {
      const given = parts.leaveOut({ type: "sourceFile", filePath: file }, { originModulePath: path.join(router, "index.js"), dev: true });
      expect(given).toEqual({ type: "sourceFile", filePath: file.replace(".android.js", ".js") });
      const names = (text: string) => [...new Set([...text.matchAll(/^exports\.(\w+) = /gm)].map((m) => m[1]))];
      expect(names(read(given.filePath!))).toEqual(expect.arrayContaining(names(read(file))));
      expect(read(given.filePath!)).not.toMatch(/@expo\/ui|react-native-worklets/);
    }
  });

  it("are all of expo-router that imports @expo/ui or worklets on Android, and only its toolbar draws with them", () => {
    const imports = files(router, /\.js$/).filter((file) => !/\.(?:ios|web)\.js$/.test(file) && /["'](?:@expo\/ui|react-native-worklets)[/"']/.test(read(file)));
    expect(imports.length).toBeGreaterThan(5);
    expect(imports.filter((file) => !parts.TOOLBAR_FILE.test(file)).map((file) => path.relative(router, file))).toEqual([]);
    // The files left out are asked for by the toolbar's own files and by nothing else of expo-router.
    const outside = files(router, /\.js$/).filter((file) => !/[\\/]toolbar[\\/]/.test(file) && /require\("[^"]*toolbar\/(?:native|AnimatedItemContainer|defaults|ToolbarItemBadge|processHeaderItemsForPlatform|StackToolbar\w+\/native)"\)/.test(read(file)));
    expect(outside.map((file) => path.relative(router, file))).toEqual([]);
  });

  it("leave the devtools client out of a release alone, where expo-sqlite never asks for it", () => {
    const client = path.join(sqlite, "SQLiteDevToolsClient.js");
    const devtools = { type: "sourceFile", filePath: require.resolve("expo/devtools") };
    expect(parts.leaveOut(devtools, { originModulePath: client, dev: false })).toEqual({ type: "empty" });
    expect(parts.leaveOut(devtools, { originModulePath: client, dev: true })).toBe(devtools);
    expect(parts.leaveOut(devtools, { originModulePath: path.join(root, "src", "lib", "a.ts"), dev: false })).toBe(devtools);
    // Its one require stands in a function that returns first outside development.
    const text = read(client);
    expect(text.match(/devtools['"]\)/g)).toHaveLength(1);
    expect(text).toMatch(/async function maybeInitClientAsync\(\) \{\s*if \(!__DEV__ \|\| client != null\) \{\s*return;\s*\}[\s\S]*?require\('expo\/devtools'\)[\s\S]*?\n\}/);
  });

  it("leave every other module as Metro resolved it, and are asked by metro.config.js for every bundle", () => {
    for (const resolved of [{ type: "sourceFile", filePath: path.join(router, "layouts", "Stack.js") }, { type: "sourceFile", filePath: path.join(router, "native-tabs", "utils", "optionsIconConverter.android.js") }, { type: "empty" }]) {
      expect(parts.leaveOut(resolved, { originModulePath: path.join(router, "index.js"), dev: false })).toBe(resolved);
    }
    expect(read(path.join(root, "metro.config.js"))).toMatch(/^const \{ leaveOut \} = require\("\.\/scripts\/library-parts\.cjs"\);$/m);
    expect(read(path.join(root, "metro.config.js"))).toMatch(/^config\.resolver\.resolveRequest = \(context, moduleName, platform\) =>\n {2}leaveOut\(/m);
  });
});
