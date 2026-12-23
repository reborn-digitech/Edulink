import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { caseDetailSchema, caseOrdersSchema, isRelief, type CaseDetail, type CaseOrders } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Loading, Row, Screen, ShowMore, Text } from "@/components";
import { api } from "@/lib/api";
import { isNotFound, unwrap } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { openWeb, param, Pill } from "../family/shared";
import { Decide, StepForms, TakeOff } from "./forms";
import { CASE_QUERY, caseKey, CasePaper, dayWords, Heading, isLate, line, StatePill, stepWords, todayHere, Told, useSay, useWhere, type Say } from "./shared";

type Opened = { c: CaseDetail | null; o: CaseOrders | null };
type Order = CaseOrders["items"][number];

/**
 * The case as this reader may read it. Each answer is written down as an opening, so the second door, which says what may be
 * decided, is asked only while a proposal waits; and where the first shows nothing: a principal who sees no more yet than
 * the request for interim relief reads it there.
 */
async function open(caseId: string): Promise<Opened> {
  const id = encodeURIComponent(caseId);
  const orders = async () => {
    const r = await api().get(`/api/v1/cases/${id}/orders`);
    return r.ok ? caseOrdersSchema.parse(r.data) : null;
  };
  const first = await api().get(`/api/v1/cases/${id}`);
  if (!first.ok) {
    const o = first.status === 404 ? await orders() : null;
    if (o) return { c: null, o };
    unwrap(first);
  }
  const c = caseDetailSchema.parse(unwrap(first));
  return { c, o: !c.policeAlone && c.orders.some((x) => x.state === "PROPOSED") ? await orders() : null };
}

/** One case (24 Dec 2026), the web's /cases/{id}: read whole, a step entered with a photograph, somebody taken off, a proposal decided. */
export function CaseScreen() {
  const s = useSay();
  const { t } = s;
  const router = useRouter();
  const where = useWhere();
  const caseId = param(useLocalSearchParams<{ caseId?: string }>().caseId) ?? "";
  const [done, setDone] = useState<{ said: string; warnings: string[] } | null>(null);
  const query = useQuery({ ...CASE_QUERY, queryKey: caseKey(where, "one", caseId), enabled: caseId !== "", queryFn: () => open(caseId) });
  // A case that was shut meanwhile leaves nothing of what was read before on the screen.
  const got = query.isError ? undefined : query.data;
  const { c, o } = got ?? { c: null, o: null };
  const list = () => router.replace("/(app)/cases" as never);
  /** What was written may have shut the case to its writer, so it is asked for again before anything more is shown. */
  const written = async (said: string, warnings: string[] = []) => {
    setDone({ said, warnings });
    const again = await query.refetch();
    if (again.isError && isNotFound(again.error)) list();
  };
  const gone = caseId === "" || (query.isError && isNotFound(query.error));
  const aside = () => router.replace({ pathname: "/(app)/cases", params: { aside: "1" } } as never);
  return (
    <Screen title={(c ?? o)?.reference ?? t("casePages.title")} description={c ? s.word(`casePages.kind.${c.kind}`) : undefined} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {caseId !== "" && query.isPending ? <Loading /> : null}
      {gone ? (
        <Empty icon="gavel" title={query.error?.message ?? t("casePages.emptyTitle")} body={t("casePages.emptyBody")} action={<Button label={t("casePhone.toCases")} variant="secondary" onPress={list} />} />
      ) : query.isError ? (
        <Failed message={query.error.message} onRetry={() => void query.refetch()} />
      ) : null}
      {got && done ? <Told tone="ok">{done.said}</Told> : null}
      {got && done?.warnings.length ? <Told tone="warn">{done.warnings.map((w) => s.word(`casePages.warning.${w}`)).join("\n")}</Told> : null}
      {got ? <Told tone="accent">{[t("casePages.opened") + ".", t("casePages.openedBody"), c ? t("casePages.seatLine", { seat: s.word(`casePages.seat.${c.seat}`) }) : null].filter(Boolean).join(" ")}</Told> : null}
      {c?.policeAlone ? <Told tone="warn">{t("casePages.policeAloneIntro")}</Told> : null}
      {o?.reliefOnly ? <Told tone="warn">{t("casePages.reliefIntro")}</Told> : null}
      {c ? <Standing c={c} s={s} /> : null}
      {c && !c.policeAlone ? (
        <>
          <Card title={t("casePages.complaintTitle")}>
            <Text>{c.text}</Text>
            {c.attachmentFileId ? <CasePaper fileId={c.attachmentFileId} label={t("casePages.attachment")} page={`/cases/${c.id}`} /> : null}
          </Card>
          <Card title={t("casePages.peopleTitle")}>
            {c.people.length === 0 ? <Text tone="muted">{t("casePages.noPeople")}</Text> : null}
            {c.people.map((p) => (
              <View key={p.id}>
                <Row title={p.name} caption={p.hasAccount ? t(p.student ? "casePages.isStudent" : "casePages.isEmployee") : t("casePages.noAccount")} right={<Pill label={s.word(`casePages.part.${p.part}`)} />} />
                {p.mayGo ? <TakeOff caseId={c.id} partyId={p.id} name={p.name} onDone={written} /> : null}
              </View>
            ))}
          </Card>
        </>
      ) : null}
      {c ? <Steps c={c} s={s} /> : null}
      {c ? <StepForms c={c} s={s} onDone={written} onAside={aside} /> : null}
      {o || (c && !c.policeAlone) ? <Orders c={c} o={o} s={s} onDone={written} /> : null}
      {c?.reads ? <Reads c={c} s={s} /> : null}
      {c && !c.policeAlone ? (
        <Card title={t("casePhone.restTitle")}>
          <Text variant="sm" tone="muted">
            {t("casePhone.restBody")}
          </Text>
          <Button label={t("casePhone.openWeb")} variant="secondary" onPress={() => openWeb(`/cases/${c.id}`)} />
        </Card>
      ) : null}
    </Screen>
  );
}

function Standing({ c, s }: { c: CaseDetail; s: Say }) {
  const { t } = s;
  const today = todayHere();
  const facts: [string, string | null][] = [
    [t("casePages.labelFinding"), c.policeAlone ? null : c.finding ? s.word(`caseWork.finding.${c.finding}`) : t("casePages.noFinding")],
    [t("casePages.fieldReceived"), s.time(c.receivedAt)],
    [t("casePages.labelHow"), c.receivedHow ? s.word(`casePages.how.${c.receivedHow}`) : null],
    [t("casePages.labelIncident"), c.incidentOn ? s.day(c.incidentOn) : null],
    [t("casePages.labelHold"), c.hold ? (c.holds ?? [c.hold]).map((h) => s.word(`casePages.hold.${h}`)).join(", ") : null],
    [t("casePages.labelLate"), c.lateReason || null],
  ];
  const warnings = [...(c.warnings ?? []), ...(c.policeAlone || c.people.some((p) => p.part === "COMPLAINED_OF") ? [] : ["NOBODY_COMPLAINED_OF"]), ...(c.people.some((p) => !p.hasAccount) ? ["TYPED_NAME"] : [])];
  return (
    <Card title={t("casePages.standsTitle")} action={<StatePill of={c} s={s} />}>
      {facts.map(([label, value]) => (value ? <Row key={label} title={label} below={<Text>{value}</Text>} /> : null))}
      {c.closedOn ? <Text>{t("casePages.closed", { date: s.day(c.closedOn) })}</Text> : null}
      {c.waitsForAbout ? <Text>{t("casePages.waitsForAbout")}</Text> : null}
      {[...new Set(warnings)].map((w) => (
        <Told key={w} tone="warn">
          {s.word(`casePages.warning.${w}`)}
        </Told>
      ))}
      <Heading>{t("casePages.daysTitle")}</Heading>
      {c.days.length === 0 ? <Text tone="muted">{t("casePages.noDays")}</Text> : null}
      {c.days.map((d) => (
        <Row key={d.code} title={s.word(`casePages.day.${d.code}`)} below={<Text variant="sm" bold={isLate(d)} tone={isLate(d) ? "danger" : "muted"}>{dayWords(d, today, s)}</Text>} />
      ))}
    </Card>
  );
}

const nameOf = (people: CaseDetail["people"], id: string | null) => people.find((p) => p.id === id)?.name ?? null;

/** The dated steps in their order. A wrong one stays to be read, with who struck it out and why; it is said in words, as a line through it is not read out. */
function Steps({ c, s }: { c: CaseDetail; s: Say }) {
  const { t } = s;
  const th = useTheme();
  return (
    <Card title={t("casePages.stepsTitle")}>
      {c.steps.length === 0 ? <Text tone="muted">{t("casePages.noSteps")}</Text> : null}
      {c.steps.map((x) => {
        const about = nameOf(c.people, x.partyId);
        const struck = x.struck ? ({ textDecorationLine: "line-through" } as const) : undefined;
        const small = line(about && t("casePages.stepAbout", { name: about }), x.sat.length > 0 && t("casePages.stepSat", { names: x.sat.join(", ") }), x.by && t("casePages.stepBy", { name: x.by }));
        return (
          <View key={x.id} style={{ gap: th.space[1], paddingVertical: th.space[2], borderTopWidth: 1, borderColor: th.border }}>
            <Text bold tone={x.struck ? "muted" : "fg"} style={struck}>
              {line(stepWords(c.kind, x.code, "casePages", s), s.time(x.at))}
            </Text>
            {x.struck ? (
              <Text variant="sm">
                {[x.struck.by ? t("casePages.struckBy", { date: s.time(x.struck.at), name: x.struck.by }) : t("casePages.struckOn", { date: s.time(x.struck.at) }), x.struck.reason && t("casePages.struckReason", { reason: x.struck.reason })].filter(Boolean).join(" ")}
              </Text>
            ) : null}
            {small ? (
              <Text variant="sm" tone="muted">
                {small}
              </Text>
            ) : null}
            {x.note ? (
              <Text tone={x.struck ? "muted" : "fg"} style={struck}>
                {x.note}
              </Text>
            ) : null}
            {x.withheld ? (
              <Text variant="sm" tone="muted">
                {t("casePages.stepWithheld")}
              </Text>
            ) : null}
            {x.struck
              ? null
              : (x.warnings ?? []).map((w) => (
                  <Text key={w} variant="sm" tone="warn">
                    {s.word(`casePages.warning.${w}`)}
                  </Text>
                ))}
            {x.fileId ? <CasePaper fileId={x.fileId} label={t("casePages.stepPaper")} page={`/cases/${c.id}`} /> : null}
          </View>
        );
      })}
    </Card>
  );
}

const ORDER_TONE: Record<string, "warn" | "ok"> = { PROPOSED: "warn", APPROVED: "ok" };
/** What was asked, proposed and decided, and the decision itself for whoever may take it. */
function Orders({ c, o, s, onDone }: { c: CaseDetail | null; o: CaseOrders | null; s: Say; onDone: (said: string) => Promise<void> }) {
  const { t } = s;
  const th = useTheme();
  const items: Order[] = o?.items ?? c?.orders ?? [];
  const people = o?.people ?? c?.people ?? [];
  return (
    <Card title={t("casePages.ordersTitle")}>
      {o?.reliefOnly
        ? o.asked.map((a, i) => (
            <View key={i} style={{ gap: th.space[1] }}>
              <Text>{line(t("casePages.step.RELIEF_ASKED"), s.time(a.at), nameOf(people, a.partyId))}</Text>
              {a.note ? <Text tone="muted">{a.note}</Text> : null}
            </View>
          ))
        : null}
      {items.length === 0 ? <Text tone="muted">{t("casePages.noOrders")}</Text> : null}
      {items.map((x) => {
        const who = nameOf(people, x.partyId);
        const small = line(
          who && t("casePages.orderFor", { name: who }),
          x.fromOn && x.toOn && t("casePages.orderPeriod", { from: s.day(x.fromOn), to: s.day(x.toOn) }),
          x.proposedBy && t("casePages.orderProposed", { name: x.proposedBy, date: s.time(x.proposedAt) }),
          x.decidedAt && x.decidedBy && t("casePages.orderDecided", { name: x.decidedBy, date: s.time(x.decidedAt) }),
          x.inNameOf && t("casePages.orderInName", { authority: s.word(`casePages.authority.${x.inNameOf}`) }),
        );
        return (
          <View key={x.id} style={{ gap: th.space[2], paddingVertical: th.space[2], borderTopWidth: 1, borderColor: th.border }}>
            <Text bold>{s.word(`casePages.action.${x.actionCode}`)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
              <Pill label={s.word(`casePages.orderState.${x.state}`)} tone={ORDER_TONE[x.state] ?? "muted"} />
              {isRelief(x.actionCode) ? <Pill label={t("casePages.groupRelief")} tone="accent" /> : null}
            </View>
            {small ? (
              <Text variant="sm" tone="muted">
                {small}
              </Text>
            ) : null}
            {[x.reasons, x.note].filter(Boolean).map((words, i) => (
              <Text key={i}>{words}</Text>
            ))}
            {o?.mayDecide.includes(x.id) ? <Decide o={o} order={x} members={c?.members ?? []} s={s} onDone={onDone} /> : null}
            {o?.mayTakeBack.includes(x.id) ? (
              <Text variant="sm" tone="muted">
                {t("casePages.orderOthers")}
              </Text>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}

/** Every opening of the case and its papers, for the principal and the presiding member. */
function Reads({ c, s }: { c: CaseDetail; s: Say }) {
  const { t } = s;
  return (
    <Card title={t("casePages.readsTitle")}>
      <Text variant="sm" tone="muted">
        {t("casePages.readsIntro")}
      </Text>
      <ShowMore items={c.reads!} page={10}>
        {(shown) =>
          shown.map((r, i) => (
            <Text key={i} variant="sm">
              {t("casePages.readLine", { name: r.by, seat: s.word(`casePages.seat.${r.seat}`), what: s.word(`casePages.readWhat.${r.what}`), at: s.time(r.at) })}
            </Text>
          ))
        }
      </ShowMore>
      {c.readsMore ? (
        <Text variant="sm" tone="muted">
          {t("casePages.readsMore")}
        </Text>
      ) : null}
    </Card>
  );
}
