"use client";

import { useId, useState, useTransition } from "react";
import type { CasePeopleFound } from "@edulink/contracts";
import { useFormFeedback } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { useT } from "@/lib/i18n";

export type Picked = { part: string; membershipId: string | null; typedName: string | null };
type Row = Picked & { name: string; detail: string | null };

/**
 * The people of a case, picked by account or typed. The name looked for goes to the college as a form's own body, never in
 * an address. What the form sends is one hidden field, `people`, a list the action reads by the contract.
 */
export function PeoplePicker({ label, hint, parts, most = 20, find }: { label: string; hint?: string; parts: { code: string; label: string }[]; most?: number; find: (q: string) => Promise<CasePeopleFound | { refused: string }> }) {
  const t = useT();
  const id = useId();
  const fed = useFormFeedback("people");
  const [rows, setRows] = useState<Row[]>([]);
  const [part, setPart] = useState(parts.length === 1 ? parts[0]!.code : "");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<CasePeopleFound | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [looking, start] = useTransition();
  const name = q.trim();

  function look() {
    if (name.length < 2) return;
    start(async () => {
      const answer = await find(name);
      setFound("refused" in answer ? null : answer);
      setSaid("refused" in answer ? answer.refused : null);
    });
  }
  function add(row: Omit<Row, "part">) {
    if (!part) return;
    const same = (x: Row) => x.part === part && x.membershipId === row.membershipId && x.typedName === row.typedName;
    setRows((was) => (was.some(same) ? was : [...(most === 1 ? [] : was), { part, ...row }].slice(0, most)));
    setQ("");
    setFound(null);
  }
  const partLabel = (code: string) => parts.find((p) => p.code === code)?.label ?? code;

  return (
    <fieldset className="space-y-3" aria-describedby={[hint ? `${id}-hint` : null, fed.error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined}>
      <legend className="text-sm font-medium text-fg">{label}</legend>
      {hint ? <p id={`${id}-hint`} className="text-xs text-fg-muted">{hint}</p> : null}
      <input type="hidden" name="people" value={JSON.stringify(rows.map(({ part: p, membershipId, typedName }) => ({ part: p, membershipId, typedName })))} />
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("casePages.pickEmpty")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-[var(--radius-md)] border border-border">
          {rows.map((r, i) => (
            <li key={`${r.part}:${r.membershipId ?? r.typedName}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 basis-40 break-words">
                <span className="font-medium">{r.name}</span>
                <span className="block text-fg-muted">{[partLabel(r.part), r.membershipId ? r.detail : t("casePages.noAccount")].filter(Boolean).join(" · ")}</span>
              </span>
              <Button type="button" variant="ghost" size="sm" aria-label={t("casePages.pickRemoveNamed", { name: r.name })} onClick={() => setRows((was) => was.filter((_, at) => at !== i))}>
                {t("casePages.pickRemove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {rows.length < most || most === 1 ? (
        <div className="space-y-3">
          {parts.length > 1 ? (
            <SelectField label={t("casePages.pickPart")} value={part} onChange={(e) => setPart(e.target.value)}>
              <option value="">{t("casePages.choose")}</option>
              {parts.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.label}
                </option>
              ))}
            </SelectField>
          ) : null}
          <div className="flex flex-wrap items-end gap-2">
            <TextField
              className="min-w-0 flex-1 basis-48"
              label={t("casePages.pickName")}
              value={q}
              maxLength={80}
              autoComplete="off"
              onChange={(e) => (setQ(e.target.value), setFound(null))}
              // Enter looks for the name; it does not send the form.
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), look())}
            />
            <Button type="button" variant="secondary" disabled={looking || name.length < 2} onClick={look}>
              {t("casePages.pickFind")}
            </Button>
          </div>
          <div role="status" className="space-y-2 text-sm">
            {looking ? <p className="text-fg-muted">{t("casePages.pickLooking")}</p> : null}
            {said ? <p className="text-danger">{said}</p> : null}
            {found && !looking ? (
              <>
                {found.items.length === 0 ? <p className="text-fg-muted">{t("casePages.pickNobody")}</p> : null}
                <ul className="divide-y divide-border">
                  {found.items.map((m) => (
                    <li key={m.membershipId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                      <span className="min-w-0 flex-1 basis-40 break-words">
                        {m.name}
                        {m.detail ? <span className="block text-fg-muted">{m.detail}</span> : null}
                      </span>
                      <Button type="button" variant="secondary" size="sm" disabled={!part} aria-label={t("casePages.pickAddNamed", { name: m.name })} onClick={() => add({ membershipId: m.membershipId, typedName: null, name: m.name, detail: m.detail })}>
                        {t("casePages.pickAdd")}
                      </Button>
                    </li>
                  ))}
                </ul>
                {found.more ? <p className="text-fg-muted">{t("casePages.pickMore")}</p> : null}
                {name.length >= 2 ? (
                  <Button type="button" variant="secondary" size="sm" disabled={!part} onClick={() => add({ membershipId: null, typedName: name, name, detail: null })}>
                    {t("casePages.pickTyped")}
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      {fed.error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {fed.error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Who of the committee was there, or is let in: one box for each seat, sent as `memberIds`. */
export function MemberBoxes({ label, members, empty }: { label: string; members: { id: string; name: string; detail: string | null }[]; empty: string }) {
  const id = useId();
  const fed = useFormFeedback("memberIds");
  return (
    <fieldset className="space-y-2" aria-describedby={fed.error ? `${id}-error` : undefined}>
      <legend className="text-sm font-medium text-fg">{label}</legend>
      {members.length === 0 ? <p className="text-sm text-fg-muted">{empty}</p> : null}
      {members.map((m) => (
        <label key={m.id} className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="memberIds" value={m.id} className="size-5 shrink-0 accent-[var(--accent)]" />
          <span className="min-w-0 break-words">
            {m.name}
            {m.detail ? <span className="text-fg-muted"> · {m.detail}</span> : null}
          </span>
        </label>
      ))}
      {fed.error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {fed.error}
        </p>
      ) : null}
    </fieldset>
  );
}
