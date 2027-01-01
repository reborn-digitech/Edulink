import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { hostelsSchema, SQUAD_PLACES, squadRoundsSchema } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Loading, Row, Screen, ShowMore, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useRole } from "@/lib/session";
import { useZone } from "@/lib/institution";
import { RoundLog, roundWhere } from "../college/round-log";
import { Notice } from "../staff/shared";
import { Pill, formatInstant } from "../family/shared";
import { ModuleOffScreen, useModuleOn } from "@/screens/shared/desk";

/**
 * The anti-ragging squad's rounds on the phone (the parity batch, 10 Oct
 * 2026, R-4), the web's /hostel/squad as far as the rounds go: every round
 * logged with its place, time, members and whether it found something, and
 * the warden (or the office) logs one now — the hostel or another place, who went, a note,
 * flagged or not — through the web's door (POST /hostel/squad-rounds). The
 * IQAC and the head read. Room changes and the criterion-5 numbers stay on
 * the web. A log is sent live and never queued.
 */
export function SquadRoundsScreen() {
  const t = useT();
  const role = useRole();
  const { locale } = useLocale();
  const zone = useZone();
  const on = useModuleOn("HOSTEL");
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const query = useQuery({ queryKey: ["hostel", "squad-rounds"], enabled: on, queryFn: async () => squadRoundsSchema.parse(unwrap(await api().get("/api/v1/hostel/squad-rounds"))) });
  if (!on) return <ModuleOffScreen title={t("collegeOffice.squadRoundsTitle")} module="HOSTEL" />;
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? items.length;
  return (
    <Screen title={t("collegeOffice.squadRoundsTitle")} description={t("deskParity.squadIntro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {role === "WARDEN" || role === "ADMIN" ? <LogRoundCard onDone={setNotice} /> : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {query.data && items.length === 0 ? <Empty icon="shield" title={t("collegeOffice.squadNone")} body={t("deskParity.squadNoneBody")} action={<Button label={t("common.retry")} variant="secondary" onPress={() => void query.refetch()} />} /> : null}
      {items.length > 0 ? (
        <Card title={t("deskParity.squadRoundsN", { count: total })}>
          {total > items.length ? <Text variant="sm" tone="muted">{t("duties.antiRagging.roundsAll", { shown: items.length, total })}</Text> : null}
          {role === "WARDEN" || role === "IQAC" ? <Text variant="sm" tone="muted">{t("duties.antiRagging.noteReaders")}</Text> : null}
          <ShowMore items={items}>
            {(page) => page.map((r) => <Row key={r.id} title={`${roundWhere(r, t)} · ${formatInstant(r.at, locale, undefined, zone)}`} caption={[`${t("collegeOffice.colMembers")}: ${r.members}`, r.note].filter(Boolean).join(" · ")} right={r.flagged ? <Pill label={t("deskParity.squadFlagged")} tone="danger" /> : <Pill label={t("deskParity.squadClear")} tone="ok" />} />)}
          </ShowMore>
        </Card>
      ) : null}
    </Screen>
  );
}

function LogRoundCard({ onDone }: { onDone: (n: { tone: "ok" | "danger"; text: string }) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const hostels = useQuery({ queryKey: ["hostel", "hostels"], enabled: open, queryFn: async () => hostelsSchema.parse(unwrap(await api().get("/api/v1/hostel/hostels"))) });
  if (!open) return <Button label={t("deskParity.squadLog")} onPress={() => setOpen(true)} />;
  if (hostels.isPending) return <Loading />;
  if (hostels.isError) return <Failed message={hostels.error.message} onRetry={() => void hostels.refetch()} />;
  return <RoundLog send={async (body) => unwrap(await api().post("/api/v1/hostel/squad-rounds", body))} hostels={hostels.data.hostels.map((h) => ({ id: h.id, name: h.name }))} places={SQUAD_PLACES} refresh={["hostel", "squad-rounds"]} onDone={onDone} onClose={() => setOpen(false)} />;
}
