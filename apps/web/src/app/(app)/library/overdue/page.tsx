import type { Metadata } from "next";
import { BellRingingIcon } from "@phosphor-icons/react/ssr";
import { getT } from "@/lib/i18n/server";
import { LIBRARY_PAGE, overdueLoans } from "@/lib/library";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Pager } from "@/components/ui/pager";
import { DeskFrame, deskContext } from "@/components/library/desk";
import { LoanList } from "@/components/library/parts";
import { noticesAction } from "../actions";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("library.tabOverdue"), robots: { index: false, follow: false } };
}

/** Every loan past its due day, and one button that tells each borrower (and a pupil's guardians) — once a day. */
export default async function LibraryOverduePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; page?: string }> }) {
  const { ctx, t, locale, on, canWrite, viewer, timeZone } = await deskContext();
  const params = await searchParams;
  const { ok, error } = params;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(typeof params.page === "string" ? params.page : "1", 10) || 1));
  if (!on) return <DeskFrame viewer={viewer} t={t} on={false} current="overdue" title={t("library.tabOverdue")}>{null}</DeskFrame>;
  const overdue = await overdueLoans(ctx, page);
  return (
    <DeskFrame viewer={viewer} t={t} on current="overdue" title={t("library.tabOverdue")} description={t("library.overdueIntro")} ok={ok} error={error}>
      {canWrite && overdue.total > 0 ? (
        <Card>
          <CardHeader icon={<BellRingingIcon weight="duotone" className="size-5" />} title={t("library.noticesTitle")} description={t("library.noticesHint")} />
          <CardBody>
            <ActionForm action={noticesAction}>
              <input type="hidden" name="back" value="/library/overdue" />
              <Button type="submit">{t("library.sendNotices")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      <LoanList loans={overdue.items} t={t} locale={locale} zone={timeZone} back="/library/overdue" title={t("library.overdueCount", { count: overdue.total })} desk={false} showMember />
      <Pager
        page={page}
        pages={Math.ceil(overdue.total / LIBRARY_PAGE)}
        from={(page - 1) * LIBRARY_PAGE + 1}
        to={(page - 1) * LIBRARY_PAGE + overdue.items.length}
        total={overdue.total}
        hrefFor={(p) => `/library/overdue?page=${p}`}
        labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from: (page - 1) * LIBRARY_PAGE + 1, to: (page - 1) * LIBRARY_PAGE + overdue.items.length, total: overdue.total }), pageOf: t("people.pageOf", { page, pages: Math.ceil(overdue.total / LIBRARY_PAGE) }) }}
      />
    </DeskFrame>
  );
}
