import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardTextIcon } from "@phosphor-icons/react/ssr";
import { getT } from "@/lib/i18n/server";
import { stockTake } from "@/lib/library";
import { formatInZone } from "@/lib/dates";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DeskFrame, deskContext } from "@/components/library/desk";
import { COPY_STATUS_KEY } from "@/components/library/parts";
import { stockSeenAction, stockTakeFormAction } from "../actions";
import { fieldClass } from "@/components/ui/field-class";
import { LINK } from "@/components/module-flash";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("library.tabStockTake"), robots: { index: false, follow: false } };
}

/** The stock-take: start it, scan each book on the shelves as seen, read what has not been seen, finish it. */
export default async function LibraryStockTakePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { ctx, t, locale, on, canWrite, timeZone, viewer } = await deskContext(true);
  const { ok, error } = await searchParams;
  if (!on) return <DeskFrame viewer={viewer} t={t} on={false} current="stocktake" title={t("library.tabStockTake")}>{null}</DeskFrame>;
  const st = await stockTake(ctx);
  const back = "/library/stocktake";
  return (
    <DeskFrame viewer={viewer} t={t} on current="stocktake" title={t("library.tabStockTake")} description={t(canWrite ? "library.stockIntro" : "library.stockIntroRead")} ok={ok} error={error}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatTile label={t("library.stockTotal")} value={st.total} />
        <StatTile label={t("library.stockSeenCount")} value={st.seen} tone="ok" />
        <StatTile label={t("library.stockUnseen")} value={st.startedAt ? st.total - st.seen : "—"} tone={st.startedAt && st.total > st.seen ? "warn" : "neutral"} />
      </div>
      <Card>
        <CardHeader wrap icon={<ClipboardTextIcon weight="duotone" className="size-5" />} title={st.startedAt ? t("library.stockRunning", { since: formatInZone(new Date(st.startedAt), timeZone, { dateStyle: "medium", timeStyle: "short" }, locale) }) : t("library.stockNotRunning")} />
        <CardBody className="space-y-4">
          {canWrite && st.startedAt ? (
            <ActionForm action={stockSeenAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back} />
              <label className="min-w-0 flex-1 basis-56 text-sm font-medium text-fg">
                {t("library.accession")}
                <input name="accession" required autoFocus autoComplete="off" maxLength={30} className={fieldClass("mt-1.5 block")} />
              </label>
              <Button type="submit">{t("library.markSeen")}</Button>
            </ActionForm>
          ) : null}
          {canWrite ? (
            <ActionForm action={stockTakeFormAction}>
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="action" value={st.startedAt ? "FINISH" : "START"} />
              <Button type="submit" variant={st.startedAt ? "secondary" : "primary"}>
                {st.startedAt ? t("library.finishStock") : t("library.startStock")}
              </Button>
              {viewer.college && st.startedAt ? <p className="mt-2 text-sm text-fg-muted">{t("library.finishMarksMissing")}</p> : null}
            </ActionForm>
          ) : null}
          {st.startedAt && st.unseen.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold text-fg">{t("library.notSeenYet")}</h3>
              <ul className="mt-2 divide-y divide-border rounded-[var(--radius-md)] border border-border">
                {st.unseen.map((c) => (
                  <li key={c.accession} className="px-4 py-2 text-sm">
                    <span className="font-medium text-fg">{c.accession}</span> <span className="text-fg-muted">· {c.title}{c.rack ? ` · ${t("library.rackShort", { rack: c.rack })}` : ""} · {t(COPY_STATUS_KEY[c.status])}</span>
                  </li>
                ))}
              </ul>
              {viewer.college && st.total - st.seen > st.unseen.length ? <p className="mt-2 text-sm text-fg-muted">{t("library.unseenMore", { shown: st.unseen.length, total: st.total - st.seen })}</p> : null}
            </div>
          ) : null}
        </CardBody>
      </Card>
      {viewer.college && !st.startedAt ? (
        <Card>
          <CardHeader
            icon={<ClipboardTextIcon weight="duotone" className="size-5" />}
            title={t("library.lastCheckTitle")}
            description={st.last ? t("library.lastCheckBody", { date: formatInZone(new Date(st.last.finishedAt), timeZone, { dateStyle: "medium" }, locale), copies: st.last.copies, seen: st.last.seen, lent: st.last.lent, missing: st.last.missing }) : t("library.lastCheckNone")}
          />
          <CardBody className="space-y-3">
            <p className="text-sm text-fg">{t(st.missing === 1 ? "library.missingNowOne" : "library.missingNow", { count: st.missing ?? 0 })}</p>
            {st.missing ? <Link className={LINK} href="/library/register?state=MISSING">{t("library.missingOpen")}</Link> : null}
            {canWrite && st.last ? (
              <ActionForm action={stockTakeFormAction}>
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="action" value="REOPEN" />
                <Button type="submit" size="sm" variant="secondary">{t("library.reopenStock")}</Button>
                <p className="mt-2 text-sm text-fg-muted">{t("library.reopenHint")}</p>
              </ActionForm>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
    </DeskFrame>
  );
}
