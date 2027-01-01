import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { SQUAD_PLACES_NAMED, type AntiRaggingRegister } from "@edulink/contracts";
import type { Translate, TranslationKey } from "@edulink/i18n";
import { Button, Card, Field, SwitchRow, Text } from "@/components";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { Chips } from "../staff/shared";
import { OfflineDecisionNote } from "@/screens/shared/desk";

type Round = AntiRaggingRegister["rounds"][number];

/** Where a round was, as the web's page says it: the hostel, or the place, with its own name where it has one. */
export function roundWhere(r: Pick<Round, "hostelName" | "place" | "placeName">, t: Translate): string {
  if (!r.place) return r.hostelName;
  const place = t(`duties.antiRagging.place.${r.place}` as TranslationKey);
  return r.placeName ? t("duties.antiRagging.placeNamed", { place, name: r.placeName }) : place;
}

/** One round logged where the person stands, now: the hostel's desk (`/hostel/squad-rounds`) and the squad's own (`/duties/anti-ragging/rounds`). Sent live, never queued. `send` writes its address whole, so that the check of every call against the catalog reads it. */
export function RoundLog({ send, hostels, places, me = "", refresh, onDone, onClose }: { send: (body: never) => Promise<unknown>; hostels: { id: string; name: string }[]; places: readonly string[]; me?: string; refresh: readonly string[]; onDone: (n: { tone: "ok" | "danger"; text: string }) => void; onClose: () => void }) {
  const t = useT();
  const th = useTheme();
  const qc = useQueryClient();
  const options = [...hostels.map((h) => ({ value: `h:${h.id}`, label: h.name })), ...places.map((p) => ({ value: `p:${p}`, label: t(`duties.antiRagging.place.${p}` as TranslationKey) }))];
  const [chosen, setChosen] = useState<string | null>(null);
  const where = chosen ?? options[0]?.value ?? "";
  const [placeName, setPlaceName] = useState("");
  const [members, setMembers] = useState(me);
  const [note, setNote] = useState("");
  const [flagged, setFlagged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const place = where.startsWith("p:") ? where.slice(2) : null;
  const mustName = place !== null && (SQUAD_PLACES_NAMED as readonly string[]).includes(place);
  const log = useMutation({
    mutationFn: async () => {
      const body = { ...(place ? { place, placeName: placeName.trim() } : { hostelId: where.slice(2) }), at: new Date().toISOString(), members: members.trim(), note: note.trim(), flagged };
      return send(body as never);
    },
    onSuccess: () => {
      onDone({ tone: "ok", text: t("collegeOffice.squadLogged") });
      void qc.invalidateQueries({ queryKey: [...refresh] });
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <Card title={t("deskParity.squadLog")}>
      <Chips label={t("duties.antiRagging.colPlace")} value={where} options={options} onChange={setChosen} />
      {place ? <Field label={t("duties.antiRagging.fieldPlaceName")} hint={t("duties.antiRagging.hintPlaceName")} value={placeName} onChangeText={setPlaceName} maxLength={120} /> : null}
      <Field label={t("collegeOffice.colMembers")} value={members} onChangeText={setMembers} maxLength={300} />
      <Field label={t("hostel.note")} value={note} onChangeText={setNote} maxLength={1000} multiline />
      <SwitchRow label={t("deskParity.squadFlagged")} hint={t("deskParity.squadFlaggedHint")} value={flagged} onChange={setFlagged} />
      {error ? (
        <Text variant="sm" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
        <Button label={t("deskParity.squadLog")} disabled={!where || members.trim().length < 3 || (mustName && placeName.trim().length < 2) || log.isPending} busy={log.isPending} onPress={() => log.mutate()} />
        <Button label={t("common.cancel")} variant="secondary" disabled={log.isPending} onPress={onClose} />
      </View>
      <OfflineDecisionNote />
    </Card>
  );
}
