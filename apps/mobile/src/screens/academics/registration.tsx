import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { besideDegree, exactCredits, registrationTenths, registrationViewSchema, type RegistrationView } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Loading, Screen, SwitchRow, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useT } from "@/lib/i18n";
import { Confirm } from "../family/shared";
import { Chips, Notice } from "../staff/shared";
import { AttendAgainCard } from "./attend-again";
import { trackTitle } from "./tracks";
import { KIND_KEY } from "./words";
import { formatDate } from "@/lib/dates";

/**
 * A student's course registration on the phone (4 Oct 2026) — the web's
 * /student/registration: core courses on and fixed, the electives, minors
 * and honours to choose within the scheme's credits, the courses opened from
 * other programmes and the classes attended again under headings of their own,
 * while the window (or a late registration the principal approved) is open;
 * and after it, a course to give up until the term's last day for it. A student
 * on a minor, honours or the research year says which courses are for that.
 */
export function RegistrationScreen() {
  const t = useT();
  const qc = useQueryClient();
  const view = useQuery({ queryKey: ["academics", "registration"], queryFn: async () => registrationViewSchema.parse(unwrap(await api().get("/api/v1/academics/registration"))) });
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  // The track each course is taken for, as changed here; "" is the ordinary degree. A track finished or left is no longer listed and is not sent.
  const [taken, setTaken] = useState<Record<string, string>>({});
  const tracks = view.data?.tracks ?? [];
  const trackOf = (o: RegistrationView["offerings"][number]) => taken[o.offeringId] ?? o.trackId ?? null;
  // A minor's and honours' courses are outside the term's credits; the research year's are of the degree itself.
  const beside = (o: RegistrationView["offerings"][number]) => Boolean(trackOf(o)) && besideDegree(tracks.find((x) => x.id === trackOf(o))?.kind ?? "");
  // A core course is the degree's own: only the research year, which is of the degree, may have it.
  const mayBeFor = (o: RegistrationView["offerings"][number]) => (o.kind === "CORE" ? tracks.filter((x) => !besideDegree(x.kind)) : tracks);
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const v = view.data!;
      const offeringIds = v.offerings.filter((o) => !o.required && (picked[o.offeringId] ?? o.chosen)).map((o) => o.offeringId);
      const forTracks = v.offerings.flatMap((o) => (offeringIds.includes(o.offeringId) && mayBeFor(o).some((x) => x.id === trackOf(o)) ? [{ offeringId: o.offeringId, trackId: trackOf(o)! }] : []));
      return registrationViewSchema.parse(unwrap(await api().post("/api/v1/academics/registration", { termId: v.term!.id, offeringIds, ...(tracks.length ? { forTracks } : {}) })));
    },
    onSuccess: (data) => {
      qc.setQueryData(["academics", "registration"], data);
      setPicked({});
      setTaken({});
      setNotice({ tone: "ok", text: t("academics.registered") });
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });
  const [leaving, setLeaving] = useState<string | null>(null);
  const leave = useMutation({
    mutationFn: async (offeringId: string) => registrationViewSchema.parse(unwrap(await api().post("/api/v1/academics/registration/withdraw", { offeringId }))),
    onSuccess: (data) => {
      qc.setQueryData(["academics", "registration"], data);
      void qc.invalidateQueries({ queryKey: ["academics"] });
      setNotice({ tone: "ok", text: t("academics.withdrew") });
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
    onSettled: () => setLeaving(null),
  });
  const v = view.data;
  const tenths = registrationTenths((v?.offerings ?? []).map((o) => ({ ...o, chosen: o.required ? o.chosen : (picked[o.offeringId] ?? o.chosen) })), Boolean(v?.open), beside);
  const again = v?.offerings.filter((o) => o.again) ?? [];
  const opened = v?.offerings.filter((o) => o.openFrom) ?? [];
  const leaves = v?.offerings.filter((o) => o.mayWithdraw) ?? [];
  const earned = v ? exactCredits({ credits: v.creditsEarned, creditsTenths: v.creditsEarnedTenths }) : 0;
  const row = (o: RegistrationView["offerings"][number]) => (
    <View key={o.offeringId}>
      <SwitchRow
        label={`${o.courseCode} · ${o.courseName}`}
        hint={[t(KIND_KEY[o.kind]!), o.openFrom ? `${o.openFrom} · ${t("academics.againSemester", { semester: o.semester ?? "—" })}` : null, o.again ? `${t("academics.againSemester", { semester: o.semester ?? "—" })} · ${o.divisionName ?? t("academics.sharedAcrossDivisions")}` : null, (exactCredits(o) === 1 ? t("academics.creditsNOne", { n: 1 }) : t("academics.creditsN", { n: exactCredits(o) })), o.required ? t("academics.required") : null, o.passed && (v?.open || o.mayWithdraw) ? t("academics.passedMayLeave") : null, o.seatsLeft === null ? null : o.seatsLeft === 1 ? t("academics.seatsLeftOne", { n: 1 }) : t("academics.seatsLeft", { n: o.seatsLeft }), o.needs ? t(o.needs.passed ? "academics.needsPassed" : "academics.needsNotPassed", { code: o.needs.code, name: o.needs.name }) : null].filter(Boolean).join(" · ")}
        value={o.required || (picked[o.offeringId] ?? o.chosen)}
        disabled={o.required || !v?.open || (!o.chosen && o.needs?.passed === false)}
        onChange={(next) => setPicked((p) => ({ ...p, [o.offeringId]: next }))}
      />
      {v?.open && mayBeFor(o).length && !o.required && (picked[o.offeringId] ?? o.chosen) && (!o.trackId || tracks.some((x) => x.id === o.trackId)) ? (
        <Chips label={t("academics.trackTakenFor", { course: o.courseCode })} value={trackOf(o) ?? ""} onChange={(next) => setTaken((p) => ({ ...p, [o.offeringId]: next }))} options={[{ value: "", label: t("academics.trackForDegree") }, ...mayBeFor(o).map((x) => ({ value: x.id, label: trackTitle(t, x) }))]} />
      ) : null}
    </View>
  );
  return (
    <Screen title={t("academics.registrationTitle")} description={v?.term?.name}>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {view.isPending ? <Loading /> : null}
      {view.isError ? <Failed message={view.error.message} onRetry={() => void view.refetch()} /> : null}
      {v && (!v.programme || !v.term) ? <Empty icon="graduationCap" title={t(v.programme ? "academics.noTermTitle" : "academics.noSeatTitle")} body={t(v.programme ? "academics.noTermBody" : "academics.noSeatBody")} action={<Button label={t("common.retry")} variant="secondary" onPress={() => void view.refetch()} />} /> : null}
      <AttendAgainCard items={v?.attendAgain} />
      {v?.programme && v.term ? (
        <Card title={t("academics.chooseCourses")}>
          <Text variant="sm" tone="muted">
            {v.open ? (v.lateUntil ? t("academics.lateOpenUntil", { until: formatDate(v.lateUntil) }) : t("academics.windowOpen", { to: formatDate(v.term.registrationClosesOn) })) : t("academics.windowShut", { from: formatDate(v.term.registrationOpensOn), to: formatDate(v.term.registrationClosesOn) })}
          </Text>
          <Text variant="sm">{t("academics.creditsBand", { chosen: tenths.term / 10, min: v.minCredits, max: v.maxCredits })}{tenths.again ? ` · ${t("academics.againCredits", { credits: tenths.again / 10 })}` : ""}{tenths.beside ? ` · ${t("academics.trackCreditsChosen", { credits: tenths.beside / 10 })}` : ""}</Text>
          {v.open && tracks.length ? <Text variant="sm" tone="muted">{t("academics.trackChooseBody")}</Text> : null}
          {earned ? <Text variant="sm" tone="muted">{t("academics.creditsEarnedLine", { n: earned })}</Text> : null}
          {v.passedAlready?.length ? <Text variant="sm" tone="muted">{t("academics.passedAlready", { courses: v.passedAlready.map((k) => `${k.courseCode} ${k.courseName}`).join(", ") })}</Text> : null}
          {v.offerings.filter((o) => !o.again && !o.openFrom).map(row)}
          {opened.length ? (
            <>
              <Text bold accessibilityRole="header">{t("academics.openTitle")}</Text>
              <Text variant="sm" tone="muted">{t("academics.openBody")}</Text>
              {opened.map(row)}
            </>
          ) : null}
          {again.length ? (
            <>
              <Text bold accessibilityRole="header">{t("academics.againTitle")}</Text>
              <Text variant="sm" tone="muted">{t("academics.againChooseBody")}</Text>
              {again.map(row)}
            </>
          ) : null}
          {v.open ? <Button label={t("academics.register")} busy={save.isPending} onPress={() => save.mutate()} /> : null}
          {v.withdrawn?.map((w) => <Text key={w.offeringId} variant="sm" tone="muted">{t("academics.withdrawnLine", { course: `${w.courseCode} ${w.courseName}`, date: formatDate(w.on) })}</Text>)}
        </Card>
      ) : null}
      {leaves.length && v?.term?.withdrawBy ? (
        <Card title={t("academics.withdrawTitle")}>
          <Text variant="sm" tone="muted">{t("academics.withdrawBody", { until: formatDate(v.term.withdrawBy) })}</Text>
          {leaves.map((o) =>
            leaving === o.offeringId ? (
              <Confirm key={o.offeringId} question={t("academics.withdrawConfirm", { course: `${o.courseCode} ${o.courseName}` })} confirmLabel={t("academics.withdrawButton", { course: o.courseCode })} busy={leave.isPending} onConfirm={() => leave.mutate(o.offeringId)} onCancel={() => setLeaving(null)} />
            ) : (
              <Button key={o.offeringId} label={t("academics.withdrawButton", { course: o.courseCode })} variant="secondary" onPress={() => setLeaving(o.offeringId)} />
            ),
          )}
        </Card>
      ) : null}
    </Screen>
  );
}
