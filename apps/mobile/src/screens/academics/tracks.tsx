import type { TranslationKey } from "@edulink/i18n";
import type { Track } from "@edulink/contracts";
import { Card, Row, Text } from "@/components";
import { formatDate } from "@/lib/dates";
import { useT } from "@/lib/i18n";

/** The kinds' names, whole, so that the phone's cut of the dictionary keeps them; one this app does not know yet is shown by its name alone. */
const KIND: Record<string, TranslationKey> = { MINOR: "academics.trackMINOR", HONOURS: "academics.trackHONOURS", HONOURS_RESEARCH: "academics.trackHONOURS_RESEARCH" };
const STATE: Record<string, TranslationKey> = { ACTIVE: "academics.trackACTIVE", FINISHED: "academics.trackFINISHED", LEFT: "academics.trackLEFT" };

export const trackTitle = (t: ReturnType<typeof useT>, x: { kind: string; name: string }) => (KIND[x.kind] ? t("academics.trackTitle", { kind: t(KIND[x.kind]!), name: x.name }) : x.name);

/** The student's minors, honours and research year (ACAD-07), as the web's card has them. */
export function TracksCard({ tracks }: { tracks: readonly Track[] }) {
  const t = useT();
  return (
    <Card title={t("academics.tracksMine")}>
      <Text variant="sm" tone="muted">{t("academics.tracksMineBody")}</Text>
      {tracks.map((x) => (
        <Row
          key={x.id}
          title={trackTitle(t, x)}
          caption={[STATE[x.status] ? t(STATE[x.status]!) : null, t("academics.trackFrom", { semester: x.fromSemester }), t("academics.trackEarned", { earned: x.earnedTenths / 10, asked: x.creditsTenths / 10 }), x.guideName ? t("academics.trackGuide", { name: x.guideName }) : null, x.finishedOn ? t("academics.trackFinishedOn", { date: formatDate(x.finishedOn) }) : null].filter(Boolean).join(" · ")}
        />
      ))}
    </Card>
  );
}
