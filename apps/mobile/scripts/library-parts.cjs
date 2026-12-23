/**
 * Two parts of the libraries that no screen can use, left out of the bundle.
 *
 * 1. expo-router's toolbar, drawn with Jetpack Compose (Android). Every
 *    `Stack` carries `Stack.Toolbar`, a bar of Material buttons, and on Android
 *    its files import @expo/ui's whole Compose library, which imports
 *    react-native-worklets: 60 and 86 KB on 23 Dec 2026, measured from the
 *    export's source map. The app draws its headers and bars itself and never
 *    a Stack.Toolbar, and nothing else in the bundle imports either library
 *    (iOS, whose toolbar is UIKit's, carries neither). expo-router keeps, beside
 *    each of these files, the one it uses where there is no native toolbar,
 *    which draws nothing: `native.js` beside `native.android.js`. Android is
 *    given that one, in every bundle, the development server's too, so that a
 *    Stack.Toolbar tried on a screen is seen to draw nothing at once.
 *
 * 2. Expo's devtools client (15 KB, both platforms). expo-sqlite asks for it
 *    in one function that returns at once outside development; Metro's minifier
 *    empties the function and the bundle keeps what it asked for. A bundle that
 *    is not a development one is given an empty module.
 *
 * test/lib/bundle-library-parts.test.ts fails when a screen begins to use
 * either, or when the libraries' own files are no longer as told here.
 * metro.config.js applies this in its resolver.
 */
const fs = require("node:fs");

/** expo-router's own files for its toolbar on Android. */
const TOOLBAR_FILE = /[\\/]expo-router[\\/]build[\\/](?:toolbar|layouts[\\/]stack-utils[\\/]toolbar)[\\/](?:[\w-]+[\\/])*[\w-]+\.android\.js$/;
/** The one file that asks for the devtools client. */
const DEVTOOLS_ASKED_BY = /[\\/]expo-sqlite[\\/]build[\\/]SQLiteDevToolsClient\.js$/;
const DEVTOOLS_FILE = /[\\/]expo[\\/]devtools\.js$/;

/** What Metro is given for a module it has resolved: the same, or what stands in its place. */
function leaveOut(resolved, { originModulePath, dev }) {
  if (resolved.type !== "sourceFile") return resolved;
  if (TOOLBAR_FILE.test(resolved.filePath)) {
    const plain = resolved.filePath.replace(/\.android\.js$/, ".js");
    if (!fs.existsSync(plain)) throw new Error(`library-parts: expo-router has no ${plain} beside its Android file any more; see what its toolbar imports now (scripts/library-parts.cjs)`);
    return { type: "sourceFile", filePath: plain };
  }
  if (dev === false && DEVTOOLS_FILE.test(resolved.filePath) && DEVTOOLS_ASKED_BY.test(originModulePath)) return { type: "empty" };
  return resolved;
}

module.exports = { TOOLBAR_FILE, leaveOut };
