/**
 * Sign-out and the emailed sign-in link send the browser on by path (4 December 2026).
 *
 * In Next 15.5.28 a route handler's request URL takes its origin from the name and port the server was started under
 * (a loopback number written as localhost, next/dist/server/web/next-url.js), never from the Host header the browser
 * sent; only its scheme follows X-Forwarded-Proto. The packaged image is started under 0.0.0.0 (apps/web/Dockerfile), so
 * a Location built from that URL sent the browser to http://0.0.0.0:3000/…, which is not the product's address. Each
 * redirect of the two routes now answers with the path alone, which the browser reads against the address it used. The
 * requests below are named http://0.0.0.0:3000, as the image's server hands them over.
 *
 * The guards hold what the answers carry besides their Location: the two-step's cookie set on the answer itself, the
 * session's set through next/headers (the stub's jar here; on a real server the framework adds it to the answer), and
 * sign-out's clearing of it. The last describe is a rule read from the source, for a redirect added later.
 *
 * Every row is one this file makes (a stamped ZZ school, @test.invalid accounts, their tokens and sessions) and removes.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { generateToken, hashToken } from "@/lib/crypto";
import { SESSION_COOKIE } from "@/lib/constants";
import { GET as magicGet, POST as magicPost } from "@/app/magic/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { TWO_FACTOR_COOKIE, twoFactorCookieOptions } from "@/lib/two-factor";
import { __resetCookies, __setCookie, cookies } from "../tests/stubs/next-headers";

const db = new PrismaClient();
const STAMP = Date.now();
const MAIL = (who: string) => `zz-bypath-${who}-${STAMP}@test.invalid`;
/** The origin the packaged image's route handlers see: it is started under 0.0.0.0 on port 3000 (apps/web/Dockerfile). */
const IMAGE = "http://0.0.0.0:3000";
/** The product's public address, as a hosted server is given it in NEXT_PUBLIC_APP_URL. */
const PUBLIC = "https://app.example.test";
const savedAppUrl = process.env.NEXT_PUBLIC_APP_URL;

let schoolId = "";
const made: string[] = [];

async function account(who: string, totp = false): Promise<string> {
  const id = (
    await db.user.create({
      data: {
        name: `ZZ ByPath ${who}`,
        email: MAIL(who),
        emailVerifiedAt: new Date(),
        ...(totp ? { totpEnabledAt: new Date(), totpSecretEnc: "sealed-in-test", totpRecoveryHashes: ["zz-recovery"] } : {}),
        prefs: "{}",
      },
      select: { id: true },
    })
  ).id;
  made.push(id);
  await db.membership.create({ data: { userId: id, schoolId, role: "TEACHER", status: "ACTIVE" } });
  return id;
}

async function mint(userId: string, email: string): Promise<string> {
  const token = generateToken();
  await db.authToken.create({ data: { userId, email, purpose: "MAGIC_LINK", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 20 * 60_000) } });
  return token;
}

const spent = async (token: string) => (await db.authToken.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } })).consumedAt !== null;

/** Sign-out reads no request since this change (it read the request's URL before); one named as the image names it is handed to it either way. */
const signOut: (request: Request) => Promise<Response> = logoutPost;

/** The link's form posted back to a server named as the image is, with the given Origin, or with none (the header left out). */
const post = (token: string, origin: string | null) =>
  magicPost(
    new NextRequest(`${IMAGE}/magic`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", ...(origin ? { origin } : {}) },
      body: new URLSearchParams({ token }).toString(),
    }),
  );

/** A Set-Cookie line with its value and its Expires date put aside: both differ at each set (the cookie store reckons Expires from the clock). */
const shape = (line: string) => line.replace(/^([^=]+)=[^;]*/, "$1=<value>").replace(/; Expires=[^;]*/, "; Expires=<date>");

beforeAll(async () => {
  schoolId = (
    await db.school.create({
      data: { name: `ZZ ByPath ${STAMP}`, slug: `zz-bypath-${STAMP}`, code: `ZBP${String(STAMP).slice(-6)}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata" },
      select: { id: true },
    })
  ).id;
});

afterEach(() => {
  if (savedAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = savedAppUrl;
  __resetCookies();
});

afterAll(async () => {
  __resetCookies();
  const ids = (await db.user.findMany({ where: { OR: [{ id: { in: made } }, { email: { startsWith: "zz-bypath-", endsWith: `-${STAMP}@test.invalid` } }] }, select: { id: true } })).map((u) => u.id);
  await db.twoFactorChallenge.deleteMany({ where: { userId: { in: ids } } });
  await db.session.deleteMany({ where: { userId: { in: ids } } });
  await db.authToken.deleteMany({ where: { userId: { in: ids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: ids } }, { schoolId }] } });
  await db.membership.deleteMany({ where: { schoolId } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.school.deleteMany({ where: { id: schoolId } });
  await db.$disconnect();
});

describe.sequential("on a server named 0.0.0.0, sign-out and the sign-in link answer with a path", () => {
  it("sign-out sends the browser to /login by path", async () => {
    const res = await signOut(new NextRequest(`${IMAGE}/api/auth/logout`, { method: "POST" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("a link with no token goes to the login form by path", async () => {
    const res = await magicGet(new NextRequest(`${IMAGE}/magic`));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/login?link=bad");
  });

  it("a token that is no link's is refused to the login form by path", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const res = await post(`zz-not-a-token-${STAMP}`, null);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login?link=bad");
  });

  it("a form on another site is refused to the login form by path, before the token is looked at", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const userId = await account("cross");
    const token = await mint(userId, MAIL("cross"));
    const res = await post(token, "https://evil.invalid");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login?link=bad");
    expect(await spent(token)).toBe(false);
  });

  it("a link minted for an address the account no longer has is refused to the login form by path, opening no session", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const userId = await account("moved");
    const res = await post(await mint(userId, `zz-bypath-old-${STAMP}@test.invalid`), null);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login?link=bad");
    expect(await db.session.count({ where: { userId } })).toBe(0);
  });

  it("a good link with two-step on sends the browser to the code page by path", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const userId = await account("twostep", true);
    const res = await post(await mint(userId, MAIL("twostep")), null);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login/code");
  });

  it("a good link's form posted from the public address passes the Origin check and sends the browser home by path", async () => {
    process.env.NEXT_PUBLIC_APP_URL = PUBLIC;
    const userId = await account("home");
    const token = await mint(userId, MAIL("home"));
    const res = await post(token, PUBLIC);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/teacher");
    expect(await spent(token)).toBe(true);
  });
});

describe.sequential("guards: what the answers carry besides their Location", () => {
  it("guard: the two-step answer carries its own cookie, its Set-Cookie line as before but for its value and its date, and no other header", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const userId = await account("twostep-cookie", true);
    const res = await post(await mint(userId, MAIL("twostep-cookie")), null);
    expect(res.status).toBe(303);
    expect(res.cookies.get(TWO_FACTOR_COOKIE)?.value).toBeTruthy();
    const line = `${TWO_FACTOR_COOKIE}=<value>; Path=/login; Expires=<date>; Max-Age=${twoFactorCookieOptions().maxAge}; HttpOnly; SameSite=lax`;
    expect(res.headers.getSetCookie().map(shape)).toEqual([line]);
    expect(shape(res.headers.get("x-middleware-set-cookie") ?? "")).toBe(line);
    expect([...res.headers.keys()].sort()).toEqual(["location", "set-cookie", "x-middleware-set-cookie"]);
  });

  it("guard: a good link opens one session, its cookie in the cookie store, the link used up, and the answer carries only its Location", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const userId = await account("session");
    const token = await mint(userId, MAIL("session"));
    const res = await post(token, null);
    expect(res.status).toBe(303);
    expect(await spent(token)).toBe(true);
    expect(await db.session.count({ where: { userId, revokedAt: null } })).toBe(1);
    expect((await cookies()).get(SESSION_COOKIE)?.value).toBeTruthy();
    expect([...res.headers.keys()]).toEqual(["location"]);
  });

  it("guard: sign-out clears the session cookie in the cookie store, and the answer carries only its Location", async () => {
    __setCookie(SESSION_COOKIE, `zz-bypath-not-a-session-${STAMP}`);
    const res = await signOut(new NextRequest(`${IMAGE}/api/auth/logout`, { method: "POST" }));
    expect(res.status).toBe(303);
    expect((await cookies()).get(SESSION_COOKIE)?.value).toBe("");
    expect([...res.headers.keys()]).toEqual(["location"]);
  });
});

/**
 * THE RULE FOR A REDIRECT ADDED LATER, read from the two route files with TypeScript's own parser. The cases above hold
 * each redirect there is; a branch added later is none of them. NextResponse.redirect refuses a path, so an absolute
 * Location needs a redirect helper or a `new URL(`: neither file may hold either. The one read of the request's own
 * address left is the Origin check's in `/magic` (`const origin = request.nextUrl.origin`, compared with the form's
 * Origin in `ours`): it is allowed, and its binding may be used there alone. And every Location either file writes names
 * neither the request nor that origin; each file writes at least one, so that the rule cannot pass on a file it no longer
 * describes.
 *
 * Three more read what reaches a Location another way. The request's `nextUrl` is counted by its name, however it is
 * reached (a dot, a key, a destructuring, a copy of the request): it may be read for its query (`.searchParams`) and as
 * the Origin check's binding, and nowhere else. `byPath`, which writes whatever path it is handed, is called by name
 * alone and handed one of three things: a literal path; the refusals' template, a path's start followed by `reason`,
 * which stays a path of this site whatever the reason holds; or `context.redirectTo`, `context` being resolveContext's
 * answer, which the route only reads. And every Location either file writes is a literal path of this site or, inside
 * `byPath`, the path it is handed.
 */
describe("rule: no Location in sign-out or the sign-in link is built from the request", () => {
  const MAGIC = "src/app/magic/route.ts";
  const FILES = [MAGIC, "src/app/api/auth/logout/route.ts"];
  const parsed = FILES.map((file) => ({ file, sf: ts.createSourceFile(file, readFileSync(join(process.cwd(), file), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) }));
  const all = (node: ts.Node): ts.Node[] => [node, ...node.getChildren().flatMap(all)];
  const where = (file: string, sf: ts.SourceFile, node: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.getText().replace(/\s+/g, " ").slice(0, 90)}`;
  const rootOf = (e: ts.Expression): ts.Expression => (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e) || ts.isCallExpression(e) ? rootOf(e.expression) : e);
  const fromRequest = (e: ts.Expression) => {
    const r = rootOf(e);
    return ts.isIdentifier(r) && r.text === "request";
  };
  // A part of the request's URL that names where it was sent, or a header that does.
  const ADDRESS_PARTS = new Set(["url", "origin", "href", "host", "hostname", "protocol", "port"]);
  const ADDRESS_HEADERS = new Set(["host", "x-forwarded-host", "x-forwarded-proto"]);
  const isAddressRead = (n: ts.Node) =>
    (ts.isPropertyAccessExpression(n) && ADDRESS_PARTS.has(n.name.text) && fromRequest(n.expression)) ||
    (ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === "get" &&
      fromRequest(n.expression) &&
      n.arguments[0] !== undefined &&
      ts.isStringLiteral(n.arguments[0]) &&
      ADDRESS_HEADERS.has(n.arguments[0].text.toLowerCase()));
  const isLocation = (name: ts.Node | undefined) => !!name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text.toLowerCase() === "location";
  // An identifier that is a name given to a property, not a use of a binding.
  const isPropertyName = (n: ts.Identifier) => {
    const p = n.parent;
    return (ts.isPropertyAccessExpression(p) && p.name === n) || ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertySignature(p)) && p.name === n);
  };
  const insideOurs = (n: ts.Node): boolean => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name) && p.name.text === "ours") return true;
    }
    return false;
  };

  it("neither route calls a redirect helper or builds a URL", () => {
    const found = parsed.flatMap(({ file, sf }) =>
      all(sf)
        .filter(
          (n) =>
            (ts.isCallExpression(n) &&
              ((ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "redirect") || (ts.isIdentifier(n.expression) && n.expression.text === "redirect"))) ||
            (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "URL"),
        )
        .map((n) => where(file, sf, n)),
    );
    expect(found).toEqual([]);
  });

  it("the one read of the request's own address is the Origin check's, and its binding is used in that check alone", () => {
    const reads = parsed.flatMap(({ file, sf }) => all(sf).filter(isAddressRead).map((n) => ({ file, sf, n })));
    expect(reads.map(({ file, n }) => `${file} ${n.getText()}`)).toEqual([`${MAGIC} request.nextUrl.origin`]);
    const read = reads[0]!.n;
    const decl = read.parent;
    expect(ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name) && decl.name.text === "origin" && decl.initializer === read).toBe(true);
    const magic = parsed.find((p) => p.file === MAGIC)!;
    const uses = all(magic.sf).filter((n): n is ts.Identifier => ts.isIdentifier(n) && n.text === "origin" && !isPropertyName(n) && n.parent !== decl);
    expect(uses.length).toBeGreaterThan(0);
    expect(uses.filter((u) => !insideOurs(u)).map((u) => where(magic.file, magic.sf, u.parent))).toEqual([]);
  });

  it("every Location either route writes names neither the request nor its origin, and each route writes one", () => {
    const locations = parsed.flatMap(({ file, sf }) => [
      ...all(sf)
        .filter(ts.isPropertyAssignment)
        .filter((p) => isLocation(p.name))
        .map((p) => ({ file, sf, value: p.initializer as ts.Node })),
      ...all(sf)
        .filter(ts.isCallExpression)
        .filter((c) => ts.isPropertyAccessExpression(c.expression) && ["set", "append"].includes(c.expression.name.text) && c.arguments.length >= 2 && isLocation(c.arguments[0]))
        .map((c) => ({ file, sf, value: c.arguments[1] as ts.Node })),
    ]);
    expect(FILES.filter((file) => !locations.some((l) => l.file === file))).toEqual([]);
    const named = (node: ts.Node) => all(node).filter(ts.isIdentifier).map((i) => i.text);
    expect(locations.filter(({ value }) => named(value).some((n) => n === "request" || n === "origin")).map(({ file, sf, value }) => where(file, sf, value))).toEqual([]);
  });

  it("the request's nextUrl is read for its query and as the Origin check's binding alone, however it is reached", () => {
    // The name is what is counted, as an identifier or as a key's text, so that `request["nextUrl"]`,
    // `const { nextUrl } = request` and a copy's `.nextUrl` are uses as much as `request.nextUrl` is.
    const uses = parsed.flatMap(({ file, sf }) =>
      all(sf)
        .filter((n): n is ts.Identifier | ts.StringLiteralLike => (ts.isIdentifier(n) || ts.isStringLiteralLike(n)) && n.text === "nextUrl")
        .map((n) => ({ file, sf, n })),
    );
    const kind = (n: ts.Node): "query" | "origin check" | "other" => {
      const access = n.parent;
      if (!ts.isPropertyAccessExpression(access) || access.name !== n || !ts.isIdentifier(access.expression) || access.expression.text !== "request") return "other";
      const part = access.parent;
      if (!ts.isPropertyAccessExpression(part) || part.expression !== access) return "other";
      if (part.name.text === "searchParams") return "query";
      const decl = part.parent;
      return part.name.text === "origin" && ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name) && decl.name.text === "origin" && decl.initializer === part ? "origin check" : "other";
    };
    expect(uses.filter(({ n }) => kind(n) === "other").map(({ file, sf, n }) => where(file, sf, n.parent))).toEqual([]);
    // The Origin check's read is found once, so that the walk cannot pass by finding nothing.
    expect(uses.filter(({ n }) => kind(n) === "origin check").map(({ file }) => file)).toEqual([MAGIC]);
  });

  it("byPath is called by name alone, and every path handed to it is a literal path, the refusals' template on reason, or context.redirectTo", () => {
    const magic = parsed.find((p) => p.file === MAGIC)!;
    const at = (n: ts.Node) => where(magic.file, magic.sf, n);
    const named = all(magic.sf).filter((n): n is ts.Identifier => ts.isIdentifier(n) && n.text === "byPath");
    const declared = named.filter((n) => ts.isFunctionDeclaration(n.parent) && n.parent.name === n);
    const calls = named.filter((n) => ts.isCallExpression(n.parent) && n.parent.expression === n).map((n) => n.parent as ts.CallExpression);
    // Declared once and otherwise only called: handed on under another name, its paths would not be read here.
    expect(declared.length).toBe(1);
    expect(named.filter((n) => !declared.includes(n) && !calls.some((c) => c.expression === n)).map((n) => at(n.parent))).toEqual([]);
    // `context` is declared once, as resolveContext's answer.
    const contexts = all(magic.sf).filter((n): n is ts.VariableDeclaration | ts.ParameterDeclaration | ts.BindingElement => (ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n)) && ts.isIdentifier(n.name) && n.name.text === "context");
    expect(contexts.map((n) => n.getText().replace(/\s+/g, " ").replace(/\(.*$/, "("))).toEqual(["context = await resolveContext("]);
    // `context` is only read: each use is a property read that nothing writes, as the left side of an assignment, as a
    // destructuring's target, as a loop's head or by delete, ++ or --, so that `context.redirectTo` stays
    // resolveContext's answer.
    const written = (n: ts.Node): boolean => {
      // Up through brackets, and through a destructuring's array, object, spread or property value, to what holds it.
      let c: ts.Node = n;
      while (
        ts.isParenthesizedExpression(c.parent) ||
        ts.isArrayLiteralExpression(c.parent) ||
        ts.isSpreadElement(c.parent) ||
        ts.isSpreadAssignment(c.parent) ||
        ts.isObjectLiteralExpression(c.parent) ||
        (ts.isPropertyAssignment(c.parent) && c.parent.initializer === c)
      )
        c = c.parent;
      const h = c.parent;
      return (
        (ts.isBinaryExpression(h) && h.left === c && h.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && h.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
        ((ts.isForOfStatement(h) || ts.isForInStatement(h)) && h.initializer === c) ||
        ts.isDeleteExpression(h) ||
        ((ts.isPrefixUnaryExpression(h) || ts.isPostfixUnaryExpression(h)) && (h.operator === ts.SyntaxKind.PlusPlusToken || h.operator === ts.SyntaxKind.MinusMinusToken))
      );
    };
    const contextUses = all(magic.sf).filter((n): n is ts.Identifier => ts.isIdentifier(n) && n.text === "context" && !contexts.some((d) => d.name === n) && !isPropertyName(n));
    expect(contextUses.filter((u) => !(ts.isPropertyAccessExpression(u.parent) && u.parent.expression === u) || written(u.parent)).map((u) => at(u.parent))).toEqual([]);
    const form = (path: ts.Expression | undefined): string => {
      if (!path) return "other";
      // A slash that neither a second slash nor a backslash follows: a path of this site, not another site's address.
      if (ts.isStringLiteralLike(path)) return /^\/(?![/\\])/.test(path.text) ? "a literal path" : "other";
      // The same start with one more character after it, so that whatever `reason` holds follows a path already begun.
      if (ts.isTemplateExpression(path)) return /^\/[^/\\]/.test(path.head.text) && path.templateSpans.every((s) => ts.isIdentifier(s.expression) && s.expression.text === "reason") ? "a template on reason" : "other";
      if (ts.isPropertyAccessExpression(path) && ts.isIdentifier(path.expression) && path.expression.text === "context" && path.name.text === "redirectTo") return "context.redirectTo";
      return "other";
    };
    expect(calls.filter((c) => form(c.arguments[0]) === "other").map(at)).toEqual([]);
    // Each of the three is found, so that no form's reading can pass by matching nothing.
    expect([...new Set(calls.map((c) => form(c.arguments[0])))].sort()).toEqual(["a literal path", "a template on reason", "context.redirectTo"]);
  });

  it("every Location is a literal path or byPath's own path", () => {
    const insideByPath = (n: ts.Node): boolean => {
      for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (ts.isFunctionDeclaration(p) && p.name?.text === "byPath") return true;
      return false;
    };
    const values = parsed.flatMap(({ file, sf }) => [
      ...all(sf).filter(ts.isPropertyAssignment).filter((p) => isLocation(p.name)).map((p) => ({ file, sf, value: p.initializer as ts.Node })),
      ...all(sf).filter(ts.isCallExpression).filter((c) => ts.isPropertyAccessExpression(c.expression) && ["set", "append"].includes(c.expression.name.text) && c.arguments.length >= 2 && isLocation(c.arguments[0])).map((c) => ({ file, sf, value: c.arguments[1] as ts.Node })),
    ]);
    expect(values.filter(({ value }) => !(ts.isStringLiteralLike(value) && /^\/(?![/\\])/.test(value.text)) && !(ts.isIdentifier(value) && value.text === "path" && insideByPath(value))).map(({ file, sf, value }) => where(file, sf, value))).toEqual([]);
  });
});
