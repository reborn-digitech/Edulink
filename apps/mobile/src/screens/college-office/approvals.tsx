import { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { approvalSchema, approvalsSchema, pointsSchema, type Approval, type Approvals, type ApprovalStandingView, type Point } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Loading, Row, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n";
import { unwrap } from "@/lib/query";
import { param, Pill } from "../family/shared";
import { PaperButton, PointFacts, wordOf } from "../shared/my-points";
import { Chips, formatDateKey } from "../staff/shared";

type T = ReturnType<typeof useT>;
type Day = (key: string) => string;
type Part = "running" | "session" | "points";
/** The web page's own line: a last day nearer than this is said in the colour of a warning too. */
const SOON = 60;

const sessionLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const daysWords = (t: T, n: number) => (n === 0 ? t("approvals.lastDay") : n === 1 ? t("approvals.daysLeftOne") : n > 0 ? t("approvals.daysLeft", { count: n }) : n === -1 ? t("approvals.daysPastOne") : t("approvals.daysPast", { count: -n }));
const useDay = (): Day => {
  const { locale } = useLocale();
  return (key) => formatDateKey(key, locale);
};
/** Pulled down, whatever of the register is on the screen is asked for again: the points are a question of their own. */
const useRefresh = () => {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ["approvals"] });
};
const useOpenLetter = () => {
  const router = useRouter();
  return (approvalId: string) => router.push({ pathname: "/(app)/approval", params: { approvalId } } as never);
};

/**
 * The approvals of a college, read by the office, the quality coordinator and the principal (December 2026), the web's
 * /admin/approvals: what runs out, what this session needs with the seats its letters give, and the points still open.
 * Letters are entered on the web. Every figure is the door's own; none is worked out here.
 */
export function ApprovalsScreen() {
  const t = useT();
  const asked = useLocalSearchParams<{ show?: string }>();
  const refresh = useRefresh();
  const [view, setView] = useState<Part>(asked.show === "points" ? "points" : "running");
  const query = useQuery({ queryKey: ["approvals"], enabled: view !== "points", queryFn: async () => approvalsSchema.parse(unwrap(await api().get("/api/v1/approvals"))) });
  const a = query.data;
  return (
    <Screen title={t("approvals.title")} description={t("deskParity.officeReadIntro")} refreshing={query.isRefetching} onRefresh={refresh}>
      <Chips<Part>
        label={t("competitions.showFilter")}
        value={view}
        onChange={setView}
        options={[
          { value: "running", label: t("approvals.runningTitle") },
          { value: "session", label: t("approvals.sessionField") },
          { value: "points", label: t("approvalPoints.openTitle") },
        ]}
      />
      {view === "points" ? (
        <OpenPoints />
      ) : (
        <>
          {query.isPending ? <Loading /> : null}
          {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
          {a && view === "running" ? <Running a={a} /> : null}
          {a?.apprenticeship && view === "running" ? (
            <Card title={t("aicteSheet.apprenticeTitle")}>
              <Text>{a.apprenticeship.text}</Text>
            </Card>
          ) : null}
          {a && view === "session" ? <Session a={a} /> : null}
        </>
      )}
    </Screen>
  );
}

function Running({ a }: { a: Approvals }) {
  const t = useT();
  const day = useDay();
  const open = useOpenLetter();
  return (
    <Card title={t("approvals.runningTitle")}>
      {a.running.length === 0 ? <Text tone="muted">{t("approvals.runningNone")}</Text> : null}
      {a.running.map((r) => {
        const id = r.letterId;
        const past = r.standing === "ENDED";
        const days = r.daysLeft ?? 0;
        const title = id ? [wordOf(t, `approvals.kind.${r.kind}`), r.title].filter(Boolean).join(": ") : t("approvals.naacGrade", { grade: r.title });
        const ends = r.endsOn ? t(past ? "approvals.ended" : "approvals.ends", { date: day(r.endsOn) }) : "";
        return (
          <Row
            key={id ?? r.kind}
            title={title}
            caption={ends}
            label={[title, ends, daysWords(t, days)].join(", ")}
            below={
              id ? null : (
                <Text variant="sm" tone="muted">
                  {t(past ? "approvals.naacEnded" : "approvals.naacFrom")}
                </Text>
              )
            }
            right={<Pill label={daysWords(t, days)} tone={past ? "danger" : days < SOON ? "warn" : "muted"} />}
            onPress={id ? () => open(id) : undefined}
          />
        );
      })}
    </Card>
  );
}

const STANDING_TONE = { IN_FORCE: "ok", ENDED: "danger", ENDS_BEFORE: "warn", APPLIED: "accent", PLANNED: "accent", NOT_ON_FILE: "warn" } as const;

function expectedLines(t: T, day: Day, e: ApprovalStandingView): string {
  const [first, second] = e.usualDays.map(day);
  return [
    e.endsOn ? `${t(e.standing === "ENDED" ? "approvals.ended" : "approvals.ends", { date: day(e.endsOn) })}, ${daysWords(t, e.daysLeft ?? 0)}` : null,
    e.appliedOn ? t("approvals.appliedOn", { date: day(e.appliedOn) }) : null,
    first && second ? t("approvals.usualDays", { first, second }) : first && e.standing !== "IN_FORCE" ? t("approvals.usualDay", { date: first }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function Session({ a }: { a: Approvals }) {
  const t = useT();
  const day = useDay();
  const open = useOpenLetter();
  const typed = (["aicte", "ugc"] as const).filter((k) => a.typed[k]);
  return (
    <>
      <Card title={t("approvals.sessionTitle", { session: sessionLabel(a.session) })}>
        {a.expected.map((e) => {
          const id = e.letterId;
          const title = [wordOf(t, `approvals.kind.${e.kind}`), e.body ? wordOf(t, `approvals.body.${e.body}`) : e.title].filter(Boolean).join(" · ");
          const lines = expectedLines(t, day, e);
          const standing = wordOf(t, `approvals.standing.${e.standing}`);
          return (
            <Row
              key={`${e.kind}-${e.body}-${e.title}`}
              title={title}
              caption={lines || undefined}
              label={[title, lines, standing, e.yearlyDataOpen ? t("approvals.yearlyDataOpen") : ""].filter(Boolean).join(", ")}
              below={
                e.yearlyDataOpen ? (
                  <Text variant="sm" tone="warn">
                    {t("approvals.yearlyDataOpen")}
                  </Text>
                ) : null
              }
              right={<Pill label={standing} tone={STANDING_TONE[e.standing]} />}
              onPress={id ? () => open(id) : undefined}
            />
          );
        })}
        {typed.map((k) => (
          <Text key={k} variant="sm" tone="muted">
            {t("approvals.typedReference", { body: wordOf(t, `approvals.body.${k.toUpperCase()}`), reference: a.typed[k]! })}
          </Text>
        ))}
      </Card>
      <Card title={t("approvals.coursesTitle")}>
        <Text variant="sm" tone="muted">
          {t(a.courses.length === 0 ? "approvals.coursesNone" : "approvals.coursesBody")}
        </Text>
        {a.courses.map((c) => {
          const given = ([["approvals.colCouncil", c.council], ["approvals.colState", c.state], ["approvals.colUniversity", c.university]] as const).filter(([, n]) => n !== null).map(([key, n]) => `${t(key)} ${n}`);
          const seats = c.seatsFrom === "typed" && c.seats === 0 ? t("approvals.noLimit") : `${t("approvals.colSeatsUsed")} ${c.seats}, ${t(c.seatsFrom === "letter" ? "approvals.fromLetter" : "approvals.fromTyped")}`;
          const beyond = c.admitted - c.seats;
          return (
            <Row
              key={c.programmeId}
              title={`${c.name} · ${c.code}`}
              caption={[given.join(" · "), `${seats} · ${t("approvals.colAdmitted")} ${c.admitted}`].filter(Boolean).join("\n")}
              below={
                <>
                  {c.over ? (
                    <Text variant="sm" tone="danger" bold>
                      {beyond === 1 ? t("approvals.overOne") : t("approvals.over", { count: beyond })}
                    </Text>
                  ) : null}
                  {c.missing.length > 0 ? (
                    <Text variant="sm" tone="warn">
                      {t("approvals.missing", { bodies: c.missing.map((b) => wordOf(t, `approvals.body.${b}`)).join(", ") })}
                    </Text>
                  ) : null}
                </>
              }
            />
          );
        })}
      </Card>
    </>
  );
}

/** The points still open, the nearest last day first: all of them, or those of one letter, a page at a time. */
function OpenPoints({ approvalId }: { approvalId?: string }) {
  const t = useT();
  const router = useRouter();
  const query = useInfiniteQuery({
    queryKey: ["approvals", "points", approvalId ?? null],
    queryFn: async ({ pageParam }) => pointsSchema.parse(unwrap(await api().get(`/api/v1/approvals/points?page=${pageParam}${approvalId ? `&approvalId=${encodeURIComponent(approvalId)}` : ""}`))),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (all.reduce((n, p) => n + p.items.length, 0) < (last.total ?? 0) && last.items.length > 0 ? all.length + 1 : undefined),
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const last = query.data?.pages.at(-1);
  const left = (last?.total ?? 0) - items.length;
  return (
    <>
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data && items.length === 0 ? <Empty icon="clipboard" title={t("approvalPoints.noneOpen")} body={t("approvalPoints.noneOpenRead")} action={<Button label={t("nav.overview")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} /> : null}
      {items.map((p) => (
        <OpenPoint key={p.id} p={p} inLetter={Boolean(approvalId)} />
      ))}
      {query.hasNextPage ? <Button label={t("common.showMore", { count: Math.min(last?.pageSize ?? left, left) })} variant="secondary" busy={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    </>
  );
}

function OpenPoint({ p, inLetter }: { p: Point; inLetter: boolean }) {
  const t = useT();
  const day = useDay();
  const open = useOpenLetter();
  const state = p.sentOn ? t("approvalPoints.stateSent", { date: day(p.sentOn) }) : t(p.reply ? "approvalPoints.stateReplied" : "approvalPoints.stateNoReply");
  return (
    <Card title={inLetter ? undefined : p.parent.label}>
      <PointFacts p={p} />
      <Text variant="sm" bold tone={p.ownerName ? "fg" : "warn"}>
        {p.ownerName ? t("approvalPoints.answersLine", { name: p.ownerName }) : t("approvalPoints.nobodyNamed")}
      </Text>
      <Row title={state} below={p.reply ? <Text>{p.reply}</Text> : null} />
      {p.replyFileId ? <PaperButton fileId={p.replyFileId} label={t("approvalPoints.replyPaper")} of={p.parent.label} /> : null}
      {!inLetter && p.parent.of === "APPROVAL" ? <Button label={t("approvalPoints.myLetter")} accessibilityLabel={`${t("approvalPoints.myLetter")}: ${p.parent.label}`} variant="ghost" onPress={() => open(p.parent.id)} /> : null}
    </Card>
  );
}

const STATE_TONE: Record<string, "ok" | "danger" | "accent"> = { GRANTED: "ok", REFUSED: "danger", APPLIED: "accent" };

function sessionsWords(t: T, l: Approval): string | null {
  if (l.fromSession === null) return null;
  const from = sessionLabel(l.fromSession);
  if (l.toSession === null) return t("approvals.sessionsFrom", { from });
  return l.toSession === l.fromSession ? t("approvals.sessionLine", { from }) : t("approvals.sessionsLine", { from, to: sessionLabel(l.toSession) });
}

/** One letter, certificate or application, read: its facts, its paper and its points still open. */
export function LetterScreen() {
  const t = useT();
  const day = useDay();
  const refresh = useRefresh();
  const id = param(useLocalSearchParams<{ approvalId?: string }>().approvalId) ?? "";
  const query = useQuery({ queryKey: ["approvals", "letter", id], enabled: id !== "", queryFn: async () => approvalSchema.parse(unwrap(await api().get(`/api/v1/approvals/${encodeURIComponent(id)}`))) });
  const l = query.data;
  const facts: [string, string | null][] = l
    ? [
        [t("approvals.fieldBody"), wordOf(t, `approvals.body.${l.body}`)],
        [t("approvals.fieldPurpose"), wordOf(t, `approvals.purpose.${l.purpose}`)],
        [t("approvals.colSession"), sessionsWords(t, l)],
        [t("approvals.fieldApplicationNumber"), l.applicationNumber],
        [t("approvals.fieldAppliedOn"), l.appliedOn && day(l.appliedOn)],
        [t("approvals.fieldLetterNumber"), l.letterNumber],
        [t("approvals.fieldLetterDate"), l.letterDate && day(l.letterDate)],
        [t("approvals.fieldValidUntil"), l.validUntil && [day(l.validUntil), l.daysLeft === null ? null : daysWords(t, l.daysLeft)].filter(Boolean).join(" · ")],
        [t("approvals.colSeats"), l.seats.map((s) => (s.seats === null ? s.code : `${s.code}: ${s.seats}`)).join(" · ")],
        [t("approvals.fieldNote"), l.note],
        [t("approvals.colWithdrawnReason"), l.withdrawnReason],
      ]
    : [];
  return (
    <Screen title={t("approvals.detailTitle")} refreshing={query.isRefetching} onRefresh={refresh}>
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
      {l ? (
        <>
          <Card title={[wordOf(t, `approvals.kind.${l.kind}`), l.title].filter(Boolean).join(": ")} action={<Pill label={wordOf(t, `approvals.state.${l.state}`)} tone={STATE_TONE[l.state] ?? "muted"} />}>
            {facts.map(([name, value]) => (value ? <Row key={name} title={name} caption={value} /> : null))}
            {l.fileId ? <PaperButton fileId={l.fileId} label={t("approvals.openPaper")} /> : <Text tone="muted">{t("approvals.noPaper")}</Text>}
          </Card>
          {l.openPoints > 0 ? <OpenPoints approvalId={id} /> : null}
        </>
      ) : null}
    </Screen>
  );
}
