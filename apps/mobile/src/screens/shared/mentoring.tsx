import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { mentoringPageSchema } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Loading, Row, Screen, Text } from "@/components";
import { PlanLock } from "@/components/plan-lock";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { useCollege } from "@/lib/institution";
import { useRole, useSession } from "@/lib/session";
import { Chips } from "../staff/shared";
import { Note, Pill, relativeTime } from "../family/shared";

type Status = "" | "ACTIVE" | "REQUESTED" | "CLOSED";

/** The web's MENTOR_STATUS_KEY: the thread's lifecycle in the reader's words. PENDING_CONSENT is named by awaitingConsent first. */
const STATUS_KEY: Partial<Record<string, TranslationKey>> = { ACTIVE: "mentoring.statusActive", CLOSED: "mentoring.statusClosed", REQUESTED: "mentoring.statusRequested" };

/**
 * Mentoring, the web's /mentoring, from whichever side you are on: one list
 * for the expert, the pupil, the guardian and the school, filtered by who
 * they are on the server. Pairing a pupil, asking for a mentor and deciding
 * a request are the set-up screen's; this one reads, filters and opens a thread.
 */
export function Mentoring() {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const router = useRouter();
  const role = useRole();
  const session = useSession();
  // Signing up with an expert, for this person (decision 0012, decision 3 and point 21; /me's `locked` and
  // `hidden`): behind a plan they do not hold, a pupil's plan card under the ask's heading, where the ask would be,
  // as the web's page draws it; hidden at their school, nothing of it. The mentorships already theirs are drawn
  // below either way, as their door answers them (18 Dec 2026).
  const locked = session.status === "signed-in" && (session.me.locked ?? []).includes("EXPERT_SESSIONS");
  const lockedPlan = locked && role === "STUDENT" ? "STUDENT" : null;
  const hiddenHere = session.status === "signed-in" && (session.me.hidden?.features ?? []).includes("EXPERT_SESSIONS");
  const mayAsk = role === "STUDENT" && lockedPlan === null && !hiddenHere;
  const [status, setStatus] = useState<Status>("");
  const query = useQuery({
    queryKey: ["shared", "mentoring"],
    queryFn: async () => mentoringPageSchema.parse(unwrap(await api().get("/api/v1/shared/mentoring"))),
  });
  const data = query.data;
  const threads = data?.threads ?? [];
  const shown = status ? threads.filter((x) => x.status === status) : threads;
  // Who agrees and who reads, in the words that are true for this reader (an adult at a college, 22 Dec 2026).
  const adults = data?.adultsDecide === true;
  const own = adults && role === "STUDENT";
  // A college's words by the kind of the place, whatever the age: a student under 18 is no school's pupil, and a
  // guardian's session names no place, so theirs follow the children's.
  const atCollege = useCollege();
  const college = adults || atCollege || (session.status === "signed-in" && session.me.childrenAtCollegesOnly === true);
  // Waiting for this reader's own yes: a guardian's, or an adult student's for themself.
  const waiting = threads.filter((x) => x.awaitingConsent && (role === "PARENT" ? !x.studentDecides : own)).length;
  const isStaff = role === "ADMIN" || role === "TEACHER";
  const reviews = role === "ADMIN" || role === "PRINCIPAL";
  const requests = reviews ? (data?.requests ?? []) : [];
  const setUp = () => router.push("/(app)/mentoring-setup" as never);

  const door = () => {
    if (role === "STUDENT") return mayAsk ? <Button label={t("mentoring.askTitle")} variant="secondary" onPress={setUp} /> : null;
    if (isStaff) return <Button label={t("mentoring.setUp")} variant="secondary" onPress={setUp} />;
    if (role === "PARENT") return <Button label={t("nav.experts")} variant="secondary" onPress={() => router.push("/(app)/experts" as never)} />;
    return <Button label={t("nav.messages")} variant="secondary" onPress={() => router.push("/(app)/messages" as never)} />;
  };

  return (
    <Screen title={t("feature.mentoring")} description={t(own ? "mentoring.introOwn" : college ? (role === "STUDENT" ? "mentoring.introUnder18" : "mentoring.introCollege") : "mentoring.intro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} planFrom={query.error} onRetry={() => void query.refetch()} /> : null}
      {data ? (
        <>
          {lockedPlan ? (
            <>
              <Text variant="lg" bold accessibilityRole="header">
                {t("mentoring.askTitle")}
              </Text>
              <PlanLock plan={lockedPlan} feature="EXPERT_SESSIONS" />
            </>
          ) : null}
          {isStaff ? <Button label={t("mentoring.setUp")} variant="secondary" onPress={setUp} /> : null}
          {mayAsk ? <Button label={t("mentoring.askTitle")} variant="secondary" onPress={setUp} /> : null}
          {requests.length > 0 ? (
            <Card title={t(requests.length === 1 ? (college ? "mentoring.askingCollegeOne" : "mentoring.askingOne") : college ? "mentoring.askingCollegeMany" : "mentoring.askingMany", { count: requests.length })}>
              <Text variant="xs" tone="muted">
                {t(adults ? "mentoring.decisionFirstCollege" : "mentoring.decisionFirst")}
              </Text>
              {requests.map((r) => (
                <Row key={r.threadId} title={`${r.studentName} & ${r.expertName}`} caption={`${r.purpose} · ${t("mentoring.askedAgo", { when: relativeTime(r.askedAt, locale) })}`} right={r.expertVerified ? <Text variant="xs" tone="accent" bold>{t("mentoring.checked")}</Text> : null} />
              ))}
              <Button label={t("mentoring.reviewRequests")} onPress={setUp} />
            </Card>
          ) : null}
          {waiting > 0 ? (
            <Note tone="warn">
              <Text variant="sm">{waiting === 1 ? t("mentoring.needsYourAgreementOne") : t("mentoring.needsYourAgreement", { count: waiting })}</Text>
            </Note>
          ) : null}
          {threads.length > 2 || status ? (
            <Chips
              label={t("mentoring.statusFilter")}
              value={status}
              options={[
                { value: "" as Status, label: t("vacancies.filterAll") },
                ...(["ACTIVE", "REQUESTED", "CLOSED"] as const).filter((st) => threads.some((x) => x.status === st)).map((st) => ({ value: st as Status, label: t(STATUS_KEY[st] ?? "mentoring.statusActive") })),
              ]}
              onChange={setStatus}
            />
          ) : null}
          {threads.length === 0 ? (
            <Empty title={t("mentoring.emptyTitle")} body={t(college ? "mentoring.emptyBodyCollege" : "mentoring.emptyBody")} action={door()} />
          ) : shown.length === 0 ? (
            <Empty title={t("common.noResultsTitle")} body={t("common.noResultsBody")} action={<Button label={t("vacancies.filterAll")} variant="secondary" onPress={() => setStatus("")} />} />
          ) : (
            <Card>
              {shown.map((thread) => (
                <Row
                  key={thread.id}
                  title={`${thread.studentName} & ${thread.expertName}`}
                  caption={thread.purpose}
                  right={
                    <View style={{ alignItems: "flex-end", gap: th.space[1] }}>
                      <Pill tone={thread.status === "ACTIVE" ? "ok" : thread.status === "CLOSED" ? "muted" : "warn"} label={thread.awaitingConsent ? t(thread.studentDecides ? (own ? "mentoring.waitingForYou" : "mentoring.waitingForStudent") : "mentoring.waitingForGuardian") : t(STATUS_KEY[thread.status] ?? "mentoring.statusActive")} />
                      {thread.unread > 0 ? (
                        <Text variant="xs" bold tone="accent">
                          {t("mentoring.newCount", { count: thread.unread })}
                        </Text>
                      ) : null}
                    </View>
                  }
                  onPress={() => router.push({ pathname: "/(app)/mentoring/thread", params: { threadId: thread.id } } as never)}
                />
              ))}
            </Card>
          )}
        </>
      ) : null}
    </Screen>
  );
}
