import type { Point } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Badge } from "@/components/ui/badge";
import { keyed } from "@/components/iqac/parts";
import { formatDateKey } from "@/lib/dates";

/** As the approvals pages write a day, since a point stands beside its letter's own. */
export const day = (key: string, locale: string) => formatDateKey(key, { dateStyle: "medium" }, locale);

/** A point's kind, its attempt, its days and how far the last one is, in words as well as in colour. */
export function PointLine({ t, p, locale }: { t: Translate; p: Pick<Point, "kind" | "attempt" | "receivedOn" | "dueOn" | "daysLeft" | "closedOn" | "result">; locale: string }) {
  const tt = keyed(t);
  const left = p.daysLeft;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-fg-muted">
      <Badge tone={p.kind === "SHOW_CAUSE" ? "warn" : "neutral"}>{tt(`approvalPoints.kind.${p.kind}`)}</Badge>
      {p.attempt > 1 ? <Badge tone="info">{t("approvalPoints.attempt", { number: p.attempt })}</Badge> : null}
      <span>{t("approvalPoints.receivedLine", { date: day(p.receivedOn, locale) })}</span>
      <span>{p.dueOn ? t("approvalPoints.dueLine", { date: day(p.dueOn, locale) }) : t("approvalPoints.noDue")}</span>
      {left === null ? null : (
        <Badge tone={left < 0 ? "danger" : left <= 3 ? "warn" : "neutral"}>
          {left === 0 ? t("approvalPoints.today") : left === -1 ? t("approvalPoints.lateOne") : left < 0 ? t("approvalPoints.lateMany", { count: -left }) : left === 1 ? t("approvalPoints.leftOne") : t("approvalPoints.leftMany", { count: left })}
        </Badge>
      )}
      {p.result ? <Badge tone={p.result === "ACCEPTED" ? "ok" : "neutral"}>{tt(`approvalPoints.result.${p.result}`)}</Badge> : null}
      {p.closedOn ? <span>{t("approvalPoints.closedLine", { date: day(p.closedOn, locale) })}</span> : null}
    </div>
  );
}

/** The words as they were typed, line for line. */
export function Typed({ children }: { children: string }) {
  return <p className="whitespace-pre-wrap break-words text-sm text-fg">{children}</p>;
}

/** The reply and its paper, read. */
export function ReplyText({ t, p, locale }: { t: Translate; p: Pick<Point, "reply" | "replyFileId" | "sentOn">; locale: string }) {
  return (
    <div className="space-y-2">
      {p.reply ? <Typed>{p.reply}</Typed> : <p className="text-sm text-fg-muted">{t("approvalPoints.replyNone")}</p>}
      {p.replyFileId ? <FileLink fileId={p.replyFileId} label={t("approvalPoints.openPaper")} /> : null}
      {p.sentOn ? <p className="text-sm text-fg-muted">{t("approvalPoints.stateSent", { date: day(p.sentOn, locale) })}</p> : null}
    </div>
  );
}

export function FileLink({ fileId, label }: { fileId: string; label: string }) {
  return (
    <a className="inline-flex min-h-11 items-center text-sm text-accent-strong underline" href={`/api/files/${fileId}`} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
}
