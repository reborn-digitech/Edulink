import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { clientAddress } from "@/lib/rate-limit";
import { requireSuperuser } from "@/lib/tenancy";
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Badge } from "@/components/ui/badge";
import { getT } from "@/lib/i18n/server";
import { formatInZone } from "@/lib/dates";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("meta.devMailbox"), robots: { index: false, follow: false } };
}
export const dynamic = "force-dynamic";

/**
 * Development-only outbox viewer.
 *
 * Hard-gated on NODE_ENV: this page lists sign-in links and invitation tokens
 * in plain text, so it must be impossible to reach in production even if the
 * route is deployed by accident.
 */
export default async function MailboxPage() {
  if (process.env.NODE_ENV === "production") notFound();
  // Off production the page still lists every sign-in link. It is open only
  // on a developer's own machine, which is a fact about the socket and not
  // about the Host header a request can name: a loopback address in the
  // trusted client address, and never when the process is told it is deployed.
  //
  // TA-246 (14 Nov 2026): no header proves the socket. Next fills X-Forwarded-For from it only when the caller
  // sent none, so a caller on the network could write 127.0.0.1 there and read every link. What proves it is where
  // the server listens: `npm run dev` listens on loopback, because it is started by the name localhost with IPv4
  // preferred (4 Dec 2026; the name, not the number, which breaks a school's website on its own host), and says so
  // with EDULINK_DEV_LOOPBACK=1, and only then does the address test below count. `npm run dev:network`, the command
  // for the days a phone must reach this Mac, and any other way of starting the server leave it unset, and then the
  // mailbox asks for the operator.
  const hdrs = await headers();
  const address = clientAddress(hdrs) ?? "";
  const listensOnLoopback = process.env.EDULINK_DEV_LOOPBACK === "1";
  const loopback = listensOnLoopback && (/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(address) || (address === "" && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(hdrs.get("host") ?? "") && !process.env.FLY_APP_NAME && !process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")));
  if (!loopback) await requireSuperuser();

  const emails = await db.outboundEmail.findMany({
    orderBy: { createdAt: "desc" },
    take: 40,
  });

  return (
    <main id="main" className="mx-auto max-w-3xl px-4 py-10">
      <div className="mb-6">
        <Badge tone="warn">Development only</Badge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-fg">Mailbox</h1>
        <p className="mt-1 text-sm text-fg-muted">
          Every email Shalaghar would have sent. Set <code>EMAIL_TRANSPORT</code> to a real transport
          to deliver them for real.
        </p>
      </div>

      {emails.length === 0 ? (
        <EmptyState
          title="No emails yet"
          description="Register a school or request a sign-in link and it will appear here."
          action={
            <Link href="/register" className="font-semibold text-accent-strong underline underline-offset-4">
              Register a school
            </Link>
          }
        />
      ) : (
        <ul className="space-y-3">
          {emails.map((email) => {
            // Pull the actionable link out so it is one click, not a copy-paste
            // hunt through the HTML body.
            const link = /https?:\/\/[^\s"<]+/.exec(email.text)?.[0];
            return (
              <li key={email.id}>
                <Card>
                  <CardHeader
                    title={email.subject}
                    description={["To", email.to, "·", formatInZone(email.createdAt, "Asia/Kolkata")].join(" ")}
                    action={email.purpose ? <Badge tone="accent" size="sm">{email.purpose}</Badge> : null}
                  />
                  <CardBody>
                    <pre className="overflow-x-auto whitespace-pre-wrap rounded-[var(--radius-sm)] bg-surface-muted p-3 text-xs leading-relaxed text-fg-muted">
                      {email.text}
                    </pre>
                    {link && (
                      <Link
                        href={link}
                        className="mt-3 inline-flex min-h-11 items-center rounded-[var(--radius-md)] bg-accent px-4 font-semibold text-accent-fg"
                      >
                        Open the link
                      </Link>
                    )}
                  </CardBody>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
