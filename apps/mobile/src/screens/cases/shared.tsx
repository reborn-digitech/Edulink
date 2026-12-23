import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import { useIsFocused } from "expo-router";
import { onlineManager } from "@tanstack/react-query";
import type { CaseRow } from "@edulink/contracts";
import { Button, Field, Icon, Text } from "@/components";
import { api, API_BASE, errorText } from "@/lib/api";
import { CAMERA_AVAILABLE, openAppSettings, takePhotoAndUpload } from "@/lib/camera";
import { formatWith, instantFromTyped } from "@/lib/dates";
import { useLocale, useT } from "@/lib/i18n";
import { pickAndUpload } from "@/lib/pick-file";
import { useSecretScreen } from "@/lib/private-screen";
import { ApiRefused, unwrap } from "@/lib/query";
import { useSessionIfAny } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { Note, Pill, openWeb, useAuthHeaders } from "../family/shared";
import { useOnline } from "../shared/desk";
import { wordOf } from "../shared/my-points";

/**
 * WHAT EVERY SCREEN OF A CASE STANDS ON (24 Dec 2026). Nothing of a case is kept on the phone: no answer outlives its
 * screen, a write goes at once or not at all and never into the outbox, and a photograph is asked of the server each time
 * it is opened.
 */

/* ------------------------------------------------------------ who reads */

/** The person, the college, the role and the committee seats held now. Whatever was read under another is not shown. */
export function useWhere(): string {
  const session = useSessionIfAny();
  if (session?.status !== "signed-in") return "";
  const { user, active, committeeSeats } = session.me;
  return [user.id, active.schoolId, active.membershipId, active.role, ...[...(committeeSeats ?? [])].sort()].join("|");
}

/** The tabs keep a screen that was left as it stood. A case is put away instead, and asked for again on the way back. */
export function CaseGate({ children }: { children: ReactNode }) {
  const focused = useIsFocused();
  const where = useWhere();
  // Nothing is asked before it is known who asks: a second question under the right name would be written down as a second opening.
  return focused && where ? <Secret key={where}>{children}</Secret> : null;
}
export function Secret({ children }: { children: ReactNode }) {
  useSecretScreen();
  return children;
}

/** Asked afresh each time and forgotten with the screen. Not asked again when the app comes back from its camera: each reading is written down. */
export const CASE_QUERY = { staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false } as const;
export const caseKey = (where: string, ...rest: (string | number)[]) => ["cases", where, ...rest] as const;

/* ------------------------------------------------------------ the words */

/** The clock of every college here, as on the web's forms (indiaInstantOfLocalInput). */
const ZONE = "Asia/Kolkata";
const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "numeric", year: "numeric" };
const TIME: Intl.DateTimeFormatOptions = { ...DAY, hour: "numeric", minute: "2-digit" };
const TYPED: Intl.DateTimeFormatOptions = { ...TIME, hourCycle: "h23" };

export type Say = { t: ReturnType<typeof useT>; word: (key: string) => string; day: (key: string) => string; time: (iso: string) => string };
export function useSay(): Say {
  const t = useT();
  const { locale } = useLocale();
  return { t, word: (key) => wordOf(t, key), day: (key) => formatWith(key, DAY, locale), time: (iso) => formatWith(iso, TIME, locale, ZONE) };
}
/** Today by the college's clock. */
export function todayHere(now: Date = new Date()): string {
  const [d, m, y] = formatWith(now, DAY, "en", ZONE).split("/");
  return `${y}-${m}-${d}`;
}
const typedOf = (at: Date): string => formatWith(at, TYPED, "en", ZONE).replace(",", "");
/** "24/12/2026" as a day, "" where nothing is typed, null where it is no day. */
export function dayOfTyped(typed: string): string | null {
  const s = typed.trim();
  if (!s) return "";
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (!m || !instantFromTyped(`${s} 12:00`)) return null;
  return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
}

type Day = NonNullable<CaseRow["next"]>;
/** A legal day in words, as the web's components/cases/parts.tsx says it: late and due are words, never a colour alone, and a party's own day only passes. */
export function dayWords(d: Day, today: string, s: Say): string {
  const right = d.whose === "PARTY";
  const due = d.dueAt ? s.time(d.dueAt) : s.day(d.dueOn);
  if (d.doneOn) return d.doneOn <= d.dueOn && !d.late ? s.t("casePages.dayDone", { date: s.day(d.doneOn) }) : s.t(right ? "casePages.dayDoneAfter" : "casePages.dayDoneLate", { date: s.day(d.doneOn), due });
  if (right) return s.t(d.dueOn < today ? "casePages.dayPassed" : "casePages.dayOpen", { date: due });
  return s.t(d.late ? "casePages.dayLate" : "casePages.dayDue", { date: due });
}
export const isLate = (d: Day): boolean => d.late && !d.doneOn;
const STATE_TONE: Record<string, "warn" | "ok" | "accent"> = { OPEN: "warn", ACKNOWLEDGED: "accent", RESOLVED: "ok", ESCALATED: "warn" };
/** In words: where the case stands, and once the committee has said its word, that the college decides now. */
export const stateWords = (c: Pick<CaseRow, "state" | "waitsForDecision">, s: Say): string => (c.waitsForDecision ? s.t("casePages.stateWaits") : s.word(`casePages.state.${c.state}`));
export const StatePill = ({ of, s }: { of: Pick<CaseRow, "state" | "waitsForDecision">; s: Say }) => <Pill label={stateWords(of, s)} tone={of.waitsForDecision ? "warn" : (STATE_TONE[of.state] ?? "muted")} />;
/** A step by its name, on the committee's screen (`casePages`) and on a party's own (`voiceCase`). In ragging the person complained of is given no copy: the committee tells them in its own words. */
export const stepWords = (kind: string, code: string, on: "casePages" | "voiceCase", s: Say): string => (kind === "RAGGING" && (code === "COPY_SENT" || code === "COPY_RECEIVED") ? s.word(`voiceCase.told.${code}`) : on === "voiceCase" ? s.word(`voiceCase.step.${code}`) : s.word(`casePages.step.${code}`));

/** A list as one string: a line for each, no empty one. */
export const line = (...parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(" · ");

/* ------------------------------------------------------------ the pieces */

/** Something to know before the rest, said by a screen reader as it appears. */
export function Told({ tone, children }: { tone: "warn" | "ok" | "accent" | "danger"; children: string }) {
  return (
    <Note tone={tone}>
      <Text variant="sm" bold={tone !== "accent"} tone={tone === "accent" ? "fg" : tone} accessibilityLiveRegion="polite">
        {children}
      </Text>
    </Note>
  );
}
export function Heading({ children }: { children: string }) {
  return (
    <Text variant="sm" bold accessibilityRole="header" level={3}>
      {children}
    </Text>
  );
}
/** A form that stays folded until it is wanted. Folding it away forgets what was typed in it. */
export function Folded({ title, intro, children }: { title: string; intro?: string; children: (close: () => void) => ReactNode }) {
  const th = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: th.space[3] }}>
      <Button label={title} variant="secondary" accessibilityState={{ expanded: open }} onPress={() => setOpen((x) => !x)} />
      {open ? (
        <>
          {intro ? (
            <Text variant="sm" tone="muted">
              {intro}
            </Text>
          ) : null}
          {children(() => setOpen(false))}
        </>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------- a write */

/** The words of a refusal; an answer that never came says so, as what was sent may have arrived. */
export const refusalWords = (t: Say["t"], error: unknown): string => (error instanceof ApiRefused && error.status === 0 ? t("casePhone.noAnswer") : error instanceof Error && error.message ? error.message : t("common.somethingWrong"));
/** One write to a case: sent now or refused now. Without a signal nothing is asked, kept or queued. */
export async function writeCase(t: Say["t"], path: string, body: unknown): Promise<unknown> {
  if (!onlineManager.isOnline()) throw new Error(t("casePhone.offline"));
  const result = await api().post(path, body);
  if (!result.ok) throw new ApiRefused(result.status, errorText(result, t("common.somethingWrong")), result.code);
  return unwrap(result);
}
/** The button under a form, with what the server said; without a signal it stays shut and says why. */
export function Send({ label, busy, disabled, error, onPress, variant }: { label: string; busy: boolean; disabled?: boolean; error?: string | null; onPress: () => void; variant?: "primary" | "secondary" | "danger" }) {
  const t = useT();
  const online = useOnline();
  return (
    <>
      {error ? (
        <Text variant="sm" tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {online ? null : <Told tone="warn">{t("casePhone.offline")}</Told>}
      <Button label={label} variant={variant} busy={busy} disabled={disabled || !online} onPress={onPress} />
    </>
  );
}

/** When something happened, typed as day and hour, with the hour of this minute at a press. */
export function TimeField({ label, value, onChange, hint, error }: { label: string; value: string; onChange: (typed: string) => void; hint?: string; error?: string | null }) {
  const t = useT();
  const [example] = useState(() => typedOf(new Date()));
  return (
    <>
      <Field label={label} value={value} onChangeText={onChange} keyboardType="numbers-and-punctuation" autoCorrect={false} maxLength={20} hint={line(hint, t("casePhone.timeHint", { example }))} error={error} />
      <Button label={t("casePhone.now")} accessibilityLabel={`${t("casePhone.now")}: ${label}`} variant="ghost" onPress={() => onChange(typedOf(new Date()))} style={{ alignSelf: "flex-start" }} />
    </>
  );
}
/** What was typed as an instant; null where it is none. */
export const instantTyped = (typed: string): string | null => instantFromTyped(typed, ZONE);

/* ------------------------------------------------------------- a paper */

export type Attached = { fileId: string; name: string };
/**
 * One paper to send: a photograph taken now, or a file. It goes to the server at once, the phone's own copy is deleted
 * whether that worked or not, and here only its name stands until the form is sent.
 */
export function AttachPaper({ label, value, onChange, disabled, ofCase = true }: { label: string; value: Attached | null; onChange: (paper: Attached | null) => void; disabled?: boolean; /** Not for an ordinary grievance, which is no case. */ ofCase?: boolean }) {
  const t = useT();
  const th = useTheme();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async (camera: boolean) => {
    setBusy(true);
    setError(null);
    setDenied(false);
    try {
      if (camera) {
        const shot = await takePhotoAndUpload(t("common.somethingWrong"), { keepNoCopy: true });
        if (shot && "denied" in shot) setDenied(true);
        else if (shot) onChange({ fileId: shot.picked.fileId, name: shot.picked.name });
      } else {
        const picked = await pickAndUpload("document", t("common.somethingWrong"), { keepNoCopy: true });
        if (picked) onChange({ fileId: picked.fileId, name: picked.name });
      }
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t("common.somethingWrong"));
    } finally {
      setBusy(false);
    }
  };
  const shut = disabled || !online;
  return (
    <View style={{ gap: th.space[2] }}>
      <Text variant="xs" tone="subtle" bold>
        {label}
      </Text>
      {value ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: th.space[2] }}>
          <Text variant="sm" style={{ flexShrink: 1 }} accessibilityLiveRegion="polite">
            {t("casePhone.paperReady", { name: value.name })}
          </Text>
          <Button label={t("common.remove")} accessibilityLabel={`${t("common.remove")}: ${value.name}`} variant="ghost" disabled={disabled} onPress={() => onChange(null)} />
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
          {CAMERA_AVAILABLE ? <Button label={t("casePhone.takePhoto")} variant="secondary" icon={<Icon name="camera" size={18} color={th.fg} weight="bold" />} busy={busy} disabled={shut} onPress={() => void add(true)} /> : null}
          <Button label={t("casePhone.chooseFile")} variant="secondary" icon={<Icon name="paperclip" size={18} color={th.fg} weight="bold" />} busy={busy} disabled={shut} onPress={() => void add(false)} />
        </View>
      )}
      {ofCase ? (
        <Text variant="xs" tone="muted">
          {t("casePhone.paperNote")}
        </Text>
      ) : null}
      {denied ? (
        <Note tone="warn">
          <Text variant="sm">{t("casePhone.cameraDenied")}</Text>
          <Button variant="ghost" label={t("student.openSettings")} onPress={openAppSettings} />
        </Note>
      ) : null}
      {error ? (
        <Text variant="sm" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const PHOTOGRAPH = /\.(png|jpe?g|webp|gif)$/i;
/**
 * A paper of a case. A photograph is drawn here, asked of the door each time and held in no cache; the door writes the
 * opening down. Any other paper opens on `page`, the web page it stands on, and never by a link that others could use.
 */
export function CasePaper({ fileId, label, page }: { fileId: string; label: string; page: string }) {
  const t = useT();
  const th = useTheme();
  const headers = useAuthHeaders();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!PHOTOGRAPH.test(fileId)) {
    return (
      <>
        <Button label={label} variant="secondary" icon={<Icon name="arrowSquareOut" size={18} color={th.fg} weight="bold" />} onPress={() => openWeb(page)} />
        <Text variant="xs" tone="muted">
          {t("casePhone.onWebNote")}
        </Text>
      </>
    );
  }
  return (
    <>
      <Button
        label={open ? t("casePhone.hidePhoto") : label}
        variant="secondary"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setFailed(false);
          setOpen((x) => !x);
        }}
      />
      {open && headers && !failed ? (
        <Image
          source={{ uri: `${API_BASE}/api/files/${encodeURIComponent(fileId)}`, headers }}
          cachePolicy="none"
          accessible
          accessibilityLabel={label}
          contentFit="contain"
          onError={() => setFailed(true)}
          style={{ width: "100%", height: 420, borderRadius: th.radius.md, backgroundColor: th.surfaceMuted }}
        />
      ) : null}
      {open && failed ? <Told tone="warn">{t("casePhone.photoFailed")}</Told> : null}
    </>
  );
}
