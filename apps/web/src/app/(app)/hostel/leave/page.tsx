import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { LEAVE_PAGE, listLeave } from "@/lib/hostel";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LeaveSummary, WardenFrame, wardenContext } from "@/components/hostel/parts";
import { decideLeaveAction, gateInAction, gateOutAction } from "../actions";
import { fieldClass } from "@/components/ui/field-class";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("hostel.tabLeave"), robots: { index: false, follow: false } };
}

/**
 * Leave and the gate: asks waiting for a guardian (shown, not yet the
 * warden's), asks ready to decide, and approved leave to sign out and back in
 * — a return after the leave's end is flagged late to the office and family.
 */
export default async function HostelLeavePage({ searchParams }: { searchParams: Promise<{ show?: string; page?: string; ok?: string; error?: string }> }) {
  const { ctx, t, locale, on, canWrite, timeZone } = await wardenContext();
  const { show, page: rawPage, ok, error } = await searchParams;
  if (!on) return <WardenFrame t={t} on={false} current="leave" title={t("hostel.tabLeave")}>{null}</WardenFrame>;
  const status = show === "TODAY" ? "TODAY" : show === "ALL" ? "ALL" : "OPEN";
  const page = status === "ALL" && /^[1-9]\d{0,4}$/.test(rawPage ?? "") ? Number(rawPage) : 1;
  const list = await listLeave(ctx, status, new Date(), page);
  const back = `/hostel/leave${status === "OPEN" ? "" : `?show=${status}${page > 1 ? `&page=${page}` : ""}`}`;
  // A list that is cut says so (EXTRA-C03): which of how many are here, and, for all leave, the way to the rest.
  const first = status === "ALL" ? (page - 1) * LEAVE_PAGE : 0;
  const isCut = list.total !== undefined && list.total > list.items.length;
  return (
    <WardenFrame t={t} on current="leave" title={t("hostel.tabLeave")} description={t("hostel.leaveIntro")} ok={ok} error={error}>
      <p className="flex flex-wrap gap-3 text-sm">
        {(["OPEN", "TODAY", "ALL"] as const).map((s) => (
          <Link key={s} href={s === "OPEN" ? "/hostel/leave" : `/hostel/leave?show=${s}`} aria-current={s === status ? "page" : undefined} className={s === status ? "font-semibold text-accent-strong" : "text-fg-muted hover:text-fg"}>
            {t(s === "OPEN" ? "hostel.showOpen" : s === "TODAY" ? "hostel.showToday" : "hostel.showAll")}
          </Link>
        ))}
      </p>
      {isCut ? (
        <p className="flex flex-wrap items-center gap-3 text-sm text-fg-muted" data-testid="leave-cut">
          <span>{status === "ALL" ? t("hostel.leaveRange", { from: list.items.length ? first + 1 : 0, to: first + list.items.length, total: list.total! }) : t("hostel.leaveNewest", { count: list.items.length, total: list.total! })}</span>
          {page > 1 ? <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/hostel/leave?show=ALL${page > 2 ? `&page=${page - 1}` : ""}`}>{t("hostel.leaveNewer")}</Link> : null}
          {status === "ALL" && first + list.items.length < list.total! && list.items.length > 0 ? <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/hostel/leave?show=ALL&page=${page + 1}`}>{t("hostel.leaveOlder")}</Link> : null}
        </p>
      ) : null}
      <Card>
        <CardBody className="p-0">
          {list.items.length === 0 ? (
            <p className="px-5 py-5 text-sm text-fg-muted">{t("hostel.noLeave")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {list.items.map((l) => (
                <li key={l.id} className="space-y-2 px-5 py-3">
                  <LeaveSummary l={l} t={t} timeZone={timeZone} locale={locale} showName />
                  {canWrite ? (
                    <div className="flex flex-wrap gap-2">
                      {l.status === "PENDING" ? (
                        <ActionForm action={decideLeaveAction} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="leaveId" value={l.id} />
                          <input type="hidden" name="back" value={back} />
                          <label className="text-xs text-fg-muted">
                            {t("hostel.decisionNote")}
                            <input name="note" maxLength={300} className={fieldClass("mt-1 block w-56 max-w-full")} />
                          </label>
                          <Button type="submit" size="sm" name="decision" value="APPROVE">
                            {t("hostel.approve")}
                          </Button>
                          <Button type="submit" size="sm" variant="ghost" name="decision" value="DECLINE">
                            {t("hostel.decline")}
                          </Button>
                        </ActionForm>
                      ) : null}
                      {l.status === "AWAITING_CONSENT" ? <span className="text-xs font-medium text-warn">{t("hostel.waitingForGuardian")}</span> : null}
                      {l.status === "APPROVED" && !l.outAt ? (
                        <ActionForm action={gateOutAction}>
                          <input type="hidden" name="leaveId" value={l.id} />
                          <input type="hidden" name="back" value={back} />
                          <Button type="submit" size="sm" variant="secondary">
                            {t("hostel.signOut")}
                          </Button>
                        </ActionForm>
                      ) : null}
                      {l.outAt && !l.inAt ? (
                        <ActionForm action={gateInAction}>
                          <input type="hidden" name="leaveId" value={l.id} />
                          <input type="hidden" name="back" value={back} />
                          <Button type="submit" size="sm" variant="secondary">
                            {t("hostel.signIn")}
                          </Button>
                        </ActionForm>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </WardenFrame>
  );
}
