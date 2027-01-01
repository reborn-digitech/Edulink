import "server-only";
import { getLocale, getT } from "./i18n/server";
import { publicShelf, shelfPath } from "./public-papers";

/**
 * WHAT A PERSON READS WHERE THERE IS NO PAPER (30 December 2026). The address of a public paper is a file's, so a browser
 * that opened one after the paper was taken down showed the door's bare JSON. It now reads this page, one and the same
 * for a paper taken down and for one that never was. The way to the college's other papers comes from the address alone
 * (`of`, the college's name in the addresses given out) and only where that college has papers up; the college is not named.
 */
export const asksForPage = (request: Request): boolean => (request.headers.get("accept") ?? "").includes("text/html");

const escaped = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

async function page(status: number, title: string, body: string, link: { href: string; text: string } | null, more: Record<string, string> = {}): Promise<Response> {
  const html = `<!doctype html>
<html lang="${escaped(await getLocale())}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escaped(title)}</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f6f7f9; color: #1a1d21; display: grid; min-height: 100vh; place-items: center; }
  main { background: #fff; border-radius: 16px; padding: 32px 28px; max-width: 420px; width: calc(100% - 88px); box-shadow: 0 8px 30px rgba(0,0,0,.06); }
  h1 { font-size: 1.35rem; margin: 0 0 12px; }
  p { margin: 0; line-height: 1.5; color: #4b5563; }
  a { display: inline-flex; align-items: center; min-height: 44px; margin-top: 12px; color: #1d4ed8; text-underline-offset: 4px; }
  a:focus-visible { outline: 3px solid #93c5fd; outline-offset: 2px; }
  @media (prefers-color-scheme: dark) { body { background: #0f1115; color: #e5e7eb; } main { background: #171a21; box-shadow: none; } p { color: #9ca3af; } a { color: #93c5fd; } }
</style>
</head>
<body>
<main>
<h1>${escaped(title)}</h1>
<p>${escaped(body)}</p>${link ? `\n<a href="${escaped(link.href)}">${escaped(link.text)}</a>` : ""}
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", Vary: "Accept", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", ...more },
  });
}

export async function paperGonePage(request: Request): Promise<Response> {
  const t = await getT("COLLEGE");
  const of = new URL(request.url).searchParams.get("of") ?? "";
  const list = (await publicShelf(of)) ? { href: shelfPath(of), text: t("publicPapers.goneList") } : null;
  return page(404, t("publicPapers.goneTitle"), t(list ? "publicPapers.goneBody" : "publicPapers.goneBodyAsk"), list);
}

export async function paperWaitPage(retryAfterSeconds: number): Promise<Response> {
  const t = await getT("COLLEGE");
  return page(429, t("publicPapers.waitTitle"), t("common.tryAgainMoment"), null, { "Retry-After": String(retryAfterSeconds) });
}
