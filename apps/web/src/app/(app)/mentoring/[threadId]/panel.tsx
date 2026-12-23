"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/lib/navigation";
import { CheckIcon, XIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { ExpertThread, type ThreadMessage } from "@/components/expert-thread";
import { consent, close, say } from "../actions";
import { useT } from "@/lib/i18n";

/**
 * The mentoring thread and its controls.
 *
 * WHO SEES WHICH CONTROL is decided on the server and arrives as flags. The
 * guardian gets the consent button (an adult at a college gets it in their
 * place) and the composer is simply absent for them —
 * they read and may end the mentorship, but a mentorship is a conversation
 * between two people that others can see, not a group chat.
 */
export function MentorPanel({
  threadId,
  messages,
  canPost,
  awaitingConsent,
  canAgree,
  ownWord,
  canClose,
  closed = false,
}: {
  threadId: string;
  messages: ThreadMessage[];
  canPost: boolean;
  awaitingConsent: boolean;
  /** The yes it waits on is this reader's to give; `ownWord` when it is an adult student's own. */
  canAgree: boolean;
  ownWord: boolean;
  canClose: boolean;
  /** It has ended: nothing more is written here. */
  closed?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function act(work: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) {
        setError(result.error ?? t("mentoring.couldNotDo"));
        return;
      }
      router.refresh();
    });
  }

  /** Ending is for good, and takes a message being typed with it: asked first, as the phone does. */
  function end() {
    if (!window.confirm(t("mentoring.endConfirm"))) return;
    act(() => close(threadId));
  }

  return (
    <div className="space-y-4">
      {canAgree && (
        <div className="space-y-2 rounded-[var(--radius-md)] border border-warn/40 bg-warn-soft/30 p-3.5">
          <p className="text-sm font-medium text-fg">{t("mentoring.doYouAgree")}</p>
          <p className="text-xs text-fg-muted">{t(ownWord ? "mentoring.ownAgreeNote" : "mentoring.canReadAndEnd")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              loading={pending}
              icon={<CheckIcon weight="bold" className="size-4" />}
              onClick={() => act(() => consent(threadId))}
            >
              {t("mentoring.yesGoAhead")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              loading={pending}
              icon={<XIcon weight="bold" className="size-4" />}
              onClick={end}
            >
              {t("mentoring.noEndIt")}
            </Button>
          </div>
        </div>
      )}

      {/* "Say hello" is for the two who can write, and only while they can. */}
      {messages.length === 0 && !canPost ? (
        <p className="text-sm text-fg-muted">{t(closed ? "mentoring.endedNoMessages" : "convo.noMessagesInRoom")}</p>
      ) : (
        <ExpertThread
          messages={messages}
          disabled={!canPost}
          onSend={(body) => say(threadId, body)}
        />
      )}

      {error && <p className="text-sm font-medium text-danger">{error}</p>}

      {canClose && !awaitingConsent && (
        <Button
          size="sm"
          variant="ghost"
          loading={pending}
          onClick={end}
        >
          {t("mentoring.endThis")}
        </Button>
      )}
    </div>
  );
}
