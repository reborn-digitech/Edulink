import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";
import path from "node:path";
import { contentSecurityPolicy } from "./src/lib/csp";

// Serwist compiles src/sw.ts -> public/sw.js at build time.
// Disabled in dev: a live service worker caching HMR chunks makes every
// edit look like it silently failed.
const withSerwist = withSerwistInit({
  swSrc: "src/sw.ts",
  swDest: "public/sw.js",
  // The navigation fallback must itself be precached, or a page the phone
  // has never opened fails with a browser error offline instead of the
  // offline page (found by the campaign's offline probe: /offline was not in
  // the manifest). A fresh revision per build keeps it current.
  additionalPrecacheEntries: [{ url: "/offline", revision: `${Date.now()}` }],
  // The manifest took every client chunk the build wrote, and Next writes one
  // (empty) for each route handler: 1,090 of the 1,770 entries were
  // static/chunks/app/api/**, which no page ever loads, so every first visit
  // fetched a thousand files for nothing (CI run 43309259037's trace). The
  // first two patterns are serwist's own defaults, kept.
  exclude: [/\.map$/, /^manifest.*\.js$/, /^static\/chunks\/app\/api\//],
  disable: process.env.NODE_ENV === "development",
  // No reload when the network comes back (TA-220): it threw away whatever was typed and not yet saved, and cut off
  // the runtime's outbox flush and its "Synced" toast. The runtime already flushes the outbox on the online event.
  reloadOnOnline: false,
});

const isDev = process.env.NODE_ENV === "development";

/**
 * The policy for everything that is NOT a page — the API, files, static
 * assets — where no inline script runs at all. A page's policy carries a
 * nonce minted per response, so it is written by the middleware, which
 * replaces this header on the documents it serves. See src/lib/csp.ts.
 */
const csp = contentSecurityPolicy({ dev: isDev });

/**
 * HSTS: two years, subdomains included. The preload flag is a promise about
 * every subdomain of the domain, kept by browsers for months after it is
 * withdrawn, so it is the operator's to make: HSTS_PRELOAD=1 adds it, once
 * the production domain is fixed and everything under it is on HTTPS.
 */
const hsts = `max-age=63072000; includeSubDomains${process.env.HSTS_PRELOAD === "1" ? "; preload" : ""}`;

const nextConfig: NextConfig = {
  /**
   * The type check and the lint are their own steps, not the build's. `next
   * build` runs both inside a worker whose heap is Node's default and cannot
   * be raised from NODE_OPTIONS, and at 184 models and 668 endpoints that
   * worker ran out of memory on the type check (4 Oct 2026, "Ineffective
   * mark-compacts near heap limit" at 4,085 MB with --max-old-space-size=8192
   * set). The battery and CI's first job run `tsc --noEmit` (web and scripts,
   * each with a 12 GB heap since 4 December 2026) and `eslint .`, and CI's
   * other jobs, the image's among them, build only after that job has passed,
   * so nothing is unchecked; the build only stops checking it twice.
   */
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  reactStrictMode: true,
  poweredByHeader: false,
  /**
   * A server action's body above Next's default of 1 MB is refused (413) before the action runs (TA-301): a sealed
   * question paper (the setter's PDF, at most 2 MB in submitPaper, exam-cell-after.ts) travels in one from
   * /faculty/exams, and a scanned paper is commonly over 1 MB. 3 MB covered the file and the form beside it; every other
   * upload sent through an action (a hand-in, an attachment, a bill, a document, a site file) may be 5 MB, and was
   * refused above 3 MB: 6 MB, ACTION_BODY_LIMIT_MB in src/lib/action-body-limit.ts, which the forms check against (TA-134).
   */
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  /**
   * No gzip in Node: the proxy compresses (recommendation 4 of the load wave,
   * 4 Oct 2026). gzip of one 845 KB page cost 16.6 ms of the main thread, the
   * thread a production process saturates first, and +20 ms per page at
   * concurrency one. The deployment the go-live runbook describes is Fly's
   * `http_service`, whose proxy compresses every response that carries no
   * Content-Encoding (zstd, br or gzip by the client's Accept-Encoding;
   * docs.fly.io/reference/content-encoding), so the bytes on the wire are
   * unchanged. A host without such a proxy must add one line to its own
   * (nginx `gzip on;` with `gzip_types`, Caddy `encode zstd gzip`; deploy.md)
   * or set this back to true. `next dev` and a local `next start` therefore
   * serve identity bodies: compare transfer sizes behind a proxy only. The
   * one exception is the dictionary file, which /i18n/[file] sends already
   * compressed (brotli or gzip, once per process; LOAD-11), so even a host
   * with no proxy sends 176–273 KB rather than 0.7–1.3 MB for it.
   */
  compress: false,
  // Whether the browser's push key was present when this build ran. A
  // NEXT_PUBLIC_ value is fixed into the client bundle at build time, so a key
  // set only on the host at runtime reaches the server and never a browser;
  // env.ts reads this marker at boot to say so (the Dockerfile's build arg).
  env: { VAPID_PUBLIC_KEY_BUILT: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ? "1" : "0" },
  // A self-contained server for the container: .next/standalone carries the
  // app and only the node_modules it traced. The root is the workspace, not
  // this package, so the traced files keep their apps/web paths.
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../"),
  // The PDF renderer reads the Devanagari font from disk at request time; the
  // standalone build only carries what is imported, so the files are named.
  outputFileTracingIncludes: { "/api/v1/shared/report-cards/[cardId]/pdf": ["./src/lib/pdf-fonts/*.ttf"], "/api/v1/teaching/classes/[classId]/report-cards/pdf": ["./src/lib/pdf-fonts/*.ttf"], "/api/v1/shared/certificates/[certificateId]/pdf": ["./src/lib/pdf-fonts/*.ttf"] },
  serverExternalPackages: ["@node-rs/argon2", "web-push"],
  // Workspace packages ship TypeScript source, not a build; Next compiles them.
  transpilePackages: ["@edulink/i18n", "@edulink/contracts", "@edulink/api-client", "@edulink/tokens"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: hsts }]),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
        ],
      },
      {
        // The SW must never be served stale or it can pin users to an old app shell.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }],
      },
    ];
  },
};

export default withSerwist(nextConfig);
